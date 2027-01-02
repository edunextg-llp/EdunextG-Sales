import express from 'express';
import * as sales from '../controllers/salesPortalController.js';
import * as portal from '../controllers/distributorPortalController.js';
import * as orders from '../controllers/distributorOrderController.js';

// Sales Portal API (/api/sales-portal). Every route needs a main-site token of an active sales
// person (role 'sales_person'); /d/:distributorId/... also needs that distributor to be assigned.
const router = express.Router();
// Bawarchee app sign-in. Before requireSalesPerson: no token yet.
router.post('/mobile/login', sales.mobileLogin);
router.use(sales.requireSalesPerson);
router.get('/me', sales.me);
router.put('/password', sales.changePassword);
router.get('/orders', orders.salesPersonOrders);

const d = express.Router({ mergeParams: true });
router.use('/d/:distributorId', sales.requireAssignedDistributor, d);
d.get('/me', portal.me);
// Main (company) stock with prices and offers, and orders from it.
d.get('/order-items', orders.portalOrderItems);
d.get('/orders', orders.portalListOrders);
d.post('/orders', orders.portalCreateOrder);
d.post('/orders/:id/cancel', orders.portalCancelOrder);
d.get('/stock', portal.stock);
d.get('/ledger', portal.ledger);
d.get('/outlets', portal.listOutlets);
d.get('/outlet-sale-items', sales.outletSaleItems);
d.get('/outlet-sales', sales.listOutletSales);
d.post('/outlet-sales', sales.createOutletSale);
d.post('/outlet-sales/:id/cancel', sales.cancelOutletSale);

export default router;
