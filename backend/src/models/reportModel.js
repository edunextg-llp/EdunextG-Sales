import db from '../config/db.js';
import { actorNameSql } from '../utils/requestContext.js';
import { withCurrentEmployee } from '../utils/currentEmployee.js';

const moneyFields = [
    'total_sales',
    'total_delivered_sales',
    'total_cancelled_sales',
    'total_pending_sales',
    'total_delivered_collection',
    'total_delivered_credit',
    'total_delivered_cash',
    'total_delivered_upi',
    'total_delivered_cheque',
    'total_paid',
    'total_collection',
    'total_outstanding',
    'amount',
    'total_amount',
    'cash_amount',
    'upi_amount',
    'cheque_amount',
    'credit_amount',
    'price',
    'paid_amount',
    'balance_amount',
    'cancelled_amount',
    'effective_price',
    'collection_amount',
    'outstanding_amount',
];

function toNumberRows(rows) {
    return rows.map((row) => {
        const next = { ...row };
        for (const field of moneyFields) {
            if (next[field] != null) {
                next[field] = parseFloat(next[field]) || 0;
            }
        }
        return next;
    });
}

// The outlet's employee on the payment date: after an employee handover, collections before
// the handover date stay with the employee who had the outlet then (staff_outlet_transfers).
const OUTLET_STAFF_ON_PAYMENT_DATE = `COALESCE((
    SELECT t.from_staff_id FROM staff_outlet_transfers t
    WHERE t.outlet_id = sc.id AND t.transfer_date > sp.payment_date
    ORDER BY t.transfer_date ASC, t.id ASC LIMIT 1
), sc.staff_id)`;

// Who collected a payment: a collector name that is not the linked staff member is a delivery
// boy. Older delivery boy payments also carry the bill's marketing staff id, so that id alone
// proves nothing. Choosing a company staff collector in Update Payment clears the name.
// Staff app collections keep the name of whoever had that login then, so after a login changes
// hands the name no longer matches the staff record but is still marketing staff.
const STAFF_COLLECTION_JOIN = `LEFT JOIN (
                 SELECT sale_payment_id, 1 AS by_staff
                 FROM delivery_boy_collections
                 WHERE sale_payment_id IS NOT NULL AND staff_id IS NOT NULL
                 GROUP BY sale_payment_id
             ) staff_collection ON staff_collection.sale_payment_id = sp.id`;
const COLLECTOR_TYPE = `CASE
                        WHEN staff_collection.by_staff = 1
                             AND TRIM(sp.collector_name) NOT IN (SELECT TRIM(name) FROM delivery_boys WHERE name IS NOT NULL) THEN 'company_staff'
                        WHEN NULLIF(TRIM(sp.collector_name), '') IS NOT NULL
                             AND (collector.name IS NULL OR TRIM(collector.name) <> TRIM(sp.collector_name)) THEN 'bawarchee_staff'
                        ELSE 'company_staff'
                    END`;

class ReportModel {
    static buildDateWhere(alias, startDate, endDate) {
        const clauses = [];
        const params = [];

        if (startDate) {
            clauses.push(`${alias} >= ?`);
            params.push(startDate);
        }
        if (endDate) {
            clauses.push(`${alias} <= ?`);
            params.push(endDate);
        }

        return {
            sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
            params,
        };
    }

    static buildSalesWhere(alias, startDate, endDate, companyId = null, staffId = null) {
        const clauses = [];
        const params = [];

        if (startDate) {
            clauses.push(`${alias}.sale_date >= ?`);
            params.push(startDate);
        }
        if (endDate) {
            clauses.push(`${alias}.sale_date <= ?`);
            params.push(endDate);
        }
        if (companyId) {
            clauses.push(`EXISTS (
                SELECT 1
                FROM staff s_filter
                LEFT JOIN staff_companies sc_filter ON sc_filter.staff_id = s_filter.id
                WHERE s_filter.id = ${alias}.staff_id
                  AND (s_filter.company_id = ? OR sc_filter.company_id = ?)
            )`);
            params.push(companyId, companyId);
        }
        if (staffId) {
            clauses.push(`${alias}.staff_id = ?`);
            params.push(staffId);
        }

        return {
            sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
            params,
        };
    }

    static buildSalesCompanyFilter(companyId, saleAlias = 'ss') {
        if (!companyId) {
            return { sql: '', params: [] };
        }
        return {
            sql: ` AND EXISTS (
                SELECT 1
                FROM staff s_filter
                LEFT JOIN staff_companies sc_filter ON sc_filter.staff_id = s_filter.id
                WHERE s_filter.id = ${saleAlias}.staff_id
                  AND (s_filter.company_id = ? OR sc_filter.company_id = ?)
            )`,
            params: [companyId, companyId],
        };
    }

    static async getSummary(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const paymentWhere = ReportModel.buildDateWhere('payment_date', startDate, endDate);
        const paymentCompanyFilter = ReportModel.buildSalesCompanyFilter(companyId);

        const [[salesSummary], [collectionSummary]] = await Promise.all([
            db.execute(
                `SELECT COALESCE(SUM(GREATEST(price - COALESCE(cancelled.total_amount, 0), 0)), 0) AS total_sales,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN GREATEST(price - COALESCE(cancelled.total_amount, 0), 0) ELSE 0 END), 0) AS total_delivered_sales,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' AND COALESCE(pay.payment_count, 0) = 0 THEN GREATEST(price - COALESCE(cancelled.total_amount, 0), 0) ELSE 0 END), 0) AS total_delivered_no_payment,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' AND COALESCE(pay.payment_count, 0) = 0 THEN 1 ELSE 0 END), 0) AS delivered_no_payment_count,
                        COALESCE(SUM(CASE WHEN packaging_status = 'cancelled' THEN price ELSE 0 END), 0) AS total_cancelled_sales,
                        COALESCE(SUM(CASE WHEN packaging_status NOT IN ('delivered', 'cancelled') OR packaging_status IS NULL THEN GREATEST(price - COALESCE(cancelled.total_amount, 0), 0) ELSE 0 END), 0) AS total_pending_sales,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN COALESCE(pay.cash_amount, 0) ELSE 0 END), 0) AS total_delivered_cash,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN COALESCE(pay.upi_amount, 0) ELSE 0 END), 0) AS total_delivered_upi,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN COALESCE(pay.cheque_amount, 0) ELSE 0 END), 0) AS total_delivered_cheque,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN COALESCE(pay.collection_amount, 0) ELSE 0 END), 0) AS total_delivered_collection,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN LEAST(GREATEST(price + bounce_charges - COALESCE(cancelled.total_amount, 0) - COALESCE(pay.collection_amount, 0), 0), COALESCE(credit.credit_balance, 0)) ELSE 0 END), 0) AS total_delivered_credit,
                        COALESCE(SUM(CASE WHEN packaging_status = 'delivered' THEN GREATEST(price + bounce_charges - COALESCE(cancelled.total_amount, 0) - COALESCE(pay.collection_amount, 0) - LEAST(GREATEST(price + bounce_charges - COALESCE(cancelled.total_amount, 0) - COALESCE(pay.collection_amount, 0), 0), COALESCE(credit.credit_balance, 0)), 0) ELSE 0 END), 0) AS total_delivered_outstanding,
                        COALESCE(SUM(paid_amount), 0) AS total_paid,
                        COALESCE(SUM(balance_amount), 0) AS total_outstanding
                 FROM staff_sales ss
                 LEFT JOIN (
                     SELECT sale_id,
                            COUNT(*) AS payment_count,
                            SUM(CASE WHEN payment_mode = 'cash' THEN amount ELSE 0 END) AS cash_amount,
                            SUM(CASE WHEN payment_mode = 'upi' THEN amount ELSE 0 END) AS upi_amount,
                            SUM(CASE WHEN payment_mode = 'cheque' THEN amount ELSE 0 END) AS cheque_amount,
                            SUM(CASE WHEN payment_mode IN ('cash', 'upi', 'cheque') THEN amount ELSE 0 END) AS collection_amount
                     FROM sale_payments
                     GROUP BY sale_id
                 ) pay ON pay.sale_id = ss.id
                 LEFT JOIN (
                     SELECT cp.sale_id,
                            SUM(GREATEST(cp.amount - COALESCE(repayments.paid_amount, 0), 0)) AS credit_balance
                     FROM sale_payments cp
                     LEFT JOIN (
                         SELECT parent_credit_payment_id, SUM(amount) AS paid_amount
                         FROM sale_payments
                         WHERE parent_credit_payment_id IS NOT NULL
                           AND payment_mode IN ('cash', 'upi', 'cheque')
                         GROUP BY parent_credit_payment_id
                     ) repayments ON repayments.parent_credit_payment_id = cp.id
                     WHERE cp.payment_mode = 'credit'
                     GROUP BY cp.sale_id
                 ) credit ON credit.sale_id = ss.id
                 LEFT JOIN (
                     SELECT sale_id, SUM(amount) AS total_amount
                     FROM order_cancellations
                     GROUP BY sale_id
                 ) cancelled ON cancelled.sale_id = ss.id
                 ${salesWhere.sql}`,
                salesWhere.params
            ).then(([rows]) => rows),
            db.execute(
                `SELECT COALESCE(SUM(sp.amount), 0) AS total_collection
                 FROM sale_payments sp
                 JOIN staff_sales ss ON ss.id = sp.sale_id
                 ${paymentWhere.sql ? `${paymentWhere.sql.replace('payment_date', 'sp.payment_date')} AND` : 'WHERE'} sp.payment_mode IN ('cash', 'upi', 'cheque')${paymentCompanyFilter.sql}`,
                [...paymentWhere.params, ...paymentCompanyFilter.params]
            ).then(([rows]) => rows),
        ]);

        return {
            total_sales: parseFloat(salesSummary.total_sales) || 0,
            total_delivered_sales: parseFloat(salesSummary.total_delivered_sales) || 0,
            total_delivered_no_payment: parseFloat(salesSummary.total_delivered_no_payment) || 0,
            delivered_no_payment_count: Number(salesSummary.delivered_no_payment_count) || 0,
            total_cancelled_sales: parseFloat(salesSummary.total_cancelled_sales) || 0,
            total_pending_sales: parseFloat(salesSummary.total_pending_sales) || 0,
            total_delivered_collection: parseFloat(salesSummary.total_delivered_collection) || 0,
            total_delivered_credit: parseFloat(salesSummary.total_delivered_credit) || 0,
            total_delivered_outstanding: parseFloat(salesSummary.total_delivered_outstanding) || 0,
            total_delivered_cash: parseFloat(salesSummary.total_delivered_cash) || 0,
            total_delivered_upi: parseFloat(salesSummary.total_delivered_upi) || 0,
            total_delivered_cheque: parseFloat(salesSummary.total_delivered_cheque) || 0,
            total_paid: parseFloat(salesSummary.total_paid) || 0,
            total_collection: parseFloat(collectionSummary.total_collection) || 0,
            total_outstanding: parseFloat(salesSummary.total_outstanding) || 0,
        };
    }

    static buildOutletStaffFilter(staffId, alias = 'outlet_staff') {
        if (!staffId) {
            return { sql: '', params: [] };
        }
        return { sql: ` AND ${alias}.id = ?`, params: [staffId] };
    }

    static buildCompanyFilter(companyId, outletStaffAlias = 'outlet_staff', saleStaffAlias = 'sale_staff') {
        if (!companyId) {
            return { sql: '', params: [] };
        }
        return {
            sql: ` AND (
                EXISTS (
                    SELECT 1
                    FROM staff_companies sc_filter
                    WHERE sc_filter.staff_id = ${outletStaffAlias}.id
                      AND sc_filter.company_id = ?
                )
                OR ${saleStaffAlias}.company_id = ?
            )`,
            params: [companyId, companyId],
        };
    }

    static async getCollectionByMode(startDate, endDate, staffId = null, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const staffFilter = ReportModel.buildOutletStaffFilter(staffId);
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT sp.payment_mode, COALESCE(SUM(sp.amount), 0) AS total_amount, COUNT(*) AS count
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = ${OUTLET_STAFF_ON_PAYMENT_DATE}
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} sp.payment_mode IN ('cash', 'upi', 'cheque')${staffFilter.sql}${companyFilter.sql}
             GROUP BY sp.payment_mode
             ORDER BY FIELD(sp.payment_mode, 'cash', 'upi', 'cheque')`,
            [...dateWhere.params, ...staffFilter.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    // The same payments as getCollectionByMode, split by the person who collected them.
    static async getCollectionByCollector(startDate, endDate, staffId = null, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const staffFilter = ReportModel.buildOutletStaffFilter(staffId);
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT collector_type, collector_name,
                    SUM(CASE WHEN payment_mode = 'cash' THEN amount ELSE 0 END) AS cash_amount,
                    SUM(CASE WHEN payment_mode = 'upi' THEN amount ELSE 0 END) AS upi_amount,
                    SUM(CASE WHEN payment_mode = 'cheque' THEN amount ELSE 0 END) AS cheque_amount,
                    SUM(amount) AS total_amount, COUNT(*) AS count
             FROM (
                 SELECT sp.payment_mode, sp.amount, ${COLLECTOR_TYPE} AS collector_type,
                        COALESCE(NULLIF(TRIM(sp.collector_name), ''), collector.name, outlet_staff.name, sale_staff.name, 'N/A') AS collector_name
                 FROM sale_payments sp
                 JOIN staff_sales ss ON ss.id = sp.sale_id
                 LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
                 LEFT JOIN staff collector ON collector.id = sp.collector_staff_id
                 LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
                 LEFT JOIN staff outlet_staff ON outlet_staff.id = ${OUTLET_STAFF_ON_PAYMENT_DATE}
                 ${STAFF_COLLECTION_JOIN}
                 ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} sp.payment_mode IN ('cash', 'upi', 'cheque')${staffFilter.sql}${companyFilter.sql}
             ) collected
             GROUP BY collector_type, collector_name
             ORDER BY collector_type DESC, total_amount DESC`,
            [...dateWhere.params, ...staffFilter.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    static async getTodayCollection(startDate, endDate, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('payment_date', startDate, endDate);
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT sp.payment_mode, COALESCE(SUM(sp.amount), 0) AS total_amount, COUNT(*) AS count
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             ${dateWhere.sql ? `${dateWhere.sql.replace('payment_date', 'sp.payment_date')} AND` : 'WHERE sp.payment_date = CURDATE() AND'} sp.payment_mode IN ('cash', 'upi', 'cheque')${companyFilter.sql}
             GROUP BY sp.payment_mode
             ORDER BY FIELD(sp.payment_mode, 'cash', 'upi', 'cheque')`,
            [...dateWhere.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    // Splits the collection into payments for new bills (received on or before
    // the bill's delivery date, or bill date when not delivered yet) and
    // payments against old credit bills (received after that day).
    static async getTodayCollectionSplit(startDate, endDate, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('payment_date', startDate, endDate);
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT
                COALESCE(SUM(CASE WHEN sp.payment_date <= COALESCE(ss.delivery_date, ss.sale_date) THEN sp.amount ELSE 0 END), 0) AS new_bill_amount,
                COUNT(DISTINCT CASE WHEN sp.payment_date <= COALESCE(ss.delivery_date, ss.sale_date) THEN ss.id END) AS new_bill_count,
                COALESCE(SUM(CASE WHEN sp.payment_date > COALESCE(ss.delivery_date, ss.sale_date) THEN sp.amount ELSE 0 END), 0) AS old_credit_amount,
                COUNT(DISTINCT CASE WHEN sp.payment_date > COALESCE(ss.delivery_date, ss.sale_date) THEN ss.id END) AS old_credit_count
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             ${dateWhere.sql ? `${dateWhere.sql.replace('payment_date', 'sp.payment_date')} AND` : 'WHERE sp.payment_date = CURDATE() AND'} sp.payment_mode IN ('cash', 'upi', 'cheque')${companyFilter.sql}`,
            [...dateWhere.params, ...companyFilter.params]
        );
        const row = rows[0] || {};
        return {
            new_bill_amount: Number(row.new_bill_amount) || 0,
            new_bill_count: Number(row.new_bill_count) || 0,
            old_credit_amount: Number(row.old_credit_amount) || 0,
            old_credit_count: Number(row.old_credit_count) || 0,
        };
    }

    static async getTodayCollectionDetails(startDate, endDate, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const companyFilter = ReportModel.buildCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS collection_date,
                    outlet_staff.id AS outlet_staff_id,
                    outlet_staff.name AS outlet_staff_name,
                    sc.id AS outlet_id,
                    sc.outlet_name,
                    sc.outlet_erp_id,
                    ss.id AS sale_id,
                    ss.invoice_number,
                    db.name AS delivery_boy_name,
                    COALESCE(outlet_staff_company.company_names, sale_company.name, 'N/A') AS company_name,
                    ${COLLECTOR_TYPE} AS collector_type,
                    COALESCE(NULLIF(TRIM(sp.collector_name), ''), collector.name, outlet_staff.name, sale_staff.name, 'N/A') AS company_collector_name,
                    sp.collector_name AS bawarchee_collector_name,
                    COALESCE(collector.name, sp.collector_name, sale_staff.name, 'N/A') AS staff_name,
                    sale_staff.id AS sale_staff_id,
                    sale_staff.name AS sale_staff_name,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'cash' THEN sp.amount ELSE 0 END), 0) AS cash_amount,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'upi' THEN sp.amount ELSE 0 END), 0) AS upi_amount,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'cheque' THEN sp.amount ELSE 0 END), 0) AS cheque_amount,
                    COALESCE(SUM(sp.amount), 0) AS total_amount
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
             LEFT JOIN staff collector ON collector.id = sp.collector_staff_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = ${OUTLET_STAFF_ON_PAYMENT_DATE}
             LEFT JOIN delivery_boys db ON db.id = ss.delivery_boy_id
             ${STAFF_COLLECTION_JOIN}
             LEFT JOIN companies sale_company ON sale_company.id = sale_staff.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) outlet_staff_company ON outlet_staff_company.staff_id = outlet_staff.id
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE sp.payment_date = CURDATE() AND'} sp.payment_mode IN ('cash', 'upi', 'cheque')${companyFilter.sql}
             GROUP BY collection_date, outlet_staff.id, outlet_staff.name, sc.id, sc.outlet_name, sc.outlet_erp_id,
                      ss.id, ss.invoice_number, db.name, outlet_staff_company.company_names, sale_company.name,
                      sp.collector_staff_id, sp.collector_name, staff_collection.by_staff,
                      collector.id, collector.name, sale_staff.id, sale_staff.name
             ORDER BY collection_date DESC, outlet_staff.name ASC, sc.outlet_name ASC,
                      collector_type = 'bawarchee_staff' ASC,
                      ss.invoice_number ASC`,
            [...dateWhere.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    // One row per payment for the Today Collection report: grouped by company,
    // Cash first, then UPI, then Cheque. "Settled by" is the office user who settled a
    // delivery / Out Bill collection, or who recorded the payment directly.
    static async getTodayCollectionEntries(startDate, endDate, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const companyFilter = ReportModel.buildCompanyFilter(companyId);
        const settledBy = actorNameSql('sp', 'settled_by');
        const [rows] = await db.execute(
            `SELECT sp.id AS payment_id,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS payment_date,
                    sp.payment_mode, sp.amount, sp.reference_no,
                    DATE_FORMAT(sp.reference_date, '%Y-%m-%d') AS reference_date,
                    DATE_FORMAT(sp.collected_date, '%Y-%m-%d') AS collected_date,
                    ss.id AS sale_id, ss.invoice_number,
                    sc.outlet_name, sc.outlet_erp_id, sc.location_name,
                    ${companyId ? 'selected_company.name' : "COALESCE(outlet_staff_company.company_names, sale_company.name, 'N/A')"} AS company_name,
                    COALESCE(NULLIF(TRIM(sp.collector_name), ''), collector.name, sale_staff.name, 'N/A') AS collected_by,
                    -- Show the role only: "Admin" for admin users, "Staff" for anyone else.
                    CASE
                        WHEN sp.settled_by_type = 'admin' THEN 'Admin'
                        WHEN sp.settled_by_type IS NOT NULL THEN 'Staff'
                        WHEN sp.updated_by_role = 'admin' THEN 'Admin'
                        WHEN sp.updated_by_role IS NOT NULL OR NULLIF(TRIM(sp.updated_by_name), '') IS NOT NULL THEN 'Staff'
                        -- Settled from D.B. Collection before the settler was recorded.
                        ELSE 'DB Collection'
                    END AS settled_by
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
             LEFT JOIN staff collector ON collector.id = sp.collector_staff_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = ${OUTLET_STAFF_ON_PAYMENT_DATE}
             LEFT JOIN companies sale_company ON sale_company.id = sale_staff.company_id
             ${companyId ? 'LEFT JOIN companies selected_company ON selected_company.id = ?' : ''}
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) outlet_staff_company ON outlet_staff_company.staff_id = outlet_staff.id
             ${settledBy.joins}
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE sp.payment_date = CURDATE() AND'} sp.payment_mode IN ('cash', 'upi', 'cheque')${companyFilter.sql}
             ORDER BY company_name ASC, FIELD(sp.payment_mode, 'cash', 'upi', 'cheque'), sp.payment_date ASC, ss.invoice_number ASC, sp.id ASC`,
            [...(companyId ? [companyId] : []), ...dateWhere.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    static async getCollectionDetails(startDate, endDate, staffId = null, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const staffFilter = ReportModel.buildOutletStaffFilter(staffId);
        const companyFilter = ReportModel.buildCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS collection_date,
                    outlet_staff.id AS outlet_staff_id,
                    outlet_staff.name AS outlet_staff_name,
                    sc.id AS outlet_id,
                    sc.outlet_name,
                    sc.outlet_erp_id,
                    ss.id AS sale_id,
                    ss.invoice_number,
                    db.name AS delivery_boy_name,
                    COALESCE(outlet_staff_company.company_names, sale_company.name, 'N/A') AS company_name,
                    ${COLLECTOR_TYPE} AS collector_type,
                    COALESCE(NULLIF(TRIM(sp.collector_name), ''), collector.name, outlet_staff.name, sale_staff.name, 'N/A') AS company_collector_name,
                    sp.collector_name AS bawarchee_collector_name,
                    COALESCE(collector.name, sp.collector_name, sale_staff.name, 'N/A') AS staff_name,
                    sale_staff.id AS sale_staff_id,
                    sale_staff.name AS sale_staff_name,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'cash' THEN sp.amount ELSE 0 END), 0) AS cash_amount,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'upi' THEN sp.amount ELSE 0 END), 0) AS upi_amount,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'cheque' THEN sp.amount ELSE 0 END), 0) AS cheque_amount,
                    COALESCE(SUM(sp.amount), 0) AS total_amount
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
             LEFT JOIN staff collector ON collector.id = sp.collector_staff_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = ${OUTLET_STAFF_ON_PAYMENT_DATE}
             LEFT JOIN delivery_boys db ON db.id = ss.delivery_boy_id
             ${STAFF_COLLECTION_JOIN}
             LEFT JOIN companies sale_company ON sale_company.id = sale_staff.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c2.name ORDER BY c2.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c2 ON c2.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) outlet_staff_company ON outlet_staff_company.staff_id = outlet_staff.id
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} sp.payment_mode IN ('cash', 'upi', 'cheque')${staffFilter.sql}${companyFilter.sql}
             GROUP BY collection_date, outlet_staff.id, outlet_staff.name, sc.id, sc.outlet_name, sc.outlet_erp_id,
                      ss.id, ss.invoice_number, db.name, outlet_staff_company.company_names, sale_company.name,
                      sp.collector_staff_id, sp.collector_name, staff_collection.by_staff,
                      collector.id, collector.name, sale_staff.id, sale_staff.name
             ORDER BY outlet_staff.name ASC, sc.outlet_name ASC,
                      collector_type = 'bawarchee_staff' ASC,
                      ss.invoice_number ASC`,
            [...dateWhere.params, ...staffFilter.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    static async getPaymentDetails(startDate, endDate, staffId = null, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const staffFilter = staffId ? { sql: ' AND sale_staff.id = ?', params: [staffId] } : { sql: '', params: [] };
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT sp.id AS payment_id,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS payment_date,
                    sp.payment_mode,
                    sp.amount,
                    sp.cash_details,
                    sp.reference_no,
                    DATE_FORMAT(sp.reference_date, '%Y-%m-%d') AS reference_date,
                    DATE_FORMAT(sp.collected_date, '%Y-%m-%d') AS collected_date,
                    ss.id AS sale_id,
                    ss.invoice_number,
                    sc.outlet_name,
                    sc.outlet_erp_id,
                    sale_staff.id AS staff_id,
                    sale_staff.name AS staff_name,
                    COALESCE(staff_company.company_names, sale_company.name, 'N/A') AS company_name
             FROM sale_payments sp
             INNER JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
             LEFT JOIN companies sale_company ON sale_company.id = sale_staff.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c ON c.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = sale_staff.id
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'}
                 sp.payment_mode IN ('cash', 'upi', 'cheque')${staffFilter.sql}${companyFilter.sql}
             ORDER BY sp.payment_date DESC, sp.id DESC`,
            [...dateWhere.params, ...staffFilter.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    // Cheques collected in these dates that the bank has not cleared yet (Payment > Cheque Settlement).
    // Collection reports show them as "Cheque pending"; they are never part of a collected total.
    static async getPendingChequeCollection(startDate, endDate, staffId = null, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('cs.collected_date', startDate, endDate);
        const staffFilter = staffId ? { sql: ' AND sale_staff.id = ?', params: [staffId] } : { sql: '', params: [] };
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [rows] = await db.execute(
            `SELECT cs.id AS cheque_id, cs.sale_id, cs.amount, COALESCE(cs.collector_name, (SELECT st.name FROM staff st WHERE st.id = cs.collector_staff_id)) AS collector_name,
                    DATE_FORMAT(cs.collected_date, '%Y-%m-%d') AS collected_date,
                    cs.cheque_no AS reference_no,
                    DATE_FORMAT(cs.cheque_date, '%Y-%m-%d') AS reference_date,
                    ss.invoice_number, sc.outlet_name, sc.outlet_erp_id, sc.location_name,
                    sale_staff.id AS staff_id, sale_staff.name AS staff_name,
                    COALESCE(staff_company.company_names, sale_company.name, 'N/A') AS company_name
             FROM cheque_settlements cs
             INNER JOIN staff_sales ss ON ss.id = cs.sale_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
             LEFT JOIN companies sale_company ON sale_company.id = sale_staff.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c ON c.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = sale_staff.id
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} cs.status = 'pending'${staffFilter.sql}${companyFilter.sql}
             ORDER BY cs.collected_date DESC, cs.id DESC`,
            [...dateWhere.params, ...staffFilter.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    // Cancelled items / bills logged on Update Payment (order_cancellations), by cancel date,
    // filtered like the Payment Update History (company of the bill's staff, staff).
    static async getCancellationDetails(startDate, endDate, staffId = null, companyId = null) {
        const dateWhere = ReportModel.buildDateWhere('DATE(oc.created_at)', startDate, endDate);
        const staffFilter = staffId ? { sql: ' AND sale_staff.id = ?', params: [staffId] } : { sql: '', params: [] };
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const cancelledBy = actorNameSql('oc', 'cancelled_by');
        const [rows] = await db.execute(
            `SELECT oc.id AS cancellation_id,
                    DATE_FORMAT(oc.created_at, '%Y-%m-%d') AS cancel_date,
                    DATE_FORMAT(oc.created_at, '%H:%i') AS cancel_time,
                    ss.id AS sale_id,
                    DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_date,
                    COALESCE(ss.invoice_number, oc.invoice_number) AS invoice_number,
                    COALESCE(sc.outlet_name, oc.outlet_name) AS outlet_name,
                    sc.outlet_erp_id,
                    sale_staff.id AS staff_id,
                    sale_staff.name AS staff_name,
                    COALESCE(staff_company.company_names, sale_company.name, 'N/A') AS company_name,
                    oc.product_erp_id,
                    oc.product_name,
                    COALESCE(oc.product_qty, oc.product_size) AS product_qty,
                    oc.amount,
                    ss.price AS bill_amount,
                    oc.reason,
                    oc.remarks,
                    ${cancelledBy.columns},
                    req.requested_by_name,
                    req.reviewed_by_name AS approved_by_name
             FROM order_cancellations oc
             LEFT JOIN staff_sales ss ON ss.id = oc.sale_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff sale_staff ON sale_staff.id = ss.staff_id
             LEFT JOIN companies sale_company ON sale_company.id = sale_staff.company_id
             LEFT JOIN (
                 SELECT sc_map.staff_id,
                        GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ') AS company_names
                 FROM staff_companies sc_map
                 INNER JOIN companies c ON c.id = sc_map.company_id
                 GROUP BY sc_map.staff_id
             ) staff_company ON staff_company.staff_id = sale_staff.id
             LEFT JOIN order_cancellation_requests req ON req.id = oc.cancellation_request_id
             ${cancelledBy.joins}
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} 1 = 1${staffFilter.sql}${companyFilter.sql}
             ORDER BY oc.created_at DESC, oc.id DESC`,
            [...dateWhere.params, ...staffFilter.params, ...companyFilter.params]
        );
        return toNumberRows(rows);
    }

    static async getMonthlyCollection(startDate, endDate) {
        const dateWhere = ReportModel.buildDateWhere('payment_date', startDate, endDate);
        const [rows] = await db.execute(
            `SELECT DATE_FORMAT(payment_date, '%Y-%m') AS period,
                    COALESCE(SUM(CASE WHEN payment_mode = 'cash' THEN amount ELSE 0 END), 0) AS cash_amount,
                    COALESCE(SUM(CASE WHEN payment_mode = 'upi' THEN amount ELSE 0 END), 0) AS upi_amount,
                    COALESCE(SUM(CASE WHEN payment_mode = 'cheque' THEN amount ELSE 0 END), 0) AS cheque_amount,
                    COALESCE(SUM(amount), 0) AS total_amount
             FROM sale_payments
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} payment_mode IN ('cash', 'upi', 'cheque')
             GROUP BY DATE_FORMAT(payment_date, '%Y-%m')
             ORDER BY period DESC
             LIMIT 24`,
            dateWhere.params
        );
        return toNumberRows(rows);
    }

    static async getYearlyCollection(startDate, endDate) {
        const dateWhere = ReportModel.buildDateWhere('payment_date', startDate, endDate);
        const [rows] = await db.execute(
            `SELECT YEAR(payment_date) AS period,
                    COALESCE(SUM(CASE WHEN payment_mode = 'cash' THEN amount ELSE 0 END), 0) AS cash_amount,
                    COALESCE(SUM(CASE WHEN payment_mode = 'upi' THEN amount ELSE 0 END), 0) AS upi_amount,
                    COALESCE(SUM(CASE WHEN payment_mode = 'cheque' THEN amount ELSE 0 END), 0) AS cheque_amount,
                    COALESCE(SUM(amount), 0) AS total_amount
             FROM sale_payments
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} payment_mode IN ('cash', 'upi', 'cheque')
             GROUP BY YEAR(payment_date)
             ORDER BY period DESC
             LIMIT 10`,
            dateWhere.params
        );
        return toNumberRows(rows);
    }

    static async getSalesByPeriod(startDate, endDate, companyId = null, staffId = null) {
        const dateWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const filterSql = dateWhere.sql;

        const [weekly, monthly, quarterly, yearly] = await Promise.all([
            db.execute(
                `SELECT period,
                        COALESCE(SUM(price), 0) AS total_sales,
                        COUNT(*) AS count
                 FROM (
                    SELECT DATE_FORMAT(DATE_SUB(ss.sale_date, INTERVAL WEEKDAY(ss.sale_date) DAY), '%Y-%m-%d') AS period,
                           ss.price
                    FROM staff_sales ss
                    ${filterSql}
                 ) period_sales
                 GROUP BY period
                 ORDER BY period DESC
                 LIMIT 12`,
                dateWhere.params
            ).then(([rows]) => toNumberRows(rows)),
            db.execute(
                `SELECT period,
                        COALESCE(SUM(price), 0) AS total_sales,
                        COUNT(*) AS count
                 FROM (
                    SELECT DATE_FORMAT(ss.sale_date, '%Y-%m') AS period,
                           ss.price
                    FROM staff_sales ss
                    ${filterSql}
                 ) period_sales
                 GROUP BY period
                 ORDER BY period DESC
                 LIMIT 12`,
                dateWhere.params
            ).then(([rows]) => toNumberRows(rows)),
            db.execute(
                `SELECT period,
                        COALESCE(SUM(price), 0) AS total_sales,
                        COUNT(*) AS count
                 FROM (
                    SELECT CONCAT(YEAR(ss.sale_date), '-Q', QUARTER(ss.sale_date)) AS period,
                           YEAR(ss.sale_date) AS period_year,
                           QUARTER(ss.sale_date) AS period_quarter,
                           ss.price
                    FROM staff_sales ss
                    ${filterSql}
                 ) period_sales
                 GROUP BY period, period_year, period_quarter
                 ORDER BY period_year DESC, period_quarter DESC
                 LIMIT 8`,
                dateWhere.params
            ).then(([rows]) => toNumberRows(rows)),
            db.execute(
                `SELECT period,
                        COALESCE(SUM(price), 0) AS total_sales,
                        COUNT(*) AS count
                 FROM (
                    SELECT YEAR(ss.sale_date) AS period,
                           ss.price
                    FROM staff_sales ss
                    ${filterSql}
                 ) period_sales
                 GROUP BY period
                 ORDER BY period DESC
                 LIMIT 5`,
                dateWhere.params
            ).then(([rows]) => toNumberRows(rows)),
        ]);

        return { weekly, monthly, quarterly, yearly };
    }

    // Dashboard > Outlet Analysis: each outlet's sales and invoices in the selected period against the
    // period of the same length just before it (growth). Cancelled invoices are left out. One outlet =
    // one ERP id (dashes ignored, the same outlet sits on several staff / route days), else its name.
    // No dates given: the last 30 days against the 30 days before.
    static async getOutletAnalysis(startDate, endDate, companyId = null, staffId = null) {
        const DAY = 24 * 60 * 60 * 1000;
        const iso = (date) => date.toISOString().slice(0, 10);
        const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        const today = new Date(`${todayIst}T00:00:00Z`);
        const currentTo = endDate ? new Date(`${endDate}T00:00:00Z`) : today;
        const currentFrom = startDate ? new Date(`${startDate}T00:00:00Z`) : new Date(currentTo.getTime() - 29 * DAY);
        const days = Math.max(1, Math.round((currentTo - currentFrom) / DAY) + 1);
        const previousTo = new Date(currentFrom.getTime() - DAY);
        const previousFrom = new Date(previousTo.getTime() - (days - 1) * DAY);
        const period = {
            current: { from: iso(currentFrom), to: iso(currentTo) },
            previous: { from: iso(previousFrom), to: iso(previousTo) },
            days,
        };

        const where = ReportModel.buildSalesWhere('ss', period.previous.from, period.current.to, companyId, staffId);
        const notCancelled = `ss.packaging_status <> 'cancelled'`;
        const [rows] = await db.execute(
            `SELECT x.outlet_key,
                    MAX(x.outlet_name) AS outlet_name,
                    MAX(x.outlet_erp_id) AS outlet_erp_id,
                    GROUP_CONCAT(DISTINCT x.staff_name ORDER BY x.staff_name SEPARATOR ', ') AS staff_names,
                    COALESCE(SUM(CASE WHEN x.sale_date >= ? THEN x.price END), 0) AS current_sales,
                    COUNT(CASE WHEN x.sale_date >= ? THEN 1 END) AS current_invoices,
                    COALESCE(SUM(CASE WHEN x.sale_date < ? THEN x.price END), 0) AS previous_sales,
                    COUNT(CASE WHEN x.sale_date < ? THEN 1 END) AS previous_invoices,
                    DATE_FORMAT(MAX(x.sale_date), '%Y-%m-%d') AS last_sale_date
             FROM (
                SELECT COALESCE(NULLIF(REPLACE(UPPER(TRIM(sc.outlet_erp_id)), '-', ''), ''),
                                CONCAT('NAME:', UPPER(TRIM(sc.outlet_name)))) AS outlet_key,
                       sc.outlet_name, sc.outlet_erp_id, s.name AS staff_name, ss.sale_date, ss.price
                FROM staff_sales ss
                JOIN staff_counters sc ON sc.id = ss.outlet_id
                LEFT JOIN staff s ON s.id = ss.staff_id
                ${where.sql ? `${where.sql} AND ${notCancelled}` : `WHERE ${notCancelled}`}
             ) x
             GROUP BY x.outlet_key`,
            [period.current.from, period.current.from, period.current.from, period.current.from, ...where.params]
        );

        const outlets = rows.map((raw) => ({
            ...raw,
            current_sales: Number(raw.current_sales) || 0,
            current_invoices: Number(raw.current_invoices) || 0,
            previous_sales: Number(raw.previous_sales) || 0,
            previous_invoices: Number(raw.previous_invoices) || 0,
        })).map((row) => ({
            ...row,
            growth_pct: row.previous_sales > 0
                ? Math.round(((row.current_sales - row.previous_sales) / row.previous_sales) * 1000) / 10
                : null,
            trend: row.current_invoices && !row.previous_invoices ? 'new'
                : !row.current_invoices && row.previous_invoices ? 'lost'
                    : row.current_sales > row.previous_sales ? 'up'
                        : row.current_sales < row.previous_sales ? 'down' : 'flat',
        }));
        const sum = (key, list = outlets) => list.reduce((total, row) => total + (Number(row[key]) || 0), 0);
        const count = (test) => outlets.filter(test).length;
        const currentSales = sum('current_sales');
        const currentInvoices = sum('current_invoices');
        const previousSales = sum('previous_sales');
        return {
            period,
            summary: {
                active_outlets: count((o) => o.current_invoices > 0),
                previous_active_outlets: count((o) => o.previous_invoices > 0),
                new_outlets: count((o) => o.trend === 'new'),
                lost_outlets: count((o) => o.trend === 'lost'),
                growing_outlets: count((o) => o.trend === 'up'),
                declining_outlets: count((o) => o.trend === 'down'),
                current_sales: currentSales,
                previous_sales: previousSales,
                current_invoices: currentInvoices,
                previous_invoices: sum('previous_invoices'),
                avg_invoice_value: currentInvoices ? Math.round((currentSales / currentInvoices) * 100) / 100 : 0,
                growth_pct: previousSales > 0 ? Math.round(((currentSales - previousSales) / previousSales) * 1000) / 10 : null,
            },
            // Biggest first; the page sorts / filters further.
            outlets: outlets
                .sort((a, b) => b.current_sales - a.current_sales || b.previous_sales - a.previous_sales)
                .slice(0, 500),
        };
    }

    static async getStaffSalesSummary(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const [rows] = await db.execute(
            `SELECT ss.staff_id, s.name AS staff_name,
                    COALESCE(SUM(ss.price), 0) AS total_sales,
                    COUNT(*) AS count
             FROM staff_sales ss
             LEFT JOIN staff s ON s.id = ss.staff_id
             ${salesWhere.sql}
             GROUP BY ss.staff_id, s.name
             ORDER BY total_sales DESC, s.name ASC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    static async getStaffMonthlySales(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const [rows] = await db.execute(
            `SELECT DATE_FORMAT(ss.sale_date, '%Y-%m') AS period,
                    ss.staff_id,
                    s.name AS staff_name,
                    COALESCE(SUM(ss.price), 0) AS total_sales,
                    COUNT(*) AS count
             FROM staff_sales ss
             LEFT JOIN staff s ON s.id = ss.staff_id
             ${salesWhere.sql}
             GROUP BY DATE_FORMAT(ss.sale_date, '%Y-%m'), ss.staff_id, s.name
             ORDER BY period DESC, s.name ASC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    // Dashboard > Monthly Sales Excel: every bill in the period with outlet name, ERP id and invoice number.
    static async getSalesBillDetails(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const [rows] = await db.execute(
            `SELECT ss.id AS sale_id,
                    DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_date,
                    DATE_FORMAT(ss.sale_date, '%Y-%m') AS period,
                    ss.invoice_number, ss.price, ss.packaging_status,
                    ss.staff_id, s.name AS staff_name,
                    ss.outlet_id, sc.outlet_erp_id, sc.outlet_name, sc.location_name
             FROM staff_sales ss
             LEFT JOIN staff s ON s.id = ss.staff_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             ${salesWhere.sql}
             ORDER BY ss.sale_date ASC, s.name ASC, sc.outlet_name ASC, ss.invoice_number ASC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    // Bill-value ranges for the dashboard "Bills by Amount" chart: min inclusive, max exclusive.
    static BILL_RANGES = [
        { key: '0-500', min: 0, max: 500 },
        { key: '500-2000', min: 500, max: 2000 },
        { key: '2000-5000', min: 2000, max: 5000 },
        { key: '5000-15000', min: 5000, max: 15000 },
        { key: '15000-30000', min: 15000, max: 30000 },
        { key: '30000+', min: 30000, max: null },
    ];

    // Per-bill amount source for the range charts. kind 'bill' = invoice value of every bill;
    // kind 'credit' = open credit on delivered bills (same formula as the "Credit" KPI).
    static billAmountSource(kind, startDate, endDate, companyId, staffId) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        if (kind !== 'credit') {
            return {
                sql: `SELECT ss.id AS sale_id, ss.price AS amount, NULL AS credit_date FROM staff_sales ss ${salesWhere.sql}`,
                params: salesWhere.params,
            };
        }
        const statusClause = salesWhere.sql ? ' AND' : 'WHERE';
        return {
            sql: `SELECT sale_id, amount, credit_date FROM (
                     SELECT ss.id AS sale_id, credit.credit_date,
                            LEAST(
                                GREATEST(ss.price + ss.bounce_charges - COALESCE(cancelled.cancelled_amount, 0) - COALESCE(pay.collection_amount, 0), 0),
                                COALESCE(credit.credit_balance, 0)
                            ) AS amount
                     FROM staff_sales ss
                     LEFT JOIN (
                         SELECT sale_id,
                                SUM(CASE WHEN payment_mode IN ('cash', 'upi', 'cheque') THEN amount ELSE 0 END) AS collection_amount
                         FROM sale_payments GROUP BY sale_id
                     ) pay ON pay.sale_id = ss.id
                     LEFT JOIN (
                         SELECT cp.sale_id,
                                SUM(GREATEST(cp.amount - COALESCE(repayments.paid_amount, 0), 0)) AS credit_balance,
                                MIN(cp.payment_date) AS credit_date
                         FROM sale_payments cp
                         LEFT JOIN (
                             SELECT parent_credit_payment_id, SUM(amount) AS paid_amount
                             FROM sale_payments
                             WHERE parent_credit_payment_id IS NOT NULL
                               AND payment_mode IN ('cash', 'upi', 'cheque')
                             GROUP BY parent_credit_payment_id
                         ) repayments ON repayments.parent_credit_payment_id = cp.id
                         WHERE cp.payment_mode = 'credit'
                         GROUP BY cp.sale_id
                     ) credit ON credit.sale_id = ss.id
                     LEFT JOIN (
                         SELECT sale_id, SUM(amount) AS cancelled_amount
                         FROM order_cancellations GROUP BY sale_id
                     ) cancelled ON cancelled.sale_id = ss.id
                     ${salesWhere.sql}${statusClause} ss.packaging_status = 'delivered'
                  ) credit_bills
                  WHERE amount > 0`,
            params: salesWhere.params,
        };
    }

    static async getBillRangeSummary(startDate, endDate, companyId = null, staffId = null, kind = 'bill') {
        const source = ReportModel.billAmountSource(kind, startDate, endDate, companyId, staffId);
        const caseSql = ReportModel.BILL_RANGES
            .map((r) => (r.max === null
                ? `WHEN amount >= ${r.min} THEN '${r.key}'`
                : `WHEN amount >= ${r.min} AND amount < ${r.max} THEN '${r.key}'`))
            .join(' ');
        const [rows] = await db.execute(
            `SELECT CASE ${caseSql} END AS range_key,
                    COUNT(*) AS count,
                    COALESCE(SUM(amount), 0) AS total_amount
             FROM (${source.sql}) bills
             GROUP BY range_key`,
            source.params
        );
        const byKey = new Map(rows.map((row) => [row.range_key, row]));
        return ReportModel.BILL_RANGES.map((range) => ({
            range_key: range.key,
            min: range.min,
            max: range.max,
            count: Number(byKey.get(range.key)?.count) || 0,
            total_amount: Number(byKey.get(range.key)?.total_amount) || 0,
        }));
    }

    static async getBillsByRange(rangeKey, startDate, endDate, companyId = null, staffId = null, kind = 'bill') {
        const range = ReportModel.BILL_RANGES.find((r) => r.key === rangeKey);
        if (!range) return null;
        const source = ReportModel.billAmountSource(kind, startDate, endDate, companyId, staffId);
        const params = [...source.params, range.min];
        let maxClause = '';
        if (range.max !== null) {
            maxClause = 'AND bills.amount < ?';
            params.push(range.max);
        }
        const [rows] = await db.execute(
            `SELECT ss.id AS sale_id, DATE_FORMAT(ss.sale_date, '%Y-%m-%d') AS sale_date,
                    ss.invoice_number, ss.sticker_number,
                    ss.price, bills.amount, ss.packaging_status,
                    DATE_FORMAT(bills.credit_date, '%Y-%m-%d') AS credit_date,
                    DATEDIFF(CURDATE(), bills.credit_date) AS credit_age_days,
                    ss.staff_id, ss.outlet_id, s.name AS staff_name,
                    COALESCE(
                        (SELECT GROUP_CONCAT(DISTINCT c_map.name ORDER BY c_map.name SEPARATOR ', ')
                         FROM staff_companies scm
                         JOIN companies c_map ON c_map.id = scm.company_id
                         WHERE scm.staff_id = ss.staff_id),
                        staff_company.name
                    ) AS company_name,
                    sc.outlet_name, sc.location_name
             FROM (${source.sql}) bills
             INNER JOIN staff_sales ss ON ss.id = bills.sale_id
             LEFT JOIN staff s ON s.id = ss.staff_id
             LEFT JOIN companies staff_company ON staff_company.id = s.company_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             WHERE bills.amount >= ? ${maxClause}
             ORDER BY bills.amount DESC, ss.sale_date DESC, ss.id DESC
             LIMIT 5000`,
            params
        );
        return withCurrentEmployee(toNumberRows(rows));
    }

    static async getCompanySalesSummary(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const [rows] = await db.execute(
            `SELECT company_id, company_name,
                    COALESCE(SUM(price), 0) AS total_sales,
                    COUNT(*) AS count
             FROM (
                 SELECT DISTINCT ss.id AS sale_id,
                        ss.price,
                        c.id AS company_id,
                        c.name AS company_name
                 FROM staff_sales ss
                 LEFT JOIN staff s ON s.id = ss.staff_id
                 LEFT JOIN staff_companies sc ON sc.staff_id = s.id
                 LEFT JOIN companies c ON c.id = COALESCE(sc.company_id, s.company_id)
                 ${salesWhere.sql}
             ) company_sales
             WHERE company_id IS NOT NULL
             GROUP BY company_id, company_name
             ORDER BY total_sales DESC, company_name ASC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    static async getCompanyMonthlySales(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const [rows] = await db.execute(
            `SELECT period, company_id, company_name,
                    COALESCE(SUM(price), 0) AS total_sales,
                    COUNT(*) AS count
             FROM (
                 SELECT DISTINCT ss.id AS sale_id,
                        DATE_FORMAT(ss.sale_date, '%Y-%m') AS period,
                        ss.price,
                        c.id AS company_id,
                        c.name AS company_name
                 FROM staff_sales ss
                 LEFT JOIN staff s ON s.id = ss.staff_id
                 LEFT JOIN staff_companies sc ON sc.staff_id = s.id
                 LEFT JOIN companies c ON c.id = COALESCE(sc.company_id, s.company_id)
                 ${salesWhere.sql}
             ) company_sales
             WHERE company_id IS NOT NULL
             GROUP BY period, company_id, company_name
             ORDER BY period DESC, company_name ASC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    static getUndepositedChequeNotExistsSql() {
        return `NOT EXISTS (
                   SELECT 1
                   FROM bank_deposits bd
                   WHERE bd.deposit_mode = 'cheque'
                     AND (
                         (
                             TRIM(bd.cheque_no) COLLATE utf8mb4_unicode_ci = TRIM(sp.reference_no) COLLATE utf8mb4_unicode_ci
                             OR TRIM(bd.cheque_no) COLLATE utf8mb4_unicode_ci LIKE CONCAT(TRIM(sp.reference_no) COLLATE utf8mb4_unicode_ci, ' (%')
                         )
                         OR (
                             JSON_VALID(bd.cash_details)
                             AND EXISTS (
                                 SELECT 1
                                 FROM JSON_TABLE(
                                     bd.cash_details,
                                     '$.cheques[*]' COLUMNS (
                                         payment_id INT PATH '$.paymentId' NULL ON EMPTY NULL ON ERROR,
                                         cheque_no VARCHAR(100) PATH '$.chequeNo' NULL ON EMPTY NULL ON ERROR
                                     )
                                 ) deposited_cheque
                                 WHERE deposited_cheque.payment_id = sp.id
                                    OR TRIM(deposited_cheque.cheque_no) COLLATE utf8mb4_unicode_ci = TRIM(sp.reference_no) COLLATE utf8mb4_unicode_ci
                             )
                         )
                     )
               )`;
    }

    static getUndepositedUpiNotExistsSql() {
        return `NOT EXISTS (
                   SELECT 1
                   FROM bank_deposits bd
                   WHERE bd.deposit_mode = 'upi'
                     AND (
                         (
                             TRIM(bd.cheque_no) COLLATE utf8mb4_unicode_ci = TRIM(ss.invoice_number) COLLATE utf8mb4_unicode_ci
                             OR TRIM(bd.cheque_no) COLLATE utf8mb4_unicode_ci LIKE CONCAT(TRIM(ss.invoice_number) COLLATE utf8mb4_unicode_ci, ' (%')
                         )
                         OR (
                             JSON_VALID(bd.cash_details)
                             AND EXISTS (
                                 SELECT 1
                                 FROM JSON_TABLE(
                                     bd.cash_details,
                                     '$.upis[*]' COLUMNS (
                                         payment_id INT PATH '$.paymentId' NULL ON EMPTY NULL ON ERROR,
                                         invoice_number VARCHAR(100) PATH '$.invoiceNumber' NULL ON EMPTY NULL ON ERROR
                                     )
                                 ) deposited_upi
                                 WHERE deposited_upi.payment_id = sp.id
                                    OR TRIM(deposited_upi.invoice_number) COLLATE utf8mb4_unicode_ci = TRIM(ss.invoice_number) COLLATE utf8mb4_unicode_ci
                             )
                         )
                     )
               )`;
    }

    static async getUpiPaymentsForDeposit({ search = '', paymentDate = '', companyId = null } = {}) {
        const conditions = ["sp.payment_mode = 'upi'", ReportModel.getUndepositedUpiNotExistsSql()];
        const params = [];
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);

        if (paymentDate && String(paymentDate).trim()) {
            const normalizedPaymentDate = String(paymentDate).trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedPaymentDate)) {
                throw new Error('Payment date must be in YYYY-MM-DD format.');
            }
            conditions.push('sp.payment_date = ?');
            params.push(normalizedPaymentDate);
        }

        if (search && String(search).trim()) {
            conditions.push('(TRIM(ss.invoice_number) LIKE ? OR TRIM(sp.reference_no) LIKE ? OR sc.outlet_name LIKE ?)');
            const term = `%${String(search).trim()}%`;
            params.push(term, term, term);
        }
        if (companyFilter.sql) {
            conditions.push(companyFilter.sql.replace(/^ AND /, ''));
            params.push(...companyFilter.params);
        }

        const [rows] = await db.execute(
            `SELECT sp.id, sp.sale_id,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS payment_date,
                    sp.reference_no, sp.amount,
                    ss.invoice_number, sc.outlet_name, sc.outlet_erp_id, s.name AS staff_name
             FROM sale_payments sp
             JOIN staff_sales ss ON sp.sale_id = ss.id
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             WHERE ${conditions.join(' AND ')}
             ORDER BY sp.payment_date DESC, sp.id DESC
             LIMIT 1000`,
            params
        );
        return toNumberRows(rows);
    }

    // Cheques to take to the bank, aliased "sp" for the queries below. Uncleared cheques come from
    // Cheque Settlement with a negative id, so a bank deposit never confuses them with a payment id.
    // Cheques settled there have already cleared; other sale_payments cheques predate it.
    static BANK_CHEQUES_SQL = `(
        SELECT id, sale_id, payment_date, reference_date, reference_no, amount
        FROM sale_payments WHERE payment_mode = 'cheque' AND cheque_settlement_id IS NULL
        UNION ALL
        SELECT -id, sale_id, collected_date, cheque_date, cheque_no, amount
        FROM cheque_settlements WHERE status = 'pending'
    )`;

    static async getPendingCheques({ search = '', storeName = '', alarmOnly = true, dueByToday = false, companyId = null } = {}) {
        const conditions = [ReportModel.getUndepositedChequeNotExistsSql()];
        const params = [];
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);

        if (dueByToday) {
            conditions.push('sp.reference_date <= CURDATE()');
        } else if (alarmOnly) {
            conditions.push('sp.reference_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 2 DAY)');
        }
        if (search && String(search).trim()) {
            conditions.push('TRIM(sp.reference_no) LIKE ?');
            params.push(`%${String(search).trim()}%`);
        }
        if (storeName && String(storeName).trim()) {
            conditions.push('sc.outlet_name LIKE ?');
            params.push(`%${String(storeName).trim()}%`);
        }
        if (companyFilter.sql) {
            conditions.push(companyFilter.sql.replace(/^ AND /, ''));
            params.push(...companyFilter.params);
        }

        const [rows] = await db.execute(
            `SELECT sp.id, sp.sale_id,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS payment_date,
                    DATE_FORMAT(sp.reference_date, '%Y-%m-%d') AS deposit_date,
                    sp.reference_no, sp.amount,
                    ss.invoice_number, sc.outlet_name, sc.outlet_erp_id, s.name AS staff_name,
                    CASE
                        WHEN sp.reference_date < CURDATE()
                            THEN 'missed'
                        WHEN sp.reference_date = CURDATE()
                            THEN 'due_today'
                        WHEN sp.reference_date BETWEEN DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND DATE_ADD(CURDATE(), INTERVAL 2 DAY)
                            THEN 'alarm'
                        ELSE 'upcoming'
                    END AS report_status
             FROM ${ReportModel.BANK_CHEQUES_SQL} sp
             JOIN staff_sales ss ON sp.sale_id = ss.id
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             WHERE ${conditions.join(' AND ')}
             ORDER BY sp.reference_date ASC, sp.id DESC`,
            params
        );
        return toNumberRows(rows);
    }

    static async getChequeReports(startDate, endDate) {
        const dateWhere = ReportModel.buildDateWhere('sp.reference_date', startDate, endDate);
        const [rows] = await db.execute(
            `SELECT sp.id, sp.sale_id,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS payment_date,
                    DATE_FORMAT(sp.reference_date, '%Y-%m-%d') AS deposit_date,
                    sp.reference_no, sp.amount,
                    ss.invoice_number, sc.outlet_name, sc.outlet_erp_id, s.name AS staff_name,
                    CASE
                        WHEN sp.reference_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 2 DAY)
                            THEN 'alarm'
                        WHEN sp.reference_date <= CURDATE()
                            THEN 'clearing_done'
                        ELSE 'bank_submitted'
                    END AS report_status
             FROM ${ReportModel.BANK_CHEQUES_SQL} sp
             JOIN staff_sales ss ON sp.sale_id = ss.id
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} ${ReportModel.getUndepositedChequeNotExistsSql()}
             ORDER BY sp.reference_date ASC, sp.id DESC`,
            dateWhere.params
        );
        return toNumberRows(rows);
    }

    static async getDuesReport() {
        const [rows] = await db.execute(
            `SELECT sp.id, sp.sale_id, sp.amount AS credit_amount,
                    DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS credit_date,
                    sp.credit_days,
                    DATE_FORMAT(DATE_ADD(sp.payment_date, INTERVAL COALESCE(sp.credit_days, 0) DAY), '%Y-%m-%d') AS due_date,
                    DATEDIFF(CURDATE(), sp.payment_date) AS credit_age_days,
                    DATEDIFF(CURDATE(), DATE_ADD(sp.payment_date, INTERVAL COALESCE(sp.credit_days, 0) DAY)) AS overdue_days,
                    ss.invoice_number, ss.balance_amount,
                    sc.outlet_name, sc.outlet_erp_id, s.name AS staff_name
             FROM sale_payments sp
             JOIN staff_sales ss ON sp.sale_id = ss.id
             LEFT JOIN staff_counters sc ON ss.outlet_id = sc.id
             LEFT JOIN staff s ON ss.staff_id = s.id
             WHERE sp.payment_mode = 'credit'
               AND ss.balance_amount > 0
               AND DATEDIFF(CURDATE(), sp.payment_date) BETWEEN 1 AND 30
             ORDER BY credit_age_days DESC, sp.payment_date ASC`
        );
        return toNumberRows(rows);
    }

    static async getCreditDuesSummary(companyId = null) {
        const companyFilter = ReportModel.buildSalesCompanyFilter(companyId);
        const [[row]] = await db.execute(
            `SELECT COALESCE(SUM(sp.amount), 0) AS total_credit_dues,
                    COUNT(*) AS credit_dues_count
             FROM sale_payments sp
             JOIN staff_sales ss ON sp.sale_id = ss.id
             WHERE sp.payment_mode = 'credit'
               AND ss.balance_amount > 0${companyFilter.sql}`,
            companyFilter.params
        );

        return {
            total_credit_dues: parseFloat(row.total_credit_dues) || 0,
            credit_dues_count: Number(row.credit_dues_count) || 0,
        };
    }

    static async getStaffCollectionByDate(startDate, endDate, staffId = null) {
        const dateWhere = ReportModel.buildDateWhere('sp.payment_date', startDate, endDate);
        const staffFilter = ReportModel.buildOutletStaffFilter(staffId);
        const [rows] = await db.execute(
            `SELECT DATE_FORMAT(sp.payment_date, '%Y-%m-%d') AS collection_date,
                    outlet_staff.id AS staff_id,
                    COALESCE(outlet_staff.name, 'Unassigned') AS staff_name,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'cash' THEN sp.amount ELSE 0 END), 0) AS cash_amount,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'upi' THEN sp.amount ELSE 0 END), 0) AS upi_amount,
                    COALESCE(SUM(CASE WHEN sp.payment_mode = 'cheque' THEN sp.amount ELSE 0 END), 0) AS cheque_amount,
                    COALESCE(SUM(sp.amount), 0) AS total_amount
             FROM sale_payments sp
             JOIN staff_sales ss ON ss.id = sp.sale_id
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             LEFT JOIN staff outlet_staff ON outlet_staff.id = ${OUTLET_STAFF_ON_PAYMENT_DATE}
             ${dateWhere.sql ? `${dateWhere.sql} AND` : 'WHERE'} sp.payment_mode IN ('cash', 'upi', 'cheque')${staffFilter.sql}
             GROUP BY collection_date, outlet_staff.id, outlet_staff.name
             ORDER BY collection_date DESC, staff_name ASC`,
            [...dateWhere.params, ...staffFilter.params]
        );
        return toNumberRows(rows);
    }

    static async getDeliveredCancellationDetails(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const statusClause = salesWhere.sql ? ' AND' : 'WHERE';
        const [rows] = await db.execute(
            `SELECT ss.id AS sale_id,
                    ss.sticker_number,
                    ss.invoice_number,
                    ss.sale_date,
                    ss.price,
                    cancelled.cancelled_amount,
                    GREATEST(ss.price - cancelled.cancelled_amount, 0) AS effective_price
             FROM staff_sales ss
             INNER JOIN (
                 SELECT sale_id, SUM(amount) AS cancelled_amount
                 FROM order_cancellations
                 GROUP BY sale_id
                 HAVING SUM(amount) > 0
             ) cancelled ON cancelled.sale_id = ss.id
             ${salesWhere.sql}${statusClause} ss.packaging_status = 'delivered'
             ORDER BY ss.sale_date DESC, ss.id DESC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    static async getDeliveredOutstandingDetails(startDate, endDate, companyId = null, staffId = null) {
        const salesWhere = ReportModel.buildSalesWhere('ss', startDate, endDate, companyId, staffId);
        const statusClause = salesWhere.sql ? ' AND' : 'WHERE';
        const [rows] = await db.execute(
            `SELECT ss.id AS sale_id, ss.sticker_number, ss.invoice_number, ss.sale_date,
                    ss.price, COALESCE(cancelled.cancelled_amount, 0) AS cancelled_amount,
                    GREATEST(ss.price + ss.bounce_charges - COALESCE(cancelled.cancelled_amount, 0), 0) AS effective_price,
                    COALESCE(pay.collection_amount, 0) AS collection_amount,
                    LEAST(
                        GREATEST(ss.price + ss.bounce_charges - COALESCE(cancelled.cancelled_amount, 0) - COALESCE(pay.collection_amount, 0), 0),
                        COALESCE(credit.credit_balance, 0)
                    ) AS credit_amount,
                    GREATEST(
                        ss.price + ss.bounce_charges - COALESCE(cancelled.cancelled_amount, 0) - COALESCE(pay.collection_amount, 0)
                        - LEAST(
                            GREATEST(ss.price + ss.bounce_charges - COALESCE(cancelled.cancelled_amount, 0) - COALESCE(pay.collection_amount, 0), 0),
                            COALESCE(credit.credit_balance, 0)
                        ), 0
                    ) AS outstanding_amount,
                    CASE WHEN COALESCE(pay.payment_count, 0) = 0 THEN 'no_payment'
                         ELSE 'payment_updated' END AS category
             FROM staff_sales ss
             LEFT JOIN (
                 SELECT sale_id, COUNT(*) AS payment_count,
                        SUM(CASE WHEN payment_mode IN ('cash', 'upi', 'cheque') THEN amount ELSE 0 END) AS collection_amount
                 FROM sale_payments GROUP BY sale_id
             ) pay ON pay.sale_id = ss.id
             LEFT JOIN (
                 SELECT cp.sale_id,
                        SUM(GREATEST(cp.amount - COALESCE(repayments.paid_amount, 0), 0)) AS credit_balance
                 FROM sale_payments cp
                 LEFT JOIN (
                     SELECT parent_credit_payment_id, SUM(amount) AS paid_amount
                     FROM sale_payments
                     WHERE parent_credit_payment_id IS NOT NULL
                       AND payment_mode IN ('cash', 'upi', 'cheque')
                     GROUP BY parent_credit_payment_id
                 ) repayments ON repayments.parent_credit_payment_id = cp.id
                 WHERE cp.payment_mode = 'credit'
                 GROUP BY cp.sale_id
             ) credit ON credit.sale_id = ss.id
             LEFT JOIN (
                 SELECT sale_id, SUM(amount) AS cancelled_amount
                 FROM order_cancellations GROUP BY sale_id
             ) cancelled ON cancelled.sale_id = ss.id
             ${salesWhere.sql}${statusClause} ss.packaging_status = 'delivered'
             HAVING outstanding_amount > 0
             ORDER BY category, outstanding_amount DESC, ss.id DESC`,
            salesWhere.params
        );
        return toNumberRows(rows);
    }

    // Pending-cheque list for the dashboard: the undeposited-cheque check scans bank_deposits JSON for
    // every cheque (~1.5s), and the dashboard polls every 8s, so keep the result for a short time.
    static pendingChequeCache = new Map();

    static async getPendingChequesCached(companyId) {
        const key = String(companyId || 'all');
        const hit = ReportModel.pendingChequeCache.get(key);
        if (hit && hit.expires > Date.now()) return hit.promise;
        const promise = ReportModel.getPendingCheques({ alarmOnly: false, companyId });
        ReportModel.pendingChequeCache.set(key, { promise, expires: Date.now() + 60 * 1000 });
        promise.catch(() => ReportModel.pendingChequeCache.delete(key));
        return promise;
    }

    // sections: optional list of keys to compute (e.g. ['summary', 'salesByPeriod']).
    // Empty / missing = every section, which keeps older callers unchanged.
    static async getReports(startDate, endDate, filters = {}) {
        const companyId = filters.companyId || null;
        const staffId = filters.staffId || null;
        const sections = Array.isArray(filters.sections) && filters.sections.length ? new Set(filters.sections) : null;
        const jobs = {
            summary: () => ReportModel.getSummary(startDate, endDate, companyId, staffId),
            collectionByMode: () => ReportModel.getCollectionByMode(startDate, endDate, staffId, companyId),
            collectionByCollector: () => ReportModel.getCollectionByCollector(startDate, endDate, staffId, companyId),
            collectionDetails: () => ReportModel.getCollectionDetails(startDate, endDate, staffId, companyId),
            todayCollection: () => ReportModel.getTodayCollection(startDate, endDate, companyId),
            todayCollectionDetails: () => ReportModel.getTodayCollectionDetails(startDate, endDate, companyId),
            monthlyCollection: () => ReportModel.getMonthlyCollection(startDate, endDate),
            yearlyCollection: () => ReportModel.getYearlyCollection(startDate, endDate),
            salesByPeriod: () => ReportModel.getSalesByPeriod(startDate, endDate, companyId, staffId),
            chequeReports: () => ReportModel.getChequeReports(startDate, endDate),
            pendingChequeReports: () => (sections
                ? ReportModel.getPendingChequesCached(companyId)
                : ReportModel.getPendingCheques({ alarmOnly: false, companyId })),
            duesReport: () => ReportModel.getDuesReport(),
            creditDuesSummary: () => ReportModel.getCreditDuesSummary(companyId),
            staffSalesSummary: () => ReportModel.getStaffSalesSummary(startDate, endDate, companyId, staffId),
            staffMonthlySales: () => ReportModel.getStaffMonthlySales(startDate, endDate, companyId, staffId),
            companySalesSummary: () => ReportModel.getCompanySalesSummary(startDate, endDate, companyId, staffId),
            companyMonthlySales: () => ReportModel.getCompanyMonthlySales(startDate, endDate, companyId, staffId),
            staffCollectionByDate: () => ReportModel.getStaffCollectionByDate(startDate, endDate, staffId),
            deliveredCancellationDetails: () => ReportModel.getDeliveredCancellationDetails(startDate, endDate, companyId, staffId),
            deliveredOutstandingDetails: () => ReportModel.getDeliveredOutstandingDetails(startDate, endDate, companyId, staffId),
            todayCollectionSplit: () => ReportModel.getTodayCollectionSplit(startDate, endDate, companyId),
            pendingChequeCollection: () => ReportModel.getPendingChequeCollection(startDate, endDate, staffId, companyId),
            todayCollectionEntries: () => ReportModel.getTodayCollectionEntries(startDate, endDate, companyId),
            billRangeSummary: () => ReportModel.getBillRangeSummary(startDate, endDate, companyId, staffId, 'bill'),
            creditRangeSummary: () => ReportModel.getBillRangeSummary(startDate, endDate, companyId, staffId, 'credit'),
        };
        const keys = Object.keys(jobs).filter((key) => !sections || sections.has(key));
        const results = await Promise.all(keys.map((key) => jobs[key]()));
        return Object.fromEntries(keys.map((key, index) => [key, results[index]]));
    }
}

export default ReportModel;
