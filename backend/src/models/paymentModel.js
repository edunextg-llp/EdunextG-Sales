import db from '../config/db.js';
import OrderCancellationModel from './orderCancellationModel.js';
import { addPendingCheque, ensureOpenCredit, getPendingChequeAmount, getSaleCheques } from '../utils/chequeLedger.js';

class PaymentModel {
    static validateCreditDays(paymentMode, creditDays) {
        if (paymentMode === 'credit' && (!Number.isInteger(Number(creditDays)) || Number(creditDays) < 1 || Number(creditDays) > 14)) {
            throw Object.assign(new Error('Credit period must be between 1 and 14 days.'), { statusCode: 400 });
        }
    }

    static async getBySaleId(saleId) {
        const [rows] = await db.execute(
            `SELECT sp.id, sp.sale_id, sp.parent_credit_payment_id,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS payment_date,
                    sp.payment_mode, sp.amount, sp.collector_staff_id, collector.name AS collector_staff_name,
                    sp.collector_name, sp.reference_no, sp.cash_details,
                    DATE_FORMAT(sp.reference_date, '%Y-%m-%d') AS reference_date,
                    DATE_FORMAT(sp.collected_date, '%Y-%m-%d') AS collected_date, sp.cheque_settlement_id,
                    sp.credit_days, sp.created_at, sp.updated_by_id, sp.updated_by_role,
                    sp.updated_by_name, sp.updated_by_employee_code
             FROM sale_payments sp
             LEFT JOIN staff collector ON collector.id = sp.collector_staff_id
             WHERE sp.sale_id = ?
             ORDER BY sp.payment_date ASC, sp.id ASC`,
            [saleId]
        );
        return rows;
    }

    static async getSalePrice(connection, saleId) {
        const [rows] = await connection.execute(
            'SELECT price FROM staff_sales WHERE id = ?',
            [saleId]
        );
        if (!rows.length) {
            return null;
        }
        return parseFloat(rows[0].price);
    }

    /** What the outlet owes for the bill in total: price − cancellations + bounced-cheque bank charges. */
    static async getEffectiveSalePrice(connection, saleId) {
        const [rows] = await connection.execute(
            'SELECT price, bounce_charges FROM staff_sales WHERE id = ?',
            [saleId]
        );
        if (!rows.length) {
            return null;
        }
        const owed = (parseFloat(rows[0].price) || 0) + (parseFloat(rows[0].bounce_charges) || 0);
        const totalCancelled = await OrderCancellationModel.getTotalCancelledAmount(connection, saleId);
        return Math.max(0, Math.round((owed - totalCancelled) * 100) / 100);
    }

    /** Sum of cash, UPI, and cheque only — credit does not count as paid. */
    static async getTotalPaid(connection, saleId, excludePaymentId = null) {
        const params = [saleId];
        let excludeClause = '';
        if (excludePaymentId != null) {
            excludeClause = ' AND id <> ?';
            params.push(excludePaymentId);
        }
        const [rows] = await connection.execute(
            `SELECT COALESCE(SUM(amount), 0) AS total
             FROM sale_payments
             WHERE sale_id = ? AND payment_mode IN ('cash', 'upi', 'cheque')${excludeClause}`,
            params
        );
        return parseFloat(rows[0].total);
    }

    static async getCreditRemaining(connection, saleId, creditPaymentId, excludePaymentId = null) {
        const [creditRows] = await connection.execute(
            `SELECT id, amount
             FROM sale_payments
             WHERE id = ? AND sale_id = ? AND payment_mode = 'credit'
             FOR UPDATE`,
            [creditPaymentId, saleId]
        );

        if (!creditRows.length) {
            const err = new Error('CREDIT_PAYMENT_NOT_FOUND');
            throw err;
        }

        const params = [creditPaymentId];
        let excludeClause = '';
        if (excludePaymentId != null) {
            excludeClause = ' AND id <> ?';
            params.push(excludePaymentId);
        }

        const [childRows] = await connection.execute(
            `SELECT COALESCE(SUM(amount), 0) AS total
             FROM sale_payments
             WHERE parent_credit_payment_id = ?
               AND payment_mode IN ('cash', 'upi', 'cheque')${excludeClause}`,
            params
        );

        const creditAmount = parseFloat(creditRows[0].amount) || 0;
        const childPaid = parseFloat(childRows[0].total) || 0;
        return Math.max(0, Math.round((creditAmount - childPaid) * 100) / 100);
    }

    static async buildPaymentResponse(saleId) {
        const payments = await PaymentModel.getBySaleId(saleId);
        const sale = await PaymentModel.getSaleSummary(saleId);

        return {
            payments,
            cheques: await getSaleCheques(db, saleId),
            summary: {
                price: sale.price,
                effectivePrice: sale.effectivePrice,
                cancelledAmount: sale.cancelledAmount,
                bounceCharges: sale.bounceCharges,
                paidAmount: sale.paid_amount,
                balanceAmount: sale.balance_amount,
                saleId: sale.id,
                bpSaleId: sale.bp_sale_id,
            },
        };
    }

    static async recalculateSaleTotals(connection, saleId) {
        const effectivePrice = await PaymentModel.getEffectiveSalePrice(connection, saleId);
        if (effectivePrice === null) {
            return;
        }

        const [payments] = await connection.execute(
            'SELECT payment_mode, amount FROM sale_payments WHERE sale_id = ? ORDER BY id ASC',
            [saleId]
        );

        let paidAmount = 0;
        let lastMode = 'cash';

        for (const payment of payments) {
            const amount = parseFloat(payment.amount);
            if (['cash', 'upi', 'cheque'].includes(payment.payment_mode)) {
                paidAmount += amount;
            }
            lastMode = payment.payment_mode;
        }

        const balanceAmount = Math.max(0, Math.round((effectivePrice - paidAmount) * 100) / 100);
        const paymentMode =
            balanceAmount === 0
                ? lastMode
                : payments.some((p) => p.payment_mode === 'credit')
                  ? 'credit'
                  : lastMode;

        await connection.execute(
            `UPDATE staff_sales
             SET paid_amount = ?, balance_amount = CASE WHEN packaging_status = 'cancelled' THEN 0 ELSE ? END, payment_mode = ?
             WHERE id = ?`,
            [paidAmount, balanceAmount, paymentMode, saleId]
        );
    }

    static async getSaleSummary(saleId) {
        const [rows] = await db.execute(
            `SELECT id, CONCAT('BP', id) AS bp_sale_id,
                    price, bounce_charges, paid_amount, balance_amount, invoice_number, packaging_status
             FROM staff_sales WHERE id = ?`,
            [saleId]
        );
        if (!rows[0]) {
            return null;
        }

        const sale = rows[0];
        const price = parseFloat(sale.price) || 0;
        const bounceCharges = sale.packaging_status === 'cancelled' ? 0 : parseFloat(sale.bounce_charges) || 0;
        const totalCancelled = sale.packaging_status === 'cancelled'
            ? price
            : await OrderCancellationModel.getTotalCancelledAmount(db, saleId);
        const effectivePrice = Math.max(0, Math.round((price + bounceCharges - totalCancelled) * 100) / 100);

        let payments = [];
        try {
            const [paymentRows] = await db.execute(
                'SELECT payment_mode, amount FROM sale_payments WHERE sale_id = ? ORDER BY id ASC',
                [saleId]
            );
            payments = paymentRows;
        } catch (error) {
            if (error.code !== 'ER_NO_SUCH_TABLE') {
                throw error;
            }
        }

        if (payments.length > 0) {
            let paidAmount = 0;
            let lastMode = 'cash';

            for (const payment of payments) {
                const amount = parseFloat(payment.amount) || 0;
                if (['cash', 'upi', 'cheque'].includes(payment.payment_mode)) {
                    paidAmount += amount;
                }
                lastMode = payment.payment_mode;
            }

            return {
                id: sale.id,
                price,
                effectivePrice,
                cancelledAmount: totalCancelled,
                bounceCharges,
                paid_amount: paidAmount,
                balance_amount: Math.max(0, Math.round((effectivePrice - paidAmount) * 100) / 100),
                payment_mode: lastMode,
                invoice_number: sale.invoice_number,
                bp_sale_id: sale.bp_sale_id,
            };
        }

        const paidAmount = parseFloat(sale.paid_amount) || 0;
        const balanceAmount = Math.max(0, Math.round((effectivePrice - paidAmount) * 100) / 100);

        return {
            id: sale.id,
            price,
            effectivePrice,
            cancelledAmount: totalCancelled,
            bounceCharges,
            paid_amount: paidAmount,
            balance_amount: balanceAmount,
            invoice_number: sale.invoice_number,
            bp_sale_id: sale.bp_sale_id,
        };
    }

    static async addPayment(saleId, data) {
        const { paymentDate, paymentMode, amount, collectorStaffId, collectorName, referenceNo, referenceDate, creditDays, parentCreditPaymentId, cashDetails, updatedBy } = data;
        PaymentModel.validateCreditDays(paymentMode, creditDays);
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            // Serialize first payments so concurrent requests cannot create duplicate credit.
            const [saleRows] = await connection.execute(
                'SELECT packaging_status FROM staff_sales WHERE id = ? FOR UPDATE',
                [saleId]
            );
            if (!saleRows.length) throw new Error('SALE_NOT_FOUND');
            const [existingPayments] = await connection.execute(
                'SELECT id FROM sale_payments WHERE sale_id = ? LIMIT 1',
                [saleId]
            );

            const price = await PaymentModel.getEffectiveSalePrice(connection, saleId);
            if (price === null) {
                const err = new Error('SALE_NOT_FOUND');
                throw err;
            }

            const totalPaid = await PaymentModel.getTotalPaid(connection, saleId);
            // An uncleared cheque is still owed, but its amount can't be collected a second time.
            const pendingCheques = await getPendingChequeAmount(connection, saleId);
            const owed = Math.round((price - totalPaid) * 100) / 100;
            const remaining = Math.max(0, Math.round((owed - pendingCheques) * 100) / 100);
            if (pendingCheques > 0 && amount > remaining + 0.001) {
                throw Object.assign(new Error(
                    `A cheque of ₹${pendingCheques.toFixed(2)} on this bill is waiting in Cheque Settlement, so only ₹${remaining.toFixed(2)} more can be recorded. Settle it or mark it bounced first.`
                ), { statusCode: 400 });
            }

            if (paymentMode === 'credit') {
                const [credits] = await connection.execute(
                    "SELECT id FROM sale_payments WHERE sale_id = ? AND payment_mode = 'credit' LIMIT 1",
                    [saleId]
                );
                if (credits.length) throw Object.assign(new Error('This invoice already has a credit entry.'), { statusCode: 400 });
                if (Math.abs(Number(amount) - remaining) > 0.001) {
                    throw Object.assign(new Error('Credit must cover the full remaining invoice balance.'), { statusCode: 400 });
                }
            }

            if (amount > remaining + 0.001) {
                const err = new Error('EXCEEDS_BALANCE');
                err.remaining = remaining;
                throw err;
            }

            let parentCreditId = null;
            if (parentCreditPaymentId) {
                if (paymentMode === 'credit') {
                    const err = new Error('CREDIT_CHILD_CANNOT_BE_CREDIT');
                    throw err;
                }

                parentCreditId = parseInt(parentCreditPaymentId, 10);
                const creditRemaining = await PaymentModel.getCreditRemaining(
                    connection,
                    saleId,
                    parentCreditId
                );
                if (amount > creditRemaining + 0.001) {
                    const err = new Error('EXCEEDS_CREDIT_BALANCE');
                    err.remaining = creditRemaining;
                    throw err;
                }
            }

            // A cheque is not money until the bank clears it: it waits in Cheque Settlement and the
            // bill stays on credit (all of it when this is the first payment of a delivered bill).
            if (paymentMode === 'cheque') {
                await addPendingCheque(connection, {
                    saleId,
                    amount,
                    chequeNo: referenceNo,
                    chequeDate: referenceDate,
                    collectedDate: paymentDate,
                    collectorStaffId,
                    collectorName,
                    creditTarget: saleRows[0].packaging_status === 'delivered' && existingPayments.length === 0 ? owed : 0,
                }, updatedBy || {});
                await PaymentModel.recalculateSaleTotals(connection, saleId);
                await connection.commit();
                return { ...await PaymentModel.buildPaymentResponse(saleId), autoCreditAmount: 0, chequePending: true };
            }

            await connection.execute(
                `INSERT INTO sale_payments
                 (sale_id, payment_date, payment_mode, amount, collector_staff_id, collector_name, parent_credit_payment_id, reference_no, reference_date, credit_days, cash_details, updated_by_id, updated_by_role, updated_by_name, updated_by_employee_code)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    saleId,
                    paymentDate,
                    paymentMode,
                    amount,
                    collectorStaffId || null,
                    collectorName || null,
                    parentCreditId,
                    referenceNo || null,
                    referenceDate || null,
                    creditDays ?? null,
                    paymentMode === 'cash' ? JSON.stringify(cashDetails || {}) : null,
                    updatedBy?.id || null,
                    updatedBy?.role || null,
                    updatedBy?.name || null,
                    updatedBy?.employeeCode || null,
                ]
            );

            const creditBalance = Math.round((remaining - amount) * 100) / 100;
            const autoCreditAmount = saleRows[0].packaging_status === 'delivered'
                && existingPayments.length === 0
                && !parentCreditId
                && ['cash', 'upi', 'cheque'].includes(paymentMode)
                && creditBalance > 0 ? creditBalance : 0;

            if (autoCreditAmount > 0) {
                await connection.execute(
                    `INSERT INTO sale_payments
                     (sale_id, payment_date, payment_mode, amount, credit_days, remarks,
                      updated_by_id, updated_by_role, updated_by_name, updated_by_employee_code)
                     VALUES (?, ?, 'credit', ?, 14, ?, ?, ?, ?, ?)`,
                    [saleId, paymentDate, autoCreditAmount,
                        'Remaining balance automatically placed on 14-day credit after first payment.',
                        updatedBy?.id || null, updatedBy?.role || null,
                        updatedBy?.name || null, updatedBy?.employeeCode || null]
                );
            }

            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.commit();

            return { ...await PaymentModel.buildPaymentResponse(saleId), autoCreditAmount };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async updatePayment(saleId, paymentId, data) {
        const { paymentDate, paymentMode, amount, collectorStaffId, collectorName, referenceNo, referenceDate, creditDays, cashDetails, updatedBy } = data;
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            const [existingRows] = await connection.execute(
                'SELECT id FROM sale_payments WHERE id = ? AND sale_id = ?',
                [paymentId, saleId]
            );
            if (!existingRows.length) {
                const err = new Error('PAYMENT_NOT_FOUND');
                throw err;
            }

            const price = await PaymentModel.getEffectiveSalePrice(connection, saleId);
            if (price === null) {
                const err = new Error('SALE_NOT_FOUND');
                throw err;
            }

            if (['cash', 'upi', 'cheque'].includes(paymentMode)) {
                const totalPaidExcluding = await PaymentModel.getTotalPaid(
                    connection,
                    saleId,
                    paymentId
                );
                const remaining = Math.round((price - totalPaidExcluding) * 100) / 100;
                if (amount > remaining + 0.001) {
                    const err = new Error('EXCEEDS_BALANCE');
                    err.remaining = remaining;
                    throw err;
                }
            }

            await connection.execute(
                `UPDATE sale_payments
                 SET payment_date = ?, payment_mode = ?, amount = ?,
                     reference_no = ?, reference_date = ?, credit_days = ?
                 WHERE id = ? AND sale_id = ?`,
                [
                    paymentDate,
                    paymentMode,
                    amount,
                    referenceNo || null,
                    referenceDate || null,
                    creditDays ?? null,
                    paymentId,
                    saleId,
                ]
            );

            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.commit();

            return PaymentModel.buildPaymentResponse(saleId);
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async updatePayment(paymentId, saleId, data) {
        const { paymentDate, paymentMode, amount, collectorStaffId, collectorName, referenceNo, referenceDate, creditDays, cashDetails, updatedBy } = data;
        PaymentModel.validateCreditDays(paymentMode, creditDays);
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            const price = await PaymentModel.getEffectiveSalePrice(connection, saleId);
            if (price === null) {
                const err = new Error('SALE_NOT_FOUND');
                throw err;
            }

            const [currentRows] = await connection.execute(
                'SELECT payment_mode, cheque_settlement_id FROM sale_payments WHERE id = ? AND sale_id = ?',
                [paymentId, saleId]
            );
            if (currentRows[0]?.cheque_settlement_id) {
                throw Object.assign(new Error('This cheque was settled in Cheque Settlement, so it cannot be edited here. Delete it to send it back to pending.'), { statusCode: 400 });
            }
            if (paymentMode === 'cheque' && currentRows[0] && currentRows[0].payment_mode !== 'cheque') {
                throw Object.assign(new Error('To change this to a cheque, delete it and add the cheque as a new payment, so it goes to Cheque Settlement.'), { statusCode: 400 });
            }

            // Exclude this payment from the sum to check remaining balance properly
            const [rows] = await connection.execute(
                `SELECT COALESCE(SUM(amount), 0) AS total
                 FROM sale_payments
                 WHERE sale_id = ? AND id != ? AND payment_mode IN ('cash', 'upi', 'cheque')`,
                [saleId, paymentId]
            );
            const totalPaidWithoutThis = parseFloat(rows[0].total);
            const remainingBase = price - totalPaidWithoutThis - await getPendingChequeAmount(connection, saleId);
            const remainingFloat = Math.round(remainingBase * 100) / 100;

            let checkAmount = amount;
            if (['cash', 'upi', 'cheque'].includes(paymentMode)) {
                if (checkAmount > remainingFloat + 0.001) {
                    const err = new Error('EXCEEDS_BALANCE');
                    err.remaining = remainingFloat;
                    throw err;
                }
            }

            const [existingPaymentRows] = await connection.execute(
                'SELECT parent_credit_payment_id FROM sale_payments WHERE id = ? AND sale_id = ?',
                [paymentId, saleId]
            );
            const parentCreditPaymentId = existingPaymentRows[0]?.parent_credit_payment_id;
            if (parentCreditPaymentId && paymentMode === 'credit') {
                const err = new Error('CREDIT_CHILD_CANNOT_BE_CREDIT');
                throw err;
            }
            if (parentCreditPaymentId && ['cash', 'upi', 'cheque'].includes(paymentMode)) {
                const creditRemaining = await PaymentModel.getCreditRemaining(
                    connection,
                    saleId,
                    parentCreditPaymentId,
                    paymentId
                );
                if (checkAmount > creditRemaining + 0.001) {
                    const err = new Error('EXCEEDS_CREDIT_BALANCE');
                    err.remaining = creditRemaining;
                    throw err;
                }
            }

            await connection.execute(
                `UPDATE sale_payments
                 SET payment_date = ?, payment_mode = ?, amount = ?, collector_staff_id = ?, collector_name = ?, reference_no = ?, reference_date = ?, credit_days = ?, cash_details = ?, updated_by_id = ?, updated_by_role = ?, updated_by_name = ?, updated_by_employee_code = ?
                 WHERE id = ? AND sale_id = ?`,
                [
                    paymentDate,
                    paymentMode,
                    amount,
                    collectorStaffId || null,
                    collectorName || null,
                    referenceNo || null,
                    referenceDate || null,
                    creditDays ?? null,
                    paymentMode === 'cash' ? JSON.stringify(cashDetails || {}) : null,
                    updatedBy?.id || null,
                    updatedBy?.role || null,
                    updatedBy?.name || null,
                    updatedBy?.employeeCode || null,
                    paymentId,
                    saleId
                ]
            );

            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.commit();

            return PaymentModel.buildPaymentResponse(saleId);
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    static async deletePayment(saleId, paymentId) {
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            const price = await PaymentModel.getSalePrice(connection, saleId);
            if (price === null) {
                const err = new Error('SALE_NOT_FOUND');
                throw err;
            }

            const [existingRows] = await connection.execute(
                `SELECT id, payment_mode
                 FROM sale_payments
                 WHERE id = ? AND sale_id = ?
                 FOR UPDATE`,
                [paymentId, saleId]
            );
            if (!existingRows.length) {
                const err = new Error('PAYMENT_NOT_FOUND');
                throw err;
            }

            const payment = existingRows[0];

            // Deleting a settled cheque (or the credit it paid) undoes its settlement: back to pending.
            const [chequeRows] = await connection.execute(
                `SELECT DISTINCT cheque_settlement_id AS id FROM sale_payments
                 WHERE sale_id = ? AND (id = ? OR parent_credit_payment_id = ?) AND cheque_settlement_id IS NOT NULL`,
                [saleId, paymentId, paymentId]
            );
            for (const cheque of chequeRows) {
                await connection.execute('DELETE FROM sale_payments WHERE cheque_settlement_id = ? AND sale_id = ?', [cheque.id, saleId]);
                await connection.execute(
                    "UPDATE cheque_settlements SET status = 'pending', settled_date = NULL, settled_by_name = NULL WHERE id = ?",
                    [cheque.id]
                );
            }

            if (payment.payment_mode === 'credit') {
                await connection.execute(
                    'DELETE FROM sale_payments WHERE parent_credit_payment_id = ? AND sale_id = ?',
                    [paymentId, saleId]
                );
            }

            await connection.execute(
                'DELETE FROM sale_payments WHERE id = ? AND sale_id = ?',
                [paymentId, saleId]
            );
            const pendingCheques = await getPendingChequeAmount(connection, saleId);
            if (pendingCheques > 0) {
                await ensureOpenCredit(connection, saleId, pendingCheques, {
                    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
                    remarks: 'On credit until the cheque is settled.',
                });
            }

            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.commit();

            return PaymentModel.buildPaymentResponse(saleId);
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }
}

export default PaymentModel;
