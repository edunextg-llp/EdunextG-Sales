import { requireCreditPhoto } from '../middlewares/requireCreditPhoto.js';
import { authorizeCreditPhoto, receiveWebCreditPhoto, saveCreditPhoto, getCreditPhoto } from '../controllers/creditPhotoController.js';
import express from 'express';
import multer from 'multer';
const router = express.Router();
import * as staffController from '../controllers/staffController.js';
import * as routeController from '../controllers/routeController.js';
import * as bitMailController from '../controllers/bitMailController.js';
import * as dmsStockController from '../controllers/dmsStockController.js';
import * as sellerLedgerController from '../controllers/sellerLedgerController.js';
import * as currentStockController from '../controllers/currentStockController.js';
import * as physicalStockController from '../controllers/physicalStockController.js';
import * as physicalStockAssignments from '../controllers/physicalStockAssignmentController.js';
import * as distributors from '../controllers/distributorController.js';
import * as freeGoods from '../controllers/freeGoodsController.js';
import * as dmsSales from '../controllers/dmsSalesController.js';
import * as invoiceReport from '../controllers/invoiceReportController.js';
import * as distributorOrders from '../controllers/distributorOrderController.js';
import * as purchaseRequisitionController from '../controllers/purchaseRequisitionController.js';
import * as overdueSaleRequestController from '../controllers/overdueSaleRequestController.js';
import * as suspenseRequestController from '../controllers/suspenseRequestController.js';
import * as otherDaySaleRequestController from '../controllers/otherDaySaleRequestController.js';
import * as pincodeController from '../controllers/pincodeController.js';
import * as documentAssignments from '../controllers/documentAssignmentController.js';
import * as takenBillRequests from '../controllers/takenBillRequestController.js';
import { getCompanyInsights } from '../controllers/companyInsightsController.js';
import * as chequeSettlements from '../controllers/chequeSettlementController.js';
import * as staffHandovers from '../controllers/staffHandoverController.js';
import * as salesPersons from '../controllers/salesPersonController.js';
import { requireAnyPermission, requirePermission, requireRole, verifyTokenMiddleware } from '../middlewares/authMiddleware.js';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
});

// Photos and documents (Aadhar, PCC, cancellation invoices): max 1 MB.
const documentUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 1024 * 1024, files: 1 },
}).single('file');
const assignmentDocumentUpload = multer({
    storage: multer.memoryStorage(),
    // Keep the file below the deployment's 20 MB Nginx request-body limit.
    limits: { fileSize: 19 * 1024 * 1024, files: 1 },
}).single('file');
const receiveDocument = (req, res, next) => documentUpload(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File must not be more than 1 MB.' });
    return res.status(400).json({ error: 'Unable to read the uploaded file.' });
});
const receiveAssignmentDocument = (req, res, next) => assignmentDocumentUpload(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File must not be more than 19 MB.' });
    return res.status(400).json({ error: 'Unable to read the uploaded document.' });
});

// Overdue credit sale requests (must stay above the '/:id' routes).
router.get('/overdue-requests', overdueSaleRequestController.listOverdueRequests);
router.post('/overdue-requests', overdueSaleRequestController.createOverdueRequest);
router.post('/overdue-requests/send-to-staff', overdueSaleRequestController.sendToMarketingStaff);
router.post('/overdue-requests/send-to-admin', overdueSaleRequestController.sendToAdmin);
router.get('/overdue-requests/my', overdueSaleRequestController.listMyOverdueRequests);
router.put('/overdue-requests/:id/respond', overdueSaleRequestController.respondToOverdueRequest);
// Admin, or the approver for this overdue amount (checked in the controller).
router.put('/overdue-requests/:id/review', overdueSaleRequestController.reviewOverdueRequest);
router.post('/overdue-requests/:id/create-sales', overdueSaleRequestController.createSalesForRequest);

// Suspense requests: raised from Move to Suspense, approved by admin.
router.get('/suspense-requests', suspenseRequestController.listSuspenseRequests);
router.put('/suspense-requests/:id/review', requireRole('admin'), suspenseRequestController.reviewSuspenseRequest);

// Other-day bit requests: billing an outlet outside today's bit needs admin approval.
router.get('/other-day-requests', otherDaySaleRequestController.listOtherDayRequests);
router.post('/other-day-requests', otherDaySaleRequestController.createOtherDayRequest);
// Admin, or anyone given Other Day Bit Approval (other_day_approval).
router.put('/other-day-requests/:id/review', requirePermission('other_day_approval'), otherDaySaleRequestController.reviewOtherDayRequest);

// Cancellation requests: raised from Update Payment, approved by admin (must stay above '/:id').
router.get('/cancellation-requests', requireRole('admin'), staffController.listCancellationRequests);
router.put('/cancellation-requests/:id/review', requireRole('admin'), staffController.reviewCancellationRequest);

// Backdated payment requests: non-admin backdated payments, applied when the admin approves (must stay above '/:id').
router.get('/backdated-payment-requests', requireRole('admin'), staffController.listBackdatedPaymentRequests);
router.put('/backdated-payment-requests/:id/review', requireRole('admin'), staffController.reviewBackdatedPaymentRequest);

router.post('/', staffController.createStaff);
router.post('/upload-document', receiveDocument, staffController.uploadStaffDocument);
router.get('/document-assignments', verifyTokenMiddleware, requireAnyPermission('dashboard'), documentAssignments.listAdmin);
router.get('/document-assignment-delivery-boys', verifyTokenMiddleware, requireAnyPermission('dashboard'), documentAssignments.listDeliveryBoyOptions);
router.post('/document-assignments/upload-signature', verifyTokenMiddleware, requireAnyPermission('dashboard', 'add_sales', 'upload_invoice'), documentAssignments.signAssignmentUpload);
router.post('/document-assignments/read-invoice', verifyTokenMiddleware, requireAnyPermission('add_sales', 'upload_invoice'), documentAssignments.readInvoiceForAssign);
router.post('/document-assignments/invoice-upload', verifyTokenMiddleware, requireAnyPermission('add_sales', 'upload_invoice'), receiveAssignmentDocument, documentAssignments.createInvoiceUpload);
router.post('/document-assignments', verifyTokenMiddleware, requireAnyPermission('dashboard'), receiveAssignmentDocument, documentAssignments.create);
router.get('/document-assignments/:id/link', verifyTokenMiddleware, requireAnyPermission('dashboard'), documentAssignments.fileLinks('admin'));
router.put('/document-assignments/:id/reopen', verifyTokenMiddleware, requireRole('admin'), documentAssignments.reopen);
// Report > Invoice Report: invoice numbers in the Assign PDFs vs Add Sales (created / delivered / cancelled / paid).
router.get('/invoice-report', verifyTokenMiddleware, requireAnyPermission('dashboard'), invoiceReport.getInvoiceReport);
router.post('/invoice-report/:id/reread', verifyTokenMiddleware, requireAnyPermission('dashboard'), invoiceReport.rereadAssignment);
router.get('/', staffController.getStaff);
router.get('/search', staffController.searchStaff);
router.get('/areas', verifyTokenMiddleware, requireRole('admin'), staffController.getAreaDirectory);
router.get('/areas/options', verifyTokenMiddleware, requireRole('admin', 'packaging_staff', 'delivery_boy', 'bawarchee_staff', 'staff'), staffController.getAreaOptions);
router.get('/areas/company/:companyId', verifyTokenMiddleware, requireRole('admin', 'packaging_staff', 'delivery_boy', 'bawarchee_staff', 'staff'), staffController.getCompanyAreaOptions);
router.get('/areas/staff/:staffId', verifyTokenMiddleware, requireAnyPermission('dashboard', 'add_sales', 'upload_invoice'), staffController.getStaffAreaOptions);
router.post('/areas', verifyTokenMiddleware, requireRole('admin'), staffController.createArea);
router.delete('/areas', verifyTokenMiddleware, requireRole('admin'), staffController.deleteArea);
router.put('/areas/holiday', verifyTokenMiddleware, requireRole('admin'), staffController.updateAreaHoliday);
router.get('/areas/export', verifyTokenMiddleware, requireRole('admin'), staffController.exportAreaDirectory);
router.get('/area-transfers/preview', verifyTokenMiddleware, requireRole('admin'), staffController.previewAreaTransfer);
router.post('/area-transfers', verifyTokenMiddleware, requireRole('admin'), staffController.transferArea);
router.get('/routes', verifyTokenMiddleware, requireRole('admin', 'packaging_staff', 'delivery_boy', 'bawarchee_staff'), routeController.getRoutes);
router.post('/routes', verifyTokenMiddleware, requireRole('admin'), routeController.createRoute);
router.put('/routes/:id', verifyTokenMiddleware, requireRole('admin'), routeController.updateRoute);
router.delete('/routes/:id', verifyTokenMiddleware, requireRole('admin'), routeController.deleteRoute);
router.get('/credits/pending', staffController.getPendingCredits);
router.post('/bit-mails/send-now', verifyTokenMiddleware, requireRole('admin'), bitMailController.sendBitMailsNow);
router.get('/bit-mails/log', verifyTokenMiddleware, requireRole('admin'), bitMailController.getBitMailLog);
router.get('/expiry-list', staffController.getExpiryList);
router.post('/expiry-list', staffController.createExpiryListItem);
router.put('/expiry-list/:id', staffController.updateExpiryListItem);
router.get('/damage-list', staffController.getDamageList);
router.post('/damage-list', staffController.createDamageListItem);
router.put('/damage-list/:id', staffController.updateDamageListItem);
router.post('/credits/take', staffController.recordTakenBills);
router.post('/credits/return', staffController.returnTakenBills);
router.get('/credits/taken', staffController.getTakenBillsReport);
router.get('/credits/requests', takenBillRequests.listPending);
router.put('/credits/requests/:id/review', takenBillRequests.review);
router.get('/credits/:paymentId/remarks', staffController.getCreditRemarks);
router.put('/credits/:paymentId/remarks', staffController.updateCreditRemarks);
// Cheque Settlement: whoever settles D.B. Collection clears or bounces the cheques.
router.get('/cheque-settlements', requirePermission('db_collection'), chequeSettlements.listCheques);
router.put('/cheque-settlements/:id/settle', requirePermission('db_collection'), chequeSettlements.settleCheque);
router.put('/cheque-settlements/:id/bounce', requirePermission('db_collection'), chequeSettlements.bounceCheque);
router.put('/cheque-settlements/payments/:paymentId/bounce', requirePermission('db_collection'), chequeSettlements.bounceCheque);
router.delete('/cheque-settlements/:id', requireAnyPermission('update_payment', 'db_collection'), chequeSettlements.deletePendingCheque);
router.get('/bank-deposits', staffController.getBankDeposits);
router.post('/bank-deposits', staffController.createBankDeposit);
router.get('/bank-deposits/stores', staffController.searchDeliveredStores);
router.get('/bank-deposits/pending-cheques', staffController.searchPendingCheques);
router.get('/bank-deposits/upi-invoices', staffController.searchUpiInvoices);
router.put('/bank-deposits/:depositId', staffController.updateBankDeposit);
router.delete('/bank-deposits/:depositId', staffController.deleteBankDeposit);
router.get('/purchase-sellers', staffController.searchPurchaseSellers);
router.get('/purchase-sellers/company/:companyId', staffController.getPurchaseSellersByCompany);
router.get('/purchase-sellers/pincode/:pin', pincodeController.lookupPincode);
router.get('/companies', staffController.getCompanies);
router.post('/companies', staffController.createCompany);
router.put('/companies/:id', staffController.updateCompany);
router.delete('/companies/:id', staffController.deleteCompany);
router.post('/purchase-sellers', staffController.savePurchaseSeller);
router.put('/purchase-sellers/:sellerId', staffController.updatePurchaseSeller);
router.delete('/purchase-sellers/:sellerId', staffController.deletePurchaseSeller);
router.get('/seller-items', staffController.getSellerItems);
router.get('/seller-items/template', staffController.downloadSellerItemUploadTemplate);
router.post('/seller-items', staffController.createSellerItem);
router.post('/seller-items/upload', upload.single('file'), staffController.uploadSellerItems);
router.put('/seller-items/:itemId', staffController.updateSellerItem);
router.delete('/seller-items/:itemId', staffController.deleteSellerItem);
router.get('/purchases', staffController.getPurchases);
router.post('/purchases', staffController.createPurchase);
router.put('/purchases/:purchaseId', staffController.updatePurchase);
router.delete('/purchases/:purchaseId', staffController.deletePurchase);
router.get('/purchase-reports', staffController.getPurchaseReports);
router.post('/purchase-requisitions', purchaseRequisitionController.create);
router.post('/purchase-requisitions/final-submit', purchaseRequisitionController.finalSubmit);
router.get('/purchase-requisitions', purchaseRequisitionController.list);
router.put('/purchase-requisitions/:id/status', purchaseRequisitionController.review);
router.delete('/purchase-requisitions/:id', purchaseRequisitionController.removePending);
router.get('/purchase-requisitions/queue', purchaseRequisitionController.getQueue);
router.get('/purchase-requisitions/outlet-overdue', purchaseRequisitionController.getOutletOverdue);
router.get('/purchase-requisitions/target', purchaseRequisitionController.getTargetProgress);
router.get('/purchase-requisitions/target-requests', purchaseRequisitionController.listTargetRequests);
router.post('/purchase-requisitions/target-requests', purchaseRequisitionController.createTargetRequest);
router.put('/purchase-requisitions/target-requests/:id', purchaseRequisitionController.reviewTargetRequest);
router.get('/purchase-requisitions/:number', purchaseRequisitionController.getByNumber);
router.get('/dms-stock', dmsStockController.getLatestDmsStock);
router.get('/dms-stock/imports', dmsStockController.getDmsStockImports);
router.get('/seller-ledger/summary', sellerLedgerController.getSellerLedgerSummary);
router.get('/seller-ledger/:sellerId', sellerLedgerController.getSellerLedger);
router.post('/seller-ledger/entries', sellerLedgerController.createSellerLedgerEntry);
router.put('/seller-ledger/entries/:entryId', sellerLedgerController.updateSellerLedgerEntry);
router.delete('/seller-ledger/entries/:entryId', sellerLedgerController.deleteSellerLedgerEntry);
router.get('/dms-stock/product-search', dmsStockController.searchDmsStockProducts);
router.get('/dms-stock/product-lookup', dmsStockController.lookupDmsStockProduct);
router.get('/dms-stock/last-sale-prices', dmsStockController.getLastDmsSalePrices);
router.post('/dms-stock/upload', upload.single('file'), dmsStockController.uploadDmsStock);
router.post('/dms-stock/manual', dmsStockController.createManualDmsStock);
router.post('/dms-stock/manual-upload', upload.single('file'), dmsStockController.uploadManualDmsStock);
router.get('/dms-stock/manual-template', dmsStockController.downloadManualDmsStockTemplate);
router.put('/dms-stock/items/:itemId', dmsStockController.updateDmsStockItem);
router.delete('/dms-stock/items/:itemId', dmsStockController.deleteDmsStockItem);
router.get('/current-stock', currentStockController.getCurrentStock);
router.get('/physical-stock', physicalStockController.getPhysicalStock);
router.get('/physical-stock/company', physicalStockController.getPhysicalStockForCompany);
router.get('/physical-stock/dms-products', physicalStockController.getPhysicalStockDmsProducts);
router.get('/physical-stock/product-lookup', physicalStockController.lookupPhysicalStockProduct);
router.get('/physical-stock/item-history', physicalStockController.getPhysicalStockItemHistory);
router.post('/physical-stock/upload', upload.single('file'), physicalStockController.uploadPhysicalStock);
router.post('/physical-stock/manual', physicalStockController.createManualPhysicalStock);
router.post('/physical-stock/final-submit', physicalStockController.finalizePhysicalStock);
router.post('/physical-stock/approve', physicalStockController.approvePhysicalStockFromDms);
router.post('/physical-stock/set-current', physicalStockController.approvePhysicalStockAsCurrentStock);
// DMS Physical Stock assignments: admin assigns a company's count; the assignee can mark it done.
// DMS Sales > Create Sales (admin, or the Create Sales permission).
router.get('/dms-sales/outlets', requirePermission('create_sales'), dmsSales.listOutlets);
router.get('/dms-sales/next-invoice', requirePermission('create_sales'), dmsSales.nextInvoiceNumber);
router.get('/dms-sales', requirePermission('create_sales'), dmsSales.listSales);
router.get('/dms-sales/item-ranking', requirePermission('create_sales'), dmsSales.getItemSalesRanking);
router.get('/dms-sales/item-stock-insights', requirePermission('create_sales'), dmsSales.getItemStockInsights);
router.get('/dms-sales/drafts', requirePermission('create_sales'), dmsSales.listSaleDrafts);
router.get('/dms-sales/drafts/:id', requirePermission('create_sales'), dmsSales.getSaleDraft);
router.post('/dms-sales/drafts', requirePermission('create_sales'), dmsSales.saveSaleDraft);
router.put('/dms-sales/drafts/:id', requirePermission('create_sales'), dmsSales.saveSaleDraft);
router.get('/dms-sales/:id', requirePermission('create_sales'), dmsSales.getSale);
router.get('/dms-sales/:id/edit-offers', requireRole('admin'), dmsSales.getSaleEditOffers);
router.get('/companies/:id/invoice-print-details', requireRole('admin'), dmsSales.getCompanyInvoicePrintDetails);
router.put('/companies/:id/invoice-print-details', requireRole('admin'), dmsSales.updateCompanyInvoicePrintDetails);
router.put('/dms-sales/:id', requireRole('admin'), dmsSales.updateSale);
router.post('/dms-sales/:id/restore-paise', requireRole('admin'), dmsSales.restoreSalePaise);
router.post('/dms-sales', requirePermission('create_sales'), dmsSales.createSale);
router.post('/dms-sales/:id/payments', requirePermission('create_sales'), dmsSales.addPayment);
router.post('/dms-sales/:id/cancel', requirePermission('create_sales'), dmsSales.cancelSale);
router.delete('/dms-sales/:id', requireRole('admin'), dmsSales.deleteSale);
// DMS Sales > Free Goods (setting schemes: admin only; Add Sales reads the running ones).
router.get('/free-goods/active', freeGoods.getActiveSchemes);
router.get('/free-goods/items', requireRole('admin'), freeGoods.getItems);
router.get('/free-goods', requireRole('admin'), freeGoods.listSchemes);
router.post('/free-goods', requireRole('admin'), freeGoods.createScheme);
router.put('/free-goods/:id', requireRole('admin'), freeGoods.updateScheme);
router.put('/free-goods/:id/active', requireRole('admin'), freeGoods.setSchemeActive);
// DMS Sales > Add Distributor (admin only; must stay above the '/:id' routes).
// Distributor orders (from the Distributor Portal): approve -> requisition number for Create Bill.
router.get('/distributor-orders', requirePermission('distributor_orders'), distributorOrders.listOrders);
router.get('/distributor-orders/requisition/:code', requireAnyPermission('create_sales', 'distributor_orders'), distributorOrders.getByRequisition);
router.post('/distributor-orders/:id/approve', requirePermission('distributor_orders'), distributorOrders.approveOrder);
router.post('/distributor-orders/:id/reject', requirePermission('distributor_orders'), distributorOrders.rejectOrder);

// Create Sales lists distributors to bill (no passwords in this list).
router.get('/distributors', requireAnyPermission('create_sales', 'add_distributor'), distributors.listDistributors);
router.post('/distributors', requirePermission('add_distributor'), distributors.createDistributor);
router.put('/distributors/:id', requirePermission('add_distributor'), distributors.updateDistributor);
router.get('/distributors/:id/credentials', requirePermission('add_distributor'), distributors.getDistributorCredentials);
router.post('/distributors/:id/reset-password', requirePermission('add_distributor'), distributors.resetDistributorPassword);
router.put('/distributors/:id/active', requirePermission('add_distributor'), distributors.setDistributorActive);
// DMS Sales > Sales Persons: Sales Portal logins and their distributors.
router.get('/sales-persons', requireRole('admin'), salesPersons.listSalesPersons);
router.post('/sales-persons', requireRole('admin'), salesPersons.createSalesPerson);
router.put('/sales-persons/:id', requireRole('admin'), salesPersons.updateSalesPerson);
router.get('/sales-persons/:id/credentials', requireRole('admin'), salesPersons.getSalesPersonCredentials);
router.post('/sales-persons/:id/reset-password', requireRole('admin'), salesPersons.resetSalesPersonPassword);
router.put('/sales-persons/:id/active', requireRole('admin'), salesPersons.setSalesPersonActive);
router.get('/physical-stock/assignments', physicalStockAssignments.listAssignments);
router.get('/physical-stock/assignments/all', physicalStockAssignments.listAllAssignments);
router.get('/physical-stock/assignees', requireRole('admin'), physicalStockAssignments.getAssignees);
router.post('/physical-stock/assignments', requireRole('admin'), physicalStockAssignments.createAssignment);
router.put('/physical-stock/assignments/:id', requireRole('admin'), physicalStockAssignments.updateAssignment);
router.post('/physical-stock/assignments/:id/close', physicalStockAssignments.closeAssignment);
router.get('/sales/by-date', staffController.getAllSalesByDate);
router.get('/sales/lookup', staffController.lookupSaleByInvoice);
router.get('/sales/lookup/outlets', staffController.searchLookupOutlets);
router.get('/sales/lookup/outlet-invoices', staffController.getLookupOutletInvoices);
router.get('/sales/cancelled', staffController.getCancelledDeliverySales);
router.get('/reports', staffController.getReports);
router.get('/reports/outlets', staffController.getOutletAnalysis);
router.get('/reports/bills-by-range', staffController.getBillsByRange);
router.get('/reports/sales-bills', staffController.getSalesBillDetails);
router.get('/reports/company-insights', getCompanyInsights);
router.get('/reports/payments', staffController.getPaymentDetailsReport);
router.get('/reports/today', verifyTokenMiddleware, requireAnyPermission('dashboard'), staffController.getTodayReport);
router.get('/reports/out-bills', verifyTokenMiddleware, requireAnyPermission('dashboard'), staffController.getOutBillReport);
router.get('/reports/payments/export', staffController.downloadPaymentDetailsExcel);
router.get('/reports/cancellations', staffController.getCancellationDetailsReport);
router.get('/reports/cancellations/export', staffController.downloadCancellationDetailsExcel);
router.get('/outlets-export', staffController.downloadOutletsExcel);
// Employee handover: a leaving employee's outlets, open credit, beats and companies go to a new one.
router.get('/handovers', requireRole('admin'), staffHandovers.listHandovers);
router.get('/resigned', requireRole('admin'), staffHandovers.listResigned);
router.get('/:id/handover', requireRole('admin'), staffHandovers.previewHandover);
router.post('/:id/handover', requireRole('admin'), staffHandovers.createHandover);
router.get('/outlets-template', staffController.downloadOutletUploadTemplate);
router.get('/:id', staffController.getStaffFullDetails);
router.put('/:id', staffController.updateStaff);
router.post('/:id/generate-credentials', staffController.generateStaffCredentials);
router.get('/:id/credentials', verifyTokenMiddleware, requireRole('admin'), staffController.getStaffCredentials);
router.put('/:id/credentials', verifyTokenMiddleware, requireRole('admin'), staffController.updateStaffCredentials);
router.put('/:id/toggle-active', staffController.toggleStaffActive);
router.get('/:id/locations', staffController.getStaffLocations);
router.put('/:id/locations', staffController.updateStaffLocations);
router.get('/:id/outlets-by-date', staffController.getOutletsByStaffAndDate);
router.get('/:id/all-counters', staffController.getAllOutletsForStaff);
router.get('/:id/outlets-by-day', staffController.getOutletsByStaffAndDayName);
router.post('/:id/outlets-upload', upload.single('file'), staffController.uploadOutletsExcel);
router.post('/:id/counters', staffController.addCounter);
router.post('/:id/sales', staffController.recordSales);
router.post('/:id/sales/cancel-overdue', staffController.cancelOverdueSale);
router.get('/:id/next-bill-number', staffController.getNextBillNumber);
router.get('/:id/sales-by-date', staffController.fetchSalesByDate);
router.put('/counter/:counterId', staffController.editCounter);
router.delete('/counter/:counterId', staffController.deleteCounter);
router.put('/sales/:saleId/payment', requireCreditPhoto, staffController.updatePaymentMode);
router.post('/sales/move-to-delivery', staffController.moveUnupdatedSalesToDelivery);
router.post('/sales/suspense', staffController.setSalesSuspense);
router.get('/sales/:saleId/payments', staffController.getSalePayments);
router.get('/sales/:saleId/status-history', staffController.getSaleStatusHistory);
router.post('/sales/:saleId/payments', requireCreditPhoto, staffController.addSalePayment);

router.put('/sales/:saleId/payments/:paymentId', requireCreditPhoto, staffController.editSalePayment);
router.delete('/sales/:saleId/payments/:paymentId', staffController.deleteSalePayment);

router.put('/sales/:saleId', staffController.updateSale);
router.delete('/sales/:saleId', staffController.deleteSale);
router.put('/sales/:saleId/packaging', staffController.updatePackagingStatus);
router.post('/sales/:saleId/undo-cancel', requireRole('admin'), staffController.undoSaleCancellation);
router.get('/sales/:saleId/packaging-remarks', staffController.getPackagingRemarks);
router.post('/sales/:saleId/packaging-remarks', staffController.savePackagingRemarks);
router.post('/sales/:saleId/cancel-log', staffController.logOrderCancellation);
router.get('/sales/:saleId/cancel-log', staffController.getOrderCancellations);
router.post('/sales/:saleId/cancellation-requests', requirePermission('product_cancellation'), staffController.createCancellationRequest);
router.get('/sales/:saleId/items', staffController.getSaleItems);

router.get('/sales/:saleId/credit-photo', authorizeCreditPhoto, getCreditPhoto);
router.post('/sales/:saleId/credit-photo', authorizeCreditPhoto, receiveWebCreditPhoto, saveCreditPhoto);

export default router;
