import jwt from 'jsonwebtoken';
import UserModel from '../models/userModel.js';
import DeliveryBoyModel from '../models/deliveryBoyModel.js';
import StaffModel from '../models/staffModel.js';

const JWT_SECRET = process.env.JWT_SECRET;

export const verifyTokenMiddleware = async (req, res, next) => {
    const token = req.headers['authorization'];

    if (!token) {
        return res.status(403).json({ error: 'Access denied. No token provided.' });
    }

    let decoded;
    try {
        decoded = jwt.verify(token.split(' ')[1], JWT_SECRET);
    } catch (error) {
        return res.status(401).json({ error: 'Invalid or expired token.' });
    }

    // Distributor logins (made on DMS > Add Distributor) may only use the Distributor Portal
    // API (/api/distributor, checked by distributorPortalController.requireDistributor), never
    // the main site's APIs.
    if (decoded.role === 'distributor') {
        return res.status(403).json({ error: 'Distributor accounts can only use the Distributor Portal.' });
    }

    // Same for sales persons (DMS > Sales Persons): only the Sales Portal API (/api/sales-portal).
    if (decoded.role === 'sales_person') {
        return res.status(403).json({ error: 'Sales person accounts can only use the Sales Portal.' });
    }

    // Admin tokens carry a session version (tv). If the admin used
    // "Logout from all devices", the stored version has moved on and
    // every older token is rejected.
    if (decoded.role === 'admin') {
        try {
            const currentVersion = await UserModel.getTokenVersion(decoded.id);
            if (currentVersion === null || Number(decoded.tv ?? 0) !== currentVersion) {
                return res.status(401).json({ error: 'Session has been logged out. Please sign in again.' });
            }
        } catch (error) {
            console.error('Admin session check failed:', error);
            return res.status(500).json({ error: 'Internal server error' });
        }
    }

    // Packaging Staff / Delivery Boy permissions are read fresh on every request,
    // so granting or removing a permission works without logging in again.
    if (['packaging_staff', 'delivery_boy'].includes(decoded.role) && decoded.deliveryBoyId) {
        try {
            const current = await DeliveryBoyModel.getCurrentPermissions(decoded.deliveryBoyId);
            if (!current?.isActive) {
                return res.status(401).json({ error: 'This account is inactive. Please contact the admin.' });
            }
            decoded.permissions = current.permissions;
            decoded.companyIds = current.companyIds;
            decoded.overdueRange = current.overdueRange;
            decoded.overdueApproverRule = current.approverRule;
            decoded.overdueApprovesTiers = current.approvesTiers || [];
        } catch (error) {
            console.error('Permission check failed:', error);
            return res.status(500).json({ error: 'Internal server error' });
        }
    }

    // Bawarchee Staff (staff table) web logins: same fresh permission read.
    if (decoded.role === 'bawarchee_staff' && decoded.staffId) {
        try {
            const current = await StaffModel.getCurrentWebAccess(decoded.staffId);
            if (!current?.isActive) {
                return res.status(401).json({ error: 'This account is inactive. Please contact the admin.' });
            }
            decoded.permissions = current.permissions;
            decoded.bawarcheeRole = current.bawarcheeRole;
        } catch (error) {
            console.error('Permission check failed:', error);
            return res.status(500).json({ error: 'Internal server error' });
        }
    }

    req.user = decoded;
    return next();
};

export const requireRole = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
};

export const requirePermission = (permission) => (req, res, next) => {
    if (req.user?.role === 'admin' || req.user?.permissions?.includes(permission)) {
        return next();
    }
    return res.status(403).json({ error: 'You do not have permission to perform this action.' });
};

export const requireAnyPermission = (...requiredPermissions) => (req, res, next) => {
    if (
        req.user?.role === 'admin'
        || requiredPermissions.some((permission) => req.user?.permissions?.includes(permission))
    ) {
        return next();
    }
    return res.status(403).json({ error: 'You do not have permission to perform this action.' });
};

export const enforceStaffApiScope = (req, res, next) => {
    if (req.user?.role !== 'staff') return next();

    const path = req.path;
    const method = req.method.toUpperCase();
    const ownStaffPath = path.match(/^\/(\d+)(?:\/(locations|outlets-by-day|all-counters|counters|outlets-upload))?$/);
    const isOwnStaffPath = ownStaffPath && Number(ownStaffPath[1]) === Number(req.user.staffId);
    const ownOperation = ownStaffPath?.[2] || 'details';
    const allowed =
        path.startsWith('/purchase-requisitions')
        // 14+ day overdue requests: the controller limits these to this staff member's own.
        || (method === 'GET' && path === '/overdue-requests/my')
        || (method === 'PUT' && /^\/overdue-requests\/\d+\/respond$/.test(path))
        || (method === 'GET' && path === '/current-stock')
        || (method === 'GET' && path === '/outlets-template')
        // Invoice Lookup: the controller limits results to the staff member's own sales.
        || (method === 'GET' && ['/sales/lookup', '/sales/lookup/outlets', '/sales/lookup/outlet-invoices'].includes(path))
        || (isOwnStaffPath && method === 'GET' && ['details', 'locations', 'outlets-by-day', 'all-counters'].includes(ownOperation))
        || (isOwnStaffPath && method === 'PUT' && ownOperation === 'locations')
        || (isOwnStaffPath && method === 'POST' && ['counters', 'outlets-upload'].includes(ownOperation))
        || (/^\/counter\/\d+$/.test(path) && ['PUT', 'DELETE'].includes(method));

    if (!allowed) {
        return res.status(403).json({ error: 'You can manage locations and outlets only for your own employee account.' });
    }
    return next();
};

export const enforceManagedUserApiScope = (req, res, next) => {
    if (!['packaging_staff', 'delivery_boy', 'bawarchee_staff'].includes(req.user?.role)) return next();

    const permissions = new Set(Array.isArray(req.user.permissions) ? req.user.permissions : []);
    const path = req.path;
    const method = req.method.toUpperCase();
    const hasDms = permissions.has('dms');
    // DMS pages need the DMS menu plus that page's own permission.
    const dms = (...keys) => hasDms && keys.some((key) => permissions.has(key));
    const isGet = method === 'GET';

    let allowed = false;
    if (['/document-assignments/upload-signature', '/document-assignments/read-invoice', '/document-assignments/invoice-upload'].includes(path)) {
        // Add Sales and Upload Invoice users use these endpoints to upload a PDF and
        // queue the automatic Add Sales entry. They do not need Dashboard permission.
        allowed = method === 'POST' && (
            permissions.has('dashboard')
            || permissions.has('add_sales')
            || permissions.has('upload_invoice')
        );
    } else if (/^\/document-assignments(?:\/\d+\/link)?$/.test(path) || path === '/document-assignment-delivery-boys') {
        allowed = (method === 'GET' || method === 'POST') && permissions.has('dashboard');
    } else if (/^\/areas\/(?:staff|company)\/\d+$/.test(path)) {
        // Dashboard users need the Assign dialog's queues, assignee options and area lists.
        allowed = isGet && permissions.has('dashboard');
    } else if (path === '/reports/out-bills') {
        allowed = isGet && permissions.has('dashboard');
    } else if (path === '/reports' || path === '/reports/payments' || path === '/reports/payments/export' || path === '/purchase-reports' || path === '/' || path === '/search') {
        allowed = (method === 'GET' && (
            permissions.has('dashboard')
            || permissions.has('create_staff')
            || permissions.has('add_outlet')
            || permissions.has('location_assignments')
            || permissions.has('add_sales')
            || permissions.has('update_payment')
            || permissions.has('packaging')
            || permissions.has('delivery')
            || permissions.has('delivered')
            || permissions.has('out_bill')
            || permissions.has('delivery_report')
            || dms('item_list', 'expiry_list', 'damage_list')
        )) || (path === '/' && method === 'POST' && permissions.has('create_staff'));
    } else if (path === '/companies') {
        // Company dropdowns appear on the Dashboard and Bank Deposit screens too.
        allowed = method === 'GET' && (
            hasDms
            || permissions.has('dashboard')
            || permissions.has('add_sales')
            || permissions.has('upload_invoice')
            || permissions.has('bank_deposit')
            || permissions.has('update_payment')
            || permissions.has('create_staff')
            || permissions.has('location_assignments')
            // Company type filter on the Packaging / Delivery pages.
            || permissions.has('packaging')
            || permissions.has('delivery')
            || permissions.has('delivered')
            || permissions.has('delivery_report')
        );
    } else if (path.startsWith('/dms-stock')) {
        allowed = dms('item_list')
            || (isGet && dms('purchase_history', 'current_stock', 'expiry_items', 'expiry_list', 'damage_list'));
    } else if (path.startsWith('/expiry-list')) {
        allowed = dms('expiry_list');
    } else if (path.startsWith('/damage-list')) {
        allowed = dms('damage_list');
    } else if (path === '/free-goods/active') {
        // Add Sales adds the free lines of running free goods schemes.
        allowed = isGet && (permissions.has('add_sales') || hasDms);
    } else if (path.startsWith('/physical-stock')) {
        allowed = dms('physical_stock');
    } else if (path === '/current-stock') {
        // Add Sales needs live stock to check invoice and requisition quantities.
        allowed = isGet && (dms('current_stock') || permissions.has('add_sales'));
    } else if (path === '/purchases' || path.startsWith('/purchases/')) {
        allowed = dms('purchase');
    } else if (path.startsWith('/seller-ledger')) {
        allowed = dms('seller_ledger');
    } else if (path === '/dms-sales/item-ranking' || path === '/dms-sales/item-stock-insights') {
        allowed = isGet && dms('create_sales');
    } else if (path === '/dms-sales/drafts' || /^\/dms-sales\/drafts\/\d+$/.test(path)) {
        allowed = dms('create_sales');
    } else if (path === '/distributors' || /^\/distributors\/\d+(?:\/(?:credentials|reset-password|active))?$/.test(path)) {
        // Distributor list is also used by Create Sales; managing distributor records and
        // credentials requires the dedicated Add Distributor permission.
        if (path === '/distributors' && isGet) {
            allowed = dms('add_distributor', 'create_sales');
        } else {
            allowed = dms('add_distributor');
        }
    } else if (path.startsWith('/purchase-sellers')) {
        allowed = dms('add_seller')
            || (isGet && dms('add_item', 'item_list', 'purchase_history', 'expiry_list', 'damage_list', 'purchase'));
    } else if (path.startsWith('/seller-items')) {
        allowed = hasDms && (
            permissions.has('add_item')
            || (method === 'GET' && permissions.has('item_list'))
        );
    } else if (path === '/cheque-settlements' || path.startsWith('/cheque-settlements/')) {
        // Update Payment users may delete a cheque they entered by mistake (checked on the route).
        allowed = permissions.has('db_collection') || (method === 'DELETE' && permissions.has('update_payment'));
    } else if (path === '/bank-deposits' || path.startsWith('/bank-deposits/')) {
        allowed = permissions.has('bank_deposit');
    } else if (path.startsWith('/credits/')) {
        allowed = permissions.has('credits') || permissions.has('out_bill');
    } else if (path.startsWith('/cancellation-requests')) {
        allowed = permissions.has('update_payment');
    } else if (path === '/upload-document') {
        allowed = permissions.has('create_staff') || permissions.has('update_payment');
    } else if (/^\/\d+\/counters$/.test(path) || /^\/counter\/\d+$/.test(path)) {
        allowed = permissions.has('add_outlet');
    } else if (path === '/outlets-export' || path === '/outlets-template' || /^\/\d+\/outlets-upload$/.test(path)) {
        allowed = permissions.has('add_outlet');
    } else if (/^\/\d+\/(locations|outlets-by-date|all-counters|outlets-by-day|next-bill-number)$/.test(path)) {
        allowed = permissions.has('add_outlet') || permissions.has('add_sales') || permissions.has('location_assignments')
            || dms('item_list', 'expiry_list', 'damage_list');
    } else if (/^\/\d+$/.test(path)) {
        allowed = (method === 'GET' && (permissions.has('create_staff') || permissions.has('location_assignments')))
            || (method === 'PUT' && permissions.has('create_staff'));
    } else if (/^\/\d+\/(toggle-active|generate-credentials)$/.test(path)) {
        allowed = permissions.has('create_staff');
    } else if (/^\/\d+\/sales(?:\/cancel-overdue)?$/.test(path)) {
        allowed = permissions.has('add_sales');
    } else if (path === '/overdue-requests') {
        // Add Sales users can raise a request and check its status; approvers can list what they review.
        allowed = (['GET', 'POST'].includes(method) && permissions.has('add_sales'))
            || (method === 'GET' && permissions.has('overdue_approval'));
    } else if (path === '/overdue-requests/send-to-staff' || path === '/overdue-requests/send-to-admin') {
        allowed = method === 'POST' && permissions.has('add_sales');
    } else if (/^\/overdue-requests\/\d+\/(review|create-sales)$/.test(path)) {
        // The controller checks the approver matches this request's overdue amount.
        allowed = permissions.has('overdue_approval');
    } else if (path === '/other-day-requests') {
        // Add Sales users can ask to bill another day's bit and check status; approvers
        // (other_day_approval) can list every request.
        allowed = (['GET', 'POST'].includes(method) && permissions.has('add_sales'))
            || (method === 'GET' && permissions.has('other_day_approval'));
    } else if (/^\/other-day-requests\/\d+\/review$/.test(path)) {
        allowed = method === 'PUT' && permissions.has('other_day_approval');
    } else if (['/sales/lookup', '/sales/lookup/outlets', '/sales/lookup/outlet-invoices'].includes(path)) {
        allowed = method === 'GET' && permissions.has('invoice_lookup');
    } else if (path === '/sales/by-date' || /^\/\d+\/sales-by-date$/.test(path)) {
        allowed = permissions.has('add_sales') || permissions.has('update_payment')
            || permissions.has('packaging') || permissions.has('delivery') || permissions.has('delivered')
            || permissions.has('delivery_report');
    } else if (path === '/routes') {
        allowed = method === 'GET' && (permissions.has('delivery') || permissions.has('delivery_report'));
    } else if (path === '/sales/suspense') {
        allowed = method === 'POST' && (permissions.has('delivery') || permissions.has('delivery_report'));
    } else if (path === '/suspense-requests') {
        // Users who can ask for Suspense can see their own requests; only admin reviews.
        allowed = isGet && (permissions.has('delivery') || permissions.has('delivery_report'));
    } else if (path === '/sales/move-to-delivery') {
        allowed = method === 'POST' && permissions.has('update_payment');
    } else if (path === '/sales/cancelled') {
        allowed = method === 'GET' && permissions.has('delivered');
    } else if (/^\/sales\/\d+\/packaging$/.test(path)) {
        allowed = permissions.has('packaging') || permissions.has('delivery') || permissions.has('delivered')
            || permissions.has('delivery_report');
    } else if (/^\/sales\/\d+\/packaging-remarks$/.test(path)) {
        allowed = permissions.has('packaging') || permissions.has('delivery') || permissions.has('delivered');
    } else if (/^\/sales\/\d+\/status-history$/.test(path)) {
        allowed = method === 'GET' && (permissions.has('packaging') || permissions.has('delivery'));
    } else if (/^\/sales\/\d+\/payment$/.test(path) || /^\/sales\/\d+\/payments(?:\/\d+)?$/.test(path)) {
        allowed = permissions.has('update_payment');
    } else if (/^\/sales\/\d+\/credit-photo$/.test(path)) {
        allowed = permissions.has('update_payment') || permissions.has('out_bill');
    } else if (/^\/sales\/\d+\/cancel-log$/.test(path)) {
        allowed = permissions.has('update_payment');
    } else if (/^\/sales\/\d+\/cancellation-requests$/.test(path)) {
        // Product Cancellation is an extra permission under Update Payment.
        allowed = method === 'POST' && permissions.has('product_cancellation');
    } else if (/^\/sales\/\d+\/items$/.test(path)) {
        allowed = permissions.has('update_payment') || (isGet && permissions.has('delivery_report'));
    } else if (/^\/purchase-requisitions\/target-requests(?:\/\d+)?$/.test(path)) {
        // Below Target requests: approvers send them; Below Target approvers review them.
        allowed = permissions.has('requisition_approval') || permissions.has('requisition_target_approval');
    } else if (/^\/purchase-requisitions\/[^/]+\/status$/.test(path)) {
        // Approve / cancel button on Requisition Approvals.
        allowed = method === 'PUT' && permissions.has('requisition_approval');
    } else if (/^\/purchase-requisitions\/[^/]+$/.test(path)) {
        // GET by number: Add Sales and Sales & Purchase > Create Sales load a requisition's items into a bill.
        allowed = (method === 'GET' && (permissions.has('add_sales') || permissions.has('create_sales') || permissions.has('requisition_approval')))
            || (method === 'PUT' && permissions.has('requisition_approval'));
    } else if (path === '/purchase-requisitions') {
        // Below Target approvers read a day's requisitions from their approvals page.
        allowed = permissions.has('requisition_approval')
            || (isGet && permissions.has('requisition_target_approval'));
    } else if (/^\/sales\/\d+$/.test(path)) {
        allowed = permissions.has('add_sales');
    }

    if (!allowed) {
        return res.status(403).json({ error: 'You do not have permission to use this feature.' });
    }
    return next();
};
