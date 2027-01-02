import StaffModel from '../models/staffModel.js';
import { outletErpSuffixForStaff, withOutletErpSuffix } from '../utils/outletErpId.js';
import { resolveCurrentActor } from '../utils/requestContext.js';
import { normalizeAreaName, WEEKDAYS } from '../migrations/migrateAreas.js';

export const createArea = async (req, res) => {
    const name = typeof req.body?.name === 'string' ? normalizeAreaName(req.body.name) : '';
    if (!name || name.length > 255) return res.status(400).json({ error: 'Enter an area name between 1 and 255 characters.' });
    try {
        const holidayDays = req.body?.holidayDays;
        const list = Array.isArray(holidayDays) ? holidayDays : (holidayDays ? String(holidayDays).split(',') : []);
        if (list.some((day) => !WEEKDAYS.some((weekday) => weekday.toLowerCase() === String(day).trim().toLowerCase()))) {
            return res.status(400).json({ error: 'Holiday must be a weekday (Monday to Sunday).' });
        }
        return res.status(201).json(await StaffModel.createArea(name, list));
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This area already exists. Use a different name, such as DUMDUM-1.' });
        console.error('Error creating area:', error);
        return res.status(500).json({ error: 'Unable to create area.' });
    }
};

export const updateAreaHoliday = async (req, res) => {
    const name = typeof req.body?.name === 'string' ? normalizeAreaName(req.body.name) : '';
    if (!name || name.length > 255) return res.status(400).json({ error: 'A valid area name is required.' });
    const holidayDays = req.body?.holidayDays;
    const list = Array.isArray(holidayDays) ? holidayDays : (holidayDays ? String(holidayDays).split(',') : []);
    if (list.some((day) => !WEEKDAYS.some((weekday) => weekday.toLowerCase() === String(day).trim().toLowerCase()))) {
        return res.status(400).json({ error: 'Holiday must be a weekday (Monday to Sunday).' });
    }
    try {
        const area = await StaffModel.setAreaHoliday(name, list);
        if (!area) return res.status(404).json({ error: 'Area not found.' });
        return res.json(area);
    } catch (error) {
        console.error('Error updating area holiday:', error);
        return res.status(500).json({ error: 'Unable to update the area holiday.' });
    }
};

export const getAreaDirectory = async (req, res) => {
    try {
        return res.json(await StaffModel.getAreaDirectory());
    } catch (error) {
        console.error('Error loading areas:', error);
        return res.status(500).json({ error: 'Unable to load areas.' });
    }
};

export const getAreaOptions = async (req, res) => {
    try {
        const areas = await StaffModel.getAreaDirectory();
        return res.json(areas.map(area => area.name));
    } catch (error) {
        console.error('Error loading area options:', error);
        return res.status(500).json({ error: 'Unable to load areas.' });
    }
};

export const getCompanyAreaOptions = async (req, res) => {
    const companyId = Number(req.params.companyId);
    if (!Number.isInteger(companyId) || companyId <= 0) {
        return res.status(400).json({ error: 'A valid companyId is required.' });
    }
    try {
        return res.json(await StaffModel.getAreasByCompany(companyId));
    } catch (error) {
        console.error('Error loading company areas:', error);
        return res.status(500).json({ error: 'Unable to load areas for this company.' });
    }
};

export const getStaffAreaOptions = async (req, res) => {
    const staffId = Number(req.params.staffId);
    if (!Number.isInteger(staffId) || staffId <= 0) {
        return res.status(400).json({ error: 'A valid staffId is required.' });
    }
    try {
        return res.json(await StaffModel.getAreasByStaff(staffId));
    } catch (error) {
        console.error('Error loading staff areas:', error);
        return res.status(500).json({ error: 'Unable to load areas for this staff member.' });
    }
};

export const deleteArea = async (req, res) => {
    const name = typeof req.body?.name === 'string' ? normalizeAreaName(req.body.name) : '';
    if (!name || name.length > 255) return res.status(400).json({ error: 'A valid area name is required.' });
    try {
        if (!await StaffModel.deleteArea(name)) return res.status(404).json({ error: 'Area not found.' });
        return res.json({ message: 'Area deleted successfully.' });
    } catch (error) {
        if (error.code === 'AREA_IN_USE') return res.status(409).json({ error: error.message });
        console.error('Error deleting area:', error);
        return res.status(500).json({ error: 'Unable to delete area.' });
    }
};

export const exportAreaDirectory = async (req, res) => {
    try {
        const areas = await StaffModel.getAreaDirectory();
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Areas');
        sheet.columns = [
            { header: 'Area name', key: 'name', width: 38 },
            { header: 'Holiday', key: 'holiday', width: 24 },
            { header: 'Outlets', key: 'outlet_count', width: 14 },
            { header: 'Staff assignments', key: 'assignment_count', width: 22 },
        ];
        sheet.addRows(areas.map((area) => ({ ...area, holiday: area.holiday_day || 'No holiday' })));
        sheet.getRow(1).font = { bold: true };
        sheet.views = [{ state: 'frozen', ySplit: 1 }];
        sheet.autoFilter = 'A1:D1';
        const buffer = await workbook.xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="areas.xlsx"');
        return res.send(buffer);
    } catch (error) {
        console.error('Error exporting areas:', error);
        return res.status(500).json({ error: 'Unable to download areas.' });
    }
};
import PaymentModel from '../models/paymentModel.js';
import { getSaleCheques } from '../utils/chequeLedger.js';
import CompanyModel from '../models/companyModel.js';
import DeliveryBoyModel from '../models/deliveryBoyModel.js';
import ReportModel from '../models/reportModel.js';
import BankDepositModel from '../models/bankDepositModel.js';
import PurchaseSellerModel from '../models/purchaseSellerModel.js';
import SellerItemModel from '../models/sellerItemModel.js';
import PurchaseModel from '../models/purchaseModel.js';
import OrderCancellationModel from '../models/orderCancellationModel.js';
import PhysicalStockModel from '../models/physicalStockModel.js';
import PackagingRemarkModel from '../models/packagingRemarkModel.js';
import DeliveryCollectionModel from '../models/deliveryCollectionModel.js';
import ExpiryListModel from '../models/expiryListModel.js';
import DamageListModel from '../models/damageListModel.js';
import { parseBillType } from '../utils/billType.js';
import OverdueSaleRequestModel, { cleanSaleForRequest, getOverdueOutlets, salesMatchApproval, SELF_APPROVE_OVERDUE_DAYS } from '../models/overdueSaleRequestModel.js';
import { approvalRouteFor, canUseOwnOverduePermission, overdueRangeFor, rangeCovers, rangeText } from '../utils/permissionKeys.js';
import SuspenseRequestModel from '../models/suspenseRequestModel.js';
import { getRequester } from './overdueSaleRequestController.js';
import OtherDaySaleRequestModel, { getOtherDayOutlets } from '../models/otherDaySaleRequestModel.js';
import db from '../config/db.js';
import {
    validateDigitsOnly,
    validateNumeric,
    validatePositiveInteger,
    validateNonNegativeInteger,
    validateRequiredText,
} from '../utils/validation.js';
import { normalizeInvoiceNumber } from '../utils/invoiceNumber.js';
import { validateGoogleMapsLocation } from '../utils/googleMapsLocation.js';
import { resolveItemGst } from '../utils/itemGst.js';
import { uploadBufferToCloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { compressPhoto, MAX_PHOTO_BYTES } from '../utils/compressPhoto.js';
import bcrypt from 'bcryptjs';
import { encryptPassword, decryptPassword } from '../utils/passwordCipher.js';
import {
    BAWARCHEE_ROLES,
    PERMISSION_KEYS,
    normalizePermissionList,
    parseStoredPermissions,
} from '../utils/permissionKeys.js';
import crypto from 'crypto';
import xlsx from 'xlsx';
import ExcelJS from 'exceljs';

export const getExpiryList = async (_req, res) => {
    try {
        res.status(200).json(await ExpiryListModel.getAll());
    } catch (error) {
        console.error('Error fetching expiry list:', error);
        res.status(500).json({ error: 'Unable to load expiry list' });
    }
};

export const createExpiryListItem = async (req, res) => {
    try {
        const companyId = Number(req.body.companyId);
        const sellerId = Number(req.body.sellerId);
        const staffId = Number(req.body.staffId);
        const outletId = Number(req.body.outletId);
        const productSource = req.body.productSource === 'manual' ? 'manual' : 'fetched';
        const productName = String(req.body.productName || '').trim();
        const productErpId = String(req.body.productErpId || '').trim();
        const invoiceNumber = String(req.body.invoiceNumber || '').trim();
        const batchNumber = String(req.body.batchNumber || '').trim();
        const expiryDate = normalizeDateInput(req.body.expiryDate);
        const qty = Number(req.body.qty);
        const amount = Number(req.body.amount);
        if (![companyId, sellerId, staffId, outletId].every((value) => Number.isInteger(value) && value > 0)) {
            return res.status(400).json({ error: 'Company, seller, staff, and outlet are required' });
        }
        const [sellerRows] = await db.execute('SELECT id FROM purchase_sellers WHERE id = ? AND company_id = ? LIMIT 1', [sellerId, companyId]);
        if (!sellerRows.length) return res.status(400).json({ error: 'Seller does not match the selected company' });
        if (!productName) return res.status(400).json({ error: 'Product name is required' });
        if (!invoiceNumber) return res.status(400).json({ error: 'Invoice number is required' });
        if (!batchNumber) return res.status(400).json({ error: 'Batch number is required' });
        if (!expiryDate) return res.status(400).json({ error: 'Expiry date is required' });
        if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Enter a valid quantity' });
        if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ error: 'Enter a valid amount' });
        const [outlets] = await db.execute(
            `SELECT sc.id FROM staff_counters sc
             INNER JOIN staff_companies sm ON sm.staff_id = sc.staff_id
             WHERE sc.id = ? AND sc.staff_id = ? AND sm.company_id = ? LIMIT 1`,
            [outletId, staffId, companyId]
        );
        if (!outlets.length) return res.status(400).json({ error: 'Outlet does not match the selected company and staff' });
        const item = await ExpiryListModel.create({ companyId, sellerId, staffId, outletId, productSource,
            productErpId, productName: productName.slice(0, 255), invoiceNumber: invoiceNumber.slice(0, 100),
            batchNumber: batchNumber.slice(0, 100), expiryDate, qty, amount });
        res.status(201).json({ message: 'Expiry item saved successfully', item });
    } catch (error) {
        console.error('Error saving expiry list item:', error);
        res.status(500).json({ error: 'Unable to save expiry item' });
    }
};

export const updateExpiryListItem = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const companyId = Number(req.body.companyId), sellerId = Number(req.body.sellerId);
        const staffId = Number(req.body.staffId), outletId = Number(req.body.outletId);
        const productSource = req.body.productSource === 'manual' ? 'manual' : 'fetched';
        const productName = String(req.body.productName || '').trim();
        const productErpId = String(req.body.productErpId || '').trim();
        const invoiceNumber = String(req.body.invoiceNumber || '').trim();
        const batchNumber = String(req.body.batchNumber || '').trim();
        const expiryDate = normalizeDateInput(req.body.expiryDate);
        const qty = Number(req.body.qty), amount = Number(req.body.amount);
        if (![id, companyId, sellerId, staffId, outletId].every((value) => Number.isInteger(value) && value > 0)) {
            return res.status(400).json({ error: 'Valid company, seller, staff, and outlet are required' });
        }
        if (!productName || !invoiceNumber || !batchNumber || !expiryDate) {
            return res.status(400).json({ error: 'Product, invoice number, batch number, and expiry date are required' });
        }
        if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(amount) || amount < 0) {
            return res.status(400).json({ error: 'Enter valid quantity and amount' });
        }
        const [sellerRows] = await db.execute('SELECT id FROM purchase_sellers WHERE id = ? AND company_id = ? LIMIT 1', [sellerId, companyId]);
        const [outletRows] = await db.execute(`SELECT sc.id FROM staff_counters sc INNER JOIN staff_companies sm ON sm.staff_id = sc.staff_id WHERE sc.id = ? AND sc.staff_id = ? AND sm.company_id = ? LIMIT 1`, [outletId, staffId, companyId]);
        if (!sellerRows.length || !outletRows.length) return res.status(400).json({ error: 'Seller or outlet does not match the selection' });
        const item = await ExpiryListModel.update(id, { companyId, sellerId, staffId, outletId, productSource,
            productErpId, productName: productName.slice(0, 255), invoiceNumber: invoiceNumber.slice(0, 100),
            batchNumber: batchNumber.slice(0, 100), expiryDate, qty, amount });
        if (!item) return res.status(404).json({ error: 'Expiry record not found' });
        res.json({ message: 'Expiry item updated successfully', item });
    } catch (error) {
        console.error('Error updating expiry list item:', error);
        res.status(500).json({ error: 'Unable to update expiry item' });
    }
};

const normalizeDamageListPayload = async (body) => {
    const data = {
        companyId: Number(body.companyId), sellerId: Number(body.sellerId), staffId: Number(body.staffId),
        outletId: Number(body.outletId), productSource: body.productSource === 'manual' ? 'manual' : 'fetched',
        productErpId: String(body.productErpId || '').trim(), productName: String(body.productName || '').trim(),
        invoiceNumber: String(body.invoiceNumber || '').trim(), batchNumber: String(body.batchNumber || '').trim(),
        damageDescription: String(body.damageDescription || '').trim(), qty: Number(body.qty), amount: Number(body.amount),
    };
    if (![data.companyId, data.sellerId, data.staffId, data.outletId].every((v) => Number.isInteger(v) && v > 0)) throw new Error('Company, seller, staff, and outlet are required');
    if (!data.productName || !data.invoiceNumber || !data.batchNumber || !data.damageDescription) throw new Error('Product, invoice number, batch number, and damage description are required');
    if (!Number.isFinite(data.qty) || data.qty <= 0 || !Number.isFinite(data.amount) || data.amount < 0) throw new Error('Enter valid quantity and amount');
    const [sellerRows] = await db.execute('SELECT id FROM purchase_sellers WHERE id=? AND company_id=? LIMIT 1', [data.sellerId, data.companyId]);
    const [outletRows] = await db.execute(`SELECT sc.id FROM staff_counters sc INNER JOIN staff_companies sm ON sm.staff_id=sc.staff_id WHERE sc.id=? AND sc.staff_id=? AND sm.company_id=? LIMIT 1`, [data.outletId, data.staffId, data.companyId]);
    if (!sellerRows.length || !outletRows.length) throw new Error('Seller or outlet does not match the selection');
    data.productName = data.productName.slice(0, 255); data.invoiceNumber = data.invoiceNumber.slice(0, 100);
    data.batchNumber = data.batchNumber.slice(0, 100); data.damageDescription = data.damageDescription.slice(0, 2000);
    return data;
};

export const getDamageList = async (_req, res) => {
    try { res.json(await DamageListModel.getAll()); }
    catch (error) { console.error('Error fetching damage list:', error); res.status(500).json({ error: 'Unable to load damage list' }); }
};
export const createDamageListItem = async (req, res) => {
    try { const item = await DamageListModel.create(await normalizeDamageListPayload(req.body)); res.status(201).json({ message: 'Damage item saved successfully', item }); }
    catch (error) { res.status(400).json({ error: error.message || 'Unable to save damage item' }); }
};
export const updateDamageListItem = async (req, res) => {
    try {
        const id = Number(req.params.id); if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid damage record' });
        const item = await DamageListModel.update(id, await normalizeDamageListPayload(req.body));
        if (!item) return res.status(404).json({ error: 'Damage record not found' });
        res.json({ message: 'Damage item updated successfully', item });
    } catch (error) { res.status(400).json({ error: error.message || 'Unable to update damage item' }); }
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateOptionalEmail(email) {
    const value = String(email || '').trim();
    if (!value) return { valid: true, value: null };
    if (value.length > 255 || !EMAIL_PATTERN.test(value)) {
        return { valid: false, error: 'Please enter a valid email address.' };
    }
    return { valid: true, value: value.toLowerCase() };
}

function buildStaffProfile(body = {}) {
    const whatsappSource = String(body.whatsappNumber || '').trim() || String(body.contactNo || '').trim();

    return {
        dob: normalizeDateInput(body.dob),
        whatsappNumber: whatsappSource || null,
        email: body.email ? String(body.email).trim().toLowerCase() : null,
        aadharNo: body.aadharNo ? String(body.aadharNo).replace(/\D/g, '') : null,
        aadharDocumentUrl: body.aadharDocumentUrl ? String(body.aadharDocumentUrl).trim() : null,
        pccCertificateUrl: body.pccCertificateUrl ? String(body.pccCertificateUrl).trim() : null,
        staffCategory: normalizeStaffCategory(body.staffCategory),
    };
}

function buildStaffCompanies(staff) {
    const companyIds = String(staff?.company_ids || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0);
    const companyNames = String(staff?.company_name || '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);

    return companyIds.map((id, index) => ({
        id,
        name: companyNames[index] || '',
    })).filter((company) => company.name);
}

function normalizeStaffCategory(value) {
    return ['bawarchee_staff', 'operator'].includes(value) ? value : 'company_staff';
}

// Bawarchee staff pick a role (Admin / Manager / Accountant / Operator / HR) and page permissions.
function resolveBawarcheeAccess(staffCategory, bawarcheeRole, permissions) {
    if (staffCategory !== 'bawarchee_staff') {
        return { bawarcheeRole: null, permissions: null };
    }
    const role = String(bawarcheeRole || '').trim().toLowerCase();
    if (!BAWARCHEE_ROLES.includes(role)) {
        return { error: 'Please choose a staff type: Admin, Manager, Accountant, Operator or HR.' };
    }
    if (Array.isArray(permissions) && permissions.some((key) => !PERMISSION_KEYS.includes(key))) {
        return { error: 'One or more permissions are invalid.' };
    }
    return { bawarcheeRole: role, permissions: normalizePermissionList(permissions) };
}

// Bawarchee staff have no Distributor/CNF type.
function resolveStaffType(staffType, staffCategory) {
    if (staffCategory === 'bawarchee_staff') return null;
    return staffType === 'cnf' ? 'cnf' : 'distributor';
}

function staffLoginPrefix(companyName, staffCategory) {
    if (staffCategory === 'bawarchee_staff') return 'BAW';
    if (staffCategory === 'operator') return 'OPR';
    return String(companyName || 'STAFF')
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 8)
        .toUpperCase() || 'STAFF';
}

async function issueStaffCredentials(staffId, companyName, staffCategory) {
    const companyPrefix = staffLoginPrefix(companyName, staffCategory);
    const loginId = `${companyPrefix}${String(staffId).padStart(4, '0')}`;
    const generatedPassword = `${companyPrefix.slice(0, 4)}@${crypto.randomInt(100000, 999999)}`;
    await StaffModel.setLoginCredentials(
        staffId,
        loginId,
        await bcrypt.hash(generatedPassword, 10),
        encryptPassword(generatedPassword)
    );
    return { loginId, password: generatedPassword };
}

function managedCompanyScopeError(req, staffCategory, companyIds) {
    if (!['packaging_staff', 'delivery_boy'].includes(req.user?.role)) return null;
    if (staffCategory !== 'company_staff') return 'You can create and manage company staff only.';
    const assignedCompanyIds = new Set((req.user.companyIds || []).map(Number));
    return companyIds.some((id) => !assignedCompanyIds.has(Number(id)))
        ? 'You can create and manage staff only for your assigned companies.'
        : null;
}

function canAccessManagedStaff(req, staff) {
    if (!['packaging_staff', 'delivery_boy'].includes(req.user?.role)) return true;
    const assignedCompanyIds = new Set((req.user.companyIds || []).map(Number));
    return String(staff?.company_ids || staff?.company_id || '')
        .split(',').map(Number).some((id) => assignedCompanyIds.has(id));
}

async function parseCollectorPayload(body) {
    const collectorType = String(body.collectorType || 'company_staff').toLowerCase();

    if (collectorType === 'bawarchee_staff') {
        const collectorName = String(body.collectorName || '').trim();
        if (!collectorName) {
            return { error: 'Please enter payment collector name.' };
        }
        return { collectorStaffId: null, collectorName };
    }

    const collectorValidation = validatePositiveInteger(body.collectorStaffId, 'Payment collector');
    if (!collectorValidation.valid) {
        return { error: collectorValidation.error };
    }
    const collector = await StaffModel.getDetails(collectorValidation.value);
    if (!collector) {
        return { error: 'Payment collector not found' };
    }
    return { collectorStaffId: collectorValidation.value, collectorName: null };
}

const getTodayLocalDate = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

function getBackdatedPaymentAccessError(req, paymentDate) {
    // req.backdateApproved is set only when an admin approves a backdated payment request.
    if (req.user?.role === 'admin' || req.backdateApproved || paymentDate >= getTodayLocalDate()) {
        return null;
    }
    return 'You can\'t add or update a backdated payment.';
}

// Admin -> "Admin"; anyone else -> their real name and login ID (looked up, since
// staff / delivery tokens do not carry the name).
async function getPaymentUpdater(req) {
    const isAdmin = req.user?.role === 'admin';
    const actor = await resolveCurrentActor();
    const employeeCode = actor.employeeCode || req.user?.loginId || req.user?.email || (req.user?.id ? `ID ${req.user.id}` : null);

    return {
        id: req.user?.id || null,
        role: req.user?.role || null,
        name: isAdmin ? 'Admin' : (actor.name || req.user?.username || 'Staff'),
        employeeCode,
    };
}

async function resolveCompanyIds(companyNames, fallbackCompanyName, companyIds = []) {
    const normalizedIds = Array.isArray(companyIds)
        ? [...new Set(companyIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
        : [];

    if (normalizedIds.length > 0) {
        return normalizedIds;
    }

    const names = Array.isArray(companyNames)
        ? companyNames
        : String(fallbackCompanyName || '')
            .split(',')
            .map(name => name.trim());

    const uniqueNames = [...new Set(names.map(name => String(name || '').trim()).filter(Boolean))];
    const resolvedCompanyIds = [];

    for (const companyName of uniqueNames) {
        resolvedCompanyIds.push(await CompanyModel.findOrCreateByName(companyName));
    }

    return resolvedCompanyIds;
}

function normalizeDateInput(value) {
    if (!value) {
        return null;
    }

    if (typeof value === 'string') {
        if (value.includes('T')) {
            return value.split('T')[0];
        }
        return value;
    }

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString().split('T')[0];
    }

    return String(value);
}

const BANK_DEPOSIT_NOTE_DENOMINATIONS = [500, 200, 100, 50, 20, 10];
const BANK_DEPOSIT_COIN_DENOMINATIONS = [20, 10, 5, 2, 1];
const BANK_DEPOSIT_DENOMINATIONS = [
    ...BANK_DEPOSIT_NOTE_DENOMINATIONS.map(value => ({ key: `note_${value}`, value })),
    ...BANK_DEPOSIT_COIN_DENOMINATIONS.map(value => ({ key: `coin_${value}`, value })),
];

function calculateCashDepositAmount(cashDetails = {}) {
    return BANK_DEPOSIT_DENOMINATIONS.reduce((total, item) => {
        const count = parseInt(cashDetails[item.key] || 0, 10);
        return total + item.value * (Number.isNaN(count) ? 0 : count);
    }, 0);
}

function normalizeBankDepositCashDetails(cashDetails = {}) {
    const hasCashCount = BANK_DEPOSIT_DENOMINATIONS.some((item) => {
        const count = parseInt(cashDetails[item.key] || 0, 10);
        return !Number.isNaN(count) && count > 0;
    });
    if (!hasCashCount) {
        return { error: 'Please enter cash note or coin count.' };
    }

    const normalizedCashDetails = {};
    for (const item of BANK_DEPOSIT_DENOMINATIONS) {
        const rawCount = cashDetails[item.key] ?? '';
        if (rawCount === '') {
            normalizedCashDetails[item.key] = 0;
            continue;
        }
        const normalizedCount = String(rawCount).trim();
        if (!/^\d+$/.test(normalizedCount)) {
            return { error: `${item.key.replace('_', ' ')} must contain numbers only` };
        }
        normalizedCashDetails[item.key] = parseInt(normalizedCount, 10);
    }

    return {
        cashDetails: normalizedCashDetails,
        amount: calculateCashDepositAmount(normalizedCashDetails),
    };
}

function normalizeBankDepositChequeDetails(reqBody) {
    const {
        chequeDetails,
        storeName,
        chequeNo,
        chequeDate,
        amount,
    } = reqBody;

    const rawCheques = Array.isArray(chequeDetails) && chequeDetails.length
        ? chequeDetails
        : [{ storeName, chequeNo, chequeDate, amount }];

    const normalizedCheques = [];
    for (let index = 0; index < rawCheques.length; index += 1) {
        const cheque = rawCheques[index] || {};
        const rowLabel = `Cheque ${index + 1}`;
        const storeValidation = validateRequiredText(cheque.storeName, `${rowLabel} store name`);
        if (!storeValidation.valid) return { error: storeValidation.error };
        const chequeValidation = validateRequiredText(cheque.chequeNo, `${rowLabel} cheque no`);
        if (!chequeValidation.valid) return { error: chequeValidation.error };
        const normalizedChequeDate = normalizeDateInput(cheque.chequeDate);
        if (!normalizedChequeDate) return { error: `${rowLabel} cheque date is required` };
        const amountValidation = validateNumeric(cheque.amount, `${rowLabel} amount`);
        if (!amountValidation.valid) return { error: amountValidation.error };
        if (amountValidation.value <= 0) return { error: `${rowLabel} amount must be greater than zero` };

        normalizedCheques.push({
            storeName: storeValidation.value,
            chequeNo: chequeValidation.value,
            chequeDate: normalizedChequeDate,
            amount: amountValidation.value,
            paymentId: cheque.paymentId ? Number(cheque.paymentId) : null,
        });
    }

    const firstCheque = normalizedCheques[0];
    const extraCount = normalizedCheques.length - 1;
    return {
        chequeDetails: normalizedCheques,
        storeName: `${firstCheque.storeName}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`,
        chequeNo: `${firstCheque.chequeNo}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`,
        chequeDate: firstCheque.chequeDate,
        amount: normalizedCheques.reduce((total, cheque) => total + cheque.amount, 0),
    };
}

function normalizeBankDepositUpiDetails(reqBody) {
    const { upiDetails } = reqBody;
    const rawUpis = Array.isArray(upiDetails) && upiDetails.length ? upiDetails : [];

    if (!rawUpis.length) {
        return { error: 'Please add at least one UPI entry.' };
    }

    const normalizedUpis = [];
    for (let index = 0; index < rawUpis.length; index += 1) {
        const upi = rawUpis[index] || {};
        const rowLabel = `UPI ${index + 1}`;
        const storeValidation = validateRequiredText(upi.storeName, `${rowLabel} outlet name`);
        if (!storeValidation.valid) return { error: storeValidation.error };
        const invoiceValidation = validateRequiredText(upi.invoiceNumber, `${rowLabel} invoice number`);
        if (!invoiceValidation.valid) return { error: invoiceValidation.error };
        const upiIdValidation = validateRequiredText(upi.upiId, `${rowLabel} UPI ID`);
        if (!upiIdValidation.valid) return { error: upiIdValidation.error };
        const amountValidation = validateNumeric(upi.amount, `${rowLabel} amount`);
        if (!amountValidation.valid) return { error: amountValidation.error };
        if (amountValidation.value <= 0) return { error: `${rowLabel} amount must be greater than zero` };

        normalizedUpis.push({
            storeName: storeValidation.value,
            invoiceNumber: invoiceValidation.value,
            upiId: upiIdValidation.value,
            amount: amountValidation.value,
            paymentId: upi.paymentId ? Number(upi.paymentId) : null,
        });
    }

    const firstUpi = normalizedUpis[0];
    const extraCount = normalizedUpis.length - 1;
    return {
        upiDetails: normalizedUpis,
        storeName: `${firstUpi.storeName}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`,
        chequeNo: `${firstUpi.invoiceNumber}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`,
        chequeDate: null,
        amount: normalizedUpis.reduce((total, upi) => total + upi.amount, 0),
    };
}

export const createStaff = async (req, res) => {
    try {
        const {
            name,
            contactNo,
            companyName,
            companyNames,
            companyIds,
            staffType,
            assignments = {},
            dob,
            whatsappNumber,
            email,
            aadharNo,
            aadharDocumentUrl,
            pccCertificateUrl,
            staffCategory = 'company_staff',
            bawarcheeRole,
            permissions,
        } = req.body;
        const normalizedStaffCategory = normalizeStaffCategory(staffCategory);
        const normalizedStaffType = resolveStaffType(staffType, normalizedStaffCategory);

        if (!String(name || '').trim()) {
            return res.status(400).json({ error: 'Staff name is required.' });
        }

        const access = resolveBawarcheeAccess(normalizedStaffCategory, bawarcheeRole, permissions);
        if (access.error) {
            return res.status(400).json({ error: access.error });
        }

        const contactValidation = validateDigitsOnly(contactNo, 'Contact number', { required: false });
        if (!contactValidation.valid) {
            return res.status(400).json({ error: contactValidation.error });
        }

        const whatsappSource = String(whatsappNumber || '').trim() || contactValidation.value;
        const whatsappValidation = validateDigitsOnly(whatsappSource, 'WhatsApp number', { required: false });
        if (!whatsappValidation.valid) {
            return res.status(400).json({ error: whatsappValidation.error });
        }

        const emailValidation = validateOptionalEmail(email);
        if (!emailValidation.valid) {
            return res.status(400).json({ error: emailValidation.error });
        }

        const normalizedAadharNo = aadharNo ? String(aadharNo).replace(/\D/g, '') : '';
        if (normalizedAadharNo && normalizedAadharNo.length !== 12) {
            return res.status(400).json({ error: 'Aadhar number must be 12 digits.' });
        }

        const resolvedCompanyIds = normalizedStaffCategory === 'company_staff'
            ? await resolveCompanyIds(companyNames, companyName, companyIds)
            : [];

        const scopeError = managedCompanyScopeError(req, normalizedStaffCategory, resolvedCompanyIds);
        if (scopeError) return res.status(403).json({ error: scopeError });

        const companyId = resolvedCompanyIds[0] || null;
        const profile = buildStaffProfile({
            dob,
            whatsappNumber: whatsappValidation.value,
            email: emailValidation.value,
            aadharNo: normalizedAadharNo,
            aadharDocumentUrl,
            pccCertificateUrl,
            contactNo: contactValidation.value,
            staffCategory: normalizedStaffCategory,
        });
        profile.bawarcheeRole = access.bawarcheeRole;
        profile.permissions = access.permissions;

        const staffId = await StaffModel.create(
            String(name).trim(),
            contactValidation.value,
            companyId,
            normalizedStaffType,
            profile
        );
        await StaffModel.setCompanies(staffId, resolvedCompanyIds);

        const primaryCompany = companyId ? await CompanyModel.getById(companyId) : null;
        const credentials = await issueStaffCredentials(
            staffId,
            primaryCompany?.name,
            normalizedStaffCategory
        );

        // Add location assignments
        // assignments: { Monday: [{ locationName: "..." }], Tuesday: [...] }
        for (const day in assignments) {
            const locations = assignments[day];
            if (Array.isArray(locations)) {
                for (const locObj of locations) {
                    const { locationName } = locObj;
                    await StaffModel.addLocation(staffId, day, locationName);
                }
            }
        }

        res.status(201).json({
            message: 'Staff, locations, and login credentials created successfully',
            staffId,
            credentials,
        });
    } catch (error) {
        console.error('Error creating staff:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const generateStaffCredentials = async (req, res) => {
    try {
        const staffId = Number(req.params.id);
        const staff = await StaffModel.getDetails(staffId);
        if (!staff) {
            return res.status(404).json({ error: 'Staff was not found.' });
        }
        const companyName = String(staff.company_name || '').split(',')[0].trim();
        const credentials = await issueStaffCredentials(staffId, companyName, staff.staff_category);
        return res.json({
            message: 'Staff login credentials generated.',
            credentials,
        });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'The generated login ID is already in use.' });
        }
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
};

export const getStaffCredentials = async (req, res) => {
    try {
        const staffId = Number(req.params.id);
        if (!Number.isInteger(staffId) || staffId <= 0) {
            return res.status(400).json({ error: 'Staff id must be a positive integer.' });
        }
        const staff = await StaffModel.getLoginCredentials(staffId);
        if (!staff) {
            return res.status(404).json({ error: 'Staff was not found.' });
        }
        return res.json({
            loginId: staff.login_id || null,
            password: decryptPassword(staff.password_encrypted),
        });
    } catch (error) {
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
};

export const updateStaffCredentials = async (req, res) => {
    try {
        const staffId = Number(req.params.id);
        const loginId = String(req.body.loginId || '').trim();
        const password = String(req.body.password || '');

        if (!Number.isInteger(staffId) || staffId <= 0) {
            return res.status(400).json({ error: 'Staff id must be a positive integer.' });
        }
        if (!/^[a-zA-Z0-9._-]{3,50}$/.test(loginId)) {
            return res.status(400).json({ error: 'Login ID must be 3–50 characters and may only use letters, numbers, dots, hyphens, and underscores.' });
        }
        if (password.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters.' });
        }
        if (!await StaffModel.getDetails(staffId)) {
            return res.status(404).json({ error: 'Staff was not found.' });
        }
        const deliveryBoyWithLoginId = await DeliveryBoyModel.findByLoginId(loginId);
        if (deliveryBoyWithLoginId) {
            return res.status(409).json({ error: 'That Login ID is already in use.' });
        }

        await StaffModel.setLoginCredentials(
            staffId,
            loginId,
            await bcrypt.hash(password, 10),
            encryptPassword(password)
        );
        return res.json({ message: 'Staff login credentials updated successfully.' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'That Login ID is already in use.' });
        }
        return res.status(500).json({ error: error.message || 'Internal server error' });
    }
};

export const uploadStaffDocument = async (req, res) => {
    try {
        if (!isCloudinaryConfigured()) {
            return res.status(500).json({ error: 'Cloudinary is not configured on the server.' });
        }

        if (!req.file) {
            return res.status(400).json({ error: 'Please select a file to upload.' });
        }

        const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
        if (!allowedTypes.includes(req.file.mimetype)) {
            return res.status(400).json({ error: 'Only JPG, PNG, WEBP or PDF files are allowed.' });
        }

        const documentType = String(req.body.documentType || 'document').trim().toLowerCase();
        // Every document is max 1 MB; photos above 70 KB are compressed before storing.
        if (req.file.size > MAX_PHOTO_BYTES) {
            return res.status(413).json({ error: 'File must not be more than 1 MB.' });
        }
        const buffer = req.file.mimetype === 'application/pdf'
            ? req.file.buffer
            : (await compressPhoto(req.file.buffer)).buffer;
        const result = await uploadBufferToCloudinary(buffer, {
            folder: 'staff-documents',
            uploadOptions: {
                public_id: `${documentType}_${Date.now()}`,
            },
        });

        res.status(200).json({
            url: result.secure_url,
            publicId: result.public_id,
            resourceType: result.resource_type,
        });
    } catch (error) {
        console.error('Error uploading staff document:', error);
        const reason = error?.message || error?.error?.message || '';
        res.status(500).json({ error: reason ? `Failed to upload document: ${reason}` : 'Failed to upload document.' });
    }
};

export const searchStaff = async (req, res) => {
    try {
        const { query } = req.query;
        const results = await StaffModel.searchByName(query);
        res.status(200).json(filterStaffToAssignedCompanies(req, results));
    } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getStaffLocations = async (req, res) => {
    try {
        const { id } = req.params;
        const { day } = req.query;
        const locations = await StaffModel.getLocationsByStaffAndDay(id, day);
        res.status(200).json(locations);
    } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const addCounter = async (req, res) => {
    try {
        const { id } = req.params;
        const { day, location, counters } = req.body;
        const staff = await StaffModel.getDetails(id);
        if (!staff) return res.status(404).json({ error: 'Staff not found' });
        if (!canAccessManagedStaff(req, staff)) {
            return res.status(403).json({ error: 'This staff member is outside your assigned companies.' });
        }

        if (Array.isArray(counters)) {
            const erpIds = new Set();
            // EVEREST (NEEVAN) staff: the outlet's ERP ID + "NEEV" (added here, not trusted from the form).
            const erpSuffix = await outletErpSuffixForStaff(id);

            for (let i = 0; i < counters.length; i++) {
                const counter = counters[i];
                const contactValidation = validateDigitsOnly(
                    counter.contactNumber,
                    `Counter ${i + 1} contact number`
                );
                if (!contactValidation.valid) {
                    return res.status(400).json({ error: contactValidation.error });
                }

                const whatsappSource = String(counter.whatsappNumber || '').trim() || contactValidation.value;
                const whatsappValidation = validateDigitsOnly(
                    whatsappSource,
                    `Counter ${i + 1} WhatsApp number`
                );
                if (!whatsappValidation.valid) {
                    return res.status(400).json({ error: whatsappValidation.error });
                }

                let outletErpId = withOutletErpSuffix(String(counter.outletErpId || '').trim(), erpSuffix);
                const outletName = String(counter.outletName || '').trim();
                const address = String(counter.address || '').trim();
                const googleLocationValidation = validateGoogleMapsLocation(
                    counter.googleLocation,
                    `Counter ${i + 1} Google Location`
                );
                // Copied outlet (source ERP + company code): if that ID is already used, add 2, 3 ...
                if (outletErpId && Number.parseInt(counter.copiedFromOutletId, 10) > 0) {
                    const base = outletErpId;
                    for (let n = 2; n < 1000; n += 1) {
                        const used = erpIds.has(outletErpId.toLowerCase()) || await StaffModel.findCounterByErpId(outletErpId);
                        if (!used) break;
                        const suffix = String(n);
                        outletErpId = `${base.slice(0, 50 - suffix.length)}${suffix}`;
                    }
                }
                const normalizedErpId = outletErpId.toLowerCase();

                if (!outletErpId) {
                    return res.status(400).json({ error: `Counter ${i + 1} ERP ID is mandatory.` });
                }
                if (!outletName) {
                    return res.status(400).json({ error: `Counter ${i + 1} outlet name is required.` });
                }

                // An outlet copied from another person's outlet that has no Google Location may be
                // saved without one (verified against the source outlet, not trusted from the form).
                let googleLocation = googleLocationValidation.value || null;
                if (!googleLocationValidation.valid) {
                    const emptyLocation = !String(counter.googleLocation || '').trim();
                    const sourceId = Number.parseInt(counter.copiedFromOutletId, 10);
                    const source = emptyLocation && sourceId > 0 ? await StaffModel.getCounterById(sourceId) : null;
                    // Same rule as the form: a source with no usable short link counts as "no location".
                    if (!source || validateGoogleMapsLocation(source.google_location).valid) {
                        return res.status(400).json({ error: googleLocationValidation.error });
                    }
                    googleLocation = null;
                }

                const hasGst = Boolean(counter.hasGst);
                const gstNumber = counter.gstNumber
                    ? String(counter.gstNumber).trim().toUpperCase()
                    : '';
                if (hasGst && !gstNumber) {
                    return res.status(400).json({
                        error: `Counter ${i + 1} GST number is required when GST is enabled.`,
                    });
                }

                const prioritySource = String(counter.priorityNumber ?? '').trim();
                const priorityValidation = prioritySource
                    ? validatePositiveInteger(prioritySource, `Counter ${i + 1} priority number`)
                    : { valid: true, value: null };
                if (!priorityValidation.valid) return res.status(400).json({ error: priorityValidation.error });
                const operatingHoursValidation = parseOutletOperatingHours(counter.operatingHours, `Counter ${i + 1} operating hours`);
                if (!operatingHoursValidation.valid) return res.status(400).json({ error: operatingHoursValidation.error });

                if (erpIds.has(normalizedErpId)) {
                    return res.status(400).json({ error: 'Same ERP Id already exists in this entry.' });
                }

                const duplicateCounter = await StaffModel.findCounterByErpId(outletErpId);
                if (duplicateCounter) {
                    return res.status(400).json({ error: 'Same ERP Id already exists.' });
                }
                if (priorityValidation.value != null) {
                    const duplicatePriority = await StaffModel.findCounterByPriority(id, day, location, priorityValidation.value);
                    if (duplicatePriority) return res.status(400).json({ error: `Priority ${priorityValidation.value} already exists for this location.` });
                }

                erpIds.add(normalizedErpId);

                await StaffModel.addCounter(id, day, location, {
                    ...counter,
                    outletErpId,
                    outletName,
                    address,
                    contactNumber: contactValidation.value,
                    whatsappNumber: whatsappValidation.value,
                    googleLocation,
                    hasGst,
                    gstNumber: hasGst ? gstNumber : null,
                    priorityNumber: priorityValidation.value,
                    operatingHours: operatingHoursValidation.value,
                });
            }
        }

        res.status(201).json({ message: 'Counters added successfully' });
    } catch (error) {
        console.error('Error adding counters:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const toggleStaffActive = async (req, res) => {
    try {
        const { id } = req.params;
        const staff = await StaffModel.getDetails(id);
        if (!staff) {
            return res.status(404).json({ error: 'Staff not found' });
        }
        if (!canAccessManagedStaff(req, staff)) {
            return res.status(403).json({ error: 'This staff member is outside your assigned companies.' });
        }
        const result = await StaffModel.toggleActive(id);
        res.status(200).json({
            message: result.is_active ? 'Staff activated' : 'Staff deactivated',
            isActive: Boolean(result.is_active),
        });
    } catch (error) {
        console.error('Error toggling staff active status:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Packaging Staff / Delivery Boy logins only see staff of their assigned companies.
function filterStaffToAssignedCompanies(req, staff) {
    if (!['packaging_staff', 'delivery_boy'].includes(req.user?.role)) return staff;
    const assignedCompanyIds = new Set((req.user.companyIds || []).map(Number));
    return staff.filter((item) => String(item.company_ids || item.company_id || '')
        .split(',').map(Number).some((id) => assignedCompanyIds.has(id)));
}

export const getStaff = async (req, res) => {
    try {
        const includeInactive = req.query.includeInactive === 'true';
        const companyId = req.query.companyId ? Number(req.query.companyId) : null;
        if (req.query.companyId && (!Number.isInteger(companyId) || companyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        const staff = await StaffModel.getAll(includeInactive, companyId);
        res.status(200).json(filterStaffToAssignedCompanies(req, staff));
    } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getStaffFullDetails = async (req, res) => {
    try {
        const { id } = req.params;
        const staff = await StaffModel.getDetails(id);
        if (!staff) {
            return res.status(404).json({ error: 'Staff not found' });
        }
        if (!canAccessManagedStaff(req, staff)) {
            return res.status(403).json({ error: 'This staff member is outside your assigned companies.' });
        }
        const locations = await StaffModel.getAllLocations(id);
        
        // Structure assignments back to the format frontend expects
        const assignments = {
            Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [], Saturday: [], CNF: []
        };
        locations.forEach(loc => {
            if (assignments[loc.day]) {
                assignments[loc.day].push({ locationName: loc.location_name });
            }
        });

        const companies = buildStaffCompanies(staff);

        res.status(200).json({
            ...staff,
            permissions: parseStoredPermissions(staff.permissions),
            companies,
            assignments,
        });
    } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateStaff = async (req, res) => {
    try {
        const { id } = req.params;
        const existingStaff = await StaffModel.getDetails(id);
        if (!existingStaff) return res.status(404).json({ error: 'Staff not found' });
        if (!canAccessManagedStaff(req, existingStaff)) {
            return res.status(403).json({ error: 'This staff member is outside your assigned companies.' });
        }
        const {
            name,
            contactNo,
            companyName,
            companyNames,
            companyIds,
            staffType,
            assignments = {},
            dob,
            whatsappNumber,
            email,
            aadharNo,
            aadharDocumentUrl,
            pccCertificateUrl,
            staffCategory = 'company_staff',
            bawarcheeRole,
            permissions,
        } = req.body;
        const normalizedStaffCategory = normalizeStaffCategory(staffCategory);
        const normalizedStaffType = resolveStaffType(staffType, normalizedStaffCategory);

        if (!String(name || '').trim()) {
            return res.status(400).json({ error: 'Staff name is required.' });
        }

        const access = resolveBawarcheeAccess(normalizedStaffCategory, bawarcheeRole, permissions);
        if (access.error) {
            return res.status(400).json({ error: access.error });
        }

        const contactValidation = validateDigitsOnly(contactNo, 'Contact number', { required: false });
        if (!contactValidation.valid) {
            return res.status(400).json({ error: contactValidation.error });
        }

        const whatsappSource = String(whatsappNumber || '').trim() || contactValidation.value;
        const whatsappValidation = validateDigitsOnly(whatsappSource, 'WhatsApp number', { required: false });
        if (!whatsappValidation.valid) {
            return res.status(400).json({ error: whatsappValidation.error });
        }

        const emailValidation = validateOptionalEmail(email);
        if (!emailValidation.valid) {
            return res.status(400).json({ error: emailValidation.error });
        }

        const normalizedAadharNo = aadharNo ? String(aadharNo).replace(/\D/g, '') : '';
        if (normalizedAadharNo && normalizedAadharNo.length !== 12) {
            return res.status(400).json({ error: 'Aadhar number must be 12 digits.' });
        }

        const resolvedCompanyIds = normalizedStaffCategory === 'company_staff'
            ? await resolveCompanyIds(companyNames, companyName, companyIds)
            : [];

        const scopeError = managedCompanyScopeError(req, normalizedStaffCategory, resolvedCompanyIds);
        if (scopeError) return res.status(403).json({ error: scopeError });

        const companyId = resolvedCompanyIds[0] || null;
        const profile = buildStaffProfile({
            dob,
            whatsappNumber: whatsappValidation.value,
            email: emailValidation.value,
            aadharNo: normalizedAadharNo,
            aadharDocumentUrl,
            pccCertificateUrl,
            contactNo: contactValidation.value,
            staffCategory: normalizedStaffCategory,
        });
        profile.bawarcheeRole = access.bawarcheeRole;
        profile.permissions = access.permissions;

        await StaffModel.update(
            id,
            String(name).trim(),
            contactValidation.value,
            companyId,
            normalizedStaffType,
            profile
        );
        await StaffModel.setCompanies(id, resolvedCompanyIds);

        // Keep assignments unchanged when staff details are edited from the separate page.
        if (Object.prototype.hasOwnProperty.call(req.body, 'assignments')) {
            await StaffModel.replaceLocations(id, assignments);
        }

        res.status(200).json({ message: 'Staff updated successfully' });
    } catch (error) {
        console.error('Error updating staff:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getOutletsByStaffAndDate = async (req, res) => {
    try {
        const { id } = req.params;
        const { date } = req.query; // Expecting YYYY-MM-DD
        
        if (!date) {
            return res.status(400).json({ error: 'Date is required' });
        }

        const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(new Date(date));
        const outlets = await StaffModel.getMissingSalesOutletsForDate(id, dayName, date);
        
        res.status(200).json(outlets);
    } catch (error) {
        console.error('Error fetching outlets by date:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getAllOutletsForStaff = async (req, res) => {
    try {
        const { id } = req.params;
        const outlets = await StaffModel.getAllCountersForStaff(id);
        res.status(200).json(outlets);
    } catch (error) {
        console.error('Error fetching all outlets for staff:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

const normalizeOutletUploadText = (value) => String(value ?? '').trim();
const normalizeOutletUploadKey = (value) => normalizeOutletUploadText(value).toLowerCase();
const normalizeOutletUploadDay = (value) => {
    const normalized = normalizeOutletUploadKey(value);
    const days = {
        monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
        thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', cnf: 'CNF',
    };
    return days[normalized] || normalizeOutletUploadText(value);
};
const OUTLET_OFF_DAYS = new Set(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);

const parseOutletOpenTime = (value, fieldName = 'Open time') => {
    const normalized = normalizeOutletUploadText(value);
    if (!normalized) {
        return { valid: true, value: null };
    }
    const match = normalized.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!match) {
        return { valid: false, error: `${fieldName} must be in HH:MM format.` };
    }
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) {
        return { valid: false, error: `${fieldName} must be a valid time.` };
    }
    return {
        valid: true,
        value: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`,
    };
};

const parseOutletOperatingHours = (value, fieldName = 'Operating hours') => {
    if (value == null || value === '') return { valid: true, value: null };
    let schedule;
    try {
        schedule = typeof value === 'string' ? JSON.parse(value) : value;
    } catch {
        return { valid: false, error: `${fieldName} must be valid JSON.` };
    }
    if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
        return { valid: false, error: `${fieldName} must be a weekly schedule.` };
    }
    const hasScheduleValue = [...OUTLET_OFF_DAYS].some((day) => {
        const entry = schedule[day];
        return Boolean(entry?.isOff)
            || ['firstHalfStart', 'firstHalfEnd', 'secondHalfStart', 'secondHalfEnd']
                .some((field) => normalizeOutletUploadText(entry?.[field]));
    });
    if (!hasScheduleValue) return { valid: true, value: null };
    const normalized = {};
    for (const day of OUTLET_OFF_DAYS) {
        const entry = schedule[day];
        if (!entry) continue;
        if (Boolean(entry.isOff)) {
            normalized[day] = { isOff: true };
            continue;
        }
        const parsed = {};
        for (const field of ['firstHalfStart', 'firstHalfEnd', 'secondHalfStart', 'secondHalfEnd']) {
            const result = parseOutletOpenTime(entry[field], `${fieldName} ${day}`);
            if (!result.valid || !result.value) {
                return { valid: false, error: `${fieldName}: enter both first-half and second-half times for ${day}, or mark it off.` };
            }
            parsed[field] = result.value.slice(0, 5);
        }
        if (parsed.firstHalfStart >= parsed.firstHalfEnd || parsed.secondHalfStart >= parsed.secondHalfEnd || parsed.firstHalfEnd > parsed.secondHalfStart) {
            return { valid: false, error: `${fieldName}: ${day} timings are not in order.` };
        }
        normalized[day] = { isOff: false, ...parsed };
    }
    return { valid: true, value: normalized };
};
const parseOutletUploadBoolean = (value) => ['yes', 'y', 'true', '1'].includes(normalizeOutletUploadKey(value));

export const uploadOutletsExcel = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Please select an outlet Excel file.' });
        }

        const extension = String(req.file.originalname || '').split('.').pop().toLowerCase();
        if (!['xlsx', 'xls'].includes(extension)) {
            return res.status(400).json({ error: 'Only XLS and XLSX files are supported.' });
        }

        const staffId = Number(req.params.id);
        const selectedCompany = normalizeOutletUploadText(req.body?.companyName);
        const selectedDay = normalizeOutletUploadDay(req.body?.day);
        const selectedLocation = normalizeOutletUploadText(req.body?.location);
        if (!Number.isInteger(staffId) || staffId <= 0 || !selectedCompany || !selectedDay || !selectedLocation) {
            return res.status(400).json({ error: 'Company, staff, day, and location must be selected before upload.' });
        }

        const staff = await StaffModel.getDetails(staffId);
        if (!staff) {
            return res.status(404).json({ error: 'Selected staff was not found.' });
        }
        const staffCompanies = String(staff.company_name || '').split(',').map(normalizeOutletUploadKey);
        if (!staffCompanies.includes(normalizeOutletUploadKey(selectedCompany))) {
            return res.status(400).json({ error: 'Selected company does not belong to the selected staff.' });
        }

        const workbook = xlsx.read(req.file.buffer, { type: 'buffer', cellDates: false });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(firstSheet, { header: 1, defval: '', raw: false });
        const headers = (rows[0] || []).map(normalizeOutletUploadKey);
        const expectedHeaders = [
            ['staff type'], ['company name'], ['staff name'], ['day'], ['location'],
            ['outlate detials', 'outlet details', 'erp id', 'outlet erp id'],
            ['outlate name', 'outlet name'], ['gst yes/no', 'gst applicable'],
            ['gst no', 'gst number'], ['contact', 'contact no'],
            ['whatsapp', 'whatsapp no'], ['location', 'google location'],
        ];
        const invalidHeaderIndex = expectedHeaders.findIndex(
            (aliases, index) => !aliases.includes(headers[index])
        );
        if (invalidHeaderIndex >= 0) {
            return res.status(400).json({
                error: `Invalid outlet template: column ${invalidHeaderIndex + 1} header is not recognized.`,
            });
        }
        const dataRows = rows.slice(1).filter((row) => row.some((cell) => normalizeOutletUploadText(cell)));
        if (dataRows.length === 0) {
            return res.status(400).json({ error: 'No outlet rows were found in the uploaded file.' });
        }

        const parsedCounters = [];
        const fileErpIds = new Set();
        const erpSuffix = await outletErpSuffixForStaff(staffId);
        for (let index = 0; index < dataRows.length; index++) {
            const row = dataRows[index];
            const rowNumber = index + 2;
            const [
                staffType, companyName, staffName, day, location, uploadedErpId,
                outletName, gstApplicable, gstNumber, contactNumber, whatsappNumber,
                googleLocation,
            ] = Array.from({ length: 12 }, (_, column) => normalizeOutletUploadText(row[column]));
            // EVEREST (NEEVAN) staff: the outlet's ERP ID + "NEEV".
            const outletErpId = withOutletErpSuffix(uploadedErpId, erpSuffix);

            const expectedStaffType = staff.staff_type === 'cnf' ? 'cnf' : 'distributor';
            if (normalizeOutletUploadKey(staffType).replace(/er$/, 'or') !== expectedStaffType) {
                return res.status(400).json({ error: `Row ${rowNumber}: staff type does not match the selected staff.` });
            }
            if (normalizeOutletUploadKey(companyName) !== normalizeOutletUploadKey(selectedCompany)) {
                return res.status(400).json({ error: `Row ${rowNumber}: company name does not match the selected company.` });
            }
            if (normalizeOutletUploadKey(staffName) !== normalizeOutletUploadKey(staff.name)) {
                return res.status(400).json({ error: `Row ${rowNumber}: staff name does not match the selected staff.` });
            }
            if (normalizeOutletUploadKey(normalizeOutletUploadDay(day)) !== normalizeOutletUploadKey(selectedDay)) {
                return res.status(400).json({ error: `Row ${rowNumber}: day does not match the selected day.` });
            }
            if (normalizeOutletUploadKey(location) !== normalizeOutletUploadKey(selectedLocation)) {
                return res.status(400).json({ error: `Row ${rowNumber}: location does not match the selected location.` });
            }
            if (!outletErpId) {
                return res.status(400).json({ error: `Row ${rowNumber}: ERP ID is mandatory (use the "outlate details" column).` });
            }
            if (!outletName) {
                return res.status(400).json({ error: `Row ${rowNumber}: outlet name is required.` });
            }
            const normalizedErpId = normalizeOutletUploadKey(outletErpId);
            if (fileErpIds.has(normalizedErpId)) {
                return res.status(400).json({ error: `Row ${rowNumber}: ERP ID ${outletErpId} is duplicated in this file.` });
            }
            fileErpIds.add(normalizedErpId);

            const existingCounter = await StaffModel.findCounterByErpId(outletErpId);
            if (existingCounter) {
                return res.status(400).json({
                    error: `Row ${rowNumber}: ERP ID ${outletErpId} was already uploaded for ${existingCounter.staff_name}.`,
                });
            }

            const contactValidation = validateDigitsOnly(contactNumber, `Row ${rowNumber} contact number`);
            if (!contactValidation.valid) {
                return res.status(400).json({ error: contactValidation.error });
            }
            const whatsappValidation = validateDigitsOnly(
                whatsappNumber || contactValidation.value,
                `Row ${rowNumber} WhatsApp number`
            );
            if (!whatsappValidation.valid) {
                return res.status(400).json({ error: whatsappValidation.error });
            }
            const googleLocationValidation = validateGoogleMapsLocation(
                googleLocation,
                `Row ${rowNumber} Google Location`
            );
            if (!googleLocationValidation.valid) {
                return res.status(400).json({ error: googleLocationValidation.error });
            }

            const hasGst = parseOutletUploadBoolean(gstApplicable);
            if (hasGst && !gstNumber) {
                return res.status(400).json({ error: `Row ${rowNumber}: GST number is required when GST is YES.` });
            }

            parsedCounters.push({
                outletErpId,
                outletName,
                contactNumber: contactValidation.value,
                whatsappNumber: whatsappValidation.value,
                address: '',
                googleLocation: googleLocationValidation.value,
                hasGst,
                gstNumber: hasGst ? gstNumber.toUpperCase() : null,
            });
        }

        await StaffModel.addCounters(staffId, selectedDay, selectedLocation, parsedCounters);
        return res.status(201).json({
            message: `${parsedCounters.length} outlet${parsedCounters.length === 1 ? '' : 's'} uploaded successfully.`,
            count: parsedCounters.length,
        });
    } catch (error) {
        console.error('Error uploading outlets:', error);
        return res.status(500).json({ error: 'Unable to upload outlets.' });
    }
};

export const downloadOutletsExcel = async (req, res) => {
    try {
        const outlets = await StaffModel.getAllCounters();
        const rows = outlets.map((outlet) => ({
            Staff: outlet.staff_name || '',
            Day: outlet.day || '',
            'Serial No': outlet.serial_no || '',
            'ERP ID': outlet.outlet_erp_id || '',
            'Outlet Name': outlet.outlet_name || '',
            'Contact No': outlet.contact_number || '',
            'WhatsApp No': outlet.whatsapp_number || '',
            Location: outlet.location_name || '',
            Address: outlet.address || '',
            'Google Location': outlet.google_location || '',
            'GST Applicable': outlet.has_gst ? 'Yes' : 'No',
            'GST Number': outlet.gst_number || '',
        }));
        const worksheet = xlsx.utils.json_to_sheet(rows, {
            header: [
                'Staff', 'Day', 'Serial No', 'ERP ID', 'Outlet Name', 'Contact No', 'WhatsApp No',
                'Location', 'Address', 'Google Location', 'GST Applicable', 'GST Number',
            ],
        });
        worksheet['!cols'] = [
            { wch: 28 }, { wch: 14 }, { wch: 10 }, { wch: 18 }, { wch: 32 }, { wch: 18 }, { wch: 18 },
            { wch: 24 }, { wch: 45 }, { wch: 55 }, { wch: 18 }, { wch: 20 },
        ];

        const workbook = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(workbook, worksheet, 'Outlets');
        const file = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="all_outlets.xlsx"');
        return res.send(file);
    } catch (error) {
        console.error('Error exporting outlets:', error);
        return res.status(500).json({ error: 'Unable to export outlets.' });
    }
};

export const downloadOutletUploadTemplate = async (req, res) => {
    try {
        const companies = await CompanyModel.getAll();
        const staffMembers = await StaffModel.getAll();
        const locationNames = await StaffModel.getAllAssignedLocationNames();
        const uniqueDropdownValues = (values) => [
            ...new Map(
                values
                    .map(normalizeOutletUploadText)
                    .filter(Boolean)
                    .map((value) => [normalizeOutletUploadKey(value), value])
            ).values(),
        ];
        const staffDropdownNames = uniqueDropdownValues(staffMembers.map((staff) => staff.name));
        const locationDropdownNames = uniqueDropdownValues(locationNames);
        const headers = [
            'staff Type',
            'Company Name',
            'staff Name',
            'Day',
            'location',
            'ERP ID',
            'Outlet Name',
            'GST YES/NO',
            'GST NO',
            'CONTACT',
            'WHATSAPP',
            'Google Location',
        ];
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'EduNextG Sales';
        const worksheet = workbook.addWorksheet('Upload Format', {
            views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
        });
        const instructions = workbook.addWorksheet('Instructions', {
            views: [{ showGridLines: false }],
        });
        const lists = workbook.addWorksheet('Lists', { state: 'veryHidden' });

        worksheet.addRow(headers);
        worksheet.columns = [
            { width: 16 }, { width: 24 }, { width: 26 }, { width: 14 },
            { width: 22 }, { width: 18 }, { width: 30 }, { width: 16 },
            { width: 20 }, { width: 18 }, { width: 18 }, { width: 52 },
        ];
        worksheet.getRow(1).height = 30;
        worksheet.getRow(1).eachCell((cell) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        });

        lists.getCell('A1').value = 'Staff Types';
        ['Distributor', 'CNF'].forEach((value, index) => { lists.getCell(index + 2, 1).value = value; });
        lists.getCell('B1').value = 'Companies';
        companies.forEach((company, index) => { lists.getCell(index + 2, 2).value = company.name; });
        lists.getCell('C1').value = 'Days';
        ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'CNF']
            .forEach((value, index) => { lists.getCell(index + 2, 3).value = value; });
        lists.getCell('D1').value = 'GST';
        ['YES', 'NO'].forEach((value, index) => { lists.getCell(index + 2, 4).value = value; });
        lists.getCell('E1').value = 'Staff Names';
        staffDropdownNames.forEach((value, index) => { lists.getCell(index + 2, 5).value = value; });
        lists.getCell('F1').value = 'Locations';
        locationDropdownNames.forEach((value, index) => { lists.getCell(index + 2, 6).value = value; });

        const companyLastRow = Math.max(companies.length + 1, 2);
        const staffLastRow = Math.max(staffDropdownNames.length + 1, 2);
        const locationLastRow = Math.max(locationDropdownNames.length + 1, 2);
        for (let row = 2; row <= 501; row++) {
            worksheet.getCell(row, 1).dataValidation = {
                type: 'list', allowBlank: false, formulae: ["'Lists'!$A$2:$A$3"],
                showErrorMessage: true, errorTitle: 'Select Staff Type', error: 'Choose a value from the dropdown.',
            };
            worksheet.getCell(row, 2).dataValidation = {
                type: 'list', allowBlank: false, formulae: [`'Lists'!$B$2:$B$${companyLastRow}`],
                showErrorMessage: true, errorTitle: 'Select Company', error: 'Choose a company from the dropdown.',
            };
            worksheet.getCell(row, 3).dataValidation = {
                type: 'list', allowBlank: false, formulae: [`'Lists'!$E$2:$E$${staffLastRow}`],
                showErrorMessage: true, errorTitle: 'Select Staff', error: 'Choose a staff name from the dropdown.',
            };
            worksheet.getCell(row, 4).dataValidation = {
                type: 'list', allowBlank: false, formulae: ["'Lists'!$C$2:$C$8"],
                showErrorMessage: true, errorTitle: 'Select Day', error: 'Choose a day from the dropdown.',
            };
            worksheet.getCell(row, 5).dataValidation = {
                type: 'list', allowBlank: false, formulae: [`'Lists'!$F$2:$F$${locationLastRow}`],
                showErrorMessage: true, errorTitle: 'Select Location', error: 'Choose a location from the dropdown.',
            };
            worksheet.getCell(row, 8).dataValidation = {
                type: 'list', allowBlank: false, formulae: ["'Lists'!$D$2:$D$3"],
                showErrorMessage: true, errorTitle: 'Select GST', error: 'Choose YES or NO.',
            };
            worksheet.getRow(row).height = 22;
            worksheet.getRow(row).eachCell({ includeEmpty: true }, (cell) => {
                cell.numFmt = '@';
                cell.border = { bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } } };
            });
        }

        instructions.columns = [{ width: 8 }, { width: 90 }];
        instructions.addRow(['ADD OUTLET UPLOAD INSTRUCTIONS']);
        instructions.mergeCells('A1:B1');
        instructions.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
        instructions.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        instructions.getRow(1).height = 30;
        [
            'Select Company, Staff, Day, and Location before uploading.',
            'Every Excel row must match the selected Company, Staff, Day, and Location.',
            'ERP ID is mandatory and cannot be uploaded more than once.',
            'Use only one Day and one Location in each upload file.',
            'If GST YES/NO is NO, leave GST NO blank.',
            'If GST YES/NO is YES, GST NO is mandatory.',
            'CONTACT and WHATSAPP must contain numbers only.',
            'Google Location must be a Google Maps short share link.',
            'Serial numbers are assigned automatically in upload order.',
        ].forEach((rule, index) => instructions.addRow([index + 1, rule]));

        const file = await workbook.xlsx.writeBuffer();

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Add_Outlet_Upload_Template.xlsx"');
        return res.send(file);
    } catch (error) {
        console.error('Error creating outlet upload template:', error);
        return res.status(500).json({ error: 'Unable to create outlet upload template.' });
    }
};

export const getNextBillNumber = async (req, res) => {
    try {
        const { id } = req.params;
        const staff = await StaffModel.getDetails(id);
        if (!staff) {
            return res.status(404).json({ error: 'Staff not found' });
        }

        const requestedCompany = String(req.query.companyName || '').trim();
        const fallbackCompany = String(staff.company_name || '')
            .split(',')
            .map((name) => name.trim())
            .find(Boolean);
        const companyName = requestedCompany || fallbackCompany || '';
        const billNumber = await StaffModel.generateUniqueBillNumber(id, companyName);

        res.status(200).json({ billNumber });
    } catch (error) {
        console.error('Error generating bill number:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// An invoice for an outlet 14+ days overdue: saved as cancelled, with no stock taken.
export const cancelOverdueSale = async (req, res) => {
    try {
        const staffId = Number(req.params.id);
        const { date, lineItems } = req.body;
        const outletValidation = validatePositiveInteger(req.body.outletId, 'Outlet');
        if (!outletValidation.valid) return res.status(400).json({ error: outletValidation.error });
        const invoiceValidation = validateRequiredText(req.body.invoiceNumber, 'Invoice number');
        if (!invoiceValidation.valid) return res.status(400).json({ error: invoiceValidation.error });
        const priceValidation = validateNumeric(req.body.price, 'Price');
        if (!priceValidation.valid) return res.status(400).json({ error: priceValidation.error });
        const itemCountValidation = validatePositiveInteger(req.body.itemCount, 'No. of item');
        if (!itemCountValidation.valid) return res.status(400).json({ error: itemCountValidation.error });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return res.status(400).json({ error: 'Sale date is invalid.' });

        const staff = await StaffModel.getDetails(staffId);
        if (!staff) return res.status(404).json({ error: 'Staff not found' });

        // Never trust the client: this is only for outlets that are really that far overdue.
        const [overdue] = await getOverdueOutlets([outletValidation.value]);
        if (!overdue || Number(overdue.maxOverdueDays) <= SELF_APPROVE_OVERDUE_DAYS) {
            return res.status(409).json({ error: `This outlet is not overdue by more than ${SELF_APPROVE_OVERDUE_DAYS} days. Save the sale normally.` });
        }
        if (await StaffModel.findSaleByInvoice(staffId, invoiceValidation.value)) {
            return res.status(400).json({ error: 'Same invoice number already exists.' });
        }

        const sale = await StaffModel.saveOverdueCancelledSale(staffId, date, {
            outletId: outletValidation.value,
            invoiceNumber: invoiceValidation.value,
            itemCount: itemCountValidation.value,
            price: priceValidation.value,
            billType: parseBillType(req.body.billType),
            lineItems: Array.isArray(lineItems) ? lineItems : [],
        });
        return res.status(201).json({ message: `Invoice ${sale.invoiceNumber} cancelled due to overdue.`, sale });
    } catch (error) {
        console.error('Error cancelling overdue invoice:', error);
        return res.status(500).json({ error: 'Unable to cancel this invoice.' });
    }
};

export const recordSales = async (req, res) => {
    try {
        const { id } = req.params;
        const { date, sales, permissionGranted, permissionNote, ownPermission, otherDayOwnPermission, otherDayNote, companyName: requestCompanyName } = req.body;

        if (!date || !Array.isArray(sales)) {
            return res.status(400).json({ error: 'Date and sales array are required' });
        }

        const staff = await StaffModel.getDetails(id);
        const resolvedCompanyName =
            String(requestCompanyName || '').trim() ||
            String(staff?.company_name || '')
                .split(',')
                .map((name) => name.trim())
                .find(Boolean) ||
            '';

        if (resolvedCompanyName) {
            const company = await CompanyModel.getByName(resolvedCompanyName);
            if (company && Number(company.creates_sale_bill) === 0) {
                return res.status(400).json({ error: `Sale bills are turned off for ${company.name}.` });
            }
        }

        const deliveryBoyCache = new Map();
        const validatedSales = [];
        const invoiceNumbers = new Set();
        for (let i = 0; i < sales.length; i++) {
            const item = sales[i];
            const outletValidation = validatePositiveInteger(item.outletId, `Sale ${i + 1} outlet ID`);
            if (!outletValidation.valid) {
                return res.status(400).json({ error: outletValidation.error });
            }

            let invoiceValue = String(item.invoiceNumber || '').trim();
            if (!invoiceValue) {
                invoiceValue = await StaffModel.generateUniqueBillNumber(
                    id,
                    resolvedCompanyName,
                    [...invoiceNumbers]
                );
            }

            const invoiceValidation = validateRequiredText(
                invoiceValue,
                `Sale ${i + 1} invoice number`
            );
            if (!invoiceValidation.valid) {
                return res.status(400).json({ error: invoiceValidation.error });
            }
            const priceValidation = validateNumeric(item.price, `Sale ${i + 1} price`);
            if (!priceValidation.valid) {
                return res.status(400).json({ error: priceValidation.error });
            }
            const itemCountValidation = validatePositiveInteger(item.itemCount, `Sale ${i + 1} no. of item`);
            if (!itemCountValidation.valid) {
                return res.status(400).json({ error: itemCountValidation.error });
            }

            const billType = parseBillType(item.billType);
            if (!billType) {
                return res.status(400).json({ error: `Choose Cash or Credit for invoice ${invoiceValidation.value}.` });
            }

            const normalizedInvoice = normalizeInvoiceNumber(invoiceValidation.value);
            const requisitionNumber = String(item.requisitionNumber || '').trim();
            if (
                requisitionNumber
                && normalizedInvoice === normalizeInvoiceNumber(requisitionNumber)
            ) {
                return res.status(400).json({
                    error: 'Invoice number must be different from the requisition number.',
                });
            }
            if (invoiceNumbers.has(normalizedInvoice)) {
                return res.status(400).json({ error: 'Same invoice number already exists in this entry.' });
            }

            const duplicateInvoice = await StaffModel.findSaleByInvoice(id, invoiceValidation.value);
            if (duplicateInvoice) {
                return res.status(400).json({ error: 'Same invoice number already exists.' });
            }
            invoiceNumbers.add(normalizedInvoice);

            let deliveryBoyId = null;
            let deliveryBoyName = '';
            if (item.deliveryBoyId) {
                const deliveryBoyValidation = validatePositiveInteger(
                    item.deliveryBoyId,
                    `Sale ${i + 1} delivery boy`
                );
                if (!deliveryBoyValidation.valid) {
                    return res.status(400).json({ error: deliveryBoyValidation.error });
                }
                deliveryBoyId = deliveryBoyValidation.value;
                
                deliveryBoyName = deliveryBoyCache.get(deliveryBoyId);
                if (!deliveryBoyName) {
                    const deliveryBoy = await DeliveryBoyModel.getById(deliveryBoyId);
                    if (!deliveryBoy) {
                        return res.status(400).json({ error: `Sale ${i + 1}: delivery boy not found` });
                    }
                    deliveryBoyName = deliveryBoy.name;
                    deliveryBoyCache.set(deliveryBoyId, deliveryBoyName);
                }
            }

            const vehicleNo = item.vehicleNo ? item.vehicleNo.trim() : null;

            validatedSales.push({
                outletId: outletValidation.value,
                invoiceNumber: invoiceValidation.value,
                requisitionNumber,
                itemCount: itemCountValidation.value,
                price: priceValidation.value,
                deliveryBoyId,
                vehicleNo,
                paymentMode: 'cash',
                billType,
                lineItems: Array.isArray(item.lineItems)
                    ? item.lineItems
                        .map((line) => ({
                            productErpId: String(line.productErpId || line.product_erp_id || '').trim(),
                            productName: String(line.productName || line.product_name || '').trim(),
                            productDivision: String(line.productDivision || line.product_division || '').trim(),
                            variantName: String(line.variantName || line.variant_name || '').trim(),
                            qty: Number(line.qty) || 0,
                            rate: Number(line.rate) || 0,
                            lineTotal: Number(line.lineTotal ?? line.line_total) || 0,
                        }))
                        .filter((line) => line.productErpId && line.productErpId !== '__existing_sale__' && line.qty > 0)
                    : [],
            });
        }

        const outletIds = [...new Set(validatedSales.map((sale) => sale.outletId))];
        const isAdmin = req.user?.role === 'admin';

        // Only today's bit can be billed directly. Another day's outlet needs an admin-approved
        // request for this staff + date + outlet (admin is the approver, so admin can bill directly).
        let otherDayApprovals = [];
        // "Own permission" (other_day_own_permission): bill other-day outlets with a reason, no admin approval.
        let otherDayOwn = null;
        const addSalesPermissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
        const canOwnPermitOtherDay = addSalesPermissions.includes('add_sales') && addSalesPermissions.includes('other_day_own_permission');
        if (!isAdmin) {
            const otherDayOutlets = await getOtherDayOutlets(outletIds, date);
            if (otherDayOutlets.length > 0) {
                const otherDayIds = otherDayOutlets.map((outlet) => outlet.outletId);
                const approvals = await OtherDaySaleRequestModel.findApproved({
                    staffId: Number(id), saleDate: date, outletIds: otherDayIds,
                });
                const approvalByOutlet = new Map();
                approvals.forEach((request) => {
                    if (!approvalByOutlet.has(Number(request.outlet_id))) approvalByOutlet.set(Number(request.outlet_id), request);
                });
                // An approved overdue request is admin's OK for this exact staff + date + outlet sale,
                // so it covers the bit/date rule too (e.g. "Create invoice" the day after approval).
                const overdueApproved = new Set(
                    (await OverdueSaleRequestModel.findApproved({ staffId: Number(id), saleDate: date, outletIds: otherDayIds }))
                        .map((request) => Number(request.outlet_id))
                );
                const missing = otherDayOutlets.filter(
                    (outlet) => !approvalByOutlet.has(outlet.outletId) && !overdueApproved.has(outlet.outletId)
                );
                if (missing.length > 0 && otherDayOwnPermission && canOwnPermitOtherDay) {
                    const reason = String(otherDayNote || '').trim();
                    if (!reason) {
                        return res.status(400).json({ code: 'OTHER_DAY_NOTE_REQUIRED', error: 'Enter the reason for adding this sale on your own permission.' });
                    }
                    if (reason.length > 1000) {
                        return res.status(400).json({ error: 'Reason must be 1000 characters or less.' });
                    }
                    otherDayOwn = { outlets: missing, note: reason, requester: await getRequester(req.user) };
                } else if (missing.length > 0) {
                    const requests = await OtherDaySaleRequestModel.getLatestForSale({
                        staffId: Number(id), saleDate: date, outletIds: missing.map((outlet) => outlet.outletId),
                    });
                    const otherDate = missing[0].reason === 'other_date';
                    return res.status(409).json({
                        code: 'OTHER_DAY_PERMISSION_REQUIRED',
                        error: otherDate
                            ? `You can add sales directly only for today's date (${missing[0].todayDate}). `
                                + 'Send a request to admin to add sales for another date.'
                            : `You can add sales only for today's (${missing[0].todayDay}) bit. `
                                + 'Send a request to admin for the other-day outlets and add the sales after it is approved.',
                        reason: missing[0].reason,
                        todayDay: missing[0].todayDay,
                        todayDate: missing[0].todayDate,
                        otherDayOutlets: missing,
                        requests,
                        canOwnPermission: canOwnPermitOtherDay,
                    });
                }
                otherDayApprovals = otherDayOutlets
                    .map((outlet) => approvalByOutlet.get(outlet.outletId))
                    .filter(Boolean);
            }
        }

        const overdueOutlets = await getOverdueOutlets(outletIds);
        const userPermissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
        // "Own permission": bill a 14+ days overdue outlet with a reason, no admin approval.
        // Overdue on own reason: the user's range of overdue days (Permissions page).
        const ownRange = isAdmin ? null : overdueRangeFor(req.user);
        const billFor = (outletId) => Math.round(sales
            .filter((sale) => Number(sale?.outletId) === Number(outletId))
            .reduce((total, sale) => total + (Number(sale?.price) || 0), 0) * 100) / 100;
        // Approver tiers: someone chosen as the approver for other users' overdue sales (and still
        // holding Overdue Approval) may bill the same tier (days and bill limit) on their own reason.
        const approvesTiers = !isAdmin && userPermissions.includes('add_sales') && userPermissions.includes('overdue_approval')
            ? (Array.isArray(req.user?.overdueApprovesTiers) ? req.user.overdueApprovesTiers : [])
            : [];
        const inRange = (outlet) => canUseOwnOverduePermission(req.user, outlet.maxOverdueDays, billFor(outlet.outletId));
        const ownLimitText = [
            ownRange ? rangeText(ownRange) : '',
            ...approvesTiers.map((tier) => `${rangeText(tier)}${tier.maxAmount == null ? '' : ` below Rs. ${tier.maxAmount}`} (your approver tier)`),
        ].filter(Boolean).join(', ');
        let ownApprovedOutlets = [];
        let ownApproval = null;
        // Approver tier (Permissions page): shows Add Sales who each outlet's request will go to.
        // The send endpoints work it out again; this is only for the screen.
        const approverRule = isAdmin ? null : req.user?.overdueApproverRule || null;
        const withApprovalRoute = (outlets) => outlets.map((outlet) => {
            const bill = billFor(outlet.outletId);
            const route = approvalRouteFor(approverRule, outlet.maxOverdueDays, bill);
            return {
                ...outlet,
                billAmount: bill,
                approvalTo: route.to,
                approverName: route.approverName || null,
                requiresTierApproval: rangeCovers(approverRule, outlet.maxOverdueDays),
            };
        });

        // 14 days or more overdue: the invoice can't be billed. The user cancels it or sends it for
        // approval, unless Admin already approved this exact sale or the user has the own permission.
        const tooOldOutlets = overdueOutlets.filter((outlet) => Number(outlet.maxOverdueDays) > SELF_APPROVE_OVERDUE_DAYS);
        if (tooOldOutlets.length > 0) {
            const alreadyApproved = new Set(
                (await OverdueSaleRequestModel.findApproved({
                    staffId: Number(id), saleDate: date, outletIds: tooOldOutlets.map((outlet) => outlet.outletId),
                })).map((request) => Number(request.outlet_id))
            );
            const blocked = tooOldOutlets.filter((outlet) => !alreadyApproved.has(outlet.outletId));
            // Admin, or every blocked outlet is inside the user's own-reason range.
            const canOwnPermitOverdue = isAdmin || (blocked.length > 0 && blocked.every(inRange));
            if (blocked.length > 0 && ownPermission && canOwnPermitOverdue) {
                const reason = String(permissionNote || '').trim();
                if (!reason) {
                    return res.status(400).json({ code: 'PERMISSION_NOTE_REQUIRED', error: 'Enter the reason for adding this sale on your own permission.' });
                }
                if (reason.length > 1000) {
                    return res.status(400).json({ error: 'Reason must be 1000 characters or less.' });
                }
                ownApprovedOutlets = blocked;
                ownApproval = { note: reason, requester: await getRequester(req.user) };
            } else if (blocked.length > 0) {
                return res.status(409).json({
                    code: 'OVERDUE_CANCEL_REQUIRED',
                    error: `Credit is overdue by more than ${SELF_APPROVE_OVERDUE_DAYS} days, so this invoice cannot be billed.`,
                    overdueOutlets: withApprovalRoute(blocked),
                    canOwnPermission: canOwnPermitOverdue,
                });
            }
        }
        const ownApprovedIds = new Set(ownApprovedOutlets.map((outlet) => outlet.outletId));

        let claimedRequestIds = [];
        let approvedRequests = [];
        let adminPermission = null;
        // Outlets billed with the "7 days overdue" permission (reason given, no admin approval).
        let selfApprovedOutlets = [];
        let selfApproval = null;
        const canSelfApproveOverdue = !isAdmin && (Boolean(ownRange) || approvesTiers.length > 0);

        if (overdueOutlets.length > 0) {
            if (isAdmin && permissionGranted) {
                // Admin is the approver, so an admin can allow it directly with a note.
                const note = String(permissionNote || '').trim();
                if (!note) {
                    return res.status(400).json({
                        code: 'PERMISSION_NOTE_REQUIRED',
                        error: 'Permission note is required to add sales for overdue ERP credit.',
                        overdueOutlets,
                    });
                }
                const admin = await getRequester(req.user);
                adminPermission = { note, adminId: admin.id, adminName: admin.name };
            } else {
                // Everyone else needs an admin-approved request for this staff, date and outlet.
                const overdueIds = overdueOutlets.map((outlet) => outlet.outletId);
                const approvals = await OverdueSaleRequestModel.findApproved({
                    staffId: Number(id), saleDate: date, outletIds: overdueIds,
                });
                const approvalByOutlet = new Map();
                approvals.forEach((request) => {
                    if (!approvalByOutlet.has(Number(request.outlet_id))) approvalByOutlet.set(Number(request.outlet_id), request);
                });
                let missing = overdueOutlets.filter(
                    (outlet) => !approvalByOutlet.has(outlet.outletId) && !ownApprovedIds.has(outlet.outletId)
                );

                // 7-day permission: if every outlet still needing approval is overdue by
                // SELF_APPROVE_OVERDUE_DAYS or less, the user can add the sale with a reason.
                // Anything older still needs admin approval.
                if (
                    canSelfApproveOverdue
                    && missing.length > 0
                    && missing.every(inRange)
                ) {
                    const reason = String(permissionNote || '').trim();
                    if (!permissionGranted || !reason) {
                        const requests = await OverdueSaleRequestModel.getLatestForSale({
                            staffId: Number(id), saleDate: date, outletIds: overdueIds,
                        });
                        return res.status(409).json({
                            code: 'OVERDUE_PERMISSION_REQUIRED',
                            approvalRequired: false,
                            selfApproval: true,
                            selfApproveDays: SELF_APPROVE_OVERDUE_DAYS,
                            error: `You can bill outlets overdue by ${ownLimitText} on your own reason. `
                                + 'Give a reason to add the sales. Admin will see it.',
                            overdueOutlets: missing,
                            requests,
                        });
                    }
                    if (reason.length > 1000) {
                        return res.status(400).json({ error: 'Reason must be 1000 characters or less.' });
                    }
                    selfApprovedOutlets = missing;
                    selfApproval = { note: reason, requester: await getRequester(req.user) };
                    missing = [];
                }

                if (missing.length > 0) {
                    const requests = await OverdueSaleRequestModel.getLatestForSale({
                        staffId: Number(id), saleDate: date, outletIds: overdueIds,
                    });
                    const beyondSelfLimit = canSelfApproveOverdue && missing.some((outlet) => !inRange(outlet));
                    return res.status(409).json({
                        code: 'OVERDUE_PERMISSION_REQUIRED',
                        approvalRequired: !isAdmin,
                        error: isAdmin
                            ? 'One or more outlets have credit overdue by more than 3 days. Permission is required to add sales.'
                            : beyondSelfLimit
                                ? `Your overdue permission covers ${ownLimitText} only. `
                                    + 'Send a request for approval for the outlets outside it and add the sales after it is approved. '
                                    + 'Outlets inside your range only need your reason.'
                                : 'One or more outlets have credit overdue by more than 3 days. Send a request to admin and add the sales after it is approved.',
                        // With the permission, only the outlets beyond the limit go to admin;
                        // the rest are added with a reason on the next save.
                        overdueOutlets: withApprovalRoute(beyondSelfLimit
                            ? missing.filter((outlet) => !inRange(outlet))
                            : overdueOutlets.filter((outlet) => !ownApprovedIds.has(outlet.outletId))),
                        requests,
                    });
                }
                approvedRequests = overdueOutlets
                    .map((outlet) => approvalByOutlet.get(outlet.outletId))
                    .filter(Boolean);

                // The approval covers only the invoice(s) that were requested: same invoice no., amount, items.
                const mismatched = approvedRequests.filter((request) => {
                    const approvedSales = request.sales_payload?.sales;
                    if (!Array.isArray(approvedSales)) return false; // old requests saved without invoice details
                    const submitted = sales.filter((sale) => Number(sale?.outletId) === Number(request.outlet_id));
                    return !salesMatchApproval(approvedSales, submitted);
                });
                if (mismatched.length > 0) {
                    const details = mismatched.map((request) => {
                        const summary = request.sales_summary || {};
                        const invoices = (summary.invoiceNumbers || []).join(', ') || '-';
                        return `${request.outlet_name || request.outlet_erp_id}: invoice ${invoices}, ₹${Number(summary.totalAmount || 0).toFixed(2)}`;
                    });
                    return res.status(409).json({
                        code: 'OVERDUE_APPROVAL_MISMATCH',
                        error: `Admin approved only the requested invoice (${details.join('; ')}). Create that invoice from the Pending list, or send a new request after using it.`,
                        requests: mismatched,
                    });
                }
                claimedRequestIds = await OverdueSaleRequestModel.claim(approvedRequests.map((request) => request.id));
                if (claimedRequestIds.length !== approvedRequests.length) {
                    await OverdueSaleRequestModel.release(claimedRequestIds);
                    return res.status(409).json({
                        error: 'This approval has already been used. Refresh and send a new request if needed.',
                    });
                }
            }
        }

        // Use up the other-day bit approvals only once every other check has passed.
        const claimedOtherDayIds = await OtherDaySaleRequestModel.claim(otherDayApprovals.map((request) => request.id));
        if (claimedOtherDayIds.length !== otherDayApprovals.length) {
            await OtherDaySaleRequestModel.release(claimedOtherDayIds).catch(() => {});
            await OverdueSaleRequestModel.release(claimedRequestIds).catch(() => {});
            return res.status(409).json({
                code: 'OTHER_DAY_PERMISSION_REQUIRED',
                error: 'The other-day bit approval has already been used. Send a new request if needed.',
            });
        }

        let savedSales;
        try {
            savedSales = await StaffModel.saveSales(id, date, validatedSales, {
                companyName: resolvedCompanyName,
            });
        } catch (saveError) {
            await OverdueSaleRequestModel.release(claimedRequestIds).catch(() => {});
            await OtherDaySaleRequestModel.release(claimedOtherDayIds).catch(() => {});
            throw saveError;
        }

        // Other-day outlets billed on the user's own permission: listed for admin (never blocks the sale).
        if (otherDayOwn) {
            try {
                await OtherDaySaleRequestModel.recordOwnPermission({
                    staffId: Number(id), saleDate: date, outlets: otherDayOwn.outlets, note: otherDayOwn.note, requester: otherDayOwn.requester,
                });
            } catch (logError) {
                console.error('Unable to record other-day own permission:', logError);
            }
        }

        // Keep the permission log (overdue_sale_permissions) as before.
        try {
            for (const overdueOutlet of overdueOutlets) {
                const request = approvedRequests.find((item) => Number(item.outlet_id) === overdueOutlet.outletId);
                if (ownApproval && ownApprovedIds.has(overdueOutlet.outletId)) {
                    const { requester, note } = ownApproval;
                    // Shown to admin under Overdue Requests -> "Own permission (14+ days)".
                    await OverdueSaleRequestModel.recordSelfApproved({
                        staffId: Number(id),
                        saleDate: date,
                        outlet: overdueOutlet,
                        note,
                        kind: 'own',
                        salesPayload: {
                            companyName: String(resolvedCompanyName || '').trim(),
                            sales: sales
                                .filter((sale) => Number(sale?.outletId) === overdueOutlet.outletId)
                                .map(cleanSaleForRequest),
                        },
                        requester,
                    });
                    await StaffModel.createOverdueSalePermission({
                        staffId: id,
                        saleDate: date,
                        outletId: overdueOutlet.outletId,
                        outletErpId: overdueOutlet.outletErpId,
                        outletName: overdueOutlet.outletName,
                        maxOverdueDays: overdueOutlet.maxOverdueDays,
                        overdueCreditIds: overdueOutlet.credits.map((credit) => credit.creditPaymentId),
                        overdueDetails: overdueOutlet.credits,
                        permissionNote: `Own permission, ${overdueOutlet.maxOverdueDays} days overdue (by ${requester.name}): ${note}`,
                        permittedByAdminId: null,
                        permittedByName: `${requester.name} (own permission)`,
                    });
                    continue;
                }
                const selfApproved = selfApproval
                    && selfApprovedOutlets.some((outlet) => outlet.outletId === overdueOutlet.outletId);
                if (selfApproved) {
                    const { requester, note } = selfApproval;
                    // Shown to admin under Overdue Requests -> "Staff approved (7-day permission)".
                    await OverdueSaleRequestModel.recordSelfApproved({
                        staffId: Number(id),
                        saleDate: date,
                        outlet: overdueOutlet,
                        note,
                        salesPayload: {
                            companyName: String(resolvedCompanyName || '').trim(),
                            sales: sales
                                .filter((sale) => Number(sale?.outletId) === overdueOutlet.outletId)
                                .map(cleanSaleForRequest),
                        },
                        requester,
                    });
                    await StaffModel.createOverdueSalePermission({
                        staffId: id,
                        saleDate: date,
                        outletId: overdueOutlet.outletId,
                        outletErpId: overdueOutlet.outletErpId,
                        outletName: overdueOutlet.outletName,
                        maxOverdueDays: overdueOutlet.maxOverdueDays,
                        overdueCreditIds: overdueOutlet.credits.map((credit) => credit.creditPaymentId),
                        overdueDetails: overdueOutlet.credits,
                        permissionNote: `7 days overdue permission (by ${requester.name}): ${note}`,
                        permittedByAdminId: null,
                        permittedByName: `${requester.name} (7-day permission)`,
                    });
                    continue;
                }
                if (!adminPermission && !request) continue;
                await StaffModel.createOverdueSalePermission({
                    staffId: id,
                    saleDate: date,
                    outletId: overdueOutlet.outletId,
                    outletErpId: overdueOutlet.outletErpId,
                    outletName: overdueOutlet.outletName,
                    maxOverdueDays: overdueOutlet.maxOverdueDays,
                    overdueCreditIds: overdueOutlet.credits.map((credit) => credit.creditPaymentId),
                    overdueDetails: overdueOutlet.credits,
                    permissionNote: adminPermission
                        ? adminPermission.note
                        : `Approved request #${request.id} (by ${request.requested_by_name || 'user'}): ${request.request_note || ''}${request.review_note ? ` | Admin: ${request.review_note}` : ''}`,
                    permittedByAdminId: adminPermission ? adminPermission.adminId : request.reviewed_by_admin_id,
                    permittedByName: adminPermission ? adminPermission.adminName : request.reviewed_by_name,
                });
            }
        } catch (logError) {
            console.error('Sales saved, but overdue permission log failed:', logError);
        }

        const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(
            new Date(`${date}T12:00:00`)
        );

        res.status(201).json({
            message: 'Sales recorded successfully',
            summary: {
                date,
                dayName,
                staffName: staff?.name || '',
                companyName: staff?.company_name || '',
                sales: savedSales,
            },
        });
    } catch (error) {
        console.error('Error recording sales:', error);
        if (
            error.message?.includes('Insufficient stock')
            || error.message?.includes('not available in current stock')
            || error.message?.includes('Physical stock is not available')
            || error.message?.includes('No DMS stock upload found')
        ) {
            return res.status(400).json({ error: error.message });
        }
        if (error.code === 'REQUISITION_NOT_APPROVED') {
            return res.status(409).json({ error: error.message });
        }
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({
                error:
                    'Could not save multiple invoices for the same outlet. Restart the backend server so the database migration can run, or run: npm run update-schema',
            });
        }
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateSale = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { invoiceNumber, price, itemCount } = req.body;

        const invoiceValidation = validateRequiredText(invoiceNumber, 'Invoice number');
        if (!invoiceValidation.valid) {
            return res.status(400).json({ error: invoiceValidation.error });
        }
        const priceValidation = validateNumeric(price, 'Price');
        if (!priceValidation.valid) {
            return res.status(400).json({ error: priceValidation.error });
        }
        const itemCountValidation = validatePositiveInteger(itemCount, 'No. of item');
        if (!itemCountValidation.valid) {
            return res.status(400).json({ error: itemCountValidation.error });
        }

        const existing = await StaffModel.getSaleById(saleId);
        if (!existing) {
            return res.status(404).json({ error: 'Sale not found' });
        }

        const duplicateInvoice = await StaffModel.findSaleByInvoice(
            existing.staff_id,
            invoiceValidation.value,
            saleId
        );
        if (duplicateInvoice) {
            return res.status(400).json({ error: 'Same invoice number already exists.' });
        }

        const updated = await StaffModel.updateSale(
            saleId,
            invoiceValidation.value,
            priceValidation.value,
            itemCountValidation.value,
            parseBillType(req.body.billType)
        );

        res.status(200).json({
            message: 'Sale updated successfully',
            sale: {
                id: updated.id,
                shopName: updated.outlet_name,
                outletErpId: updated.outlet_erp_id || '',
                invoiceNumber: updated.invoice_number,
                itemCount: updated.item_count,
                stickerNumber: updated.sticker_number,
                amount: updated.price,
                billType: updated.bill_type,
                deliveryBoyName: updated.delivery_boy_name || '',
                vehicleNo: updated.vehicle_no || '',
            },
        });
    } catch (error) {
        console.error('Error updating sale:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deleteSale = async (req, res) => {
    try {
        const { saleId } = req.params;
        const existing = await StaffModel.getSaleById(saleId);
        if (!existing) {
            return res.status(404).json({ error: 'Sale not found' });
        }

        await StaffModel.deleteSale(saleId);
        res.status(200).json({ message: 'Sale deleted successfully' });
    } catch (error) {
        console.error('Error deleting sale:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Moving to Suspense needs a reason. Admin moves at once (logged as an
// approved request); anyone else sends a request for admin approval.
// Returning bills from Suspense needs neither.
export const setSalesSuspense = async (req, res) => {
    const { saleIds, suspense } = req.body;
    if (!Array.isArray(saleIds) || !saleIds.length || saleIds.length > 10000 ||
        saleIds.some((id) => !Number.isSafeInteger(id) || id <= 0) || typeof suspense !== 'boolean') {
        return res.status(400).json({ error: 'Select valid bills (up to 10,000 at a time).' });
    }
    try {
        const ids = [...new Set(saleIds)];
        if (suspense) {
            const reason = String(req.body.reason || '').trim();
            if (!reason) return res.status(400).json({ code: 'SUSPENSE_REASON_REQUIRED', error: 'Enter the reason for moving these bills to Suspense.' });
            if (reason.length > 1000) return res.status(400).json({ error: 'Reason must be 1000 characters or less.' });
            const requester = await getRequester(req.user);
            const { request, skippedIds } = await SuspenseRequestModel.create({ saleIds: ids, reason, requester });
            if (!request) {
                return res.status(409).json({
                    error: 'None of these bills can be moved: they are already in Suspense, no longer pending delivery, or already waiting for admin approval.',
                    movedIds: [], skippedIds,
                });
            }
            if (req.user?.role === 'admin') {
                const approved = await SuspenseRequestModel.review(request.id, { approve: true, note: 'Moved directly by admin', admin: requester });
                return res.status(200).json({
                    updated: approved.moved_ids.length,
                    movedIds: approved.moved_ids,
                    skippedIds: [...skippedIds, ...approved.skipped_ids],
                    request: approved,
                });
            }
            return res.status(202).json({
                pendingApproval: true,
                message: `Request #${request.id} sent to admin: ${request.sale_ids.length} bill(s) will move to Suspense after approval.${skippedIds.length ? ` ${skippedIds.length} skipped (already in Suspense, not pending delivery, or already requested).` : ''}`,
                request,
                movedIds: [],
                skippedIds,
            });
        }
        const result = await StaffModel.setSalesSuspense(ids, false);
        return res.status(200).json(result);
    } catch (error) {
        console.error('Error updating suspense bills:', error);
        return res.status(500).json({ error: suspense ? 'Unable to move bills to Suspense.' : 'Unable to return bills from Suspense.' });
    }
};

export const moveUnupdatedSalesToDelivery = async (req, res) => {
    const { saleIds } = req.body;
    if (!Array.isArray(saleIds) || !saleIds.length || saleIds.length > 10000 ||
        saleIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
        return res.status(400).json({ error: 'Select valid bills to move (up to 10,000 at a time).' });
    }
    try {
        const result = await StaffModel.moveUnupdatedSalesToDelivery([...new Set(saleIds)]);
        return res.status(200).json(result);
    } catch (error) {
        console.error('Error moving bills to delivery:', error);
        return res.status(500).json({ error: 'Unable to move bills to Delivery Management.' });
    }
};

export const updatePackagingStatus = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { packagingStatus, deliveryBoyId, deliveryStaffId, vehicleNo, deliveryDate, statusDate, expectedStatus, packedItemCount, boxCount, packetCount, packedById } = req.body;
        const cancellationReason = String(req.body?.cancellationReason || '').trim();

        if (!['not_packing', 'packing', 'packing_done', 'out_for_delivery', 'delivered', 'cancelled', 'returned'].includes(packagingStatus)) {
            return res.status(400).json({ error: 'Invalid packaging status' });
        }
        if (packagingStatus === 'cancelled' && !cancellationReason) {
            return res.status(400).json({ error: 'Cancellation reason is required.' });
        }
        const currentStatus = await StaffModel.getSaleStatusById(saleId);
        if (!currentStatus) {
            return res.status(404).json({ error: 'Sale not found' });
        }

        if (expectedStatus && currentStatus !== expectedStatus) {
            return res.status(409).json({
                error: 'This record was updated by another user. Data has been refreshed.',
                currentStatus,
            });
        }

        const existingSale = await StaffModel.getSaleById(saleId);
        // Bills parked in Delivery Suspense cannot be assigned for delivery
        // until they are returned to Pending Deliveries.
        if (packagingStatus === 'out_for_delivery' && currentStatus !== 'out_for_delivery'
            && await StaffModel.isSaleInSuspense(saleId)) {
            return res.status(409).json({
                error: 'This bill is in Suspense. Return it to Pending Deliveries before assigning delivery.',
                currentStatus,
            });
        }
        const normalizedStatusDate = normalizeDateInput(statusDate);
        const hasPackedItemCount = Object.prototype.hasOwnProperty.call(req.body, 'packedItemCount');
        const hasBoxCount = Object.prototype.hasOwnProperty.call(req.body, 'boxCount');
        const hasPacketCount = Object.prototype.hasOwnProperty.call(req.body, 'packetCount');
        let normalizedPackedItemCount =
            existingSale?.packed_item_count ?? existingSale?.item_count ?? null;
        let normalizedBoxCount = existingSale?.box_count ?? null;
        let normalizedPacketCount = existingSale?.packet_count ?? null;

        if (hasPackedItemCount) {
            const packedValidation = validatePositiveInteger(packedItemCount, 'Packing item');
            if (!packedValidation.valid) {
                return res.status(400).json({ error: packedValidation.error });
            }
            normalizedPackedItemCount = packedValidation.value;
        }

        if (existingSale?.item_count && normalizedPackedItemCount && normalizedPackedItemCount > Number(existingSale.item_count)) {
            return res.status(400).json({ error: 'Packing item cannot be more than no. of item.' });
        }

        if (hasBoxCount) {
            const boxValidation = validateNonNegativeInteger(boxCount, 'No. of box');
            if (!boxValidation.valid) {
                return res.status(400).json({ error: boxValidation.error });
            }
            normalizedBoxCount = boxValidation.value;
        }

        if (hasPacketCount) {
            const packetValidation = validateNonNegativeInteger(packetCount, 'No. of packet');
            if (!packetValidation.valid) {
                return res.status(400).json({ error: packetValidation.error });
            }
            normalizedPacketCount = packetValidation.value;
        }

        let assignedStaffId = null;
        if (deliveryStaffId != null && deliveryStaffId !== '') {
            const validation = validatePositiveInteger(deliveryStaffId, 'Company staff');
            if (!validation.valid || deliveryBoyId) return res.status(400).json({ error: 'Select either a delivery boy or company staff member.' });
            const employee = await StaffModel.getDetails(validation.value);
            if (!employee || Number(employee.is_active) !== 1) return res.status(400).json({ error: 'Select an active company staff member.' });
            assignedStaffId = validation.value;
        } else if (packagingStatus !== 'out_for_delivery') {
            assignedStaffId = existingSale?.delivery_staff_id || null;
        }
        const alreadyPacked = ['packing_done', 'out_for_delivery', 'delivered', 'returned'].includes(currentStatus);
        const hasPackedById = Object.prototype.hasOwnProperty.call(req.body, 'packedById');
        let normalizedPackedById = alreadyPacked ? existingSale?.packed_by_id ?? null : null;
        if (packagingStatus === 'packing_done' && (!alreadyPacked || hasPackedById)) {
            const packedByValidation = validatePositiveInteger(packedById, 'Packaging staff');
            if (!packedByValidation.valid) {
                return res.status(400).json({ error: 'Please select who completed the packing.' });
            }
            const packer = await DeliveryBoyModel.getById(packedByValidation.value);
            if (!packer || packer.role !== 'packaging_staff' || Number(packer.is_active) !== 1) {
                return res.status(400).json({ error: 'Selected packaging staff is invalid or inactive.' });
            }
            normalizedPackedById = packedByValidation.value;
        }

        await StaffModel.updatePackagingStatus(
            saleId,
            packagingStatus,
            deliveryBoyId || null,
            vehicleNo || null,
            normalizeDateInput(deliveryDate),
            normalizedStatusDate,
            normalizedPackedItemCount,
            normalizedBoxCount,
            normalizedPacketCount,
            normalizedPackedById,
            cancellationReason || null,
            assignedStaffId
        );
        const updated = await StaffModel.getSaleById(saleId);
        res.status(200).json({
            message: 'Packaging status updated successfully',
            sale: updated,
        });
    } catch (error) {
        console.error('Error updating packaging status:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const undoSaleCancellation = async (req, res) => {
    const saleId = Number(req.params.saleId);
    if (!Number.isSafeInteger(saleId) || saleId <= 0) {
        return res.status(400).json({ error: 'Invalid sale.' });
    }
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'Enter the reason for returning this invoice.' });
    if (reason.length > 1000) return res.status(400).json({ error: 'Reason must be 1000 characters or less.' });
    try {
        const result = await StaffModel.undoSaleCancellation(saleId, reason);
        if (!result) return res.status(404).json({ error: 'Sale not found' });
        if (result.conflict) {
            return res.status(409).json({
                error: 'This invoice is no longer cancelled. The list has been refreshed.',
                currentStatus: result.currentStatus,
            });
        }
        return res.status(200).json({
            message: result.status === 'packing_done'
                ? 'Invoice moved to Pending Deliveries.'
                : 'This invoice was cancelled before packing, so it moved back to Packaging.',
            status: result.status,
        });
    } catch (error) {
        if (error.code === 'STOCK_UNAVAILABLE') {
            return res.status(409).json({ error: `Could not return this invoice: ${error.message}` });
        }
        console.error('Error undoing sale cancellation:', error);
        return res.status(500).json({ error: 'Unable to return this invoice.' });
    }
};

export const getSaleStatusHistory = async (req, res) => {
    try {
        const { saleId } = req.params;
        const details = await StaffModel.getSaleStatusHistory(saleId);

        if (!details) {
            return res.status(404).json({ error: 'Sale not found' });
        }

        res.status(200).json(details);
    } catch (error) {
        console.error('Error fetching sale status history:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getPendingCredits = async (req, res) => {
    try {
        const credits = await StaffModel.getPendingCredits();
        res.status(200).json(credits);
    } catch (error) {
        console.error('Error fetching pending credits:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateCreditRemarks = async (req, res) => {
    try {
        const { paymentId } = req.params;
        const { remarks, remarkDate } = req.body;

        if (remarks !== undefined && remarks !== null && typeof remarks !== 'string') {
            return res.status(400).json({ error: 'Remarks must be text.' });
        }
        if (!remarks || !remarks.trim()) {
            return res.status(400).json({ error: 'Remarks are required.' });
        }

        const normalizedRemarkDate = normalizeDateInput(remarkDate);
        if (!normalizedRemarkDate || !/^\d{4}-\d{2}-\d{2}$/.test(normalizedRemarkDate)) {
            return res.status(400).json({ error: 'Remark date is required.' });
        }

        const savedRemark = await StaffModel.addCreditRemark(
            paymentId,
            remarks,
            normalizedRemarkDate
        );
        if (!savedRemark) {
            return res.status(404).json({ error: 'Credit payment not found.' });
        }

        res.status(200).json({
            message: 'Remarks saved successfully',
            remark: savedRemark,
        });
    } catch (error) {
        console.error('Error updating credit remarks:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getBankDeposits = async (req, res) => {
    try {
        const deposits = await BankDepositModel.getRecent();
        res.status(200).json(deposits);
    } catch (error) {
        console.error('Error fetching bank deposits:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const searchDeliveredStores = async (req, res) => {
    try {
        const stores = await StaffModel.searchDeliveredStores(req.query.search || '');
        res.status(200).json(stores);
    } catch (error) {
        console.error('Error searching delivered stores:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const searchPendingCheques = async (req, res) => {
    try {
        const dueByToday = String(req.query.dueByToday ?? 'false').toLowerCase() === 'true';
        const cheques = await ReportModel.getPendingCheques({
            search: req.query.search || '',
            storeName: req.query.storeName || '',
            alarmOnly: dueByToday ? false : String(req.query.alarmOnly ?? 'true').toLowerCase() !== 'false',
            dueByToday,
        });
        res.status(200).json(cheques);
    } catch (error) {
        console.error('Error searching pending cheques:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const searchUpiInvoices = async (req, res) => {
    try {
        const upiPayments = await ReportModel.getUpiPaymentsForDeposit({
            search: req.query.search || '',
            paymentDate: req.query.paymentDate || '',
            companyId: req.query.companyId ? Number(req.query.companyId) : null,
        });
        res.status(200).json(upiPayments);
    } catch (error) {
        console.error('Error searching UPI invoices:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const searchPurchaseSellers = async (req, res) => {
    try {
        const companyId = req.query.companyId ? Number(req.query.companyId) : null;
        const sellers = await PurchaseSellerModel.search(req.query.search || '', companyId);
        res.status(200).json(sellers);
    } catch (error) {
        console.error('Error searching purchase sellers:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getPurchaseSellersByCompany = async (req, res) => {
    try {
        const companyId = Number(req.params.companyId);
        if (!Number.isInteger(companyId) || companyId <= 0) {
            return res.status(400).json({ error: 'Valid company is required' });
        }
        const sellers = await PurchaseSellerModel.getByCompany(companyId);
        res.status(200).json(sellers);
    } catch (error) {
        console.error('Error fetching company sellers:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getCompanies = async (req, res) => {
    try {
        const { type } = req.query;
        let companies = await CompanyModel.getAll(type || null);
        if (['packaging_staff', 'delivery_boy'].includes(req.user?.role)) {
            const assignedCompanyIds = new Set((req.user.companyIds || []).map(Number));
            companies = companies.filter((company) => assignedCompanyIds.has(Number(company.id)));
        }
        res.status(200).json(companies);
    } catch (error) {
        console.error('Error fetching companies:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const savePurchaseSeller = async (req, res) => {
    try {
        const companyId = Number(req.body.companyId);
        if (!Number.isInteger(companyId) || companyId <= 0) {
            return res.status(400).json({ error: 'Company is required' });
        }

        const sellerValidation = validateRequiredText(req.body.sellerName, 'Seller name');
        if (!sellerValidation.valid) return res.status(400).json({ error: sellerValidation.error });

        const hasGst = Boolean(req.body.hasGst);
        const gstin = req.body.gstin ? String(req.body.gstin).trim().toUpperCase() : '';
        const state = req.body.state ? String(req.body.state).trim() : '';
        const pinCode = req.body.pinCode || req.body.inCode
            ? String(req.body.pinCode || req.body.inCode).trim()
            : '';

        if (hasGst) {
            if (!gstin) return res.status(400).json({ error: 'GSTIN is required when GST is enabled' });
            if (!state) return res.status(400).json({ error: 'State is required when GST is enabled' });
            if (!pinCode) return res.status(400).json({ error: 'Pin code is required when GST is enabled' });
        }

        const seller = await PurchaseSellerModel.upsert({
            companyId,
            sellerName: sellerValidation.value,
            address: req.body.address ? String(req.body.address).trim() : '',
            city: req.body.city ? String(req.body.city).trim() : '',
            district: req.body.district ? String(req.body.district).trim() : '',
            state,
            contact: req.body.contact ? String(req.body.contact).replace(/\D/g, '') : '',
            hasGst,
            gstin,
            panNo: req.body.panNo ? String(req.body.panNo).trim().toUpperCase() : '',
            pinCode,
        });

        res.status(200).json({ message: 'Seller saved successfully', seller });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'A seller with this name already exists for the selected company' });
        }
        console.error('Error saving purchase seller:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updatePurchaseSeller = async (req, res) => {
    try {
        const sellerId = Number(req.params.sellerId);
        if (!Number.isInteger(sellerId) || sellerId <= 0) {
            return res.status(400).json({ error: 'Valid seller is required' });
        }

        const existing = await PurchaseSellerModel.getById(sellerId);
        if (!existing) return res.status(404).json({ error: 'Seller not found' });

        const companyId = Number(req.body.companyId);
        if (!Number.isInteger(companyId) || companyId <= 0) {
            return res.status(400).json({ error: 'Company is required' });
        }

        const sellerValidation = validateRequiredText(req.body.sellerName, 'Seller name');
        if (!sellerValidation.valid) return res.status(400).json({ error: sellerValidation.error });

        const hasGst = Boolean(req.body.hasGst);
        const gstin = req.body.gstin ? String(req.body.gstin).trim().toUpperCase() : '';
        const state = req.body.state ? String(req.body.state).trim() : '';
        const pinCode = req.body.pinCode || req.body.inCode
            ? String(req.body.pinCode || req.body.inCode).trim()
            : '';

        if (hasGst) {
            if (!gstin) return res.status(400).json({ error: 'GSTIN is required when GST is enabled' });
            if (!state) return res.status(400).json({ error: 'State is required when GST is enabled' });
            if (!pinCode) return res.status(400).json({ error: 'Pin code is required when GST is enabled' });
        }

        const seller = await PurchaseSellerModel.updateById(sellerId, {
            companyId,
            sellerName: sellerValidation.value,
            address: req.body.address ? String(req.body.address).trim() : '',
            city: req.body.city ? String(req.body.city).trim() : '',
            district: req.body.district ? String(req.body.district).trim() : '',
            state,
            contact: req.body.contact ? String(req.body.contact).replace(/\D/g, '') : '',
            hasGst,
            gstin,
            panNo: req.body.panNo ? String(req.body.panNo).trim().toUpperCase() : '',
            pinCode,
        });

        res.status(200).json({ message: 'Seller updated successfully', seller });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'A seller with this name already exists for the selected company' });
        }
        console.error('Error updating purchase seller:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deletePurchaseSeller = async (req, res) => {
    try {
        const sellerId = Number(req.params.sellerId);
        if (!Number.isInteger(sellerId) || sellerId <= 0) {
            return res.status(400).json({ error: 'Valid seller is required' });
        }

        const existing = await PurchaseSellerModel.getById(sellerId);
        if (!existing) return res.status(404).json({ error: 'Seller not found' });

        const affected = await PurchaseSellerModel.deleteById(sellerId);
        if (!affected) return res.status(404).json({ error: 'Seller not found' });

        res.status(200).json({ message: 'Seller deleted successfully' });
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({ error: 'Cannot delete seller linked to purchase entries or items' });
        }
        console.error('Error deleting purchase seller:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

function buildSellerItemPayload(body) {
    const companyId = Number(body.companyId);
    if (!Number.isInteger(companyId) || companyId <= 0) {
        return { error: 'Company is required' };
    }

    const sellerId = Number(body.sellerId);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
        return { error: 'Seller is required' };
    }

    const productErpValidation = validateRequiredText(body.productErpId, 'Product ERP ID');
    if (!productErpValidation.valid) return { error: productErpValidation.error };

    const skuName = body.skuName ? String(body.skuName).trim() : '';
    const variantValidation = validateRequiredText(body.variantName, 'Variant name');
    if (!variantValidation.valid) return { error: variantValidation.error };

    const pcsPerBoxValidation = validateNumeric(body.pcsPerBox, 'Pieces per box');
    if (
        !pcsPerBoxValidation.valid
        || pcsPerBoxValidation.value <= 0
        || !Number.isInteger(pcsPerBoxValidation.value)
    ) {
        return { error: 'Pieces per box must be a whole number greater than zero' };
    }
    const gstValidation = validateNumeric(body.gstPercent ?? 5, 'GST');
    if (!gstValidation.valid) return { error: gstValidation.error };

    const gstSplit = resolveItemGst(gstValidation.value);
    if (gstSplit.error) return { error: gstSplit.error };

    return {
        companyId,
        sellerId,
        productErpId: productErpValidation.value,
        skuName,
        variantName: variantValidation.value,
        hsnCode: body.hsnCode ? String(body.hsnCode).trim().toUpperCase() : '',
        gstPercent: gstSplit.gstPercent,
        cgstPercent: gstSplit.cgstPercent,
        sgstPercent: gstSplit.sgstPercent,
        pcsPerBox: pcsPerBoxValidation.value,
    };
}

const SELLER_ITEM_HEADER_ALIASES = {
    productErpId: ['product erp id', 'product erp id.', 'erp id'],
    skuName: ['sku name', 'product name'],
    variantName: ['variant name', 'variant'],
    hsnCode: ['hsn code', 'hsn'],
    gstPercent: ['gst', 'gst %', 'gst percent'],
    pcsPerBox: ['pcs/box', 'pcs per box', 'pieces per box'],
};

export const downloadSellerItemUploadTemplate = async (_req, res) => {
    try {
        const headers = ['Product ERP ID', 'SKU Name', 'Variant Name', 'HSN Code', 'GST %', 'Pcs/Box'];
        const example = {
            'Product ERP ID': 'ERP-001',
            'SKU Name': 'Sample Product',
            'Variant Name': '500 ml',
            'HSN Code': '210390',
            'GST %': 5,
            'Pcs/Box': 12,
        };
        const worksheet = xlsx.utils.json_to_sheet([example], { header: headers });
        worksheet['!cols'] = [
            { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 16 }, { wch: 12 }, { wch: 12 },
        ];
        const workbook = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(workbook, worksheet, 'Add Items');
        const fileBuffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="DMS_Add_Item_Template.xlsx"');
        return res.send(fileBuffer);
    } catch (error) {
        console.error('Error creating seller item upload template:', error);
        return res.status(500).json({ error: 'Unable to download item upload template.' });
    }
};

export const updateStaffLocations = async (req, res) => {
    try {
        const staffId = Number(req.params.id);
        const staff = await StaffModel.getDetails(staffId);
        if (!staff) {
            return res.status(404).json({ error: 'Staff not found' });
        }
        if (!canAccessManagedStaff(req, staff)) {
            return res.status(403).json({ error: 'This staff member is outside your assigned companies.' });
        }

        const saved = await saveDayAreas(staff, req.body.assignments);
        if (saved.error) return res.status(400).json({ error: saved.error });
        res.status(200).json({ message: 'Location assignments updated successfully', ...saved });
    } catch (error) {
        console.error('Error updating staff locations:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const previewAreaTransfer = async (req, res) => {
    const fromStaffId = Number(req.query.fromStaffId);
    const area = normalizeAreaName(req.query.area);
    if (!Number.isInteger(fromStaffId) || fromStaffId <= 0 || !area) {
        return res.status(400).json({ error: 'Choose the staff member and area.' });
    }
    try {
        return res.json(await StaffModel.previewAreaTransfer({ fromStaffId, areaName: area }));
    } catch (error) {
        console.error('Error previewing area transfer:', error);
        return res.status(500).json({ error: 'Unable to load the area transfer details.' });
    }
};

export const transferArea = async (req, res) => {
    const fromStaffId = Number(req.body?.fromStaffId);
    const toStaffId = Number(req.body?.toStaffId);
    const areaName = normalizeAreaName(req.body?.areaName);
    const day = String(req.body?.day || '').trim();
    if (!Number.isInteger(fromStaffId) || fromStaffId <= 0 || !Number.isInteger(toStaffId) || toStaffId <= 0 || !areaName) {
        return res.status(400).json({ error: 'Choose the source, receiving staff member, and area.' });
    }
    const allowedDays = [...WEEKDAYS.slice(0, 6), 'CNF'];
    if (!allowedDays.includes(day)) return res.status(400).json({ error: 'Choose a valid route day.' });
    try {
        const moved = await StaffModel.transferArea({ fromStaffId, toStaffId, areaName, day });
        return res.json({ message: 'Area, outlets, invoices, and credit moved successfully.', ...moved });
    } catch (error) {
        const errors = {
            STAFF_NOT_FOUND: [404, 'Staff member not found.'],
            TARGET_INACTIVE: [400, 'The receiving staff member is inactive.'],
            SAME_STAFF: [400, 'Choose two different staff members.'],
            STAFF_TYPE_MISMATCH: [400, 'Both staff members must have the same staff type.'],
            COMPANY_MISMATCH: [400, 'Area transfers are allowed only between staff who share a company.'],
            AREA_NOT_ASSIGNED: [404, 'This area is no longer assigned to the selected staff member.'],
        };
        if (errors[error.message]) return res.status(errors[error.message][0]).json({ error: errors[error.message][1] });
        console.error('Error transferring area:', error);
        return res.status(500).json({ error: 'Unable to transfer the area. No changes were saved.' });
    }
};

export const staffRouteDays = (staff) => (staff.staff_type === 'cnf'
    ? ['CNF']
    : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);

// Validates day-wise areas and saves them; outlets follow their area's day.
// Shared by the web Location Assignments page and the staff mobile app.
export const saveDayAreas = async (staff, submitted) => {
    if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
        return { error: 'Assignments are required.' };
    }

    const assignments = {};
    const areaNames = new Set((await StaffModel.getAreaDirectory()).map(area => area.name));
    for (const day of staffRouteDays(staff)) {
        const locations = submitted[day] || [];
        if (!Array.isArray(locations)) {
            return { error: `Locations for ${day} must be a list.` };
        }
        assignments[day] = locations
            .map((location) => ({ locationName: normalizeAreaName(location?.locationName) }))
            .filter((location) => location.locationName);
        if (assignments[day].some(location => !areaNames.has(location.locationName))) {
            return { error: 'Select an existing area. New areas must be added in Create Area.' };
        }
        assignments[day] = [...new Map(assignments[day].map(location => [location.locationName, location])).values()];
    }

    return StaffModel.replaceLocations(staff.id, assignments);
};

const normalizeSellerItemHeader = (value) => String(value || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const findSellerItemCell = (row, field) => {
    const aliases = SELLER_ITEM_HEADER_ALIASES[field] || [];
    const entry = Object.entries(row).find(([header]) =>
        aliases.includes(normalizeSellerItemHeader(header))
    );
    return entry ? entry[1] : '';
};

export const uploadSellerItems = async (req, res) => {
    try {
        const companyId = Number(req.body?.companyId);
        const sellerId = Number(req.body?.sellerId);
        if (!Number.isInteger(companyId) || companyId <= 0) {
            return res.status(400).json({ error: 'Please choose a company first.' });
        }
        if (!Number.isInteger(sellerId) || sellerId <= 0) {
            return res.status(400).json({ error: 'Please choose a seller.' });
        }
        if (!req.file) {
            return res.status(400).json({ error: 'Please choose an XLS or XLSX file.' });
        }

        const extension = (req.file.originalname.split('.').pop() || '').toLowerCase();
        if (!['xls', 'xlsx'].includes(extension)) {
            return res.status(400).json({ error: 'Only XLS and XLSX files are supported.' });
        }

        const seller = await PurchaseSellerModel.getById(sellerId);
        if (!seller || Number(seller.company_id) !== companyId) {
            return res.status(404).json({ error: 'Seller not found for the selected company.' });
        }

        const workbook = xlsx.read(req.file.buffer, { type: 'buffer', cellDates: false });
        const firstSheetName = workbook.SheetNames[0];
        const sourceRows = firstSheetName
            ? xlsx.utils.sheet_to_json(workbook.Sheets[firstSheetName], { defval: '', raw: false })
            : [];
        if (!sourceRows.length) {
            return res.status(400).json({ error: 'No item rows found in the uploaded file.' });
        }

        const itemsByErpId = new Map();
        const errors = [];
        let duplicateRows = 0;
        sourceRows.forEach((row, index) => {
            const body = {
                companyId,
                sellerId,
                productErpId: findSellerItemCell(row, 'productErpId'),
                skuName: findSellerItemCell(row, 'skuName'),
                variantName: findSellerItemCell(row, 'variantName'),
                hsnCode: findSellerItemCell(row, 'hsnCode'),
                gstPercent: findSellerItemCell(row, 'gstPercent') || 5,
                pcsPerBox: findSellerItemCell(row, 'pcsPerBox'),
            };
            const payload = buildSellerItemPayload(body);
            if (payload.error) {
                errors.push(`Row ${index + 2}: ${payload.error}`);
                return;
            }
            const normalizedErpId = payload.productErpId.toLowerCase();
            if (itemsByErpId.has(normalizedErpId)) duplicateRows += 1;
            itemsByErpId.set(normalizedErpId, payload);
        });

        if (errors.length) {
            return res.status(400).json({
                error: `Upload contains ${errors.length} invalid row${errors.length === 1 ? '' : 's'}.`,
                details: errors.slice(0, 20),
            });
        }

        const items = [...itemsByErpId.values()];
        const result = await SellerItemModel.importMany(items);
        const duplicateMessage = duplicateRows
            ? ` ${duplicateRows} duplicate row${duplicateRows === 1 ? ' was' : 's were'} consolidated.`
            : '';
        return res.status(201).json({
            message: `${items.length} items uploaded successfully (${result.inserted} added, ${result.updated} updated).${duplicateMessage}`,
            total: items.length,
            duplicateRows,
            ...result,
        });
    } catch (error) {
        console.error('Error uploading seller items:', error);
        return res.status(500).json({ error: 'Failed to upload seller items.' });
    }
};

export const getSellerItems = async (req, res) => {
    try {
        const companyId = Number(req.query.companyId);
        const sellerId = Number(req.query.sellerId);

        if (!Number.isInteger(companyId) || companyId <= 0) {
            return res.status(400).json({ error: 'Company is required' });
        }
        if (!Number.isInteger(sellerId) || sellerId <= 0) {
            return res.status(400).json({ error: 'Seller is required' });
        }

        const seller = await PurchaseSellerModel.getById(sellerId);
        if (!seller || Number(seller.company_id) !== companyId) {
            return res.status(404).json({ error: 'Seller not found for the selected company' });
        }

        const items = await SellerItemModel.getBySeller(companyId, sellerId);
        res.status(200).json(items);
    } catch (error) {
        console.error('Error fetching seller items:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const createSellerItem = async (req, res) => {
    try {
        const payload = buildSellerItemPayload(req.body);
        if (payload.error) return res.status(400).json({ error: payload.error });

        const seller = await PurchaseSellerModel.getById(payload.sellerId);
        if (!seller || Number(seller.company_id) !== payload.companyId) {
            return res.status(404).json({ error: 'Seller not found for the selected company' });
        }

        const duplicate = await SellerItemModel.findDuplicate(
            payload.sellerId,
            payload.productErpId
        );
        if (duplicate) {
            return res.status(409).json({ error: 'Product ERP ID already exists for this seller' });
        }

        const item = await SellerItemModel.create(payload);
        res.status(201).json({ message: 'Item added successfully', item });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'Product ERP ID already exists for this seller' });
        }
        console.error('Error creating seller item:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateSellerItem = async (req, res) => {
    try {
        const itemId = Number(req.params.itemId);
        if (!Number.isInteger(itemId) || itemId <= 0) {
            return res.status(400).json({ error: 'Valid item is required' });
        }

        const existing = await SellerItemModel.getById(itemId);
        if (!existing) return res.status(404).json({ error: 'Item not found' });

        const payload = buildSellerItemPayload(req.body);
        if (payload.error) return res.status(400).json({ error: payload.error });

        const seller = await PurchaseSellerModel.getById(payload.sellerId);
        if (!seller || Number(seller.company_id) !== payload.companyId) {
            return res.status(404).json({ error: 'Seller not found for the selected company' });
        }

        const duplicate = await SellerItemModel.findDuplicate(
            payload.sellerId,
            payload.productErpId,
            itemId
        );
        if (duplicate) {
            return res.status(409).json({ error: 'Product ERP ID already exists for this seller' });
        }

        const item = await SellerItemModel.updateById(itemId, payload);
        res.status(200).json({ message: 'Item updated successfully', item });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'Product ERP ID already exists for this seller' });
        }
        console.error('Error updating seller item:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deleteSellerItem = async (req, res) => {
    try {
        const itemId = Number(req.params.itemId);
        if (!Number.isInteger(itemId) || itemId <= 0) {
            return res.status(400).json({ error: 'Valid item is required' });
        }

        const existing = await SellerItemModel.getById(itemId);
        if (!existing) return res.status(404).json({ error: 'Item not found' });

        const affected = await SellerItemModel.deleteById(itemId);
        if (!affected) return res.status(404).json({ error: 'Item not found' });

        res.status(200).json({ message: 'Item deleted successfully' });
    } catch (error) {
        console.error('Error deleting seller item:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getPurchases = async (req, res) => {
    try {
        const purchases = await PurchaseModel.getRecent();
        res.status(200).json(purchases);
    } catch (error) {
        console.error('Error fetching purchases:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

function buildPurchasePayload(req) {
    const companyId = Number(req.body.companyId);
    if (!Number.isInteger(companyId) || companyId <= 0) {
        return { error: 'Company is required' };
    }
    const sellerValidation = validateRequiredText(req.body.sellerName, 'Seller name');
    if (!sellerValidation.valid) return { error: sellerValidation.error };
    const invoiceValidation = validateRequiredText(req.body.invoiceNumber, 'Invoice number');
    if (!invoiceValidation.valid) return { error: invoiceValidation.error };

    const grossValidation = validateNumeric(req.body.grossAmount || 0, 'Gross amount');
    if (!grossValidation.valid) return { error: grossValidation.error };
    const traderDiscountValidation = validateNumeric(req.body.traderDiscountValue || 0, 'Trader discount');
    if (!traderDiscountValidation.valid) return { error: traderDiscountValidation.error };
    const primaryDiscountValidation = validateNumeric(req.body.primaryDiscountValue || 0, 'Primary discount');
    if (!primaryDiscountValidation.valid) return { error: primaryDiscountValidation.error };
    const secondaryDiscountValidation = validateNumeric(req.body.secondaryDiscountValue || 0, 'Secondary discount');
    if (!secondaryDiscountValidation.valid) return { error: secondaryDiscountValidation.error };
    const cashDiscountValidation = validateNumeric(req.body.cashDiscountValue || 0, 'Cash discount');
    if (!cashDiscountValidation.valid) return { error: cashDiscountValidation.error };
    const cgstValidation = validateNumeric(req.body.cgstAmount || 0, 'CGST amount');
    if (!cgstValidation.valid) return { error: cgstValidation.error };
    const sgstValidation = validateNumeric(req.body.sgstAmount || 0, 'SGST amount');
    if (!sgstValidation.valid) return { error: sgstValidation.error };

    const totalDiscount =
        traderDiscountValidation.value +
        primaryDiscountValidation.value +
        secondaryDiscountValidation.value +
        cashDiscountValidation.value;
    const taxableValue = Math.max(grossValidation.value - totalDiscount, 0);
    const totalGstAmount = cgstValidation.value + sgstValidation.value;
    const roundedTotal = Math.round(taxableValue + totalGstAmount);
    const roundOff = roundedTotal - (taxableValue + totalGstAmount);

    return {
        payload: {
            companyId,
            sellerName: sellerValidation.value,
            address: req.body.address ? String(req.body.address).trim() : '',
            city: req.body.city ? String(req.body.city).trim() : '',
            state: req.body.state ? String(req.body.state).trim() : '',
            gstin: req.body.gstin ? String(req.body.gstin).trim().toUpperCase() : '',
            panNo: req.body.panNo ? String(req.body.panNo).trim().toUpperCase() : '',
            pinCode: req.body.pinCode || req.body.inCode ? String(req.body.pinCode || req.body.inCode).trim() : '',
            invoiceNumber: invoiceValidation.value,
            ewayBillNo: req.body.ewayBillNo ? String(req.body.ewayBillNo).trim() : '',
            ewayBillDate: normalizeDateInput(req.body.ewayBillDate),
            invoiceDate: normalizeDateInput(req.body.invoiceDate),
            salesOrderNumber: req.body.salesOrderNumber ? String(req.body.salesOrderNumber).trim() : '',
            fssaiNumber: req.body.fssaiNumber ? String(req.body.fssaiNumber).trim() : '',
            grossAmount: grossValidation.value,
            traderDiscountValue: traderDiscountValidation.value,
            primaryDiscountValue: primaryDiscountValidation.value,
            secondaryDiscountValue: secondaryDiscountValidation.value,
            cashDiscountValue: cashDiscountValidation.value,
            taxableValue,
            cgstAmount: cgstValidation.value,
            sgstAmount: sgstValidation.value,
            totalGstAmount,
            roundOff,
            roundedTotal,
        },
    };
}

export const createPurchase = async (req, res) => {
    try {
        const { payload, error } = buildPurchasePayload(req);
        if (error) return res.status(400).json({ error });

        const purchase = await PurchaseModel.create(payload);

        res.status(201).json({ message: 'Purchase saved successfully', purchase });
    } catch (error) {
        console.error('Error saving purchase:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updatePurchase = async (req, res) => {
    try {
        const purchaseId = Number(req.params.purchaseId);
        if (!Number.isInteger(purchaseId) || purchaseId <= 0) {
            return res.status(400).json({ error: 'purchaseId must be a positive integer' });
        }

        const { payload, error } = buildPurchasePayload(req);
        if (error) return res.status(400).json({ error });

        const purchase = await PurchaseModel.update(purchaseId, payload);
        if (!purchase) {
            return res.status(404).json({ error: 'Purchase not found' });
        }

        res.status(200).json({ message: 'Purchase updated successfully', purchase });
    } catch (error) {
        console.error('Error updating purchase:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deletePurchase = async (req, res) => {
    try {
        const purchaseId = Number(req.params.purchaseId);
        if (!Number.isInteger(purchaseId) || purchaseId <= 0) {
            return res.status(400).json({ error: 'purchaseId must be a positive integer' });
        }

        const deleted = await PurchaseModel.delete(purchaseId);
        if (!deleted) {
            return res.status(404).json({ error: 'Purchase not found' });
        }

        res.status(200).json({ message: 'Purchase deleted successfully' });
    } catch (error) {
        console.error('Error deleting purchase:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getPurchaseReports = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;

        if (startDate && !datePattern.test(startDate)) {
            return res.status(400).json({ error: 'startDate must be YYYY-MM-DD' });
        }
        if (endDate && !datePattern.test(endDate)) {
            return res.status(400).json({ error: 'endDate must be YYYY-MM-DD' });
        }

        const reports = await PurchaseModel.getReports(startDate || null, endDate || null);
        res.status(200).json(reports);
    } catch (error) {
        console.error('Error fetching purchase reports:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const createBankDeposit = async (req, res) => {
    try {
        const {
            companyId,
            depositDate,
            bankName,
            accountName,
            branchName,
            bankAccountNo,
            ifscCode,
            depositorName,
            storeName,
            depositMode,
            amount,
            chequeNo,
            chequeDate,
            chequeDetails = [],
            upiDetails = [],
            cashDetails = {},
        } = req.body;

        const normalizedCompanyId = Number(companyId);
        if (!Number.isInteger(normalizedCompanyId) || normalizedCompanyId <= 0) {
            return res.status(400).json({ error: 'Company is required' });
        }
        const company = await CompanyModel.getById(normalizedCompanyId);
        if (!company) return res.status(400).json({ error: 'Selected company was not found' });

        const normalizedDepositDate = normalizeDateInput(depositDate);
        if (!normalizedDepositDate) {
            return res.status(400).json({ error: 'Deposit date is required' });
        }

        const bankValidation = validateRequiredText(bankName, 'Bank name');
        if (!bankValidation.valid) return res.status(400).json({ error: bankValidation.error });
        const branchValidation = validateRequiredText(branchName, 'Branch name');
        if (!branchValidation.valid) return res.status(400).json({ error: branchValidation.error });
        const accountValidation = validateRequiredText(bankAccountNo, 'Bank account no');
        if (!accountValidation.valid) return res.status(400).json({ error: accountValidation.error });

        const mode = String(depositMode || '').toLowerCase();
        if (!['cash', 'cheque', 'upi'].includes(mode)) {
            return res.status(400).json({ error: 'Deposit mode must be cash, cheque, or upi' });
        }

        let normalizedDepositorName = '';
        if (mode !== 'upi') {
            const depositorValidation = validateRequiredText(depositorName, 'Depositor name');
            if (!depositorValidation.valid) return res.status(400).json({ error: depositorValidation.error });
            normalizedDepositorName = depositorValidation.value;
        }

        let depositAmount = 0;
        let normalizedChequeNo = null;
        let normalizedChequeDate = null;
        let normalizedCashDetails = null;
        let normalizedStoreName = '';

        if (mode === 'cash') {
            const cashResult = normalizeBankDepositCashDetails(cashDetails);
            if (cashResult.error) return res.status(400).json({ error: cashResult.error });
            normalizedCashDetails = cashResult.cashDetails;
            depositAmount = cashResult.amount;
        } else if (mode === 'cheque') {
            const chequeResult = normalizeBankDepositChequeDetails({
                chequeDetails,
                storeName,
                chequeNo,
                chequeDate,
                amount,
            });
            if (chequeResult.error) return res.status(400).json({ error: chequeResult.error });
            normalizedStoreName = chequeResult.storeName;
            normalizedChequeNo = chequeResult.chequeNo;
            normalizedChequeDate = chequeResult.chequeDate;
            normalizedCashDetails = { cheques: chequeResult.chequeDetails };
            depositAmount = chequeResult.amount;
        } else {
            const upiResult = normalizeBankDepositUpiDetails({ upiDetails });
            if (upiResult.error) return res.status(400).json({ error: upiResult.error });
            normalizedStoreName = upiResult.storeName;
            normalizedChequeNo = upiResult.chequeNo;
            normalizedChequeDate = upiResult.chequeDate;
            normalizedCashDetails = { upis: upiResult.upiDetails };
            depositAmount = upiResult.amount;
        }

        const deposit = await BankDepositModel.create({
            companyId: normalizedCompanyId,
            depositDate: normalizedDepositDate,
            bankName: bankValidation.value,
            accountName: accountName ? String(accountName).trim() : null,
            branchName: branchValidation.value,
            bankAccountNo: accountValidation.value,
            ifscCode: ifscCode ? String(ifscCode).trim() : null,
            depositorName: normalizedDepositorName || null,
            storeName: normalizedStoreName,
            depositMode: mode,
            amount: depositAmount,
            chequeNo: normalizedChequeNo,
            chequeDate: normalizedChequeDate,
            cashDetails: normalizedCashDetails,
        });

        res.status(201).json({ message: 'Bank deposit saved successfully', deposit });
    } catch (error) {
        console.error('Error creating bank deposit:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateBankDeposit = async (req, res) => {
    try {
        const { depositId } = req.params;
        const existing = await BankDepositModel.getById(depositId);
        if (!existing) {
            return res.status(404).json({ error: 'Bank deposit not found' });
        }

        const {
            companyId,
            depositDate,
            bankName,
            accountName,
            branchName,
            bankAccountNo,
            ifscCode,
            depositorName,
            storeName,
            depositMode,
            amount,
            chequeNo,
            chequeDate,
            chequeDetails = [],
            upiDetails = [],
            cashDetails = {},
        } = req.body;

        const normalizedCompanyId = Number(companyId);
        if (!Number.isInteger(normalizedCompanyId) || normalizedCompanyId <= 0) {
            return res.status(400).json({ error: 'Company is required' });
        }
        const company = await CompanyModel.getById(normalizedCompanyId);
        if (!company) return res.status(400).json({ error: 'Selected company was not found' });

        const normalizedDepositDate = normalizeDateInput(depositDate);
        if (!normalizedDepositDate) return res.status(400).json({ error: 'Deposit date is required' });
        const bankValidation = validateRequiredText(bankName, 'Bank name');
        if (!bankValidation.valid) return res.status(400).json({ error: bankValidation.error });
        const branchValidation = validateRequiredText(branchName, 'Branch name');
        if (!branchValidation.valid) return res.status(400).json({ error: branchValidation.error });
        const accountValidation = validateRequiredText(bankAccountNo, 'Bank account no');
        if (!accountValidation.valid) return res.status(400).json({ error: accountValidation.error });

        const mode = String(depositMode || '').toLowerCase();
        if (!['cash', 'cheque', 'upi'].includes(mode)) {
            return res.status(400).json({ error: 'Deposit mode must be cash, cheque, or upi' });
        }

        let normalizedDepositorName = '';
        if (mode !== 'upi') {
            const depositorValidation = validateRequiredText(depositorName, 'Depositor name');
            if (!depositorValidation.valid) return res.status(400).json({ error: depositorValidation.error });
            normalizedDepositorName = depositorValidation.value;
        }

        let depositAmount = 0;
        let normalizedChequeNo = null;
        let normalizedChequeDate = null;
        let normalizedCashDetails = null;
        let normalizedStoreName = '';

        if (mode === 'cash') {
            const cashResult = normalizeBankDepositCashDetails(cashDetails);
            if (cashResult.error) return res.status(400).json({ error: cashResult.error });
            normalizedCashDetails = cashResult.cashDetails;
            depositAmount = cashResult.amount;
        } else if (mode === 'cheque') {
            const chequeResult = normalizeBankDepositChequeDetails({
                chequeDetails,
                storeName,
                chequeNo,
                chequeDate,
                amount,
            });
            if (chequeResult.error) return res.status(400).json({ error: chequeResult.error });
            normalizedStoreName = chequeResult.storeName;
            normalizedChequeNo = chequeResult.chequeNo;
            normalizedChequeDate = chequeResult.chequeDate;
            normalizedCashDetails = { cheques: chequeResult.chequeDetails };
            depositAmount = chequeResult.amount;
        } else {
            const upiResult = normalizeBankDepositUpiDetails({ upiDetails });
            if (upiResult.error) return res.status(400).json({ error: upiResult.error });
            normalizedStoreName = upiResult.storeName;
            normalizedChequeNo = upiResult.chequeNo;
            normalizedChequeDate = upiResult.chequeDate;
            normalizedCashDetails = { upis: upiResult.upiDetails };
            depositAmount = upiResult.amount;
        }

        const deposit = await BankDepositModel.update(depositId, {
            companyId: normalizedCompanyId,
            depositDate: normalizedDepositDate,
            bankName: bankValidation.value,
            accountName: accountName ? String(accountName).trim() : null,
            branchName: branchValidation.value,
            bankAccountNo: accountValidation.value,
            ifscCode: ifscCode ? String(ifscCode).trim() : null,
            depositorName: normalizedDepositorName || null,
            storeName: normalizedStoreName,
            depositMode: mode,
            amount: depositAmount,
            chequeNo: normalizedChequeNo,
            chequeDate: normalizedChequeDate,
            cashDetails: normalizedCashDetails,
        });

        res.status(200).json({ message: 'Bank deposit updated successfully', deposit });
    } catch (error) {
        console.error('Error updating bank deposit:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deleteBankDeposit = async (req, res) => {
    try {
        const deleted = await BankDepositModel.delete(req.params.depositId);
        if (!deleted) {
            return res.status(404).json({ error: 'Bank deposit not found' });
        }
        res.status(200).json({ message: 'Bank deposit deleted successfully' });
    } catch (error) {
        console.error('Error deleting bank deposit:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getCreditRemarks = async (req, res) => {
    try {
        const { paymentId } = req.params;
        const remarks = await StaffModel.getCreditRemarks(paymentId);

        if (!remarks) {
            return res.status(404).json({ error: 'Credit payment not found.' });
        }

        res.status(200).json(remarks);
    } catch (error) {
        console.error('Error fetching credit remarks:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getReports = async (req, res) => {
    try {
        const { startDate, endDate, companyId, staffId } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;

        if (startDate && !datePattern.test(startDate)) {
            return res.status(400).json({ error: 'startDate must be YYYY-MM-DD' });
        }
        if (endDate && !datePattern.test(endDate)) {
            return res.status(400).json({ error: 'endDate must be YYYY-MM-DD' });
        }

        const parsedCompanyId = companyId ? Number(companyId) : null;
        const parsedStaffId = staffId ? Number(staffId) : null;

        if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
            return res.status(400).json({ error: 'staffId must be a positive integer' });
        }

        // ?sections=summary,salesByPeriod — compute only what the caller shows (the dashboard polls).
        const sections = String(req.query.sections || '')
            .split(',').map((key) => key.trim()).filter(Boolean);

        const reports = await ReportModel.getReports(startDate || null, endDate || null, {
            companyId: parsedCompanyId,
            staffId: parsedStaffId,
            sections,
        });
        res.set('Cache-Control', 'no-store');
        res.status(200).json(reports);
    } catch (error) {
        console.error('Error fetching reports:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/staff/reports/bills-by-range?range=500-2000&kind=bill|credit&startDate&endDate&companyId&staffId
// Dashboard > Bills by Amount: every bill whose value falls in the clicked range.
export const getBillsByRange = async (req, res) => {
    try {
        const { range, kind, startDate, endDate, companyId, staffId } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;
        if (kind && kind !== 'bill' && kind !== 'credit') {
            return res.status(400).json({ error: 'kind must be bill or credit' });
        }
        if ((startDate && !datePattern.test(startDate)) || (endDate && !datePattern.test(endDate))) {
            return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
        }
        const parsedCompanyId = companyId ? Number(companyId) : null;
        const parsedStaffId = staffId ? Number(staffId) : null;
        if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
            return res.status(400).json({ error: 'staffId must be a positive integer' });
        }
        const bills = await ReportModel.getBillsByRange(
            String(range || ''), startDate || null, endDate || null, parsedCompanyId, parsedStaffId, kind || 'bill'
        );
        if (bills === null) return res.status(400).json({ error: 'Unknown bill range' });
        res.set('Cache-Control', 'no-store');
        res.status(200).json(bills);
    } catch (error) {
        console.error('Error fetching bills by range:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/staff/reports/sales-bills?startDate&endDate&companyId&staffId
// Dashboard > Monthly Sales: bill-level rows for the Excel download.
export const getSalesBillDetails = async (req, res) => {
    try {
        const { startDate, endDate, companyId, staffId } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;
        if (!datePattern.test(startDate || '') || !datePattern.test(endDate || '')) {
            return res.status(400).json({ error: 'startDate and endDate must be YYYY-MM-DD' });
        }
        const parsedCompanyId = companyId ? Number(companyId) : null;
        const parsedStaffId = staffId ? Number(staffId) : null;
        if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
            return res.status(400).json({ error: 'staffId must be a positive integer' });
        }
        const bills = await ReportModel.getSalesBillDetails(startDate, endDate, parsedCompanyId, parsedStaffId);
        res.set('Cache-Control', 'no-store');
        res.status(200).json(bills);
    } catch (error) {
        console.error('Error fetching sales bill details:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/staff/reports/outlets?startDate&endDate&companyId&staffId
// Dashboard > Outlet Analysis: outlet-wise sales, invoices and growth against the previous period.
export const getOutletAnalysis = async (req, res) => {
    try {
        const { startDate, endDate, companyId, staffId } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;
        if ((startDate && !datePattern.test(startDate)) || (endDate && !datePattern.test(endDate))) {
            return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
        }
        if (startDate && endDate && startDate > endDate) {
            return res.status(400).json({ error: 'From date must be on or before To date.' });
        }
        const parsedCompanyId = companyId ? Number(companyId) : null;
        const parsedStaffId = staffId ? Number(staffId) : null;
        if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
            return res.status(400).json({ error: 'staffId must be a positive integer' });
        }
        const analysis = await ReportModel.getOutletAnalysis(startDate || null, endDate || null, parsedCompanyId, parsedStaffId);
        res.set('Cache-Control', 'no-store');
        return res.json(analysis);
    } catch (error) {
        console.error('Error fetching outlet analysis:', error);
        return res.status(500).json({ error: 'Unable to load the outlet analysis.' });
    }
};

export const downloadPaymentDetailsExcel = async (req, res) => {
    try {
        const { startDate, endDate, companyId, staffId } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;
        if ((startDate && !datePattern.test(startDate)) || (endDate && !datePattern.test(endDate))) {
            return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
        }

        const parsedCompanyId = companyId ? Number(companyId) : null;
        const parsedStaffId = staffId ? Number(staffId) : null;
        if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
            return res.status(400).json({ error: 'staffId must be a positive integer' });
        }

        const rows = await ReportModel.getPaymentDetails(
            startDate || null,
            endDate || null,
            parsedStaffId,
            parsedCompanyId
        );
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Payment Details', { views: [{ state: 'frozen', ySplit: 1 }] });
        sheet.columns = [
            { header: 'Payment Date', key: 'payment_date', width: 15 },
            { header: 'Payment ID', key: 'payment_id', width: 12 },
            { header: 'Company', key: 'company_name', width: 24 },
            { header: 'Staff', key: 'staff_name', width: 22 },
            { header: 'Outlet', key: 'outlet_name', width: 28 },
            { header: 'Outlet ERP ID', key: 'outlet_erp_id', width: 16 },
            { header: 'Sale ID', key: 'sale_id', width: 12 },
            { header: 'Invoice Number', key: 'invoice_number', width: 20 },
            { header: 'Payment Mode', key: 'payment_mode', width: 15 },
            { header: 'Amount', key: 'amount', width: 16 },
            { header: 'Cash Details', key: 'cash_details_text', width: 42 },
            { header: 'Reference Number', key: 'reference_no', width: 20 },
            { header: 'Reference Date', key: 'reference_date', width: 15 },
            { header: 'Cheque Collected Date', key: 'collected_date', width: 22 },
            { header: 'Pending Cheque Amount', key: 'pending_amount', width: 24 },
        ];
        // Uncleared cheques get their own amount column, so the Amount column still adds up to money received.
        const pendingCheques = await ReportModel.getPendingChequeCollection(startDate || null, endDate || null, parsedStaffId, parsedCompanyId);
        pendingCheques.forEach((cheque) => rows.push({
            ...cheque, amount: null, pending_amount: cheque.amount, payment_mode: 'cheque pending', payment_date: null,
        }));
        rows.forEach((row) => {
            let details = row.cash_details;
            if (typeof details === 'string') {
                try { details = JSON.parse(details); } catch (error) { details = {}; }
            }
            const cashDetailsText = row.payment_mode === 'cash'
                ? Object.entries(details || {})
                    .filter(([, count]) => Number(count) > 0)
                    .map(([key, count]) => key === 'paise' ? `${count} paise` : `₹${key.split('_')[1]} x ${count}`)
                    .join(', ')
                : '';
            sheet.addRow({
                ...row,
                payment_mode: String(row.payment_mode || '').toUpperCase(),
                cash_details_text: cashDetailsText,
            });
        });
        sheet.getRow(1).eachCell((cell) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0EA5E9' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });
        sheet.getColumn('amount').numFmt = '₹#,##0.00';
        sheet.getColumn('pending_amount').numFmt = '₹#,##0.00';
        sheet.autoFilter = { from: 'A1', to: 'O1' };

        const file = await workbook.xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Payment_Details_${startDate || 'all'}_to_${endDate || 'all'}.xlsx"`);
        return res.send(Buffer.from(file));
    } catch (error) {
        console.error('Error exporting payment details:', error);
        return res.status(500).json({ error: 'Unable to export payment details' });
    }
};

// Cancellation History (Update Payment): same filters as the Payment Update History.
function readReportFilters(req, res) {
    const { startDate, endDate, companyId, staffId } = req.query;
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if ((startDate && !datePattern.test(startDate)) || (endDate && !datePattern.test(endDate))) {
        res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
        return null;
    }
    const parsedCompanyId = companyId ? Number(companyId) : null;
    const parsedStaffId = staffId ? Number(staffId) : null;
    if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
        res.status(400).json({ error: 'companyId must be a positive integer' });
        return null;
    }
    if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
        res.status(400).json({ error: 'staffId must be a positive integer' });
        return null;
    }
    return { startDate: startDate || null, endDate: endDate || null, companyId: parsedCompanyId, staffId: parsedStaffId };
}

export const getCancellationDetailsReport = async (req, res) => {
    try {
        const filters = readReportFilters(req, res);
        if (!filters) return undefined;
        return res.json(await ReportModel.getCancellationDetails(filters.startDate, filters.endDate, filters.staffId, filters.companyId));
    } catch (error) {
        console.error('Error fetching cancellation details:', error);
        return res.status(500).json({ error: 'Unable to load cancellation history' });
    }
};

export const downloadCancellationDetailsExcel = async (req, res) => {
    try {
        const filters = readReportFilters(req, res);
        if (!filters) return undefined;
        const rows = await ReportModel.getCancellationDetails(filters.startDate, filters.endDate, filters.staffId, filters.companyId);
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Cancellation History', { views: [{ state: 'frozen', ySplit: 1 }] });
        sheet.columns = [
            { header: 'Cancel Date', key: 'cancel_date', width: 13 },
            { header: 'Time', key: 'cancel_time', width: 8 },
            { header: 'Company', key: 'company_name', width: 24 },
            { header: 'Staff', key: 'staff_name', width: 22 },
            { header: 'Outlet', key: 'outlet_name', width: 28 },
            { header: 'Outlet ERP ID', key: 'outlet_erp_id', width: 18 },
            { header: 'Sale ID', key: 'sale_id', width: 10 },
            { header: 'Invoice Number', key: 'invoice_number', width: 20 },
            { header: 'Bill Date', key: 'sale_date', width: 12 },
            { header: 'Cancel Amount', key: 'amount', width: 15 },
            { header: 'Reason', key: 'reason', width: 24 },
            { header: 'Remarks', key: 'remarks', width: 30 },
            { header: 'Cancelled By', key: 'cancelled_by_text', width: 26 },
            { header: 'Requested By', key: 'requested_by_name', width: 20 },
            { header: 'Approved By', key: 'approved_by_name', width: 20 },
        ];
        rows.forEach((row) => sheet.addRow({
            ...row,
            cancelled_by_text: [row.cancelled_by_name, row.cancelled_by_role ? `(${row.cancelled_by_role})` : ''].filter(Boolean).join(' '),
        }));
        const totalRow = sheet.addRow({
            sale_date: 'Total',
            amount: rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
        });
        totalRow.font = { bold: true };
        sheet.getRow(1).eachCell((cell) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDC2626' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });
        sheet.getColumn('amount').numFmt = '₹#,##0.00';
        sheet.autoFilter = { from: 'A1', to: 'O1' };

        const file = await workbook.xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Cancellation_History_${filters.startDate || 'all'}_to_${filters.endDate || 'all'}.xlsx"`);
        return res.send(Buffer.from(file));
    } catch (error) {
        console.error('Error exporting cancellation details:', error);
        return res.status(500).json({ error: 'Unable to export cancellation history' });
    }
};

export const getTodayReport = async (req, res) => {
    const { date } = req.query;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
        return res.status(400).json({ error: 'Choose a valid report date.' });
    }
    try {
        const [sales, payments, pendingCheques] = await Promise.all([
            StaffModel.getAllSalesByDate(date, '', 'assignments'),
            ReportModel.getPaymentDetails(date, date),
            ReportModel.getPendingChequeCollection(date, date),
        ]);
        const emptyTotals = () => ({ cash: 0, cheque: 0, upi: 0 });
        const totals = emptyTotals();
        const bySale = new Map();
        for (const payment of payments) {
            const saleId = String(payment.sale_id);
            const amounts = bySale.get(saleId) || emptyTotals();
            const paise = Math.round(Number(payment.amount) * 100);
            totals[payment.payment_mode] += paise;
            amounts[payment.payment_mode] += paise;
            bySale.set(saleId, amounts);
        }
        const rupees = ({ cash, cheque, upi }) => ({
            cash: cash / 100, cheque: cheque / 100, upi: upi / 100, total: (cash + cheque + upi) / 100,
        });
        const bills = sales.filter((sale) => sale.delivery_staff_id || sale.delivery_boy_id || sale.was_dispatched)
            .map((sale) => ({
                id: sale.id,
                invoice_number: sale.invoice_number,
                sticker_number: sale.sticker_number,
                company_name: sale.company_name,
                outlet_name: sale.outlet_name,
                delivery_staff_id: sale.delivery_staff_id,
                delivery_boy_id: sale.delivery_boy_id,
                delivery_boy_name: sale.delivery_boy_name,
                packaging_status: sale.packaging_status,
                was_dispatched: sale.was_dispatched,
                collector_names: sale.collector_names,
                status_updated_at: sale.status_updated_at,
                price: sale.price,
                cancelled_amount: sale.cancelled_amount,
                in_suspense: sale.in_suspense,
                payment_mode: sale.payment_mode,
                credit_count: sale.credit_count,
                paid_amount: sale.paid_amount,
                balance_amount: sale.balance_amount,
                collections: rupees(bySale.get(String(sale.id)) || emptyTotals()),
            }));
        return res.json({ bills, collections: rupees(totals), pendingCheques });
    } catch (error) {
        console.error('Error fetching today report:', error);
        return res.status(500).json({ error: 'Unable to load Today Report.' });
    }
};

export const getPaymentDetailsReport = async (req, res) => {
    try {
        const { startDate, endDate, companyId, staffId } = req.query;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;
        if ((startDate && !datePattern.test(startDate)) || (endDate && !datePattern.test(endDate))) {
            return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
        }
        const parsedCompanyId = companyId ? Number(companyId) : null;
        const parsedStaffId = staffId ? Number(staffId) : null;
        if (companyId && (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0)) {
            return res.status(400).json({ error: 'companyId must be a positive integer' });
        }
        if (staffId && (!Number.isInteger(parsedStaffId) || parsedStaffId <= 0)) {
            return res.status(400).json({ error: 'staffId must be a positive integer' });
        }
        const rows = await ReportModel.getPaymentDetails(
            startDate || null, endDate || null, parsedStaffId, parsedCompanyId
        );
        // "Cheque pending" rows are flagged so they are shown but never added to a total.
        if (req.query.pendingCheques === '1') {
            const cheques = await ReportModel.getPendingChequeCollection(startDate || null, endDate || null, parsedStaffId, parsedCompanyId);
            rows.unshift(...cheques.map((cheque) => ({
                ...cheque, payment_id: `cheque-${cheque.cheque_id}`, payment_date: cheque.collected_date,
                payment_mode: 'cheque', cheque_pending: true,
            })));
        }
        return res.status(200).json(rows);
    } catch (error) {
        console.error('Error fetching payment details report:', error);
        return res.status(500).json({ error: 'Unable to load payment details' });
    }
};

export const getOutletsByStaffAndDayName = async (req, res) => {
    try {
        const { id } = req.params;
        const { day } = req.query; 
        const outlets = await StaffModel.getOutletsForStaffAndDay(id, day);
        res.status(200).json(outlets);
    } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getAllSalesByDate = async (req, res) => {
    try {
        const { date, search, scope } = req.query;
        if (scope === 'delivery_transfers') {
            // Invoices delivery boys handed to each other from the app, by transfer date.
            const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value));
            const { from, to } = req.query;
            if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: 'Invalid date range.' });
            if (from && to && from > to) return res.status(400).json({ error: 'From date must be on or before To date.' });
            const transfers = await DeliveryBoyModel.getTransfers({ from: from || null, to: to || null });
            return res.status(200).json(transfers);
        }
        if (scope === 'pending_deliveries') {
            // Bills assigned to a delivery boy / company staff but not yet delivered.
            // Optional company and assignment-date range (none = all pending bills).
            const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value));
            const { companyId, from, to } = req.query;
            if (companyId && !/^\d+$/.test(String(companyId))) return res.status(400).json({ error: 'Invalid company.' });
            if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: 'Invalid date range.' });
            if (from && to && from > to) return res.status(400).json({ error: 'From date must be on or before To date.' });
            const sales = await StaffModel.getAllSalesByDate(null, '', 'delivery_report', { companyId: companyId || null, from: from || null, to: to || null, statuses: ['out_for_delivery'] });
            return res.status(200).json(sales.filter((row) => Number(row.in_suspense) !== 1));
        }
        if (scope === 'bill_report' || scope === 'delivery_report') {
            const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value));
            const { companyId, from, to, status } = req.query;
            const invoice = String(req.query.invoice || '').trim();
            if (scope === 'delivery_report' && !invoice && !/^\d+$/.test(String(companyId || ''))) return res.status(400).json({ error: 'Choose a company.' });
            if (companyId && !/^\d+$/.test(String(companyId))) return res.status(400).json({ error: 'Invalid company.' });
            if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: 'Invalid date range.' });
            if (from && to && from > to) return res.status(400).json({ error: 'From date must be on or before To date.' });
            const allowed = ['delivered', 'cancelled', 'out_for_delivery', 'returned'];
            const statuses = String(status || '').split(',').map((value) => value.trim()).filter((value) => allowed.includes(value));
            const sales = await StaffModel.getAllSalesByDate(null, '', 'delivery_report', { companyId: companyId || null, invoice: invoice || null, from: invoice ? null : (from || null), to: invoice ? null : (to || null), statuses });
            return res.status(200).json(sales);
        }
        const salesScope = ['packaging', 'assignments'].includes(scope) ? scope : '';
        if (salesScope === 'assignments' && (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || Number.isNaN(Date.parse(date)))) {
            return res.status(400).json({ error: 'A valid assignment date is required.' });
        }

        const sales = await StaffModel.getAllSalesByDate(date, search, salesScope);
        res.status(200).json(sales);
    } catch (error) {
        console.error('Error fetching global sales by date:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

async function buildSaleFullDetails(saleId) {
    const statusData = await StaffModel.getSaleStatusHistory(saleId);
    if (!statusData) {
        return null;
    }

    const sale = await StaffModel.getSaleDetailsById(saleId) || statusData.sale;

    const payments = await PaymentModel.getBySaleId(saleId);
    const cancellations = await OrderCancellationModel.getBySaleId(saleId);
    const collections = await DeliveryCollectionModel.getBySaleId(saleId);
    const takenBills = await StaffModel.getTakenBillsForSale(saleId);
    const cheques = await getSaleCheques(db, saleId);

    const price = parseFloat(sale.price) || 0;
    const paidAmount = parseFloat(sale.paid_amount) || 0;
    const balanceAmount = parseFloat(sale.balance_amount) || 0;

    return {
        sale,
        history: statusData.history || [],
        payments,
        cancellations,
        collections,
        takenBills,
        cheques,
        summary: {
            price,
            paidAmount,
            balanceAmount,
            invoiceNumber: sale.invoice_number,
        },
    };
}

// Marketing staff (role 'staff') may look up only their own invoices; everyone else sees all.
function lookupStaffScope(req) {
    return req.user?.role === 'staff' ? Number(req.user.staffId) || -1 : null;
}

export const lookupSaleByInvoice = async (req, res) => {
    try {
        const { invoiceNumber, saleId } = req.query;
        const staffScope = lookupStaffScope(req);

        if (saleId) {
            const details = await buildSaleFullDetails(saleId);
            if (!details || (staffScope !== null && Number(details.sale.staff_id) !== staffScope)) {
                return res.status(404).json({ error: 'Sale not found', results: [] });
            }
            return res.status(200).json({ results: [details], multiple: false });
        }

        const term = String(invoiceNumber || '').trim();
        if (!term) {
            return res.status(400).json({ error: 'Invoice number is required' });
        }

        const matches = await StaffModel.searchSalesByInvoice(term, staffScope);
        if (!matches.length) {
            return res.status(404).json({ error: 'No invoice found', results: [] });
        }

        const results = await Promise.all(
            matches.map((match) => buildSaleFullDetails(match.id))
        );

        return res.status(200).json({
            results: results.filter(Boolean),
            multiple: matches.length > 1,
        });
    } catch (error) {
        console.error('Error looking up invoice:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const searchLookupOutlets = async (req, res) => {
    try {
        const term = String(req.query.search || '').trim();
        if (term.length < 2) {
            return res.status(400).json({ error: 'Enter at least 2 characters to search outlets.' });
        }
        const outlets = await StaffModel.searchOutlets(term, lookupStaffScope(req));
        return res.status(200).json({ outlets });
    } catch (error) {
        console.error('Error searching outlets for lookup:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getLookupOutletInvoices = async (req, res) => {
    try {
        const outletKey = String(req.query.outletKey || '').trim();
        if (!outletKey) {
            return res.status(400).json({ error: 'Outlet ERP ID is required' });
        }
        const data = await StaffModel.getOutletInvoices(outletKey, lookupStaffScope(req));
        if (!data) {
            return res.status(404).json({ error: 'Outlet not found' });
        }

        // Cancelled bills stay in the list but do not count towards the totals.
        const summary = data.invoices.reduce((totals, invoice) => {
            if (invoice.packaging_status === 'cancelled') {
                totals.cancelledCount += 1;
                return totals;
            }
            const paid = parseFloat(invoice.paid_amount) || 0;
            const balance = parseFloat(invoice.balance_amount) || 0;
            totals.billed += paid + balance;
            totals.paid += paid;
            totals.outstanding += balance;
            if (balance > 0) totals.unpaidCount += 1;
            return totals;
        }, { billed: 0, paid: 0, outstanding: 0, unpaidCount: 0, cancelledCount: 0 });

        return res.status(200).json({
            outlet: data.outlet,
            invoices: data.invoices,
            summary: { ...summary, invoiceCount: data.invoices.length },
        });
    } catch (error) {
        console.error('Error fetching outlet invoices for lookup:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getCancelledDeliverySales = async (req, res) => {
    try {
        const sales = await StaffModel.getCancelledDeliverySales();
        res.status(200).json(sales);
    } catch (error) {
        console.error('Error fetching cancelled delivery sales:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const fetchSalesByDate = async (req, res) => {
    try {
        const { id } = req.params;
        const { date } = req.query; // Expecting YYYY-MM-DD
        
        if (!date) {
            return res.status(400).json({ error: 'Date is required' });
        }

        const sales = await StaffModel.getSalesByDate(id, date);
        res.status(200).json(sales);
    } catch (error) {
        console.error('Error fetching sales by date:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const editCounter = async (req, res) => {
    try {
        const { counterId } = req.params;
        const {
            outletErpId, outletName, contactNumber, whatsappNumber, address, googleLocation,
            hasGst, gstNumber, serialNo, priorityNumber, operatingHours,
        } = req.body;
        const existingCounter = await StaffModel.getCounterById(counterId);
        if (!existingCounter) {
            return res.status(404).json({ error: 'Counter not found' });
        }
        if (req.user?.role === 'staff' && Number(existingCounter.staff_id) !== Number(req.user.staffId)) {
            return res.status(403).json({ error: 'You can edit only your own outlets.' });
        }

        const normalizedOutletErpId = withOutletErpSuffix(
            String(outletErpId || '').trim(),
            await outletErpSuffixForStaff(existingCounter.staff_id)
        );
        const normalizedOutletName = String(outletName || '').trim();
        const contactValidation = validateDigitsOnly(contactNumber, 'Contact number');
        if (!contactValidation.valid) {
            return res.status(400).json({ error: contactValidation.error });
        }

        const whatsappSource = String(whatsappNumber || '').trim() || contactValidation.value;
        const whatsappValidation = validateDigitsOnly(whatsappSource, 'WhatsApp number');
        if (!whatsappValidation.valid) {
            return res.status(400).json({ error: whatsappValidation.error });
        }

        const googleLocationValidation = validateGoogleMapsLocation(googleLocation);
        // Outlets saved without a Google Location (copied from one that had none) can be edited
        // without adding one; once an outlet has a location it stays required.
        const keepWithoutLocation = !String(googleLocation || '').trim()
            && !String(existingCounter.google_location || '').trim();

        if (!googleLocationValidation.valid && !keepWithoutLocation) {
            return res.status(400).json({ error: googleLocationValidation.error });
        }

        const normalizedGoogleLocation = keepWithoutLocation ? null : googleLocationValidation.value;
        const outletHasGst = Boolean(hasGst);
        const normalizedGstNumber = gstNumber
            ? String(gstNumber).trim().toUpperCase()
            : '';

        if (outletHasGst && !normalizedGstNumber) {
            return res.status(400).json({ error: 'GST number is required when GST is enabled.' });
        }

        const prioritySource = String(priorityNumber ?? '').trim();
        const priorityValidation = prioritySource
            ? validatePositiveInteger(prioritySource, 'Priority number')
            : { valid: true, value: null };
        if (!priorityValidation.valid) return res.status(400).json({ error: priorityValidation.error });
        const operatingHoursValidation = parseOutletOperatingHours(operatingHours, 'Operating hours');
        if (!operatingHoursValidation.valid) return res.status(400).json({ error: operatingHoursValidation.error });

        let parsedSerialNo = existingCounter.serial_no;
        if (serialNo !== undefined && serialNo !== null && String(serialNo).trim() !== '') {
            const serialValidation = validatePositiveInteger(serialNo, 'Serial number');
            if (!serialValidation.valid) {
                return res.status(400).json({ error: serialValidation.error });
            }
            parsedSerialNo = serialValidation.value;
        }

        const duplicateCounter = await StaffModel.findCounterByErpId(normalizedOutletErpId);

        if (duplicateCounter && Number(duplicateCounter.id) !== Number(counterId)) {
            return res.status(400).json({ error: 'Same ERP Id already exists.' });
        }
        if (priorityValidation.value != null) {
            const duplicatePriority = await StaffModel.findCounterByPriority(
                existingCounter.staff_id, existingCounter.day, existingCounter.location_name, priorityValidation.value, counterId
            );
            if (duplicatePriority) return res.status(400).json({ error: `Priority ${priorityValidation.value} already exists for this location.` });
        }

        await StaffModel.editCounter(counterId, {
            outletErpId: normalizedOutletErpId,
            outletName: normalizedOutletName,
            contactNumber: contactValidation.value,
            whatsappNumber: whatsappValidation.value,
            address: String(address || '').trim(),
            googleLocation: normalizedGoogleLocation,
            hasGst: outletHasGst,
            gstNumber: outletHasGst ? normalizedGstNumber : null,
            serialNo: parsedSerialNo,
            priorityNumber: priorityValidation.value,
            operatingHours: operatingHoursValidation.value,
        });
        res.status(200).json({ message: 'Counter updated successfully' });
    } catch (error) {
        console.error('Error editing counter:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deleteCounter = async (req, res) => {
    try {
        const { counterId } = req.params;
        const existingCounter = await StaffModel.getCounterById(counterId);
        if (!existingCounter) return res.status(404).json({ error: 'Counter not found' });
        if (req.user?.role === 'staff' && Number(existingCounter.staff_id) !== Number(req.user.staffId)) {
            return res.status(403).json({ error: 'You can delete only your own outlets.' });
        }
        await StaffModel.deleteCounter(counterId);
        res.status(200).json({ message: 'Counter deleted successfully' });
    } catch (error) {
        console.error('Error deleting counter:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getSalePayments = async (req, res) => {
    try {
        const { saleId } = req.params;
        const sale = await PaymentModel.getSaleSummary(saleId);

        if (!sale) {
            return res.status(404).json({ error: 'Sale not found' });
        }

        const payments = await PaymentModel.getBySaleId(saleId);

        res.status(200).json({
            payments,
            cheques: await getSaleCheques(db, saleId),
            summary: {
                price: parseFloat(sale.price),
                effectivePrice: parseFloat(sale.effectivePrice),
                cancelledAmount: parseFloat(sale.cancelledAmount),
                bounceCharges: sale.bounceCharges,
                paidAmount: parseFloat(sale.paid_amount),
                balanceAmount: parseFloat(sale.balance_amount),
                invoiceNumber: sale.invoice_number,
            },
        });
    } catch (error) {
        console.error('Error fetching sale payments:', error);
        res.status(500).json({
            error: 'Internal server error',
            details: error.code === 'ER_NO_SUCH_TABLE'
                ? 'sale_payments table missing — restart server after running node src/initDB.js'
                : undefined,
        });
    }
};

export const addSalePayment = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { paymentDate, paymentMode, amount, collectorStaffId, collectorName, collectorType, referenceNo, referenceDate, creditDays, parentCreditPaymentId, cashDetails } = req.body;

        if (!paymentDate) {
            return res.status(400).json({ error: 'Payment date is required' });
        }
        if (!paymentMode) {
            return res.status(400).json({ error: 'Payment mode is required' });
        }


        const amountValidation = validateNumeric(amount, 'Amount');
        if (!amountValidation.valid) {
            return res.status(400).json({ error: amountValidation.error });
        }
        if (amountValidation.value <= 0) {
            return res.status(400).json({ error: 'Amount must be greater than zero' });
        }

        const allowedModes = ['cash', 'upi', 'credit', 'cheque'];
        if (!allowedModes.includes(String(paymentMode).toLowerCase())) {
            return res.status(400).json({ error: 'Invalid payment mode' });
        }

        const mode = String(paymentMode).toLowerCase();
        let normalizedParentCreditPaymentId = null;
        if (parentCreditPaymentId) {
            const parentValidation = validatePositiveInteger(parentCreditPaymentId, 'Credit payment reference');
            if (!parentValidation.valid) {
                return res.status(400).json({ error: parentValidation.error });
            }
            normalizedParentCreditPaymentId = parentValidation.value;
        }

        if (normalizedParentCreditPaymentId && mode === 'credit') {
            return res.status(400).json({ error: 'Cannot add credit payment inside another credit entry.' });
        }

        if (mode === 'credit') {
            const daysValidation = validatePositiveInteger(creditDays, 'Credit days');
            if (!daysValidation.valid) {
                return res.status(400).json({ error: daysValidation.error });
            }
        }

        if (mode === 'cheque' && !referenceNo) {
            return res.status(400).json({ error: 'Cheque number is required' });
        }

        const formattedPaymentDate = normalizeDateInput(paymentDate);
        const formattedRefDate = normalizeDateInput(referenceDate);
        // Non-admins can't save a backdated payment directly: it goes to the admin for approval.
        const needsBackdateApproval = Boolean(getBackdatedPaymentAccessError(req, formattedPaymentDate));
        const collectorPayload = await parseCollectorPayload({
            collectorType,
            collectorStaffId,
            collectorName,
        });
        if (collectorPayload.error) {
            return res.status(400).json({ error: collectorPayload.error });
        }
        if (needsBackdateApproval) {
            return createBackdatedPaymentRequest(req, res, {
                action: 'add',
                saleId,
                paymentId: null,
                paymentDate: formattedPaymentDate,
                paymentMode: mode,
                amount: amountValidation.value,
            });
        }

        const result = await PaymentModel.addPayment(saleId, {
            paymentDate: formattedPaymentDate,
            paymentMode: mode,
            amount: amountValidation.value,
            collectorStaffId: collectorPayload.collectorStaffId,
            collectorName: collectorPayload.collectorName,
            referenceNo: referenceNo || null,
            referenceDate: formattedRefDate,
            creditDays: mode === 'credit' ? parseInt(creditDays, 10) : null,
            parentCreditPaymentId: normalizedParentCreditPaymentId,
            cashDetails: mode === 'cash' ? cashDetails : null,
            updatedBy: await getPaymentUpdater(req),
        });


        res.status(201).json({
            message: result.chequePending
                ? 'Cheque recorded. It stays on credit until it is settled in Cheque Settlement.'
                : 'Payment recorded successfully',
            ...result,
        });
    } catch (error) {
        if (error.message === 'SALE_NOT_FOUND') {
            return res.status(404).json({ error: 'Sale not found' });
        }
        if (error.message === 'EXCEEDS_BALANCE') {
            return res.status(400).json({
                error: `Amount exceeds remaining balance (₹${error.remaining.toFixed(2)} left)`,
            });
        }
        if (error.message === 'CREDIT_PAYMENT_NOT_FOUND') {
            return res.status(404).json({ error: 'Credit payment reference not found' });
        }
        if (error.message === 'EXCEEDS_CREDIT_BALANCE') {
            return res.status(400).json({
                error: `Amount exceeds remaining credit amount (â‚¹${error.remaining.toFixed(2)} left)`,
            });
        }
        if (error.message === 'CREDIT_CHILD_CANNOT_BE_CREDIT') {
            return res.status(400).json({ error: 'Cannot add credit payment inside another credit entry.' });
        }
        console.error('Error adding sale payment:', error);
        res.status(error.statusCode || 500).json({ error: error.statusCode === 400 ? error.message : 'Internal server error' });
    }
};


export const editSalePayment = async (req, res) => {
    try {
        const { saleId, paymentId } = req.params;
        const { paymentDate, paymentMode, amount, collectorStaffId, collectorName, collectorType, referenceNo, referenceDate, creditDays, cashDetails } = req.body;

        if (!paymentDate) {
            return res.status(400).json({ error: 'Payment date is required' });
        }
        if (!paymentMode) {
            return res.status(400).json({ error: 'Payment mode is required' });
        }

        const amountValidation = validateNumeric(amount, 'Amount');
        if (!amountValidation.valid) {
            return res.status(400).json({ error: amountValidation.error });
        }
        if (amountValidation.value <= 0) {
            return res.status(400).json({ error: 'Amount must be greater than zero' });
        }

        const allowedModes = ['cash', 'upi', 'credit', 'cheque'];
        if (!allowedModes.includes(String(paymentMode).toLowerCase())) {
            return res.status(400).json({ error: 'Invalid payment mode' });
        }

        const mode = String(paymentMode).toLowerCase();
        if (mode === 'credit') {
            const daysValidation = validatePositiveInteger(creditDays, 'Credit days');
            if (!daysValidation.valid) {
                return res.status(400).json({ error: daysValidation.error });
            }
        }

        if (mode === 'cheque' && !referenceNo) {
            return res.status(400).json({ error: 'Cheque number is required' });
        }

        let formattedRefDate = referenceDate || null;
        if (formattedRefDate && typeof formattedRefDate === 'string' && formattedRefDate.includes('T')) {
            formattedRefDate = formattedRefDate.split('T')[0];
        }

        let formattedPaymentDate = paymentDate;
        if (formattedPaymentDate && typeof formattedPaymentDate === 'string' && formattedPaymentDate.includes('T')) {
            formattedPaymentDate = formattedPaymentDate.split('T')[0];
        }
        // Non-admins can't save a backdated payment directly: it goes to the admin for approval.
        const needsBackdateApproval = Boolean(getBackdatedPaymentAccessError(req, formattedPaymentDate));
        const collectorPayload = await parseCollectorPayload({
            collectorType,
            collectorStaffId,
            collectorName,
        });
        if (collectorPayload.error) {
            return res.status(400).json({ error: collectorPayload.error });
        }
        if (needsBackdateApproval) {
            return createBackdatedPaymentRequest(req, res, {
                action: 'edit',
                saleId,
                paymentId: paymentId,
                paymentDate: formattedPaymentDate,
                paymentMode: mode,
                amount: amountValidation.value,
            });
        }

        const result = await PaymentModel.updatePayment(paymentId, saleId, {
            paymentDate: formattedPaymentDate,

            paymentMode: mode,
            amount: amountValidation.value,
            collectorStaffId: collectorPayload.collectorStaffId,
            collectorName: collectorPayload.collectorName,
            referenceNo: referenceNo || null,
            referenceDate: formattedRefDate,
            creditDays: mode === 'credit' ? parseInt(creditDays, 10) : null,
            cashDetails: mode === 'cash' ? cashDetails : null,
            updatedBy: await getPaymentUpdater(req),

        });


        res.status(200).json({
            message: 'Payment updated successfully',
            ...result,
        });
    } catch (error) {
        if (error.message === 'SALE_NOT_FOUND') {
            return res.status(404).json({ error: 'Sale not found' });
        }


        if (error.message === 'EXCEEDS_BALANCE') {
            return res.status(400).json({
                error: `Amount exceeds remaining balance (₹${error.remaining.toFixed(2)} left)`,
            });
        }
        if (error.message === 'CREDIT_PAYMENT_NOT_FOUND') {
            return res.status(404).json({ error: 'Credit payment reference not found' });
        }
        if (error.message === 'EXCEEDS_CREDIT_BALANCE') {
            return res.status(400).json({
                error: `Amount exceeds remaining credit amount (â‚¹${error.remaining.toFixed(2)} left)`,
            });
        }
        if (error.message === 'CREDIT_CHILD_CANNOT_BE_CREDIT') {
            return res.status(400).json({ error: 'Cannot change this credit payment entry into credit.' });
        }
        console.error('Error updating sale payment:', error);
        res.status(error.statusCode || 500).json({ error: error.statusCode === 400 ? error.message : 'Internal server error' });
    }
};

// ---------- Backdated payment approval ----------
// A non-admin's backdated payment is stored as a request. When the admin approves,
// the original request is replayed through addSalePayment / editSalePayment so every
// normal payment check (balance, credit limits) still applies.
const BACKDATED_REQUEST_BODY_FIELDS = [
    'paymentDate', 'paymentMode', 'amount', 'collectorStaffId', 'collectorName', 'collectorType',
    'referenceNo', 'referenceDate', 'creditDays', 'parentCreditPaymentId', 'cashDetails',
];

async function createBackdatedPaymentRequest(req, res, { action, saleId, paymentId, paymentDate, paymentMode, amount }) {
    try {
        const [saleRows] = await db.execute(
            `SELECT ss.id, ss.invoice_number, sc.outlet_name
             FROM staff_sales ss
             LEFT JOIN staff_counters sc ON sc.id = ss.outlet_id
             WHERE ss.id = ? LIMIT 1`,
            [saleId]
        );
        if (!saleRows[0]) return res.status(404).json({ error: 'Sale not found' });

        const body = {};
        BACKDATED_REQUEST_BODY_FIELDS.forEach((field) => {
            if (req.body?.[field] !== undefined) body[field] = req.body[field];
        });
        const requesterUser = {
            id: req.user?.id ?? null,
            role: req.user?.role ?? null,
            username: req.user?.username ?? null,
            loginId: req.user?.loginId ?? null,
            email: req.user?.email ?? null,
            deliveryBoyId: req.user?.deliveryBoyId ?? null,
        };
        const requester = await getRequester(req.user);
        const [result] = await db.execute(
            `INSERT INTO backdated_payment_requests
             (sale_id, payment_id, action, payment_date, payment_mode, amount, invoice_number, outlet_name,
              request_body, requester_user, requested_by_id, requested_by_name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                Number(saleId), paymentId ? Number(paymentId) : null, action, paymentDate, paymentMode, amount,
                saleRows[0].invoice_number || '', saleRows[0].outlet_name || null,
                JSON.stringify(body), JSON.stringify(requesterUser), requester.id || null, requester.name || null,
            ]
        );
        return res.status(202).json({
            pendingApproval: true,
            requestId: result.insertId,
            message: 'Backdated payment sent to the admin for approval. It will be applied to the invoice once approved.',
        });
    } catch (error) {
        console.error('Error creating backdated payment request:', error);
        const hint = error?.code === 'ER_NO_SUCH_TABLE' ? ' Restart the backend so it creates the backdated payment requests table.' : '';
        return res.status(500).json({ error: `Unable to send the backdated payment for approval.${hint}` });
    }
}

export const listBackdatedPaymentRequests = async (_req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT r.id, r.sale_id, r.payment_id, r.action, DATE_FORMAT(r.payment_date, '%Y-%m-%d') AS payment_date,
                    r.payment_mode, r.amount, r.invoice_number, r.outlet_name, r.request_body, r.status,
                    r.requested_by_name, r.reviewed_by_name, r.review_note,
                    DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i') AS created_at_display
             FROM backdated_payment_requests r
             ORDER BY (r.status = 'pending') DESC, r.created_at DESC`
        );
        res.json(rows.map((row) => {
            let details = {};
            try { details = JSON.parse(row.request_body || '{}'); } catch { details = {}; }
            const { request_body: _omit, ...rest } = row;
            return { ...rest, reference_no: details.referenceNo || null, credit_days: details.creditDays || null };
        }));
    } catch (error) {
        console.error('Error loading backdated payment requests:', error);
        res.status(500).json({ error: 'Unable to load backdated payment requests.' });
    }
};

export const reviewBackdatedPaymentRequest = async (req, res) => {
    const id = Number(req.params.id);
    const action = String(req.body?.action || '').toLowerCase();
    const note = String(req.body?.note || '').trim();
    if (!Number.isSafeInteger(id) || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'Invalid review.' });
    if (action === 'reject' && !note) return res.status(400).json({ error: 'Enter a rejection reason.' });
    let claimed = false;
    try {
        const [rows] = await db.execute('SELECT * FROM backdated_payment_requests WHERE id = ? AND status = \'pending\'', [id]);
        const request = rows[0];
        if (!request) return res.status(409).json({ error: 'This request was already reviewed.' });
        // Claim the request so a double click or a second admin can't add the payment twice.
        const [claim] = await db.execute(
            'UPDATE backdated_payment_requests SET reviewed_at = NOW() WHERE id = ? AND status = \'pending\' AND reviewed_at IS NULL',
            [id]
        );
        if (!claim.affectedRows) return res.status(409).json({ error: 'This request is already being reviewed.' });
        claimed = true;
        const admin = await getRequester(req.user);

        if (action === 'approve') {
            let result = null;
            const capture = {
                status(code) { return { json: (body) => { result = { code, body }; } }; },
                json(body) { result = { code: 200, body }; },
            };
            let requesterUser = null;
            let body = {};
            try { requesterUser = JSON.parse(request.requester_user || 'null'); } catch { requesterUser = null; }
            try { body = JSON.parse(request.request_body || '{}'); } catch { body = {}; }
            const replayReq = {
                params: { saleId: String(request.sale_id), ...(request.payment_id ? { paymentId: String(request.payment_id) } : {}) },
                body,
                user: requesterUser || req.user,
                backdateApproved: true,
            };
            if (request.action === 'edit') {
                await editSalePayment(replayReq, capture);
            } else {
                await addSalePayment(replayReq, capture);
            }
            if (!result || result.code >= 300) {
                await db.execute('UPDATE backdated_payment_requests SET reviewed_at = NULL WHERE id = ? AND status = \'pending\'', [id]);
                claimed = false;
                return res.status(result?.code && result.code >= 400 ? result.code : 500)
                    .json(result?.body || { error: 'Unable to apply the payment.' });
            }
            claimed = false; // payment already applied: never release the claim after this point
        }

        await db.execute(
            `UPDATE backdated_payment_requests
             SET status = ?, review_note = ?, reviewed_by_id = ?, reviewed_by_name = ?, reviewed_at = NOW()
             WHERE id = ?`,
            [action === 'approve' ? 'approved' : 'rejected', note || null, admin.id || null, admin.name || null, id]
        );
        res.json({ message: action === 'approve' ? 'Backdated payment approved and applied to the invoice.' : 'Backdated payment request rejected.' });
    } catch (error) {
        console.error('Error reviewing backdated payment request:', error);
        if (claimed) {
            await db.execute('UPDATE backdated_payment_requests SET reviewed_at = NULL WHERE id = ? AND status = \'pending\'', [id]).catch(() => {});
        }
        res.status(500).json({ error: 'Unable to review the backdated payment request.' });
    }
};

export const deleteSalePayment = async (req, res) => {
    try {
        const { saleId, paymentId } = req.params;
        const result = await PaymentModel.deletePayment(saleId, paymentId);

        res.status(200).json({
            message: 'Payment deleted successfully',
            ...result,
        });
    } catch (error) {
        if (error.message === 'SALE_NOT_FOUND') {
            return res.status(404).json({ error: 'Sale not found' });
        }
        if (error.message === 'PAYMENT_NOT_FOUND') {
            return res.status(404).json({ error: 'Payment not found' });
        }
        console.error('Error deleting sale payment:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updatePaymentMode = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { paymentMode, paidAmount, balanceAmount, referenceNo, referenceDate, creditDays } = req.body;
        
        if (!paymentMode) {
            return res.status(400).json({ error: 'Payment mode is required' });
        }

        const formattedDate = normalizeDateInput(referenceDate);

        await StaffModel.updatePayment(saleId, {
            paymentMode, 
            paidAmount, 
            balanceAmount, 
            referenceNo, 
            referenceDate: formattedDate, 
            creditDays
        });

        res.status(200).json({ message: 'Payment mode updated successfully' });
    } catch (error) {
        console.error('Error updating payment mode:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const logOrderCancellation = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { outletName, invoiceNumber, productName, productErpId, saleItemId, productQty, productSize, amount, reason, remarks, cancellationRequestId } = req.body;
        const qtyValue = productQty ?? productSize;

        if (!outletName) {
            return res.status(400).json({ error: 'Outlet name is required' });
        }
        if (!invoiceNumber) {
            return res.status(400).json({ error: 'Invoice number is required' });
        }
        if (!productName) {
            return res.status(400).json({ error: 'Product name is required' });
        }
        const qtyValidation = validateNumeric(qtyValue, 'Product qty to cancel');
        if (!qtyValidation.valid) {
            return res.status(400).json({ error: qtyValidation.error });
        }
        if (qtyValidation.value <= 0) {
            return res.status(400).json({ error: 'Product qty to cancel must be greater than zero' });
        }
        if (!String(reason || '').trim()) {
            return res.status(400).json({ error: 'Cancellation reason is required' });
        }

        const amountValidation = validateNumeric(amount, 'Amount');
        if (!amountValidation.valid) {
            return res.status(400).json({ error: amountValidation.error });
        }
        if (amountValidation.value <= 0) {
            return res.status(400).json({ error: 'Amount must be greater than zero' });
        }

        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            const [[sale]] = await connection.execute(
                'SELECT price, packaging_status FROM staff_sales WHERE id = ? FOR UPDATE',
                [saleId]
            );
            if (!sale) {
                await connection.rollback();
                return res.status(404).json({ error: 'Sale not found' });
            }
            if (saleItemId && sale.packaging_status === 'cancelled') {
                await connection.rollback();
                return res.status(409).json({ error: 'This bill has already been cancelled.' });
            }
            const salePrice = Number(sale.price);

            const alreadyCancelled = await OrderCancellationModel.getTotalCancelledAmount(connection, saleId);
            const remainingInvoiceAmount = Math.round((salePrice - alreadyCancelled) * 100) / 100;
            if (amountValidation.value > remainingInvoiceAmount + 0.001) {
                await connection.rollback();
                return res.status(400).json({
                    error: `Cancellation amount exceeds remaining invoice value (₹${remainingInvoiceAmount.toFixed(2)} left)`,
                });
            }

            let saleItem = null;
            if (saleItemId) {
                const [itemRows] = await connection.execute(
                    `SELECT id, sale_id, product_erp_id, product_name, product_division, variant_name, qty, rate,
                            mrp, batch_number, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date
                     FROM staff_sale_items WHERE id = ? AND sale_id = ? LIMIT 1`,
                    [saleItemId, saleId]
                );
                saleItem = itemRows[0] || null;
                if (!saleItem) {
                    await connection.rollback();
                    return res.status(400).json({ error: 'Selected sale item was not found.' });
                }

                const [cancelledQtyRows] = await connection.execute(
                    `SELECT COALESCE(SUM(product_qty), 0) AS cancelled_qty
                     FROM order_cancellations WHERE sale_id = ? AND sale_item_id = ?`,
                    [saleId, saleItem.id]
                );
                const remainingQty = Math.max(0, Number(saleItem.qty) - Number(cancelledQtyRows[0]?.cancelled_qty || 0));
                if (qtyValidation.value > remainingQty + 0.001) {
                    await connection.rollback();
                    return res.status(400).json({ error: `Cancellation qty exceeds remaining sold qty (${remainingQty} left).` });
                }
            }

            const cancellationId = await OrderCancellationModel.create({
                saleId,
                saleItemId: saleItem?.id || null,
                productErpId: saleItem?.product_erp_id || productErpId || null,
                outletName,
                invoiceNumber,
                productName,
                productQty: qtyValidation.value,
                amount: amountValidation.value,
                reason: String(reason).trim().slice(0, 255),
                remarks: String(remarks || '').trim().slice(0, 2000) || null,
                cancellationRequestId: Number.isSafeInteger(Number(cancellationRequestId)) ? Number(cancellationRequestId) : null,
            }, connection);

            if (saleItem) {
                const [companyRows] = await connection.execute(
                    `SELECT c.name AS company_name
                     FROM staff_sales ss
                     LEFT JOIN staff s ON s.id = ss.staff_id
                     LEFT JOIN companies c ON c.id = s.company_id
                     WHERE ss.id = ? LIMIT 1`,
                    [saleId]
                );
                const companyName = String(saleItem.product_division || companyRows[0]?.company_name || '').trim();
                await PhysicalStockModel.restoreStockForCompany(
                    connection,
                    companyName,
                    [{ ...saleItem, qty: qtyValidation.value }],
                    `Cancelled Order #${cancellationId}`
                );
            }

            await PaymentModel.recalculateSaleTotals(connection, saleId);
            await connection.commit();

            const summary = await PaymentModel.buildPaymentResponse(saleId);

            res.status(201).json({
                message: 'Order cancellation logged successfully',
                cancellationId,
                summary: summary.summary,
            });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    } catch (error) {
        console.error('Error logging order cancellation:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getOrderCancellations = async (req, res) => {
    try {
        const { saleId } = req.params;
        const cancellations = await OrderCancellationModel.getBySaleId(saleId);
        res.status(200).json(cancellations);
    } catch (error) {
        console.error('Error fetching order cancellations:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const createCancellationRequest = async (req, res) => {
    try {
        const saleId = Number(req.params.saleId);
        const body = req.body || {};
        const amount = Number(body.amount);
        const qty = Number(body.productQty);
        if (!Number.isSafeInteger(saleId) || saleId <= 0) return res.status(400).json({ error: 'Invalid invoice.' });
        if (!String(body.reason || '').trim() || !String(body.productName || '').trim()) return res.status(400).json({ error: 'Cancellation reason and product are required.' });
        if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Enter a valid cancellation quantity and amount.' });
        if (!String(body.invoiceImageUrl || '').trim()) return res.status(400).json({ error: 'Upload the cancellation invoice image.' });
        // Product Cancellation is the explicit authority to apply this change. Record it
        // immediately; admin approval remains reserved for requests without that permission.
        if (req.user?.role === 'admin' || (Array.isArray(req.user?.permissions) && req.user.permissions.includes('product_cancellation'))) {
            let result;
            const response = { status: (code) => ({ json: (payload) => { result = { code, payload }; } }) };
            await logOrderCancellation({ params: { saleId }, body: {
                outletName: body.outletName, invoiceNumber: body.invoiceNumber, productName: body.productName,
                saleItemId: body.saleItemId, productErpId: body.productErpId, productQty: qty,
                amount, reason: body.reason, remarks: body.remarks,
            } }, response);
            if (!result || result.code >= 400) return res.status(result?.code || 500).json(result?.payload || { error: 'Unable to apply cancellation.' });
            return res.status(201).json({ ...result.payload, message: 'Product cancellation applied successfully.' });
        }
        const saleItemId = Number(body.saleItemId);
        const requester = await getRequester(req.user);
        const [result] = await db.execute(
            `INSERT INTO order_cancellation_requests
             (sale_id, sale_item_id, product_erp_id, outlet_name, invoice_number, product_name, product_qty, amount, reason, remarks, invoice_image_url, requested_by_id, requested_by_name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [saleId, Number.isSafeInteger(saleItemId) && saleItemId > 0 ? saleItemId : null, body.productErpId || null, body.outletName, body.invoiceNumber, String(body.productName).trim(), qty, amount, String(body.reason).trim(), String(body.remarks || '').trim() || null, String(body.invoiceImageUrl).trim(), requester.id || null, requester.name || null]
        );
        res.status(201).json({ message: 'Cancellation request sent for admin approval.', requestId: result.insertId });
    } catch (error) {
        console.error('Error creating cancellation request:', error);
        const hint = error?.code === 'ER_NO_SUCH_TABLE' ? ' Restart the backend so it creates the cancellation requests table.' : '';
        res.status(500).json({ error: `Unable to send cancellation request: ${error?.message || 'unknown error'}.${hint}` });
    }
};

export const listCancellationRequests = async (_req, res) => {
    try {
        const [rows] = await db.execute(`SELECT r.*, DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i') AS created_at_display
            FROM order_cancellation_requests r ORDER BY (r.status = 'pending') DESC, r.created_at DESC`);
        res.json(rows);
    } catch (error) { res.status(500).json({ error: 'Unable to load cancellation requests.' }); }
};

export const reviewCancellationRequest = async (req, res) => {
    const id = Number(req.params.id);
    const action = String(req.body?.action || '').toLowerCase();
    const note = String(req.body?.note || '').trim();
    if (!Number.isSafeInteger(id) || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'Invalid review.' });
    if (action === 'reject' && !note) return res.status(400).json({ error: 'Enter a rejection reason.' });
    let claimed = false;
    try {
        const [rows] = await db.execute('SELECT * FROM order_cancellation_requests WHERE id = ? AND status = \'pending\'', [id]);
        const request = rows[0];
        if (!request) return res.status(409).json({ error: 'This request was already reviewed.' });
        // Claim the request so a double click or a second admin can't deduct the amount twice.
        const [claim] = await db.execute(
            'UPDATE order_cancellation_requests SET reviewed_at = NOW() WHERE id = ? AND status = \'pending\' AND reviewed_at IS NULL',
            [id]
        );
        if (!claim.affectedRows) return res.status(409).json({ error: 'This request is already being reviewed.' });
        claimed = true;
        const admin = await getRequester(req.user);
        if (action === 'approve') {
            let result;
            const response = { status: (code) => ({ json: (body) => { result = { code, body }; } }) };
            await logOrderCancellation({ params: { saleId: request.sale_id }, body: {
                outletName: request.outlet_name, invoiceNumber: request.invoice_number, productName: request.product_name,
                productErpId: request.product_erp_id, saleItemId: request.sale_item_id, productQty: request.product_qty,
                amount: request.amount, reason: request.reason, remarks: request.remarks,
                cancellationRequestId: request.id,
            } }, response);
            if (!result || result.code >= 400) {
                await db.execute('UPDATE order_cancellation_requests SET reviewed_at = NULL WHERE id = ? AND status = \'pending\'', [id]);
                return res.status(result?.code || 500).json(result?.body || { error: 'Unable to approve cancellation.' });
            }
            claimed = false; // amount already deducted: never release the claim after this point
        }
        await db.execute(`UPDATE order_cancellation_requests SET status = ?, review_note = ?, reviewed_by_id = ?, reviewed_by_name = ?, reviewed_at = NOW() WHERE id = ?`,
            [action === 'approve' ? 'approved' : 'rejected', note || null, admin.id || null, admin.name || null, id]);
        res.json({ message: action === 'approve' ? 'Cancellation approved and invoice price updated.' : 'Cancellation request rejected.' });
    } catch (error) {
        console.error('Error reviewing cancellation request:', error);
        if (claimed) {
            await db.execute('UPDATE order_cancellation_requests SET reviewed_at = NULL WHERE id = ? AND status = \'pending\'', [id]).catch(() => {});
        }
        res.status(500).json({ error: 'Unable to review cancellation request.' });
    }
};

export const getPackagingRemarks = async (req, res) => {
    try {
        const { saleId } = req.params;
        const remarks = await PackagingRemarkModel.getBySaleId(saleId);
        res.status(200).json(remarks);
    } catch (error) {
        console.error('Error fetching packaging remarks:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const savePackagingRemarks = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { remarkCategory, issueType, items } = req.body;

        if (!['pending_item'].includes(String(remarkCategory || ''))) {
            return res.status(400).json({ error: 'Invalid remark category.' });
        }
        if (!['cancel', 'wrong_delivered'].includes(String(issueType || ''))) {
            return res.status(400).json({ error: 'Please choose Cancel or Wrong Delivered.' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'Please add at least one item.' });
        }

        const salePrice = await PaymentModel.getSalePrice(db, saleId);
        if (salePrice === null) {
            return res.status(404).json({ error: 'Sale not found' });
        }

        const normalizedItems = [];
        for (const item of items) {
            const qtyValidation = validateNumeric(item.qty, 'Qty');
            if (!qtyValidation.valid || qtyValidation.value <= 0) {
                return res.status(400).json({ error: 'Please enter a valid qty for each item.' });
            }

            const amountValidation = validateNumeric(item.amount, 'Total amount');
            if (!amountValidation.valid || amountValidation.value <= 0) {
                return res.status(400).json({ error: 'Please enter a valid total amount for each item.' });
            }

            const remarksText = item.remarks != null ? String(item.remarks).trim().slice(0, 2000) : null;

            if (issueType === 'wrong_delivered') {
                const wrongItemValidation = validateRequiredText(item.wrongItem, 'Wrong item');
                if (!wrongItemValidation.valid) {
                    return res.status(400).json({ error: wrongItemValidation.error });
                }
                const originalItemValidation = validateRequiredText(item.originalItem, 'Original item');
                if (!originalItemValidation.valid) {
                    return res.status(400).json({ error: originalItemValidation.error });
                }

                normalizedItems.push({
                    saleId,
                    remarkCategory,
                    issueType,
                    itemName: wrongItemValidation.value.slice(0, 255),
                    wrongItem: wrongItemValidation.value.slice(0, 255),
                    originalItem: originalItemValidation.value.slice(0, 255),
                    qty: qtyValidation.value,
                    amount: amountValidation.value,
                    remarks: remarksText || null,
                });
                continue;
            }

            const itemNameValidation = validateRequiredText(item.itemName, 'Item name');
            if (!itemNameValidation.valid) {
                return res.status(400).json({ error: itemNameValidation.error });
            }

            normalizedItems.push({
                saleId,
                remarkCategory,
                issueType,
                itemName: itemNameValidation.value.slice(0, 255),
                wrongItem: null,
                originalItem: null,
                qty: qtyValidation.value,
                amount: amountValidation.value,
                remarks: remarksText || null,
            });
        }

        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            await PackagingRemarkModel.createBatch(normalizedItems, connection);
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }

        const savedRemarks = await PackagingRemarkModel.getBySaleId(saleId);
        res.status(201).json({
            message: 'Packaging remarks saved successfully',
            remarks: savedRemarks,
        });
    } catch (error) {
        console.error('Error saving packaging remarks:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const getSaleItems = async (req, res) => {
    try {
        const { saleId } = req.params;
        const items = await StaffModel.getSaleItemsBySaleId(saleId);
        if (items.length) {
            return res.status(200).json(items);
        }

        const sale = await StaffModel.getSaleById(saleId);
        const itemCount = Number(sale?.item_count) || 0;
        const price = Number(sale?.price) || 0;
        if (sale && itemCount > 0 && price >= 0) {
            return res.status(200).json([{
                id: 'manual-entry',
                sale_id: Number(saleId),
                product_erp_id: 'manual-entry',
                product_name: 'Manual entry items',
                product_division: null,
                variant_name: `${itemCount} item(s)`,
                qty: itemCount,
                rate: itemCount > 0 ? price / itemCount : price,
                line_total: price,
            }]);
        }

        res.status(200).json([]);
    } catch (error) {
        console.error('Error fetching sale items:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const recordTakenBills = async (req, res) => {
    try {
        const { paymentIds, staffId, deliveryBoyId, collectorType, takenDate } = req.body;
        const normalizedCollectorType = String(collectorType || 'company_staff').toLowerCase();

        if (!Array.isArray(paymentIds) || paymentIds.length === 0) {
            return res.status(400).json({ error: 'Please select one or more bills.' });
        }

        if (!takenDate) {
            return res.status(400).json({ error: 'Please choose taken date.' });
        }

        let parsedStaffId = null;
        let parsedDeliveryBoyId = null;

        if (normalizedCollectorType === 'bawarchee_staff') {
            const deliveryBoyValidation = validatePositiveInteger(deliveryBoyId, 'Delivery boy');
            if (!deliveryBoyValidation.valid) {
                return res.status(400).json({ error: deliveryBoyValidation.error });
            }
            const deliveryBoy = await DeliveryBoyModel.getById(deliveryBoyValidation.value);
            if (!deliveryBoy) {
                return res.status(400).json({ error: 'Delivery boy not found.' });
            }
            parsedDeliveryBoyId = deliveryBoyValidation.value;
        } else {
            const staffValidation = validatePositiveInteger(staffId, 'Staff');
            if (!staffValidation.valid) {
                return res.status(400).json({ error: staffValidation.error });
            }
            parsedStaffId = staffValidation.value;
        }

        await StaffModel.recordTakenBills(paymentIds, {
            collectorType: normalizedCollectorType === 'bawarchee_staff' ? 'bawarchee_staff' : 'company_staff',
            staffId: parsedStaffId,
            deliveryBoyId: parsedDeliveryBoyId,
            takenDate,
        });

        res.status(200).json({ message: 'Bills recorded as taken successfully' });
    } catch (error) {
        if (error.message === 'ALREADY_TAKEN') {
            return res.status(400).json({ error: 'One or more bills are already taken.', paymentIds: error.paymentIds });
        }
        console.error('Error recording taken bills:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const returnTakenBills = async (req, res) => {
    try {
        const { takenBillIds } = req.body;

        if (!Array.isArray(takenBillIds) || takenBillIds.length === 0) {
            return res.status(400).json({ error: 'Please select one or more taken bills to return.' });
        }

        const returnedCount = await StaffModel.returnTakenBills(takenBillIds);
        if (returnedCount === 0) {
            return res.status(404).json({ error: 'No active taken bills found to return.' });
        }

        res.status(200).json({ message: 'Bills returned successfully', returnedCount });
    } catch (error) {
        console.error('Error returning taken bills:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

async function sendTakenBillsReport(req, res, options) {
    try {
        const { startDate, endDate, staffId } = req.query;

        if (!startDate || !endDate) {
            return res.status(400).json({ error: 'Start date and end date are required.' });
        }

        let parsedStaffId = null;
        if (staffId) {
            const staffValidation = validatePositiveInteger(staffId, 'Staff');
            if (staffValidation.valid) {
                parsedStaffId = staffValidation.value;
            }
        }

        const report = await StaffModel.getTakenBillsReport(startDate, endDate, parsedStaffId, options);
        res.status(200).json(options?.includeReturned ? report.map((bill) => ({
            id: bill.id,
            invoice_number: bill.invoice_number || bill.sticker_number,
            company_name: bill.company_name,
            outlet_name: bill.outlet_name,
            staff_name: bill.staff_name,
            credit_amount: bill.credit_amount,
            taken_date: bill.taken_date,
            taken_source: bill.taken_source,
            returned_at: bill.returned_at,
        })) : report);
    } catch (error) {
        console.error('Error fetching taken bills report:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
}

export const getTakenBillsReport = (req, res) => sendTakenBillsReport(req, res);
export const getOutBillReport = (req, res) => sendTakenBillsReport(req, res, { includeReturned: true });

const MAX_COMPANY_EMAILS = 20;

function normalizeCompanyEmails(rawEmails) {
    if (rawEmails === undefined || rawEmails === null) return { valid: true, value: [] };
    const list = Array.isArray(rawEmails) ? rawEmails : String(rawEmails).split(/[,;\s]+/);
    const unique = [];
    for (const item of list) {
        const email = String(item || '').trim().toLowerCase();
        if (!email) continue;
        if (email.length > 255 || !EMAIL_PATTERN.test(email)) {
            return { valid: false, error: `Invalid email address: ${email}` };
        }
        if (!unique.includes(email)) unique.push(email);
    }
    if (unique.length > MAX_COMPANY_EMAILS) {
        return { valid: false, error: `A company can have at most ${MAX_COMPANY_EMAILS} email IDs.` };
    }
    return { valid: true, value: unique };
}

// Daily requisition target from a company form: blank -> no target (null),
// otherwise a positive amount. Returns { valid, value, provided }.
function parseDailyRequisitionTarget(body) {
    const provided = Object.prototype.hasOwnProperty.call(body || {}, 'dailyRequisitionTarget');
    if (!provided) return { valid: true, provided: false, value: undefined };
    const raw = body.dailyRequisitionTarget;
    if (raw === null || String(raw).trim() === '') return { valid: true, provided: true, value: null };
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount < 0 || amount > 100000000) {
        return { valid: false, error: 'Daily requisition target must be a valid amount (or blank for no target).' };
    }
    return { valid: true, provided: true, value: amount > 0 ? Math.round(amount * 100) / 100 : null };
}

// "Create sale bills?" from a company form. Returns undefined when not sent.
function parseCreatesSaleBill(body) {
    if (!Object.prototype.hasOwnProperty.call(body || {}, 'createsSaleBill')) return undefined;
    const raw = body.createsSaleBill;
    if (typeof raw === 'string') return !['0', 'false', 'no', ''].includes(raw.trim().toLowerCase());
    return Boolean(raw);
}

export const createCompany = async (req, res) => {
    try {
        const name = String(req.body.name || '').trim();
        const type = String(req.body.type || '').trim().toLowerCase();
        const about = String(req.body.about || '').trim();

        if (!name) {
            return res.status(400).json({ error: 'Company name is required.' });
        }
        if (!['distributor', 'cnf'].includes(type)) {
            return res.status(400).json({ error: 'Company type must be "distributor" or "cnf".' });
        }

        // Validate about word count (max 200)
        if (about) {
            const wordCount = about.split(/\s+/).filter(Boolean).length;
            if (wordCount > 200) {
                return res.status(400).json({ error: 'About must not exceed 200 words.' });
            }
        }

        const emailsValidation = normalizeCompanyEmails(req.body.emails);
        if (!emailsValidation.valid) {
            return res.status(400).json({ error: emailsValidation.error });
        }

        const targetValidation = parseDailyRequisitionTarget(req.body);
        if (!targetValidation.valid) {
            return res.status(400).json({ error: targetValidation.error });
        }

        const createsSaleBill = parseCreatesSaleBill(req.body) ?? true;
        const { id, code } = await CompanyModel.create(
            name, type, about || null, emailsValidation.value, targetValidation.value ?? null, createsSaleBill
        );
        res.status(201).json({
            id, code, name, type, about, emails: emailsValidation.value,
            daily_requisition_target: targetValidation.value ?? null,
            creates_sale_bill: createsSaleBill ? 1 : 0,
        });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'A company with this name already exists.' });
        }
        console.error('Error creating company:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const updateCompany = async (req, res) => {
    try {
        const idValidation = validatePositiveInteger(req.params.id, 'Company ID');
        if (!idValidation.valid) {
            return res.status(400).json({ error: idValidation.error });
        }

        const name = String(req.body.name || '').trim();
        const type = String(req.body.type || '').trim().toLowerCase();
        const about = String(req.body.about || '').trim();

        if (!name) {
            return res.status(400).json({ error: 'Company name is required.' });
        }
        if (!['distributor', 'cnf'].includes(type)) {
            return res.status(400).json({ error: 'Company type must be "distributor" or "cnf".' });
        }

        if (about) {
            const wordCount = about.split(/\s+/).filter(Boolean).length;
            if (wordCount > 200) {
                return res.status(400).json({ error: 'About must not exceed 200 words.' });
            }
        }

        const emailsProvided = Object.prototype.hasOwnProperty.call(req.body, 'emails');
        const emailsValidation = normalizeCompanyEmails(req.body.emails);
        if (!emailsValidation.valid) {
            return res.status(400).json({ error: emailsValidation.error });
        }

        const existing = await CompanyModel.getById(idValidation.value);
        if (!existing) {
            return res.status(404).json({ error: 'Company not found.' });
        }

        const targetValidation = parseDailyRequisitionTarget(req.body);
        if (!targetValidation.valid) {
            return res.status(400).json({ error: targetValidation.error });
        }

        const emails = emailsProvided ? emailsValidation.value : existing.emails;
        const affectedRows = await CompanyModel.updateById(idValidation.value, {
            name,
            type,
            about: about || null,
            emails: emailsProvided ? emails : undefined,
            dailyRequisitionTarget: targetValidation.provided ? targetValidation.value : undefined,
            createsSaleBill: parseCreatesSaleBill(req.body),
        });
        if (affectedRows === 0) {
            return res.status(404).json({ error: 'Company not found.' });
        }

        res.status(200).json({
            id: idValidation.value,
            code: existing.code,
            name,
            type,
            about: about || null,
            emails,
            daily_requisition_target: targetValidation.provided
                ? targetValidation.value
                : existing.daily_requisition_target ?? null,
            creates_sale_bill: parseCreatesSaleBill(req.body) === undefined
                ? existing.creates_sale_bill
                : (parseCreatesSaleBill(req.body) ? 1 : 0),
        });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'A company with this name already exists.' });
        }
        console.error('Error updating company:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const deleteCompany = async (req, res) => {
    try {
        const idValidation = validatePositiveInteger(req.params.id, 'Company ID');
        if (!idValidation.valid) {
            return res.status(400).json({ error: idValidation.error });
        }
        const affectedRows = await CompanyModel.deleteById(idValidation.value);
        if (affectedRows === 0) {
            return res.status(404).json({ error: 'Company not found.' });
        }
        res.status(200).json({ message: 'Company deleted successfully.' });
    } catch (error) {
        console.error('Error deleting company:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};
