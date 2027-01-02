import db from '../config/db.js';
import { readAssignmentInBackground } from './invoiceReportController.js';
import { autoCreateSales, decideOwnApproval, isSilCompany, listOwnApprovals, staffForSalesman } from '../services/autoAddSales.js';
import PurchaseRequisitionModel from '../models/purchaseRequisitionModel.js';
import { parseBillType } from '../utils/billType.js';
import { invoiceDetailsFromPdf, normalizeInvoiceNo, salesUploadDetailsFromPdf } from '../utils/pdfInvoiceNumbers.js';
import { todayDate } from '../models/otherDaySaleRequestModel.js';
import { uploadBufferToCloudinary, isCloudinaryConfigured, cloudinaryFileLinks, createAssignmentUploadSignature, verifyAssignmentUpload } from '../utils/cloudinary.js';

export async function signAssignmentUpload(req, res) {
  try {
    const fileName = String(req.body?.fileName || '').trim();
    const mimeType = String(req.body?.mimeType || '').trim().toLowerCase();
    if (!fileName || fileName.length > 255 || !(/\.(pdf|png|jpe?g|webp)$/i.test(fileName))) {
      return res.status(400).json({ error: 'Choose a PDF, PNG, JPG or WebP file.' });
    }
    if (!mimeType || !(mimeType === 'application/pdf' || mimeType.startsWith('image/'))) {
      return res.status(400).json({ error: 'Unsupported invoice file type.' });
    }
    return res.json(createAssignmentUploadSignature({ fileName, mimeType }));
  } catch (error) {
    console.error('Sign assignment upload failed:', error);
    return res.status(503).json({ error: 'Direct document upload is unavailable.' });
  }
}

// Upload Invoice: { invoiceNo: 'cash' | 'credit' } sent as JSON text, keyed by normalized number.
function chosenBillTypes(value) {
  let parsed = value;
  try { if (typeof value === 'string') parsed = JSON.parse(value); } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object') return {};
  return Object.fromEntries(Object.entries(parsed).map(([number, type]) => [normalizeInvoiceNo(number), parseBillType(type)]));
}

export function createInvoiceUpload(req, res) {
  return create(req, res, 'add_sales');
}

export async function create(req, res, forcedType) {
  try {
    const { workDate, type: requestedType, companyId, marketingStaffId, area, assignTo } = req.body || {};
    const type = typeof forcedType === 'string' ? forcedType : requestedType;
    const allowPast = forcedType === 'add_sales' && req.user?.role === 'admin';
    if (type === 'add_sales' && forcedType !== 'add_sales') {
      return res.status(400).json({ error: 'Use Delivery Manager → Add Sales → Upload Invoice.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(workDate || ''))) return res.status(400).json({ error: 'Choose a valid date.' });
    if (type === 'add_sales' && outOfRange({ date: workDate }, allowPast)) {
      return res.status(400).json({
        error: allowPast ? `Add Sales can be uploaded only up to ${showIso(lastAddSalesDay())}.`
          : `Add Sales can be assigned only from ${showIso(todayDate())} to ${showIso(lastAddSalesDay())}.`,
      });
    }
    const invoiceUpload = forcedType === 'add_sales';
    if (!['pending', 'printing', 'add_sales', 'pending_works', 'others'].includes(type) || !companyId || !marketingStaffId || !area || (!invoiceUpload && !assignTo)) return res.status(400).json({ error: 'Complete all required assignment fields.' });
    const remarks = String(req.body?.remarks || '').trim();
    if (remarks.length > 500) return res.status(400).json({ error: 'Remarks must be 500 characters or less.' });
    const [marketingPerson] = await db.query(`SELECT s.id FROM staff s
      WHERE s.id=? AND s.is_active=1 AND (s.staff_category IS NULL OR s.staff_category='company_staff')
        AND (s.company_id=? OR EXISTS (SELECT 1 FROM staff_companies sc WHERE sc.staff_id=s.id AND sc.company_id=?)) LIMIT 1`,
    [Number(marketingStaffId), Number(companyId), Number(companyId)]);
    if (!marketingPerson.length) return res.status(400).json({ error: 'Choose an active marketing person from this company.' });
    const uploaderDeliveryId = ['delivery_boy', 'packaging_staff'].includes(req.user?.role) ? req.user.deliveryBoyId : null;
    const assignment = invoiceUpload
      ? (uploaderDeliveryId ? `delivery_boy:${uploaderDeliveryId}` : `staff:${marketingStaffId}`)
      : assignTo;
    const [kind, idText] = String(assignment).split(':');
    const assigneeId = Number(idText);
    if (!['staff', 'delivery_boy'].includes(kind) || !Number.isInteger(assigneeId)) return res.status(400).json({ error: 'Choose a valid person.' });
    const table = kind === 'delivery_boy' ? 'delivery_boys' : 'staff';
    const categoryCondition = kind === 'staff'
      ? (invoiceUpload ? " AND (staff_category IS NULL OR staff_category='company_staff')" : " AND staff_category='company_staff'")
      : '';
    const [eligible] = await db.query(`SELECT id FROM ${table} WHERE id=? AND is_active=1${categoryCondition} LIMIT 1`, [assigneeId]);
    if (!eligible.length) return res.status(400).json({ error: 'Choose an active person.' });
    const [[company]] = await db.execute('SELECT name, creates_sale_bill FROM companies WHERE id = ?', [Number(companyId)]);
    const sil = type === 'add_sales' && isSilCompany(company?.name);
    const requisitionNumber = String(req.body?.requisitionNumber || '').trim().toUpperCase();
    let requisition = null;
    let billTypes = null;
    if (sil) {
      if (Number(company.creates_sale_bill) === 0) return res.status(400).json({ error: 'Sale bills are turned off for SIL.' });
      if (!requisitionNumber || requisitionNumber.length > 50) return res.status(400).json({ error: 'Enter the SIL requisition number.' });
      requisition = await PurchaseRequisitionModel.getByNumber(requisitionNumber);
      if (!requisition || Number(requisition.company_id) !== Number(companyId) || Number(requisition.staff_id) !== Number(marketingStaffId)) {
        return res.status(400).json({ error: 'Choose a SIL requisition belonging to this marketing person.' });
      }
      if (workDate !== requisition.requisition_date) {
        return res.status(400).json({ error: `The sale date must match the requisition date, ${showIso(requisition.requisition_date)}.` });
      }
      const [[queued]] = await db.execute('SELECT id FROM document_assignments WHERE sil_requisition_number = ?', [requisition.requisition_number]);
      if (queued) return res.status(409).json({ error: 'This SIL requisition is already in the Add Sales queue.' });
      if (requisition.status === 'invoiced') {
        return res.status(409).json({ error: 'This SIL requisition already has an invoice.' });
      }
      if (['draft', 'cancelled'].includes(requisition.status)) {
        return res.status(409).json({ error: `This requisition is ${requisition.status}. Submit it for approval before billing.` });
      }
      const billType = parseBillType(req.body?.billType);
      if (!billType) return res.status(400).json({ error: `Choose Cash or Credit for requisition ${requisition.requisition_number}.` });
      billTypes = { [normalizeInvoiceNo(requisition.requisition_number)]: billType };
    }
    let documentUrl = null;
    let documentName = null;
    const signedUrl = String(req.body?.documentUrl || '').trim();
    if (signedUrl) {
      const validUpload = verifyAssignmentUpload({
        documentUrl: signedUrl,
        publicId: String(req.body?.uploadPublicId || ''),
        resourceType: String(req.body?.uploadResourceType || ''),
        timestamp: req.body?.uploadTimestamp,
        signature: String(req.body?.uploadSignature || ''),
      });
      if (!validUpload) return res.status(400).json({ error: 'The uploaded invoice could not be verified. Please upload it again.' });
      documentUrl = signedUrl;
      documentName = String(req.body?.documentName || '').trim().slice(0, 255) || null;
    }
    if (req.file) {
      if (!isCloudinaryConfigured()) return res.status(503).json({ error: 'Document storage is not configured.' });
      // Images keep 'auto'; PDFs and other documents are stored as 'raw' to preserve
      // the uploaded file. PDF viewing is handled with a short-lived signed link below.
      const isImage = String(req.file.mimetype || '').startsWith('image/');
      const extension = (String(req.file.originalname || '').match(/\.([a-z0-9]{1,8})$/i)?.[1] || (req.file.mimetype === 'application/pdf' ? 'pdf' : '')).toLowerCase();
      const publicId = `assignment_${Date.now()}${!isImage && extension ? `.${extension}` : ''}`;
      const uploaded = await uploadBufferToCloudinary(req.file.buffer, { folder: 'staff-assignments', resourceType: isImage ? 'auto' : 'raw', uploadOptions: { public_id: publicId } });
      documentUrl = uploaded.secure_url;
      documentName = req.file.originalname;
    }
    // Add Sales with an invoice: no need for the assignee to mark it Done. The PDF is read now
    // (IN-5784-885 -> IN5784885), shows in Report > Invoice Report, and Auto Add Sales runs.
    const autoDone = type === 'add_sales' && (Boolean(documentUrl) || sil);
    if (type === 'add_sales' && !sil && (!documentUrl || !/\.pdf$/i.test(documentName || ''))) {
      return res.status(400).json({ error: 'Upload an invoice PDF for Auto Add Sales.' });
    }
    if (autoDone && !sil && /\.pdf$/i.test(String(documentName || ''))) {
      const details = await readDetails(req.file ? req.file.buffer : documentUrl);
      const past = details.filter((detail) => outOfRange(detail, allowPast));
      if (past.length) return res.status(400).json({ error: pastDayMessage(past) });
      const chosen = chosenBillTypes(req.body?.billTypes);
      const missing = details.filter((detail) => !chosen[normalizeInvoiceNo(detail.invoiceNo)]).map((detail) => detail.invoiceNo);
      if (missing.length) {
        return res.status(400).json({ error: `Choose Cash or Credit for invoice ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''}.` });
      }
      billTypes = Object.fromEntries(details.map((detail) => {
        const key = normalizeInvoiceNo(detail.invoiceNo);
        return [key, chosen[key]];
      }));
    }
    const [result] = await db.query(`INSERT INTO document_assignments (work_date, assignment_type, company_id, marketing_staff_id, area, document_url, document_name, assignee_type, assignee_id, status, completed_at, created_by, remarks, sil_requisition_number, invoice_numbers, invoice_details, allow_past_sale_date, bill_types)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${autoDone ? 'NOW()' : 'NULL'}, ?, ?, ?, ?, ?, ?, ?)`, [
      workDate, type, Number(companyId), Number(marketingStaffId), requisition?.location_name || area, documentUrl, documentName, kind, assigneeId,
      autoDone ? 'done' : 'assigned', req.user?.id || null, remarks || null,
      requisition?.requisition_number || null,
      requisition ? JSON.stringify([requisition.requisition_number]) : null,
      requisition ? JSON.stringify([{ invoiceNo: requisition.requisition_number, requisitionNumber: requisition.requisition_number, date: workDate }]) : null,
      allowPast ? 1 : 0,
      billTypes ? JSON.stringify(billTypes) : null,
    ]);
    if (sil) void autoCreateSales(result.insertId).catch((error) => console.error('SIL automatic billing failed:', error));
    else if (autoDone) readAssignmentInBackground(result.insertId);
    return res.status(201).json({ id: result.insertId, message: autoDone ? 'Submitted to the Add Sales queue.' : 'Document assigned.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY' && String(error.message).includes('uq_document_assignments_sil_req')) {
      return res.status(409).json({ error: 'This SIL requisition is already in the Add Sales queue.' });
    }
    console.error('Create document assignment failed:', error);
    return res.status(500).json({ error: 'Unable to assign document.' });
  }
}

export async function listAdmin(_req, res) {
  try {
    const [rows] = await db.query(`SELECT a.*, DATE_FORMAT(a.work_date, '%Y-%m-%d') AS work_date, c.name AS company_name, COALESCE(s.name, d.name) AS assignee_name, m.name AS marketing_staff_name
      FROM document_assignments a LEFT JOIN companies c ON c.id=a.company_id
      LEFT JOIN staff m ON m.id=a.marketing_staff_id
      LEFT JOIN staff s ON a.assignee_type='staff' AND s.id=a.assignee_id
      LEFT JOIN delivery_boys d ON a.assignee_type='delivery_boy' AND d.id=a.assignee_id
      ORDER BY a.work_date DESC, a.created_at DESC LIMIT 200`);
    return res.json(rows);
  } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to load assignments.' }); }
}

export async function listDeliveryBoyOptions(_req, res) {
  try {
    const [rows] = await db.query(`SELECT id, name FROM delivery_boys WHERE is_active=1 ORDER BY name`);
    return res.json(rows);
  } catch (error) {
    console.error('Load delivery boy assignment options failed:', error);
    return res.status(500).json({ error: 'Unable to load delivery boy options.' });
  }
}

export async function listMine(req, res) {
  try {
    const [rows] = await db.query(`SELECT a.*, DATE_FORMAT(a.work_date, '%Y-%m-%d') AS work_date, c.name AS company_name, m.name AS marketing_staff_name FROM document_assignments a
      LEFT JOIN companies c ON c.id=a.company_id
      LEFT JOIN staff m ON m.id=a.marketing_staff_id WHERE a.assignee_type='staff' AND a.assignee_id=?
      ORDER BY a.work_date DESC, a.created_at DESC`, [req.staffId]);
    return res.json(rows);
  } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to load assigned documents.' }); }
}

export async function updateMine(req, res) {
  return updateAssignment(req, res, 'staff', req.staffId);
}

export async function listDeliveryMine(req, res) {
  try {
    const [rows] = await db.query(`SELECT a.*, DATE_FORMAT(a.work_date, '%Y-%m-%d') AS work_date, c.name AS company_name, m.name AS marketing_staff_name FROM document_assignments a
      LEFT JOIN companies c ON c.id=a.company_id
      LEFT JOIN staff m ON m.id=a.marketing_staff_id WHERE a.assignee_type='delivery_boy' AND a.assignee_id=?
      ORDER BY a.work_date DESC, a.created_at DESC`, [req.deliveryBoyId]);
    return res.json(rows);
  } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to load assigned documents.' }); }
}

export async function updateDeliveryMine(req, res) {
  return updateAssignment(req, res, 'delivery_boy', req.deliveryBoyId);
}

async function updateAssignment(req, res, type, assigneeId) {
  const status = String(req.body?.status || '');
  if (!['done', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Choose Done or Cancel.' });
  try {
    const [result] = await db.query(`UPDATE document_assignments SET status=?, completed_at=NOW() WHERE id=? AND assignee_type=? AND assignee_id=? AND status='assigned'`, [status, req.params.id, type, assigneeId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Assignment not found or already closed.' });
    // Marked Done: it now shows in Report > Invoice Report; make sure its PDF has been read.
    if (status === 'done') readAssignmentInBackground(req.params.id);
    return res.json({ message: 'Assignment updated.', status });
  } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to update assignment.' }); }
}

// Returns Cloudinary links for an assignment's file; the browser / app then views or
// downloads it directly from Cloudinary. `scope` decides who may open which assignment.
export function fileLinks(scope) {
  return async (req, res) => {
    try {
      const params = [req.params.id];
      let where = 'id=?';
      if (scope === 'delivery_boy') { where += " AND assignee_type='delivery_boy' AND assignee_id=?"; params.push(req.deliveryBoyId); }
      else if (scope === 'staff') { where += " AND assignee_type='staff' AND assignee_id=?"; params.push(req.staffId); }
      const [rows] = await db.query(`SELECT document_url, document_name FROM document_assignments WHERE ${where} LIMIT 1`, params);
      if (!rows.length) return res.status(404).json({ error: 'Document not found.' });
      if (!rows[0].document_url) return res.status(404).json({ error: 'No invoice was attached to this task.' });
      const { viewUrl, downloadUrl } = cloudinaryFileLinks(rows[0].document_url);
      return res.json({ viewUrl, downloadUrl, name: rows[0].document_name });
    } catch (error) {
      console.error('Assignment document link failed:', error);
      return res.status(500).json({ error: 'Unable to open the document right now.' });
    }
  };
}

// Admin: put a Done / Cancelled task back to Pending (e.g. cancelled by mistake).
export async function reopen(req, res) {
  try {
    const [result] = await db.query(`UPDATE document_assignments SET status='assigned', completed_at=NULL WHERE id=? AND status IN ('done','cancelled')`, [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Assignment not found or already pending.' });
    return res.json({ message: 'Assignment reopened.', status: 'assigned' });
  } catch (error) { console.error(error); return res.status(500).json({ error: 'Unable to reopen assignment.' }); }
}

// Invoices in an Add Sales PDF dated before today (IST). source: PDF buffer or its Cloudinary URL.
async function readPdfBuffer(source) {
  if (typeof source !== 'string') return source;
  const response = await fetch(cloudinaryFileLinks(source).viewUrl);
  if (!response.ok) throw new Error('The invoice PDF could not be downloaded.');
  return response.arrayBuffer();
}
async function readDetails(source) {
  return invoiceDetailsFromPdf(await readPdfBuffer(source));
}
// Non-admin uploads start today. All uploads share the same future limit (IST).
const ADD_SALES_FUTURE_DAYS = 2;
const showIso = (iso) => String(iso || '').split('-').reverse().join('-');
function lastAddSalesDay() {
  const date = new Date(`${todayDate()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + ADD_SALES_FUTURE_DAYS);
  return date.toISOString().slice(0, 10);
}
const outOfRange = (d, allowPast) => d.date && ((!allowPast && d.date < todayDate()) || d.date > lastAddSalesDay());
const pastDayMessage = (bad) => {
  const dates = [...new Set(bad.map((d) => showIso(d.date)))].join(', ');
  const past = bad.some((d) => d.date < todayDate());
  return `Upload cancelled: ${bad.length} invoice(s) in this PDF are dated ${dates}. `
    + (past ? 'Previous day Add Sales is not allowed.' : `Add Sales can be uploaded only up to ${showIso(lastAddSalesDay())}.`);
};

// POST /api/staff/document-assignments/read-invoice (Add Sales > Upload Invoice)
// The invoice PDF was just uploaded (signed upload): read it to fill Company, Date and Marketing Person.
export async function readInvoiceForAssign(req, res) {
  try {
    const documentUrl = String(req.body?.documentUrl || '').trim();
    const valid = verifyAssignmentUpload({
      documentUrl,
      publicId: String(req.body?.uploadPublicId || ''),
      resourceType: String(req.body?.uploadResourceType || ''),
      timestamp: req.body?.uploadTimestamp,
      signature: String(req.body?.uploadSignature || ''),
    });
    if (!valid) return res.status(400).json({ error: 'The uploaded invoice could not be verified.' });
    const { invoices: details, requisitions } = await salesUploadDetailsFromPdf(await readPdfBuffer(documentUrl));
    if (requisitions.length) {
      const [matches] = await db.query(
        `SELECT pr.requisition_number, pr.status, pr.bill_type, pr.company_id, c.name AS company_name,
                pr.total_amount, pr.item_count, sc.outlet_name, sc.outlet_erp_id,
                pr.staff_id, s.name AS staff_name, sc.location_name,
                DATE_FORMAT(pr.created_at, '%Y-%m-%d') AS requisition_date, queued.id AS queue_id
         FROM purchase_requisitions pr
         JOIN companies c ON c.id = pr.company_id
         JOIN staff s ON s.id = pr.staff_id
         JOIN staff_counters sc ON sc.id = pr.outlet_id
         LEFT JOIN document_assignments queued ON queued.sil_requisition_number = pr.requisition_number
         WHERE UPPER(pr.requisition_number) IN (?)`,
        [requisitions]
      );
      const byNumber = new Map(matches.map((row) => [row.requisition_number.toUpperCase(), row]));
      const ready = [];
      const skipped = [];
      for (const number of requisitions) {
        const requisition = byNumber.get(number);
        if (!requisition || !isSilCompany(requisition.company_name)) {
          skipped.push(`${number}: SIL requisition not found`);
        } else if (['draft', 'cancelled', 'invoiced'].includes(requisition.status)) {
          skipped.push(`${number}: ${requisition.status}`);
        } else if (requisition.queue_id) {
          skipped.push(`${number}: already queued`);
        } else if (outOfRange({ date: requisition.requisition_date }, req.user?.role === 'admin')) {
          skipped.push(`${number}: requisition date ${showIso(requisition.requisition_date)} is outside your upload range`);
        } else {
          ready.push({
            requisitionNumber: requisition.requisition_number,
            requisitionStatus: requisition.status,
            requisitionDate: requisition.requisition_date,
            companyId: requisition.company_id,
            companyName: requisition.company_name,
            marketingStaffId: requisition.staff_id,
            marketingStaffName: requisition.staff_name,
            area: requisition.location_name,
            billType: requisition.bill_type || '',
            outletName: requisition.outlet_name,
            outletErpId: requisition.outlet_erp_id,
            itemCount: requisition.item_count,
          });
        }
      }
      return res.json({ requisitions: ready, skipped });
    }
    if (!details.length) return res.json({ invoiceCount: 0 });
    const past = details.filter((detail) => outOfRange(detail, req.user?.role === 'admin'));
    if (past.length) return res.json({ invoiceCount: details.length, pastDay: true, error: pastDayMessage(past) });
    const mostCommon = (values) => {
      const counts = new Map();
      values.filter(Boolean).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    };
    const invoiceDate = mostCommon(details.map((d) => d.date));
    const salesman = mostCommon(details.map((d) => d.salesman));
    const staff = await staffForSalesman(salesman);
    let company = null;
    if (staff?.company_id) {
      const [rows] = await db.query('SELECT id, name FROM companies WHERE id = ?', [staff.company_id]);
      company = rows[0] || null;
    }
    return res.json({
      invoiceCount: details.length,
      invoices: details.map((detail) => ({
        invoiceNo: detail.invoiceNo,
        outletName: detail.outletName || null,
        outletErpId: detail.outletErpId || null,
        date: detail.date || null,
        itemCount: detail.itemCount ?? null,
        amount: detail.amount ?? null,
      })),
      invoiceDate,
      salesman,
      marketingStaffId: staff?.id || null,
      marketingStaffName: staff?.name || null,
      companyId: company?.id || null,
      companyName: company?.name || null,
    });
  } catch (error) {
    console.error('Read invoice for assign failed:', error);
    return res.status(500).json({ error: 'The invoice PDF could not be read.' });
  }
}

// GET /api/my-document-assignments/auto-sales-approvals: invoices waiting for my own-permission approval.
export async function listMyAutoSalesApprovals(req, res) {
  try {
    const id = req.assigneeType === 'staff' ? req.staffId : req.deliveryBoyId;
    return res.json(await listOwnApprovals(req.assigneeType, id));
  } catch (error) {
    console.error('List auto sales approvals failed:', error);
    return res.status(500).json({ error: 'Unable to load approvals.' });
  }
}

// POST /api/my-document-assignments/auto-sales-approvals { assignmentId, invoiceNumber, approve, note }
export async function decideMyAutoSalesApproval(req, res) {
  try {
    const approve = req.body?.approve === true;
    const note = String(req.body?.note || '').trim();
    if (approve && !note) return res.status(400).json({ error: 'Enter the reason for adding this sale on your own permission.' });
    if (note.length > 1000) return res.status(400).json({ error: 'Reason must be 1000 characters or less.' });
    const result = await decideOwnApproval({
      assigneeType: req.assigneeType,
      assigneeId: req.assigneeType === 'staff' ? req.staffId : req.deliveryBoyId,
      assignmentId: req.body?.assignmentId,
      invoiceNumber: String(req.body?.invoiceNumber || ''),
      approve,
      note,
    });
    return res.json({ result, message: result.status === 'created' ? 'Sale created in Add Sales.' : (result.reason || 'Saved.') });
  } catch (error) {
    if (!error.statusCode) console.error('Auto sales approval failed:', error);
    return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Unable to save your approval.' });
  }
}
