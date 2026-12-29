import express from 'express';
import cors from 'cors';
import bodyParser from 'body-parser';
import staffRoutes from './routes/staffRoutes.js';
import deliveryBoyRoutes from './routes/deliveryBoyRoutes.js';
import myDocumentAssignmentRoutes from './routes/myDocumentAssignmentRoutes.js';
import myPhysicalStockRoutes from './routes/myPhysicalStockRoutes.js';
import staffMobileRoutes from './routes/staffMobileRoutes.js';
import chalanRoutes from './routes/chalanRoutes.js';
import authRoutes from './routes/authRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import materialReportRoutes from './routes/materialReportRoutes.js';
import distributorPortalRoutes from './routes/distributorPortalRoutes.js';
import salesPortalRoutes from './routes/salesPortalRoutes.js';
import maintenanceRoutes from './routes/maintenanceRoutes.js';
import { maintenanceGuard } from './services/maintenance.js';
import { auditStaffChanges } from './middlewares/auditMiddleware.js';
import { requestContextMiddleware } from './utils/requestContext.js';
import { gzipJson } from './middlewares/gzipJson.js';
import {
    enforceManagedUserApiScope,
    enforceStaffApiScope,
    requireAnyPermission,
    requireRole,
    verifyTokenMiddleware,
} from './middlewares/authMiddleware.js';

const app = express();

// Middleware
app.use(cors());
// Gzip JSON responses: the sales lists polled every 8s are ~9 MB uncompressed.
app.use(gzipJson);
app.use('/api/staff/dms-sales/drafts', bodyParser.json({ limit: '1mb' }));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
// After the body parsers (their stream callbacks would drop the context):
// lets the data layer record who made each change (invoice journey, cancellations).
app.use(requestContextMiddleware);

// Maintenance mode (Postman): always reachable. While status is 0 every other /api call gets 503.
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api', maintenanceGuard);

// Routes
app.use('/api/auth', authRoutes);

// Protected Routes
app.use(
    '/api/staff',
    verifyTokenMiddleware,
    auditStaffChanges,
    enforceStaffApiScope,
    enforceManagedUserApiScope,
    staffRoutes
);
app.use('/api/audit-logs', verifyTokenMiddleware, requireRole('admin'), auditRoutes);
app.use('/api/delivery-boy', deliveryBoyRoutes);
// Distributor Portal (../distributor): own login, own data only.
app.use('/api/distributor', distributorPortalRoutes);
// Sales Portal (../sales-portal): sales persons, only for the distributors assigned to them.
app.use('/api/sales-portal', salesPortalRoutes);
app.use('/api/material-reports', verifyTokenMiddleware, requireRole('admin', 'packaging_staff', 'delivery_boy', 'bawarchee_staff'), materialReportRoutes);
app.use('/api/my-document-assignments', myDocumentAssignmentRoutes);
app.use('/api/my-physical-stock', myPhysicalStockRoutes);
app.use('/api/staff-mobile', staffMobileRoutes);
app.use('/api/chalan', verifyTokenMiddleware, requireAnyPermission(
    'chalan_add_sales', 'chalan_packaging', 'chalan_delivery', 'chalan_delivered', 'chalan_return'
), chalanRoutes);

// Basic health check
app.get('/', (req, res) => {
    res.send('Outlet ERP Backend is running');
});

export default app;
