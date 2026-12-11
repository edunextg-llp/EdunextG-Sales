// App > Packaging: the same work as the web Delivery Manager > Packaging page, for delivery-app
// logins (BFPDB...) that have the "packaging" permission. The data and the save rules are the
// web page's own (StaffModel.getAllSalesByDate scope 'packaging' and updatePackagingStatus).
import db from '../config/db.js';
import DeliveryBoyModel from '../models/deliveryBoyModel.js';
import StaffModel from '../models/staffModel.js';
import { updatePackagingStatus } from './staffController.js';

const PACKAGING_STATUSES = ['not_packing', 'packing', 'packing_done'];

/** Lets the request through only for an active login with the Packaging permission. */
export async function requireMobilePackaging(req, res, next) {
    try {
        const current = await DeliveryBoyModel.getCurrentPermissions(req.deliveryBoyId);
        if (!current?.isActive) {
            return res.status(401).json({ error: 'This account is inactive. Please contact the admin.' });
        }
        if (!(current.permissions || []).includes('packaging')) {
            return res.status(403).json({ error: 'You do not have Packaging access.' });
        }
        // The shared save code records who made the change from req.user.
        req.user = {
            id: req.deliveryBoyId,
            deliveryBoyId: req.deliveryBoyId,
            loginId: req.deliveryLoginId,
            role: 'delivery_boy',
            permissions: current.permissions,
            companyIds: current.companyIds || [],
        };
        return next();
    } catch (error) {
        console.error('Mobile packaging permission check failed:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}

/** Bills still waiting to be packed (Not Packing / Packing In Progress). */
export const getMobilePackagingSales = async (req, res) => {
    try {
        const sales = await StaffModel.getAllSalesByDate(null, '', 'packaging');
        res.status(200).json(sales.filter((row) => ['not_packing', 'packing'].includes(row.packaging_status || 'not_packing')));
    } catch (error) {
        console.error('Error fetching mobile packaging sales:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/** Active packaging staff, for "Packed by". */
export const getMobilePackers = async (req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT id, name FROM delivery_boys
             WHERE role = 'packaging_staff' AND is_active = 1
             ORDER BY name`
        );
        res.status(200).json(rows);
    } catch (error) {
        console.error('Error fetching packers:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

/** Save one bill's Packing item / Boxes / Packets / Status (same rules as the web page). */
export const updateMobilePackaging = async (req, res) => {
    if (!PACKAGING_STATUSES.includes(req.body?.packagingStatus)) {
        return res.status(400).json({ error: 'Status must be Not Packing, Packing In Progress or Packing Done.' });
    }
    // Only the packaging fields may be sent from the app.
    const allowed = ['packagingStatus', 'statusDate', 'expectedStatus', 'packedItemCount', 'boxCount', 'packetCount', 'packedById'];
    req.body = Object.fromEntries(allowed
        .filter((key) => req.body[key] !== undefined)
        .map((key) => [key, req.body[key]]));
    return updatePackagingStatus(req, res);
};
