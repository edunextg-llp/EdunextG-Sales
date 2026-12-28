import db from '../config/db.js';
import StaffPortalModel from './staffPortalModel.js';
import { clearCurrentEmployeeCache } from '../utils/currentEmployee.js';

// Employee handover: when an employee leaves, everything they look after goes to the new
// employee from the handover date:
//   - their outlets (staff_counters rows, with contact, location and timings), so the outlets'
//     open credit is now collected by the new employee (credit follows the outlet's employee)
//   - their beat areas (staff_locations) and companies (staff_companies)
// Bills are NOT moved: every bill keeps the employee who sold it, so sales reports before the
// handover show the old employee. staff_outlet_transfers records each outlet's move, so
// collection reports dated before the handover also show the old employee.

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

async function getStaff(executor, staffId, lock = false) {
    const [rows] = await executor.execute(
        `SELECT id, name, is_active, staff_category, company_id FROM staff WHERE id = ?${lock ? ' FOR UPDATE' : ''}`,
        [staffId]
    );
    return rows[0] || null;
}

async function getCompanyIds(executor, staffId) {
    const [rows] = await executor.execute(
        `SELECT company_id FROM staff_companies WHERE staff_id = ?
         UNION SELECT company_id FROM staff WHERE id = ? AND company_id IS NOT NULL`,
        [staffId, staffId]
    );
    return rows.map((row) => Number(row.company_id)).filter(Boolean);
}

class StaffHandoverModel {
    /** What a handover of this employee would move (and what still needs attention). */
    static async preview(fromStaffId) {
        const staff = await getStaff(db, fromStaffId);
        if (!staff) return null;
        const [[outlets]] = await db.execute(
            `SELECT COUNT(*) AS count,
                    SUM(google_location IS NOT NULL AND TRIM(google_location) <> '') AS with_location
             FROM staff_counters WHERE staff_id = ?`,
            [fromStaffId]
        );
        const [[locations]] = await db.execute(
            'SELECT COUNT(*) AS count FROM staff_locations WHERE staff_id = ?',
            [fromStaffId]
        );
        const [companies] = await db.execute(
            `SELECT c.id, c.name FROM companies c
             WHERE c.id IN (SELECT company_id FROM staff_companies WHERE staff_id = ?)
                OR c.id = (SELECT company_id FROM staff WHERE id = ?)
             ORDER BY c.name`,
            [fromStaffId, fromStaffId]
        );
        // Bills the employee has taken out to collect (paper in hand) and money they collected
        // that is not settled yet: these stay with them and should be cleared before they leave.
        const [[taken]] = await db.execute(
            `SELECT COUNT(DISTINCT sp.sale_id) AS count FROM taken_bills tb
             INNER JOIN sale_payments sp ON sp.id = tb.payment_id
             WHERE tb.staff_id = ? AND tb.collector_type = 'company_staff' AND tb.returned_at IS NULL`,
            [fromStaffId]
        );
        const [[unsettled]] = await db.execute(
            `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount FROM delivery_boy_collections
             WHERE staff_id = ? AND collector_type = 'company_staff' AND settled_at IS NULL`,
            [fromStaffId]
        );
        const credit = await StaffPortalModel.getCreditByOutlet(fromStaffId);
        const [history] = await db.execute(
            `SELECT id, from_staff_name, to_staff_name, DATE_FORMAT(handover_date, '%Y-%m-%d') AS handover_date,
                    outlet_count, open_credit_amount, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
             FROM staff_handovers WHERE from_staff_id = ? OR to_staff_id = ? ORDER BY id DESC LIMIT 10`,
            [fromStaffId, fromStaffId]
        );
        return {
            staff: { id: staff.id, name: staff.name, is_active: Boolean(staff.is_active), staff_category: staff.staff_category },
            outlet_count: Number(outlets.count) || 0,
            outlets_with_location: Number(outlets.with_location) || 0,
            location_count: Number(locations.count) || 0,
            companies,
            open_credit_bills: Number(credit.bill_count) || 0,
            open_credit_amount: money(credit.total_credit),
            overdue_credit_amount: money(credit.overdue_credit),
            taken_bills: Number(taken.count) || 0,
            unsettled_collections: Number(unsettled.count) || 0,
            unsettled_amount: money(unsettled.amount),
            history,
        };
    }

    /**
     * Moves fromStaffId's outlets, beats and companies to toStaffId from handoverDate.
     * Errors: SAME_STAFF, FROM_NOT_FOUND, TO_NOT_FOUND, TO_INACTIVE, NOTHING_TO_MOVE.
     */
    static async handover({ fromStaffId, toStaffId, handoverDate, deactivateFrom, moveTakenBills, remarks, actor }) {
        if (Number(fromStaffId) === Number(toStaffId)) throw new Error('SAME_STAFF');
        const preview = await StaffHandoverModel.preview(fromStaffId);
        if (!preview) throw new Error('FROM_NOT_FOUND');

        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            // Lock both employees in id order (no deadlock with a handover the other way).
            const [first, second] = [fromStaffId, toStaffId].sort((a, b) => a - b);
            await getStaff(connection, first, true);
            await getStaff(connection, second, true);
            const from = await getStaff(connection, fromStaffId);
            const to = await getStaff(connection, toStaffId);
            if (!from) throw new Error('FROM_NOT_FOUND');
            if (!to) throw new Error('TO_NOT_FOUND');
            if (!to.is_active) throw new Error('TO_INACTIVE');

            const [outletRows] = await connection.execute(
                'SELECT id FROM staff_counters WHERE staff_id = ? FOR UPDATE',
                [fromStaffId]
            );
            const [locationRows] = await connection.execute(
                'SELECT day, location_name FROM staff_locations WHERE staff_id = ?',
                [fromStaffId]
            );
            const fromCompanies = await getCompanyIds(connection, fromStaffId);
            if (!outletRows.length && !locationRows.length) throw new Error('NOTHING_TO_MOVE');

            const [created] = await connection.execute(
                `INSERT INTO staff_handovers
                 (from_staff_id, from_staff_name, to_staff_id, to_staff_name, handover_date, outlet_count,
                  location_count, open_credit_bills, open_credit_amount, deactivated_from_staff, remarks,
                  created_by_type, created_by_id, created_by_name)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    fromStaffId, from.name, toStaffId, to.name, handoverDate, outletRows.length,
                    locationRows.length, preview.open_credit_bills, preview.open_credit_amount,
                    deactivateFrom ? 1 : 0, remarks || null,
                    actor?.role || null, actor?.id || null, actor?.name || null,
                ]
            );
            const handoverId = created.insertId;

            if (outletRows.length) {
                await connection.query(
                    `INSERT INTO staff_outlet_transfers (handover_id, outlet_id, from_staff_id, to_staff_id, transfer_date)
                     VALUES ?`,
                    [outletRows.map((row) => [handoverId, row.id, fromStaffId, toStaffId, handoverDate])]
                );
                await connection.execute(
                    'UPDATE staff_counters SET staff_id = ? WHERE staff_id = ?',
                    [toStaffId, fromStaffId]
                );
            }

            // Beat areas: the new employee gets each (day, area) once.
            await connection.execute(
                `INSERT INTO staff_locations (staff_id, day, location_name)
                 SELECT ?, src.day, src.location_name FROM staff_locations src
                 WHERE src.staff_id = ?
                   AND NOT EXISTS (
                       SELECT 1 FROM staff_locations own
                       WHERE own.staff_id = ? AND own.day = src.day
                         AND LOWER(TRIM(own.location_name)) = LOWER(TRIM(src.location_name))
                   )`,
                [toStaffId, fromStaffId, toStaffId]
            );
            await connection.execute('DELETE FROM staff_locations WHERE staff_id = ?', [fromStaffId]);

            // Companies: the new employee works the old one's companies too (kept on the old one
            // as well, so their past bills still show under those companies).
            for (const companyId of fromCompanies) {
                await connection.execute(
                    `INSERT INTO staff_companies (staff_id, company_id)
                     SELECT ?, ? FROM DUAL
                     WHERE NOT EXISTS (SELECT 1 FROM staff_companies WHERE staff_id = ? AND company_id = ?)`,
                    [toStaffId, companyId, toStaffId, companyId]
                );
            }
            if (!to.company_id && fromCompanies.length) {
                await connection.execute('UPDATE staff SET company_id = ? WHERE id = ?', [fromCompanies[0], toStaffId]);
            }

            // Bills the old employee took out to collect (paper in hand) go to the new employee too.
            let takenBillsMoved = 0;
            if (moveTakenBills) {
                const [moved] = await connection.execute(
                    `UPDATE taken_bills SET staff_id = ?
                     WHERE staff_id = ? AND collector_type = 'company_staff' AND returned_at IS NULL`,
                    [toStaffId, fromStaffId]
                );
                takenBillsMoved = moved.affectedRows;
                // Their open take / return requests are for bills that are not theirs any more.
                await connection.execute(
                    `UPDATE taken_bill_requests SET status = 'rejected', review_note = 'Employee handed over', reviewed_by = 'Handover', reviewed_at = NOW()
                     WHERE staff_id = ? AND status = 'pending'`,
                    [fromStaffId]
                );
            }

            if (deactivateFrom) {
                await connection.execute('UPDATE staff SET is_active = 0 WHERE id = ?', [fromStaffId]);
            }

            await connection.commit();
            clearCurrentEmployeeCache();
            return {
                id: handoverId,
                from_staff_name: from.name,
                to_staff_name: to.name,
                handover_date: handoverDate,
                outlet_count: outletRows.length,
                location_count: locationRows.length,
                company_count: fromCompanies.length,
                open_credit_bills: preview.open_credit_bills,
                open_credit_amount: preview.open_credit_amount,
                taken_bills_moved: takenBillsMoved,
                deactivated_from_staff: Boolean(deactivateFrom),
            };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Resigned employees: inactive company staff, with their latest handover (date, remarks,
     * who took over) and their bills' totals. Bills are the ones they sold (all time):
     *   bill_count / bill_amount  - not cancelled (bill amount after item cancellations)
     *   collected_amount          - cash / UPI / cheque received on those bills, split into
     *                               collected_before (before the handover date) and collected_after
     *   credit_amount             - credit still open on those bills now (delivered bills)
     *   credit_at_handover        - open credit when they were handed over
     */
    static async listResigned() {
        const [staffRows] = await db.execute(
            `SELECT s.id, s.name, s.contact_no,
                    COALESCE(
                        (SELECT GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ')
                         FROM staff_companies map JOIN companies c ON c.id = map.company_id
                         WHERE map.staff_id = s.id),
                        primary_company.name
                    ) AS company_name,
                    h.id AS handover_id, DATE_FORMAT(h.handover_date, '%Y-%m-%d') AS resign_date,
                    h.remarks, h.to_staff_id, h.to_staff_name, h.outlet_count,
                    h.open_credit_amount AS credit_at_handover, h.created_by_name
             FROM staff s
             LEFT JOIN companies primary_company ON primary_company.id = s.company_id
             LEFT JOIN staff_handovers h ON h.id = (
                 SELECT MAX(last.id) FROM staff_handovers last WHERE last.from_staff_id = s.id
             )
             WHERE s.is_active = 0
               AND COALESCE(s.staff_category, 'company_staff') NOT IN ('bawarchee_staff', 'operator')
             ORDER BY h.handover_date IS NULL, h.handover_date DESC, s.name ASC`
        );
        if (!staffRows.length) return [];
        const ids = staffRows.map((row) => row.id);
        const marks = ids.map(() => '?').join(', ');

        const [billRows] = await db.execute(
            `SELECT ss.staff_id, COUNT(*) AS bill_count,
                    COALESCE(SUM(GREATEST(ss.price - COALESCE(cancelled.cancelled_amount, 0), 0)), 0) AS bill_amount
             FROM staff_sales ss
             LEFT JOIN (SELECT sale_id, SUM(amount) AS cancelled_amount FROM order_cancellations GROUP BY sale_id) cancelled
                    ON cancelled.sale_id = ss.id
             WHERE ss.staff_id IN (${marks}) AND ss.packaging_status <> 'cancelled'
             GROUP BY ss.staff_id`,
            ids
        );
        const [collectedRows] = await db.execute(
            `SELECT ss.staff_id,
                    COALESCE(SUM(sp.amount), 0) AS collected_amount,
                    COALESCE(SUM(CASE WHEN h.handover_date IS NULL OR sp.payment_date < h.handover_date THEN sp.amount ELSE 0 END), 0) AS collected_before,
                    COALESCE(SUM(CASE WHEN h.handover_date IS NOT NULL AND sp.payment_date >= h.handover_date THEN sp.amount ELSE 0 END), 0) AS collected_after
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff_handovers h ON h.id = (
                 SELECT MAX(last.id) FROM staff_handovers last WHERE last.from_staff_id = ss.staff_id
             )
             WHERE ss.staff_id IN (${marks}) AND sp.payment_mode IN ('cash', 'upi', 'cheque')
               AND ss.packaging_status <> 'cancelled'
             GROUP BY ss.staff_id`,
            ids
        );
        // Open credit per bill: the same rule as the dashboard's Credit (delivered bills).
        const [creditRows] = await db.execute(
            `SELECT staff_id, COUNT(*) AS credit_bills, COALESCE(SUM(amount), 0) AS credit_amount FROM (
                 SELECT ss.staff_id,
                        LEAST(
                            GREATEST(ss.price + ss.bounce_charges - COALESCE(cancelled.cancelled_amount, 0) - COALESCE(pay.collection_amount, 0), 0),
                            COALESCE(credit.credit_balance, 0)
                        ) AS amount
                 FROM staff_sales ss
                 LEFT JOIN (
                     SELECT sale_id, SUM(CASE WHEN payment_mode IN ('cash', 'upi', 'cheque') THEN amount ELSE 0 END) AS collection_amount
                     FROM sale_payments GROUP BY sale_id
                 ) pay ON pay.sale_id = ss.id
                 LEFT JOIN (
                     SELECT cp.sale_id, SUM(GREATEST(cp.amount - COALESCE(repayments.paid_amount, 0), 0)) AS credit_balance
                     FROM sale_payments cp
                     LEFT JOIN (
                         SELECT parent_credit_payment_id, SUM(amount) AS paid_amount FROM sale_payments
                         WHERE parent_credit_payment_id IS NOT NULL AND payment_mode IN ('cash', 'upi', 'cheque')
                         GROUP BY parent_credit_payment_id
                     ) repayments ON repayments.parent_credit_payment_id = cp.id
                     WHERE cp.payment_mode = 'credit'
                     GROUP BY cp.sale_id
                 ) credit ON credit.sale_id = ss.id
                 LEFT JOIN (SELECT sale_id, SUM(amount) AS cancelled_amount FROM order_cancellations GROUP BY sale_id) cancelled
                        ON cancelled.sale_id = ss.id
                 WHERE ss.staff_id IN (${marks}) AND ss.packaging_status = 'delivered'
             ) bills
             WHERE amount > 0
             GROUP BY staff_id`,
            ids
        );

        const byStaff = (rows) => new Map(rows.map((row) => [Number(row.staff_id), row]));
        const bills = byStaff(billRows);
        const collected = byStaff(collectedRows);
        const credit = byStaff(creditRows);
        return staffRows.map((row) => {
            const b = bills.get(row.id) || {};
            const c = collected.get(row.id) || {};
            const cr = credit.get(row.id) || {};
            return {
                ...row,
                credit_at_handover: row.handover_id ? money(row.credit_at_handover) : null,
                bill_count: Number(b.bill_count) || 0,
                bill_amount: money(b.bill_amount),
                collected_amount: money(c.collected_amount),
                collected_before: money(c.collected_before),
                collected_after: money(c.collected_after),
                credit_bills: Number(cr.credit_bills) || 0,
                credit_amount: money(cr.credit_amount),
            };
        });
    }

    static async list(limit = 100) {
        const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 100, 1), 500);
        const [rows] = await db.execute(
            `SELECT id, from_staff_id, from_staff_name, to_staff_id, to_staff_name,
                    DATE_FORMAT(handover_date, '%Y-%m-%d') AS handover_date, outlet_count, location_count,
                    open_credit_bills, open_credit_amount, deactivated_from_staff, remarks, created_by_name,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
             FROM staff_handovers ORDER BY id DESC LIMIT ${safeLimit}`
        );
        return rows.map((row) => ({ ...row, open_credit_amount: money(row.open_credit_amount) }));
    }
}

export default StaffHandoverModel;
