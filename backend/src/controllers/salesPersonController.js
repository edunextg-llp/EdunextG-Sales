import bcrypt from 'bcryptjs';
import db from '../config/db.js';
import { decryptPassword, encryptPassword } from '../utils/passwordCipher.js';
import { generateDistributorPassword } from './distributorController.js';

// DMS Sales > Sales Persons (admin only). A sales person signs in on the main sign-in page and
// uses the Sales Portal (../sales-portal). The admin chooses the company and which of its
// distributors the login may work for (salesPortalController checks this on every request).
// The password is kept like a distributor's: a bcrypt hash and an encrypted copy for the admin.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sendError = (res, error, fallback) => {
    if (!error.statusCode) console.error(fallback, error);
    return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : fallback });
};
const parseId = (value) => {
    const n = Number.parseInt(value, 10);
    return Number.isInteger(n) && n > 0 ? n : null;
};

const formatLoginId = (id) => `BFPSP${String(id).padStart(3, '0')}`;

async function listRows(id = null) {
    const [rows] = await db.execute(
        `SELECT p.id, p.login_id, p.name, p.contact_no, p.company_id, c.name AS company_name, c.type AS company_type, p.is_active,
                DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM sales_persons p LEFT JOIN companies c ON c.id = p.company_id
         ${id ? 'WHERE p.id = ?' : ''} ORDER BY p.id DESC`,
        id ? [id] : []
    );
    const [links] = await db.execute(
        `SELECT l.sales_person_id, d.id, d.login_id, d.distributor_name
         FROM sales_person_distributors l JOIN distributors d ON d.id = l.distributor_id
         ${id ? 'WHERE l.sales_person_id = ?' : ''} ORDER BY d.distributor_name`,
        id ? [id] : []
    );
    return rows.map((row) => ({
        ...row,
        is_active: Number(row.is_active) === 1,
        distributors: links.filter((l) => l.sales_person_id === row.id).map(({ sales_person_id: _id, ...d }) => d),
    }));
}

const mustFind = async (value) => {
    const id = parseId(value);
    const [row] = id ? await listRows(id) : [];
    if (!row) throw httpError(404, 'Sales person not found.');
    return row;
};

// Name, mobile and the distributors, which must all belong to the company.
async function readForm(body, companyId) {
    const name = String(body?.name || '').trim().slice(0, 255);
    const contactNo = String(body?.contactNo || '').replace(/\D/g, '');
    if (!name) throw httpError(400, 'Enter the name.');
    if (!/^\d{10}$/.test(contactNo)) throw httpError(400, 'Enter a 10-digit mobile number.');
    const ids = [...new Set((Array.isArray(body?.distributorIds) ? body.distributorIds : []).map(parseId).filter(Boolean))];
    if (!ids.length) throw httpError(400, 'Choose at least one distributor.');
    const [found] = await db.query('SELECT id FROM distributors WHERE company_id = ? AND id IN (?)', [companyId, ids]);
    if (found.length !== ids.length) throw httpError(400, 'Choose distributors of this company only.');
    return { name, contactNo, ids };
}

const saveLinks = async (connection, salesPersonId, ids) => {
    await connection.execute('DELETE FROM sales_person_distributors WHERE sales_person_id = ?', [salesPersonId]);
    await connection.query('INSERT INTO sales_person_distributors (sales_person_id, distributor_id) VALUES ?', [ids.map((id) => [salesPersonId, id])]);
};

export const listSalesPersons = async (_req, res) => {
    try {
        return res.json({ salesPersons: await listRows() });
    } catch (error) {
        return sendError(res, error, 'Unable to load sales persons.');
    }
};

export const createSalesPerson = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const companyId = parseId(req.body?.companyId);
        if (!companyId) throw httpError(400, 'Select a company.');
        const form = await readForm(req.body, companyId);
        const password = generateDistributorPassword();
        const hash = await bcrypt.hash(password, 10);
        await connection.beginTransaction();
        const [result] = await connection.execute(
            'INSERT INTO sales_persons (name, contact_no, company_id, password_hash, password_encrypted) VALUES (?, ?, ?, ?, ?)',
            [form.name, form.contactNo, companyId, hash, encryptPassword(password)]
        );
        const loginId = formatLoginId(result.insertId);
        await connection.execute('UPDATE sales_persons SET login_id = ? WHERE id = ?', [loginId, result.insertId]);
        await saveLinks(connection, result.insertId, form.ids);
        await connection.commit();
        return res.set('Cache-Control', 'no-store').status(201).json({
            message: `${form.name} added. Login ID ${loginId}.`,
            credentials: { loginId, password },
        });
    } catch (error) {
        await connection.rollback().catch(() => {});
        return sendError(res, error, 'Unable to add the sales person.');
    } finally {
        connection.release();
    }
};

export const updateSalesPerson = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const person = await mustFind(req.params.id);
        const form = await readForm(req.body, person.company_id);
        await connection.beginTransaction();
        await connection.execute('UPDATE sales_persons SET name = ?, contact_no = ? WHERE id = ?', [form.name, form.contactNo, person.id]);
        await saveLinks(connection, person.id, form.ids);
        await connection.commit();
        return res.json({ message: `${form.name} updated.` });
    } catch (error) {
        await connection.rollback().catch(() => {});
        return sendError(res, error, 'Unable to update the sales person.');
    } finally {
        connection.release();
    }
};

export const getSalesPersonCredentials = async (req, res) => {
    try {
        const person = await mustFind(req.params.id);
        const [[row]] = await db.execute('SELECT password_encrypted FROM sales_persons WHERE id = ?', [person.id]);
        return res.set('Cache-Control', 'no-store').json({
            credentials: { loginId: person.login_id, password: decryptPassword(row.password_encrypted) },
        });
    } catch (error) {
        return sendError(res, error, 'Unable to load the login details.');
    }
};

export const resetSalesPersonPassword = async (req, res) => {
    try {
        const person = await mustFind(req.params.id);
        const password = generateDistributorPassword();
        await db.execute(
            'UPDATE sales_persons SET password_hash = ?, password_encrypted = ? WHERE id = ?',
            [await bcrypt.hash(password, 10), encryptPassword(password), person.id]
        );
        return res.set('Cache-Control', 'no-store').json({
            message: `New password made for ${person.name}.`,
            credentials: { loginId: person.login_id, password },
        });
    } catch (error) {
        return sendError(res, error, 'Unable to make a new password.');
    }
};

export const setSalesPersonActive = async (req, res) => {
    try {
        const person = await mustFind(req.params.id);
        const active = req.body?.isActive === true;
        await db.execute('UPDATE sales_persons SET is_active = ? WHERE id = ?', [active ? 1 : 0, person.id]);
        return res.json({ message: `${person.name} ${active ? 'activated' : 'deactivated'}.` });
    } catch (error) {
        return sendError(res, error, 'Unable to change the sales person.');
    }
};
