import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../config/db.js';
import CompanyModel from '../models/companyModel.js';
import { encryptPassword } from '../utils/passwordCipher.js';
import { takeFromLots } from '../utils/stockLots.js';
import { checkMobileLogin, distributorStock, MOBILE_TOKEN_EXPIRES_IN } from './distributorPortalController.js';
import { pricesOf } from './distributorOrderController.js';
import { companyStock } from './dmsSalesController.js';

// Sales Portal (../sales-portal): a sales person made on DMS Sales > Sales Persons works for the
// distributors assigned to them: orders from the company (approved by the office like the
// distributor's own orders), main stock, the distributor's stock and ledger, and sales to the
// distributor's outlets, which come off the distributor's stock.

const SECRET = process.env.JWT_SECRET || 'super_secret_key_12345';

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sendError = (res, error, fallback) => {
    if (!error.statusCode) console.error(fallback, error);
    return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : fallback });
};
const num = (v) => Number(v) || 0;
const money = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
const parseId = (value) => {
    const n = Number.parseInt(value, 10);
    return Number.isInteger(n) && n > 0 ? n : null;
};
const isoDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : null);
const erpKey = (value) => String(value || '').trim().toLowerCase();
const personOf = (p) => ({ id: p.id, loginId: p.login_id, name: p.name, phone: p.contact_no, companyName: p.company_name });
const todayIst = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

// POST /api/sales-portal/mobile/login { loginId, password }: Bawarchee app sign-in, like the
// distributors' (no CAPTCHA, own lockout). The token has the same shape as the main site's.
export const mobileLogin = async (req, res) => {
    try {
        const p = await checkMobileLogin(req, async (loginId) => {
            const [rows] = await db.execute(
                `SELECT p.id, p.login_id, p.name, p.contact_no, p.password_hash, p.is_active, c.name AS company_name
                 FROM sales_persons p LEFT JOIN companies c ON c.id = p.company_id WHERE p.login_id = ?`,
                [loginId]
            );
            return rows[0];
        });
        const token = jwt.sign(
            { id: p.id, salesPersonId: p.id, loginId: p.login_id, role: 'sales_person', client: 'mobile' },
            SECRET,
            { expiresIn: MOBILE_TOKEN_EXPIRES_IN }
        );
        return res.json({ message: 'Login successful', token, profile: personOf(p) });
    } catch (error) {
        return sendError(res, error, 'Unable to sign in.');
    }
};

// Every route: a valid main-site token of an active sales person.
export const requireSalesPerson = async (req, res, next) => {
    try {
        const header = String(req.headers.authorization || '');
        const token = header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!token) throw httpError(401, 'Please sign in.');
        let decoded;
        try {
            decoded = jwt.verify(token, SECRET);
        } catch {
            throw httpError(401, 'Your session has ended. Please sign in again.');
        }
        if (decoded.role !== 'sales_person' || !decoded.salesPersonId) throw httpError(403, 'This portal is for sales persons only.');
        const [rows] = await db.execute(
            `SELECT p.id, p.login_id, p.name, p.contact_no, p.is_active, c.name AS company_name
             FROM sales_persons p LEFT JOIN companies c ON c.id = p.company_id WHERE p.id = ?`,
            [decoded.salesPersonId]
        );
        if (!rows.length || !Number(rows[0].is_active)) throw httpError(401, 'This account is inactive. Please contact the company.');
        req.salesPerson = rows[0];
        return next();
    } catch (error) {
        return sendError(res, error, 'Unable to check the session.');
    }
};

// /d/:distributorId/...: only a distributor assigned to this sales person. Sets req.distributorId,
// so the Distributor Portal's own handlers (orders, ledger, stock) can be used as they are.
export const requireAssignedDistributor = async (req, res, next) => {
    try {
        const distributorId = parseId(req.params.distributorId);
        const [rows] = await db.execute(
            `SELECT d.id, d.is_active FROM sales_person_distributors l JOIN distributors d ON d.id = l.distributor_id
             WHERE l.sales_person_id = ? AND l.distributor_id = ?`,
            [req.salesPerson.id, distributorId || 0]
        );
        if (!rows.length) throw httpError(403, 'This distributor is not assigned to you.');
        if (!Number(rows[0].is_active)) throw httpError(403, 'This distributor is inactive. Please contact the company.');
        req.distributorId = rows[0].id;
        return next();
    } catch (error) {
        return sendError(res, error, 'Unable to open the distributor.');
    }
};

// GET /api/sales-portal/me: the login and its distributors, with what each one owes.
export const me = async (req, res) => {
    try {
        const p = req.salesPerson;
        const [distributors] = await db.execute(
            `SELECT d.id, d.login_id, d.distributor_name, d.city, d.contact_no,
                    COALESCE((SELECT SUM(s.balance_amount) FROM dms_sales s
                              WHERE s.buyer_type = 'distributor' AND s.distributor_id = d.id AND s.status = 'active'), 0) AS balance
             FROM sales_person_distributors l JOIN distributors d ON d.id = l.distributor_id
             WHERE l.sales_person_id = ? AND d.is_active = 1 ORDER BY d.distributor_name`,
            [p.id]
        );
        return res.json({
            salesPerson: personOf(p),
            distributors: distributors.map((d) => ({
                id: d.id, loginId: d.login_id, name: d.distributor_name, city: d.city, phone: d.contact_no, balance: money(d.balance),
            })),
        });
    } catch (error) {
        return sendError(res, error, 'Unable to load your account.');
    }
};

export const changePassword = async (req, res) => {
    try {
        const next = String(req.body?.newPassword || '');
        if (next.length < 6) throw httpError(400, 'The new password needs at least 6 characters.');
        const [[row]] = await db.execute('SELECT password_hash FROM sales_persons WHERE id = ?', [req.salesPerson.id]);
        if (!(await bcrypt.compare(String(req.body?.currentPassword || ''), row.password_hash || ''))) {
            throw httpError(400, 'The current password is wrong.');
        }
        await db.execute('UPDATE sales_persons SET password_hash = ?, password_encrypted = ? WHERE id = ?', [
            await bcrypt.hash(next, 10), encryptPassword(next), req.salesPerson.id,
        ]);
        return res.json({ message: 'Password changed.' });
    } catch (error) {
        return sendError(res, error, 'Unable to change the password.');
    }
};

// ---- sales to the distributor's outlets ----

const SALE_SQL = `
    SELECT s.id, s.sale_number, DATE_FORMAT(s.sale_date, '%Y-%m-%d') AS sale_date, s.outlet_id, s.outlet_name, s.outlet_code,
           s.outlet_area, s.item_count, s.total_qty, s.taxable_amount, s.gst_amount, s.total_amount, s.remarks, s.status,
           s.cancel_reason, s.sales_person_id, s.created_by_name
    FROM distributor_outlet_sales s`;

// GET .../outlet-sale-items: what the distributor has left, with the company's retail price as a suggestion.
export const outletSaleItems = async (req, res) => {
    try {
        const items = (await distributorStock(req.distributorId)).filter((item) => item.qty > 0);
        const [[d]] = await db.execute('SELECT company_id FROM distributors WHERE id = ?', [req.distributorId]);
        const company = d?.company_id ? await CompanyModel.getById(d.company_id) : null;
        let main = new Map();
        try {
            if (company) main = await companyStock(company);
        } catch (error) {
            if (!error.statusCode) throw error; // no company stock uploaded: no suggested prices
        }
        return res.json({
            items: items.map((item) => {
                const product = main.get(erpKey(item.productErpId));
                return {
                    productErpId: item.productErpId, itemCode: item.itemCode, productName: item.productName, variantName: item.variantName,
                    available: item.qty, gstPercent: item.gstPercent, lots: item.lots,
                    suggestedRate: product && num(product.retail_price) > 0 ? pricesOf(product).retailPrice : null,
                };
            }),
        });
    } catch (error) {
        return sendError(res, error, 'Unable to load the items.');
    }
};

// GET .../outlet-sales?from&to
export const listOutletSales = async (req, res) => {
    try {
        const where = ['s.distributor_id = ?'];
        const params = [req.distributorId];
        const from = isoDate(req.query.from);
        const to = isoDate(req.query.to);
        if (from) { where.push('s.sale_date >= ?'); params.push(from); }
        if (to) { where.push('s.sale_date <= ?'); params.push(to); }
        const [rows] = await db.execute(`${SALE_SQL} WHERE ${where.join(' AND ')} ORDER BY s.id DESC LIMIT 500`, params);
        const [items] = rows.length
            ? await db.query(
                `SELECT sale_id, product_erp_id, product_name, variant_name, mrp, batch_number,
                        DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date, qty, rate_before_gst, gst_percent, amount
                 FROM distributor_outlet_sale_items WHERE sale_id IN (?) ORDER BY id`,
                [rows.map((r) => r.id)]
            )
            : [[]];
        return res.json({
            sales: rows.map(({ sales_person_id: owner, ...r }) => ({
                ...r,
                can_cancel: r.status === 'active' && owner === req.salesPerson.id,
                items: items.filter((i) => i.sale_id === r.id),
            })),
        });
    } catch (error) {
        return sendError(res, error, 'Unable to load the sales.');
    }
};

// POST .../outlet-sales { outletId, items: [{ productErpId, qty, rate }], remarks, clientKey }
// rate is per piece before GST. Sold from the lot that expires first. Always today's date.
export const createOutletSale = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const clientKey = String(req.body?.clientKey || '');
        if (!/^[\w-]{16,64}$/.test(clientKey)) throw httpError(400, 'Please reload the page and try again.');
        const wanted = new Map();
        for (const line of Array.isArray(req.body?.items) ? req.body.items : []) {
            const key = erpKey(line?.productErpId);
            const qty = Number(line?.qty);
            const rate = Number(line?.rate);
            if (!key || !Number.isInteger(qty) || qty <= 0) throw httpError(400, 'Enter a whole number of pieces for every item.');
            if (!Number.isFinite(rate) || rate <= 0 || rate > 9999999) throw httpError(400, `Enter a rate for ${line.productErpId}.`);
            if (wanted.has(key)) throw httpError(400, `${line.productErpId} is on the sale twice.`);
            wanted.set(key, { qty, rate: Math.round(rate * 10000) / 10000 });
        }
        if (!wanted.size) throw httpError(400, 'Add at least one item.');
        if (wanted.size > 300) throw httpError(400, 'A sale can have at most 300 items.');

        await connection.beginTransaction();
        // One sale at a time per distributor, so two sales can't take the same pieces.
        await connection.execute('SELECT id FROM distributors WHERE id = ? FOR UPDATE', [req.distributorId]);
        // The same sale sent twice (double tap, slow network): answer with the saved one.
        const [[saved]] = await connection.execute(
            'SELECT sale_number FROM distributor_outlet_sales WHERE sales_person_id = ? AND client_key = ?',
            [req.salesPerson.id, clientKey]
        );
        if (saved) {
            await connection.rollback();
            return res.json({ message: `Sale ${saved.sale_number} is already saved.` });
        }
        const [[outlet]] = await connection.execute(
            'SELECT id, outlet_code, outlet_name, area, is_active FROM distributor_outlets WHERE id = ? AND distributor_id = ?',
            [parseId(req.body?.outletId) || 0, req.distributorId]
        );
        if (!outlet) throw httpError(400, 'Choose an outlet of this distributor.');
        if (!Number(outlet.is_active)) throw httpError(400, `${outlet.outlet_name} is inactive.`);

        const stock = new Map((await distributorStock(req.distributorId, connection)).map((item) => [erpKey(item.productErpId), item]));
        const rows = [];
        for (const [key, { qty, rate }] of wanted) {
            const item = stock.get(key);
            const name = item?.variantName || item?.productName || key.toUpperCase();
            if (!item || item.qty < qty) throw httpError(409, `Not enough stock of ${name}: ${Math.max(0, item?.qty || 0)} pcs left.`);
            const lots = item.lots.filter((lot) => lot.qty > 0).map((lot) => ({ ...lot, pcs: lot.qty }))
                .sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999') || num(a.mrp) - num(b.mrp));
            const { taken, short } = takeFromLots(lots, qty);
            if (short > 0) throw httpError(409, `Not enough stock of ${name}.`);
            const factor = 1 + item.gstPercent / 100;
            for (const { lot, qty: pcs } of taken) {
                const amount = money(pcs * money(rate * factor));
                rows.push({ item, lot, pcs, rate, amount, taxable: money(amount / factor) });
            }
        }
        const total = money(rows.reduce((t, r) => t + r.amount, 0));
        const taxable = money(rows.reduce((t, r) => t + r.taxable, 0));
        const [result] = await connection.execute(
            `INSERT INTO distributor_outlet_sales
                (distributor_id, outlet_id, outlet_code, outlet_name, outlet_area, sale_date, item_count, total_qty, taxable_amount,
                 gst_amount, total_amount, remarks, sales_person_id, created_by_name, client_key)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                req.distributorId, outlet.id, outlet.outlet_code, outlet.outlet_name, outlet.area, todayIst(), wanted.size,
                rows.reduce((t, r) => t + r.pcs, 0), taxable, money(total - taxable), total,
                String(req.body?.remarks || '').trim().slice(0, 1000) || null, req.salesPerson.id, req.salesPerson.name, clientKey,
            ]
        );
        const saleNumber = `DOS${String(result.insertId).padStart(6, '0')}`;
        await connection.execute('UPDATE distributor_outlet_sales SET sale_number = ? WHERE id = ?', [saleNumber, result.insertId]);
        await connection.query(
            `INSERT INTO distributor_outlet_sale_items
                (sale_id, product_erp_id, product_name, variant_name, mrp, batch_number, expiry_date, qty, rate_before_gst, gst_percent, amount)
             VALUES ?`,
            [rows.map(({ item, lot, pcs, rate, amount }) => [
                result.insertId, item.productErpId, item.productName, item.variantName, lot.mrp, lot.batchNumber, lot.expiryDate,
                pcs, rate, item.gstPercent, amount,
            ])]
        );
        await connection.commit();
        return res.status(201).json({ message: `Sale ${saleNumber} saved for ${outlet.outlet_name}.` });
    } catch (error) {
        await connection.rollback().catch(() => {});
        return sendError(res, error, 'Unable to save the sale.');
    } finally {
        connection.release();
    }
};

// POST .../outlet-sales/:id/cancel { reason }: the pieces go back to the distributor's stock.
export const cancelOutletSale = async (req, res) => {
    try {
        const reason = String(req.body?.reason || '').trim().slice(0, 500);
        if (!reason) throw httpError(400, 'Enter the reason.');
        const [result] = await db.execute(
            `UPDATE distributor_outlet_sales SET status = 'cancelled', cancel_reason = ?
             WHERE id = ? AND distributor_id = ? AND sales_person_id = ? AND status = 'active'`,
            [reason, parseId(req.params.id) || 0, req.distributorId, req.salesPerson.id]
        );
        if (!result.affectedRows) throw httpError(409, 'Only your own active sale can be cancelled.');
        return res.json({ message: 'Sale cancelled. The stock is back with the distributor.' });
    } catch (error) {
        return sendError(res, error, 'Unable to cancel the sale.');
    }
};
