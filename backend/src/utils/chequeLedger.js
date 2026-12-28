/**
 * Cheques that have been collected but not cleared by the bank yet (Payment > Cheque Settlement).
 *
 * An uncleared cheque lives only in cheque_settlements, never in sale_payments, so every
 * paid / credit calculation keeps its amount on the outlet's credit. It becomes a real cheque
 * payment when it is settled. These helpers run inside the caller's transaction.
 */
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** Total of the uncleared cheques on a bill (optionally leaving one out). */
export async function getPendingChequeAmount(executor, saleId, excludeId = 0) {
    const [rows] = await executor.execute(
        `SELECT COALESCE(SUM(amount), 0) AS amount FROM cheque_settlements
         WHERE sale_id = ? AND status = 'pending' AND id <> ?`,
        [saleId, excludeId]
    );
    return round2(rows[0]?.amount);
}

/** Credit entries of a bill that still have money due, oldest first. */
export async function getOpenCredits(executor, saleId) {
    const [rows] = await executor.execute(
        `SELECT sp.id, GREATEST(0, sp.amount - COALESCE(child.paid, 0)) AS balance
         FROM sale_payments sp
         LEFT JOIN (SELECT parent_credit_payment_id, SUM(amount) AS paid FROM sale_payments
                    WHERE parent_credit_payment_id IS NOT NULL AND payment_mode IN ('cash','upi','cheque')
                    GROUP BY parent_credit_payment_id) child ON child.parent_credit_payment_id = sp.id
         WHERE sp.sale_id = ? AND sp.payment_mode = 'credit'
         HAVING balance > 0 ORDER BY sp.payment_date ASC, sp.id ASC`,
        [saleId]
    );
    return rows.map((row) => ({ id: row.id, balance: round2(row.balance) }));
}

export const totalOpenCredit = (credits) => round2(credits.reduce((sum, credit) => sum + credit.balance, 0));

/**
 * Splits a payment over the open credit entries. `reserved` is the part of the credit that
 * belongs to uncleared cheques, so other money never uses it up.
 * Returns [{ amount, creditId }]; creditId is null for what is not against any credit.
 */
export function allocateToCredits(credits, amount, reserved = 0) {
    let left = round2(amount);
    let usable = Math.max(0, round2(totalOpenCredit(credits) - reserved));
    const parts = [];
    for (const credit of credits) {
        const part = round2(Math.min(left, usable, credit.balance));
        if (part <= 0) continue;
        parts.push({ amount: part, creditId: credit.id });
        left = round2(left - part);
        usable = round2(usable - part);
    }
    if (left > 0) parts.push({ amount: left, creditId: null });
    return parts;
}

/** Makes sure at least `target` of the bill is on credit: grows the open entry or adds a 14-day one. */
export async function ensureOpenCredit(connection, saleId, target, { date, remarks, updatedBy = {} }) {
    const credits = await getOpenCredits(connection, saleId);
    const missing = round2(target - totalOpenCredit(credits));
    if (missing <= 0) return 0;
    if (credits.length) {
        await connection.execute(
            'UPDATE sale_payments SET amount = amount + ? WHERE id = ?',
            [missing, credits[credits.length - 1].id]
        );
    } else {
        await connection.execute(
            `INSERT INTO sale_payments
             (sale_id, payment_date, payment_mode, amount, credit_days, remarks,
              updated_by_id, updated_by_role, updated_by_name, updated_by_employee_code)
             VALUES (?, ?, 'credit', ?, 14, ?, ?, ?, ?, ?)`,
            [saleId, date, missing, remarks,
                updatedBy.id ?? null, updatedBy.role ?? null, updatedBy.name ?? null, updatedBy.employeeCode ?? null]
        );
    }
    return missing;
}

/** Records a collected cheque as waiting for the bank and keeps its amount on credit. */
export async function addPendingCheque(connection, cheque, updatedBy = {}) {
    const [result] = await connection.execute(
        `INSERT INTO cheque_settlements
         (sale_id, collection_id, amount, cheque_no, cheque_date, collected_date,
          collector_staff_id, collector_name, created_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [cheque.saleId, cheque.collectionId ?? null, cheque.amount, cheque.chequeNo || null, cheque.chequeDate || null,
            cheque.collectedDate, cheque.collectorStaffId ?? null, cheque.collectorName || null, updatedBy.name ?? null]
    );
    const pending = await getPendingChequeAmount(connection, cheque.saleId);
    await ensureOpenCredit(connection, cheque.saleId, Math.max(pending, Number(cheque.creditTarget) || 0), {
        date: cheque.collectedDate,
        remarks: 'On credit until the cheque is settled.',
        updatedBy,
    });
    return result.insertId;
}

/** Uncleared and bounced cheques of a bill, for its payment history (settled ones are payments). */
export async function getSaleCheques(executor, saleId) {
    const [rows] = await executor.execute(
        `SELECT id, sale_id, amount, cheque_no, status, COALESCE(cheque_settlements.collector_name, (SELECT st.name FROM staff st WHERE st.id = cheque_settlements.collector_staff_id)) AS collector_name,
                DATE_FORMAT(cheque_date, '%Y-%m-%d') AS cheque_date,
                DATE_FORMAT(collected_date, '%Y-%m-%d') AS collected_date,
                DATE_FORMAT(settled_date, '%Y-%m-%d') AS settled_date,
                DATE_FORMAT(bounced_date, '%Y-%m-%d') AS bounced_date,
                bounce_reason, bounce_charge, bounced_by_name
         FROM cheque_settlements WHERE sale_id = ? AND status IN ('pending', 'bounced')
         ORDER BY collected_date ASC, id ASC`,
        [saleId]
    );
    return rows.map((row) => ({ ...row, amount: Number(row.amount) || 0, bounce_charge: Number(row.bounce_charge) || 0 }));
}
