import db from '../config/db.js';
import PaymentModel from './paymentModel.js';
import { actorParams, resolveCurrentActor } from '../utils/requestContext.js';
import { allocateToCredits, ensureOpenCredit, getOpenCredits, getPendingChequeAmount, totalOpenCredit } from '../utils/chequeLedger.js';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const BILL_COLUMNS = `ss.invoice_number, ss.sticker_number, sc.outlet_name, sc.outlet_erp_id, sc.location_name,
                    s.name AS staff_name, COALESCE(c.name, 'N/A') AS company_name`;
const BILL_JOINS = `INNER JOIN staff_sales ss ON ss.id = q.sale_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff s ON s.id = ss.staff_id
             LEFT JOIN companies c ON c.id = s.company_id`;

class ChequeSettlementModel {
    /**
     * status: pending | settled | bounced. "settled" also lists cheques recorded before Cheque
     * Settlement existed (payment_id set, no id): they stay paid but can still be marked bounced.
     */
    static async list({ status = 'pending', search = '', fromDate = '', toDate = '' } = {}) {
        const dateColumn = { pending: 'collected_date', settled: 'settled_date', bounced: 'bounced_date' }[status];
        const own = `SELECT id, NULL AS payment_id, sale_id, amount, cheque_no, cheque_date, collected_date, settled_date,
                            bounced_date, status, COALESCE(cheque_settlements.collector_name, (SELECT st.name FROM staff st WHERE st.id = cheque_settlements.collector_staff_id)) AS collector_name, settled_by_name, bounced_by_name, bounce_reason, bounce_charge
                     FROM cheque_settlements WHERE status = ?`;
        const old = `SELECT NULL, id, sale_id, amount, reference_no, reference_date, payment_date, payment_date,
                            NULL, 'settled', COALESCE(sale_payments.collector_name, (SELECT st.name FROM staff st WHERE st.id = sale_payments.collector_staff_id)), NULL, NULL, NULL, 0
                     FROM sale_payments WHERE payment_mode = 'cheque' AND cheque_settlement_id IS NULL`;
        const where = [];
        const params = [status];
        if (search) {
            const term = `%${search}%`;
            where.push(`(q.cheque_no LIKE ? OR ss.invoice_number LIKE ? OR sc.outlet_name LIKE ?
                         OR sc.outlet_erp_id LIKE ? OR CONCAT('BP', ss.id) LIKE ?)`);
            params.push(term, term, term, term, term);
        }
        if (fromDate) { where.push(`q.${dateColumn} >= ?`); params.push(fromDate); }
        if (toDate) { where.push(`q.${dateColumn} <= ?`); params.push(toDate); }
        const [rows] = await db.execute(
            `SELECT q.id, q.payment_id, q.sale_id, q.amount, q.cheque_no, q.status, q.collector_name,
                    q.settled_by_name, q.bounced_by_name, q.bounce_reason, q.bounce_charge,
                    DATE_FORMAT(q.cheque_date, '%Y-%m-%d') AS cheque_date,
                    DATE_FORMAT(q.collected_date, '%Y-%m-%d') AS collected_date,
                    DATE_FORMAT(q.settled_date, '%Y-%m-%d') AS settled_date,
                    DATE_FORMAT(q.bounced_date, '%Y-%m-%d') AS bounced_date,
                    ${BILL_COLUMNS}
             FROM (${own}${status === 'settled' ? ` UNION ALL ${old}` : ''}) q
             ${BILL_JOINS}
             ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
             ORDER BY q.${dateColumn} ${status === 'pending' ? 'ASC' : 'DESC'}, q.sale_id DESC
             LIMIT 1000`,
            params
        );
        return rows.map((row) => ({ ...row, amount: round2(row.amount), bounce_charge: round2(row.bounce_charge) }));
    }

    /** Runs `work` in a transaction with the bill locked first, like every other payment write. */
    static async withSale(findSaleSql, id, work) {
        const actor = await resolveCurrentActor();
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [found] = await connection.execute(findSaleSql, [id]);
            if (!found.length) throw fail('Cheque not found.', 404);
            const saleId = found[0].sale_id;
            const [sales] = await connection.execute('SELECT id, packaging_status FROM staff_sales WHERE id = ? FOR UPDATE', [saleId]);
            const result = await work(connection, saleId, actor, sales[0]);
            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.commit();
            return result;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async lockCheque(connection, id) {
        const [rows] = await connection.execute(
            `SELECT id, sale_id, amount, cheque_no, status, collector_staff_id, collector_name,
                    DATE_FORMAT(cheque_date, '%Y-%m-%d') AS cheque_date,
                    DATE_FORMAT(collected_date, '%Y-%m-%d') AS collected_date
             FROM cheque_settlements WHERE id = ? FOR UPDATE`,
            [id]
        );
        return rows[0];
    }

    /** The bank cleared the cheque: record it as a payment dated on the settlement date. */
    static async settle(id, settledDate) {
        return this.withSale('SELECT sale_id FROM cheque_settlements WHERE id = ?', id, async (connection, saleId, actor) => {
            const cheque = await this.lockCheque(connection, id);
            if (cheque.status !== 'pending') throw fail(`This cheque is already ${cheque.status}.`, 409);
            if (settledDate < cheque.collected_date) throw fail('The settlement date cannot be before the collected date.');
            const others = await getPendingChequeAmount(connection, saleId, id);
            const parts = allocateToCredits(await getOpenCredits(connection, saleId), cheque.amount, others);
            for (const part of parts) {
                await connection.execute(
                    `INSERT INTO sale_payments
                     (sale_id, payment_date, collected_date, cheque_settlement_id, payment_mode, amount,
                      collector_staff_id, collector_name, parent_credit_payment_id, reference_no, reference_date,
                      settled_by_type, settled_by_id,
                      updated_by_id, updated_by_role, updated_by_name, updated_by_employee_code)
                     VALUES (?, ?, ?, ?, 'cheque', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [saleId, settledDate, cheque.collected_date, id, part.amount,
                        cheque.collector_staff_id, cheque.collector_name, part.creditId, cheque.cheque_no, cheque.cheque_date,
                        ...actorParams(), actor.id ?? null, actor.role ?? null, actor.name ?? null, actor.employeeCode ?? null]
                );
            }
            await connection.execute(
                `UPDATE cheque_settlements SET status = 'settled', settled_date = ?, settled_by_name = ? WHERE id = ?`,
                [settledDate, actor.name ?? null, id]
            );
            // The collection reports read the collector's type from this link.
            await connection.execute(
                `UPDATE delivery_boy_collections
                 SET sale_payment_id = (SELECT MAX(sp.id) FROM sale_payments sp WHERE sp.cheque_settlement_id = ?)
                 WHERE id = (SELECT cs.collection_id FROM cheque_settlements cs WHERE cs.id = ?)`,
                [id, id]
            );
            return { saleId };
        });
    }

    /**
     * The cheque bounced: its amount stays on (or goes back to) the outlet's credit, and the
     * optional bank charge is added to it. `paymentId` is for cheques recorded before Cheque Settlement.
     */
    static async bounce({ id = null, paymentId = null }, { bouncedDate, reason, charge = 0 }) {
        const findSale = paymentId
            ? `SELECT sale_id FROM sale_payments WHERE id = ? AND payment_mode = 'cheque' AND cheque_settlement_id IS NULL`
            : 'SELECT sale_id FROM cheque_settlements WHERE id = ?';
        return this.withSale(findSale, paymentId || id, async (connection, saleId, actor, sale) => {
            let chequeId = id;
            if (paymentId) {
                const [created] = await connection.execute(
                    `INSERT INTO cheque_settlements
                     (sale_id, collection_id, amount, cheque_no, cheque_date, collected_date, settled_date, status, collector_staff_id, collector_name)
                     SELECT sale_id, (SELECT MAX(dbc.id) FROM delivery_boy_collections dbc WHERE dbc.sale_payment_id = sale_payments.id), amount, reference_no, reference_date, payment_date, payment_date, 'settled', collector_staff_id, collector_name
                     FROM sale_payments WHERE id = ? AND payment_mode = 'cheque' AND cheque_settlement_id IS NULL`,
                    [paymentId]
                );
                if (!created.affectedRows) throw fail('This cheque was just changed. Refresh and try again.', 409);
                chequeId = created.insertId;
                await connection.execute('UPDATE sale_payments SET cheque_settlement_id = ? WHERE id = ?', [chequeId, paymentId]);
            }
            const cheque = await this.lockCheque(connection, chequeId);
            if (cheque.status === 'bounced') throw fail('This cheque is already marked bounced.', 409);
            if (bouncedDate < cheque.collected_date) throw fail('The bounce date cannot be before the collected date.');
            if (charge > 0 && sale.packaging_status === 'cancelled') {
                throw fail('This bill is cancelled, so a bank charge cannot be added to it. Leave the charge empty.');
            }

            // A settled cheque was counted as paid: take that payment back off the bill.
            let notOnCredit = 0;
            if (cheque.status === 'settled') {
                const [direct] = await connection.execute(
                    `SELECT COALESCE(SUM(amount), 0) AS amount FROM sale_payments
                     WHERE cheque_settlement_id = ? AND parent_credit_payment_id IS NULL`,
                    [chequeId]
                );
                notOnCredit = round2(direct[0]?.amount);
                await connection.execute('DELETE FROM sale_payments WHERE cheque_settlement_id = ?', [chequeId]);
            }
            await connection.execute(
                `UPDATE cheque_settlements
                 SET status = 'bounced', bounced_date = ?, bounce_reason = ?, bounce_charge = ?, bounced_by_name = ?
                 WHERE id = ?`,
                [bouncedDate, reason, charge, actor.name ?? null, chequeId]
            );
            if (charge > 0) {
                await connection.execute('UPDATE staff_sales SET bounce_charges = bounce_charges + ? WHERE id = ?', [charge, saleId]);
            }

            const due = round2(await PaymentModel.getEffectiveSalePrice(connection, saleId) - await PaymentModel.getTotalPaid(connection, saleId));
            const others = await getPendingChequeAmount(connection, saleId);
            const onCredit = Math.max(totalOpenCredit(await getOpenCredits(connection, saleId)),
                others + (cheque.status === 'pending' ? round2(cheque.amount) : 0));
            await ensureOpenCredit(connection, saleId, Math.min(due, round2(onCredit + notOnCredit + charge)), {
                date: bouncedDate,
                remarks: `Cheque ${cheque.cheque_no || ''} bounced: ${reason}`,
                updatedBy: actor,
            });
            return { saleId, chequeId };
        });
    }

    /** Removes a cheque entered by mistake. Only while it is still waiting; the bill stays on credit. */
    static async removePending(id) {
        return this.withSale('SELECT sale_id FROM cheque_settlements WHERE id = ?', id, async (connection, saleId) => {
            const [result] = await connection.execute(
                `DELETE FROM cheque_settlements WHERE id = ? AND status = 'pending'`, [id]
            );
            if (!result.affectedRows) throw fail('Only a cheque that is still pending can be deleted.', 409);
            return { saleId };
        });
    }
}

export default ChequeSettlementModel;
