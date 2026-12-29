import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import UserModel from '../models/userModel.js';
import StaffModel from '../models/staffModel.js';
import DeliveryBoyModel from '../models/deliveryBoyModel.js';
import db from '../config/db.js';
import { createSharedStore } from '../utils/sharedStore.js';
import { PERMISSION_KEYS, parseStoredPermissions, withRolePermissions } from '../utils/permissionKeys.js';
import {
    OTP_RESEND_COOLDOWN_MS,
    OTP_TTL_MS,
    createAdminOtp,
    maskEmail,
    resendAdminOtp,
    verifyAdminOtp,
} from '../services/adminLoginOtp.js';

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_key_12345';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || `${JWT_SECRET}_refresh`;
const CAPTCHA_TTL_MS = 5 * 60 * 1000;
const CAPTCHA_CHARS = 'abcdefghkmnpqrstuvwxyzABCDEFGHKMNPQRSTUVWXYZ123456789';
const CAPTCHA_LENGTH = 6;
const captchaStore = createSharedStore('captcha');

const ACCESS_TOKEN_EXPIRES_IN = '15m';
const SESSION_REFRESH_TOKEN_EXPIRES_IN = '7h';
const REMEMBER_REFRESH_TOKEN_EXPIRES_IN = '30d';
// Distributor Portal: no 5-minute idle logout. The session ends after 1 day without use;
// every refresh gives a new 1-day refresh token, so a portal in use stays signed in.
const DISTRIBUTOR_REFRESH_TOKEN_EXPIRES_IN = '1d';

async function createCaptchaChallenge() {
    let code = '';
    for (let i = 0; i < CAPTCHA_LENGTH; i++) {
        code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
    }

    const id = crypto.randomUUID();
    await captchaStore.set(id, { answer: code }, CAPTCHA_TTL_MS);

    return {
        captchaId: id,
        question: code,
        expiresInSeconds: CAPTCHA_TTL_MS / 1000,
    };
}

async function verifyCaptcha(captchaId, captchaAnswer) {
    if (!captchaId || captchaAnswer == null) {
        return false;
    }

    const id = String(captchaId);
    const captcha = await captchaStore.get(id);
    await captchaStore.delete(id); // one use

    if (!captcha) {
        return false;
    }

    return String(captchaAnswer).trim() === captcha.answer;
}

function adminSession(admin) {
    return {
        tokenPayload: { id: admin.id, email: admin.email, role: 'admin', tv: Number(admin.token_version) || 0 },
        user: {
            id: admin.id,
            username: admin.username,
            email: admin.email,
            role: 'admin',
        },
    };
}

// Distributor login IDs look like BFPDD001 (see distributorController.formatDistributorLoginId).
async function findDistributorByLoginId(identifier) {
    const loginId = String(identifier || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{3,30}$/.test(loginId)) return null;
    const [rows] = await db.execute(
        'SELECT id, login_id, distributor_name, password_hash, is_active FROM distributors WHERE UPPER(login_id) = ? LIMIT 1',
        [loginId]
    );
    return rows[0] || null;
}

// Sales person login IDs look like BFPSP001 (see salesPersonController.formatLoginId).
async function findSalesPersonByLoginId(identifier) {
    const loginId = String(identifier || '').trim().toUpperCase();
    if (!/^BFPSP\d{3,}$/.test(loginId)) return null;
    const [rows] = await db.execute('SELECT id, login_id, name, password_hash, is_active FROM sales_persons WHERE login_id = ?', [loginId]);
    return rows[0] || null;
}

// The two portals share the 1-day sliding session.
const isPortalRole = (role) => role === 'distributor' || role === 'sales_person';

function sendLoginTokens(res, tokenPayload, user, rememberMe) {
    const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRES_IN });
    const refreshExpiresIn = isPortalRole(tokenPayload.role)
        ? DISTRIBUTOR_REFRESH_TOKEN_EXPIRES_IN
        : rememberMe ? REMEMBER_REFRESH_TOKEN_EXPIRES_IN : SESSION_REFRESH_TOKEN_EXPIRES_IN;
    const refreshToken = jwt.sign(tokenPayload, JWT_REFRESH_SECRET, { expiresIn: refreshExpiresIn });

    return res.status(200).json({
        message: 'Login successful',
        token,
        refreshToken,
        expiresIn: ACCESS_TOKEN_EXPIRES_IN,
        refreshExpiresIn,
        user,
    });
}

export const getCaptcha = async (req, res) => {
    try {
        res.status(200).json(await createCaptchaChallenge());
    } catch (error) {
        console.error('Captcha error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const login = async (req, res) => {
    try {
        const { email, loginId, password, captchaId, captchaAnswer, rememberMe = false } = req.body;
        const identifier = String(loginId || email || '').trim();

        if (!identifier || !password) {
            return res.status(400).json({ error: 'Login ID/email and password are required' });
        }

        if (!await verifyCaptcha(captchaId, captchaAnswer)) {
            return res.status(400).json({ error: 'Invalid or expired CAPTCHA. Please try again.' });
        }

        const admin = await UserModel.findByEmail(identifier);
        let tokenPayload;
        let user;
        let distributor;
        let salesPerson;

        if (admin && await bcrypt.compare(password, admin.password)) {
            // Admins must confirm a one-time password sent to their email
            // before any token is issued.
            let otpSessionId;
            let otpEmail;
            try {
                ({ otpSessionId, email: otpEmail } = await createAdminOtp({ adminId: admin.id, email: admin.email, rememberMe }));
            } catch (mailError) {
                console.error('Failed to send admin login OTP:', mailError);
                return res.status(502).json({ error: 'Could not send the OTP email. Please try again later.' });
            }
            return res.status(200).json({
                otpRequired: true,
                otpSessionId,
                email: maskEmail(otpEmail),
                expiresInSeconds: OTP_TTL_MS / 1000,
                resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
            });
        } else {
            const staff = await StaffModel.findByLoginId(identifier);
            const validStaff = staff
                && Number(staff.is_active) === 1
                && staff.password_hash
                && await bcrypt.compare(password, staff.password_hash);
            if (validStaff && staff.staff_category === 'bawarchee_staff') {
                // Bawarchee Staff open the web panel with the pages ticked for them.
                const bawarcheeRole = staff.bawarchee_role || null;
                const permissions = withRolePermissions(parseStoredPermissions(staff.permissions), bawarcheeRole);
                tokenPayload = {
                    id: staff.id,
                    staffId: staff.id,
                    loginId: staff.login_id,
                    role: 'bawarchee_staff',
                    bawarcheeRole,
                    permissions,
                    companyIds: [],
                };
                user = {
                    id: staff.id,
                    staffId: staff.id,
                    username: staff.name,
                    loginId: staff.login_id,
                    role: 'bawarchee_staff',
                    bawarcheeRole,
                    permissions,
                    companies: [],
                };
            } else if (validStaff) {
                const companyIds = String(staff.company_ids || '')
                    .split(',')
                    .map(Number)
                    .filter((id) => Number.isInteger(id) && id > 0);
                const companyNames = String(staff.company_names || '')
                    .split(',')
                    .map((name) => name.trim())
                    .filter(Boolean);
                tokenPayload = {
                    id: staff.id,
                    staffId: staff.id,
                    loginId: staff.login_id,
                    role: 'staff',
                    staffType: staff.staff_type,
                    companyIds,
                };
                user = {
                    id: staff.id,
                    staffId: staff.id,
                    username: staff.name,
                    loginId: staff.login_id,
                    role: 'staff',
                    staffType: staff.staff_type,
                    companies: companyIds.map((id, index) => ({
                        id,
                        name: companyNames[index] || `Company ${id}`,
                        type: staff.staff_type,
                    })),
                };
            } else if ((distributor = await findDistributorByLoginId(identifier))
                && distributor.password_hash
                && await bcrypt.compare(password, distributor.password_hash)) {
                // Distributor / CNF (DMS > Add Distributor): same sign-in page, then the
                // Distributor Portal (/distributor/). Its token only works on /api/distributor.
                if (!Number(distributor.is_active)) {
                    return res.status(403).json({ error: 'This account is inactive. Please contact the company.' });
                }
                tokenPayload = {
                    id: distributor.id,
                    distributorId: distributor.id,
                    loginId: distributor.login_id,
                    role: 'distributor',
                };
                user = {
                    id: distributor.id,
                    distributorId: distributor.id,
                    username: distributor.distributor_name,
                    loginId: distributor.login_id,
                    role: 'distributor',
                    permissions: [],
                };
            } else if ((salesPerson = await findSalesPersonByLoginId(identifier))
                && salesPerson.password_hash
                && await bcrypt.compare(password, salesPerson.password_hash)) {
                // Sales person (DMS > Sales Persons): the Sales Portal (/sales-portal/).
                if (!Number(salesPerson.is_active)) {
                    return res.status(403).json({ error: 'This account is inactive. Please contact the company.' });
                }
                tokenPayload = {
                    id: salesPerson.id,
                    salesPersonId: salesPerson.id,
                    loginId: salesPerson.login_id,
                    role: 'sales_person',
                };
                user = { ...tokenPayload, username: salesPerson.name, permissions: [] };
            } else {
                const deliveryUser = await DeliveryBoyModel.getByLogin(identifier, password);
                if (!deliveryUser) {
                    return res.status(401).json({ error: 'Invalid login ID/email or password' });
                }
                const permissions = PERMISSION_KEYS.filter((key) => Boolean(deliveryUser[`can_${key}`]));
                const role = deliveryUser.role === 'packaging_staff' ? 'packaging_staff' : 'delivery_boy';
                tokenPayload = {
                    id: deliveryUser.id,
                    deliveryBoyId: deliveryUser.id,
                    loginId: deliveryUser.delivery_login_id,
                    role,
                    permissions,
                    companyIds: String(deliveryUser.company_ids || deliveryUser.company_id || '')
                        .split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0),
                };
                user = {
                    id: deliveryUser.id,
                    deliveryBoyId: deliveryUser.id,
                    username: deliveryUser.name,
                    loginId: deliveryUser.delivery_login_id,
                    role,
                    permissions,
                    companies: String(deliveryUser.company_ids || deliveryUser.company_id || '')
                        .split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0)
                        .map((id) => ({ id })),
                };
            }
        }
        return sendLoginTokens(res, tokenPayload, user, rememberMe);
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const verifyLoginOtp = async (req, res) => {
    try {
        const { otpSessionId, otp } = req.body;
        if (!otpSessionId || !otp) {
            return res.status(400).json({ error: 'OTP is required.' });
        }

        const result = await verifyAdminOtp(otpSessionId, otp);
        if (!result.ok) {
            return res.status(401).json({ error: result.error });
        }

        const admin = await UserModel.findById(result.adminId);
        if (!admin) {
            return res.status(401).json({ error: 'Admin account not found. Please sign in again.' });
        }

        const { tokenPayload, user } = adminSession(admin);
        return sendLoginTokens(res, tokenPayload, user, result.rememberMe);
    } catch (error) {
        console.error('OTP verification error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const resendLoginOtp = async (req, res) => {
    try {
        const { otpSessionId } = req.body;
        if (!otpSessionId) {
            return res.status(400).json({ error: 'OTP session is required.' });
        }

        const result = await resendAdminOtp(otpSessionId);
        if (!result.ok) {
            return res.status(result.status).json({ error: result.error });
        }
        return res.json({
            message: 'A new OTP has been sent.',
            email: maskEmail(result.email),
            expiresInSeconds: OTP_TTL_MS / 1000,
            resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
        });
    } catch (error) {
        console.error('Failed to resend admin login OTP:', error);
        return res.status(502).json({ error: 'Could not send the OTP email. Please try again later.' });
    }
};

export const refreshToken = async (req, res) => {
    try {
        const { refreshToken: providedRefreshToken } = req.body;

        if (!providedRefreshToken) {
            return res.status(400).json({ error: 'Refresh token is required' });
        }

        const decoded = jwt.verify(providedRefreshToken, JWT_REFRESH_SECRET);

        let tv;
        if (decoded.role === 'admin') {
            const currentVersion = await UserModel.getTokenVersion(decoded.id);
            if (currentVersion === null || Number(decoded.tv ?? 0) !== currentVersion) {
                return res.status(401).json({ error: 'Session has been logged out. Please sign in again.' });
            }
            tv = currentVersion;
        }

        // Packaging Staff / Delivery Boy: pick up permission changes made since login.
        let { permissions, companyIds } = decoded;
        if (['packaging_staff', 'delivery_boy'].includes(decoded.role) && decoded.deliveryBoyId) {
            const current = await DeliveryBoyModel.getCurrentPermissions(decoded.deliveryBoyId);
            if (!current?.isActive) {
                return res.status(401).json({ error: 'This account is inactive. Please contact the admin.' });
            }
            permissions = current.permissions;
            companyIds = current.companyIds;
        }
        if (decoded.role === 'distributor') {
            const [rows] = await db.execute('SELECT is_active FROM distributors WHERE id = ?', [decoded.distributorId || 0]);
            if (!rows.length || !Number(rows[0].is_active)) {
                return res.status(401).json({ error: 'This account is inactive. Please contact the company.' });
            }
        }
        if (decoded.role === 'sales_person') {
            const [rows] = await db.execute('SELECT is_active FROM sales_persons WHERE id = ?', [decoded.salesPersonId || 0]);
            if (!rows.length || !Number(rows[0].is_active)) {
                return res.status(401).json({ error: 'This account is inactive. Please contact the company.' });
            }
        }
        let { bawarcheeRole } = decoded;
        if (decoded.role === 'bawarchee_staff' && decoded.staffId) {
            const current = await StaffModel.getCurrentWebAccess(decoded.staffId);
            if (!current?.isActive) {
                return res.status(401).json({ error: 'This account is inactive. Please contact the admin.' });
            }
            permissions = current.permissions;
            bawarcheeRole = current.bawarcheeRole;
        }

        const token = jwt.sign(
            {
                id: decoded.id,
                email: decoded.email,
                role: decoded.role,
                staffId: decoded.staffId,
                loginId: decoded.loginId,
                staffType: decoded.staffType,
                companyIds,
                deliveryBoyId: decoded.deliveryBoyId,
                distributorId: decoded.distributorId,
                salesPersonId: decoded.salesPersonId,
                bawarcheeRole,
                permissions,
                tv,
            },
            JWT_SECRET,
            { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
        );

        res.status(200).json({
            message: 'Token refreshed successfully',
            token,
            expiresIn: ACCESS_TOKEN_EXPIRES_IN,
            // Distributors and sales persons: a new 1-day refresh token each time (sliding session).
            ...(isPortalRole(decoded.role)
                ? {
                    refreshToken: jwt.sign(
                        { id: decoded.id, distributorId: decoded.distributorId, salesPersonId: decoded.salesPersonId, loginId: decoded.loginId, role: decoded.role },
                        JWT_REFRESH_SECRET,
                        { expiresIn: DISTRIBUTOR_REFRESH_TOKEN_EXPIRES_IN }
                    ),
                    refreshExpiresIn: DISTRIBUTOR_REFRESH_TOKEN_EXPIRES_IN,
                }
                : {}),
            user: {
                id: decoded.id,
                email: decoded.email,
                role: decoded.role,
                staffId: decoded.staffId,
                loginId: decoded.loginId,
                staffType: decoded.staffType,
                companyIds,
                deliveryBoyId: decoded.deliveryBoyId,
                distributorId: decoded.distributorId,
                salesPersonId: decoded.salesPersonId,
                bawarcheeRole,
                permissions: permissions || [],
            }
        });
    } catch (error) {
        return res.status(401).json({ error: 'Invalid or expired refresh token.' });
    }
};

export const updateAdminCredentials = async (req, res) => {
    try {
        const adminId = Number(req.user?.id);
        const loginId = String(req.body.loginId || '').trim().toLowerCase();
        const currentPassword = String(req.body.currentPassword || '');
        const newPassword = String(req.body.newPassword || '');

        if (!Number.isInteger(adminId) || adminId <= 0) {
            return res.status(401).json({ error: 'Invalid admin session.' });
        }
        if (!/^\S+@\S+\.\S+$/.test(loginId)) {
            return res.status(400).json({ error: 'Enter a valid email address for the Login ID.' });
        }
        if (newPassword.length < 8) {
            return res.status(400).json({ error: 'New password must be at least 8 characters.' });
        }

        const admin = await UserModel.findById(adminId);
        if (!admin || !await bcrypt.compare(currentPassword, admin.password)) {
            return res.status(400).json({ error: 'Current password is incorrect.' });
        }

        const existingAdmin = await UserModel.findByEmail(loginId);
        if (existingAdmin && Number(existingAdmin.id) !== adminId) {
            return res.status(409).json({ error: 'That Login ID is already in use.' });
        }

        await UserModel.updateCredentials(adminId, loginId, await bcrypt.hash(newPassword, 10));
        return res.json({ message: 'Admin Login ID and password updated successfully.' });
    } catch (error) {
        console.error('Error updating admin credentials:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const logoutAllDevices = async (req, res) => {
    try {
        const adminId = Number(req.user?.id);
        if (!Number.isInteger(adminId) || adminId <= 0) {
            return res.status(401).json({ error: 'Invalid admin session.' });
        }

        await UserModel.incrementTokenVersion(adminId);
        return res.json({ message: 'Logged out from all devices.' });
    } catch (error) {
        console.error('Error logging out admin from all devices:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const register = async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({ error: 'Username, email, and password are required' });
        }

        // Check if admin already exists
        const existingAdmin = await UserModel.findByEmail(email);
        if (existingAdmin) {
            return res.status(409).json({ error: 'An admin with this email already exists' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const insertId = await UserModel.createAdmin(username, email, hashedPassword);

        res.status(201).json({
            message: 'Registration successful',
            user: { id: insertId, username, email }
        });
    } catch (error) {
        console.error('Registration error:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'Email or username already exists' });
        }
        res.status(500).json({ error: 'Internal server error' });
    }
};

export const verifyTokenCtrl = (req, res) => {
    res.status(200).json({ valid: true, user: req.user });
};
