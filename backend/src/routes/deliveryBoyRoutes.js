import { requireCreditPhoto } from '../middlewares/requireCreditPhoto.js';
import { authorizeCreditPhoto, receiveBillPhotos, receiveCreditPhoto, saveCreditPhoto, getCreditPhoto } from '../controllers/creditPhotoController.js';
import express from 'express';
const router = express.Router();
import * as deliveryBoyController from '../controllers/deliveryBoyController.js';
import * as documentAssignments from '../controllers/documentAssignmentController.js';
import * as materialReports from '../controllers/materialReportController.js';
import * as mobilePackaging from '../controllers/mobilePackagingController.js';
import { collectSplitForDeliveryBoy, editSplitForDeliveryBoy } from '../controllers/staffDeliveryController.js';
import { myPhysicalStockRouter } from './myPhysicalStockRoutes.js';
import jwt from 'jsonwebtoken';
import { requireAnyPermission, requireRole, verifyTokenMiddleware } from '../middlewares/authMiddleware.js';

function verifyDeliveryBoyToken(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
        return res.status(403).json({ error: 'Access denied. No delivery token provided.' });
    }

    try {
        const decoded = jwt.verify(
            token,
            process.env.DELIVERY_JWT_SECRET || process.env.JWT_SECRET || 'delivery-secret'
        );
        if (decoded.role !== 'delivery_boy' || !decoded.deliveryBoyId) {
            return res.status(401).json({ error: 'Invalid delivery token.' });
        }
        req.deliveryBoyId = decoded.deliveryBoyId;
        req.deliveryLoginId = decoded.deliveryLoginId;
        next();
    } catch (error) {
        return res.status(401).json({ error: 'Invalid or expired delivery token.' });
    }
}

router.post('/mobile/login', deliveryBoyController.mobileLogin);

// Web (dashboard) login for delivery / packaging accounts: same data as the mobile
// endpoints, but authenticated with the normal web token.
function useWebDeliveryBoy(req, res, next) {
    if (!req.user?.deliveryBoyId) return res.status(403).json({ error: 'Only delivery accounts can view assigned documents.' });
    req.deliveryBoyId = req.user.deliveryBoyId;
    next();
}
router.get('/web/document-assignments', verifyTokenMiddleware, requireRole('delivery_boy', 'packaging_staff'), useWebDeliveryBoy, documentAssignments.listDeliveryMine);
router.put('/web/document-assignments/:id', verifyTokenMiddleware, requireRole('delivery_boy', 'packaging_staff'), useWebDeliveryBoy, documentAssignments.updateDeliveryMine);
router.get('/mobile/document-assignments/:id/link', verifyDeliveryBoyToken, documentAssignments.fileLinks('delivery_boy'));
router.get('/mobile/profile', verifyDeliveryBoyToken, deliveryBoyController.getMobileProfile);
// App > Packaging (logins with the Packaging permission): same data and rules as the web page.
router.get('/mobile/packaging/sales', verifyDeliveryBoyToken, mobilePackaging.requireMobilePackaging, mobilePackaging.getMobilePackagingSales);
router.get('/mobile/packaging/packers', verifyDeliveryBoyToken, mobilePackaging.requireMobilePackaging, mobilePackaging.getMobilePackers);
router.put('/mobile/packaging/sales/:saleId', verifyDeliveryBoyToken, mobilePackaging.requireMobilePackaging, mobilePackaging.updateMobilePackaging);
// Physical stock counts assigned to this delivery / packaging login (DMS > Assign), in the app.
// req.user like a web delivery login, so the assignment checks find their own assignments.
const asDeliveryUser = (req, res, next) => {
    req.user = { id: req.deliveryBoyId, deliveryBoyId: req.deliveryBoyId, role: 'delivery_boy' };
    next();
};
router.use('/mobile/physical-stock', myPhysicalStockRouter(verifyDeliveryBoyToken, asDeliveryUser));
router.get('/mobile/document-assignments', verifyDeliveryBoyToken, documentAssignments.listDeliveryMine);
router.put('/mobile/document-assignments/:id', verifyDeliveryBoyToken, documentAssignments.updateDeliveryMine);
router.get('/mobile/items', verifyDeliveryBoyToken, deliveryBoyController.getMobileAssignedItems);
router.get('/mobile/route/locations', verifyDeliveryBoyToken, deliveryBoyController.getMobileRouteLocations);
router.put('/mobile/items/:saleId/status', verifyDeliveryBoyToken, deliveryBoyController.updateMobileAssignedItemStatus);
router.put('/mobile/items/:saleId/location', verifyDeliveryBoyToken, deliveryBoyController.updateMobileAssignedItemLocation);
router.get('/mobile/transfer-targets', verifyDeliveryBoyToken, deliveryBoyController.getMobileTransferTargets);
router.post('/mobile/items/:saleId/transfer', verifyDeliveryBoyToken, deliveryBoyController.transferMobileAssignedItem);
// Or to the order's own marketing staff (their Deliveries screen).
router.post('/mobile/items/:saleId/assign-staff', verifyDeliveryBoyToken, deliveryBoyController.assignMobileItemToMarketingStaff);
router.put('/mobile/items/:saleId/contact', verifyDeliveryBoyToken, deliveryBoyController.updateMobileAssignedItemContact);
router.get('/mobile/collections', verifyDeliveryBoyToken, deliveryBoyController.getMobileCollections);
router.get('/mobile/credit-dues', verifyDeliveryBoyToken, deliveryBoyController.getMobileCreditDues);
router.post('/mobile/credit-dues/:saleId/payments', verifyDeliveryBoyToken, requireCreditPhoto, deliveryBoyController.collectMobileCreditDue);
router.post('/mobile/credit-dues/:saleId/split-payments', verifyDeliveryBoyToken, collectSplitForDeliveryBoy);
router.put('/mobile/credit-dues/:saleId/split-payments', verifyDeliveryBoyToken, editSplitForDeliveryBoy);
router.get('/mobile/pending-collections', verifyDeliveryBoyToken, deliveryBoyController.getMobilePendingCollections);
router.put('/mobile/pending-collections/:collectionId', verifyDeliveryBoyToken, requireCreditPhoto, deliveryBoyController.editMobilePendingCollection);
router.post('/mobile/pending-collections/:collectionId/final-submit', verifyDeliveryBoyToken, deliveryBoyController.finalSubmitMobilePendingCollection);
router.put('/mobile/items/:saleId/collection', verifyDeliveryBoyToken, requireCreditPhoto, deliveryBoyController.updateMobileCollection);
// Extra / less material found after delivery.
router.get('/mobile/stars', verifyDeliveryBoyToken, materialReports.getMobileStars);
router.get('/mobile/items/:saleId/material-reports', verifyDeliveryBoyToken, materialReports.getMobileSaleReports);
router.post('/mobile/items/:saleId/material-reports/extra', verifyDeliveryBoyToken, receiveBillPhotos, materialReports.submitMobileExtra);
router.post('/mobile/items/:saleId/material-reports/less', verifyDeliveryBoyToken, receiveBillPhotos, materialReports.submitMobileLess);
router.get('/permissions', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.getPermissionUsers);
router.put('/:id/permissions', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.updatePermissionUser);
router.post('/', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.createDeliveryBoy);
router.get('/companies', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.getStaffAssignedCompanies);
router.get('/collections', verifyTokenMiddleware, requireAnyPermission('db_collection'), deliveryBoyController.getDeliveryBoyCollections);
router.put('/collections/:collectionId/settle', verifyTokenMiddleware, requireAnyPermission('db_collection'), deliveryBoyController.settleDeliveryBoyCollection);
router.get('/', verifyTokenMiddleware, requireAnyPermission('out_bill', 'packaging', 'delivery', 'delivered', 'delivery_report'), deliveryBoyController.getDeliveryBoys);
router.post('/:id/credentials', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.generateDeliveryBoyCredentials);
router.put('/:id/credentials', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.updateDeliveryBoyCredentials);
router.put('/:id/toggle-active', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.toggleDeliveryBoyActive);
router.put('/:id', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.updateDeliveryBoy);
router.delete('/:id', verifyTokenMiddleware, requireRole('admin'), deliveryBoyController.deleteDeliveryBoy);

router.get('/mobile/credit-dues/:saleId/credit-photo', verifyDeliveryBoyToken, authorizeCreditPhoto, getCreditPhoto);
router.post('/mobile/credit-dues/:saleId/credit-photo', verifyDeliveryBoyToken, authorizeCreditPhoto, receiveCreditPhoto, saveCreditPhoto);

export default router;
