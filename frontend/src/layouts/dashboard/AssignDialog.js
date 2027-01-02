import { Fragment, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Select,
  MenuItem,
  ListSubheader,
  IconButton,
  Tooltip,
  Chip,
  TextField,
} from "@mui/material";
import Icon from "@mui/material/Icon";
import MDBox from "components/MDBox";
import MDButton from "components/MDButton";
import MDTypography from "components/MDTypography";
import { viewAssignmentFile } from "utils/assignmentFile";
import { BILL_TYPE_OPTIONS } from "utils/billType";
import BillTypeList from "./BillTypeList";

const API = process.env.REACT_APP_API_URL;

const TYPE_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "printing", label: "Printing" },
  { value: "pending_works", label: "Pending Works" },
  { value: "others", label: "Others" },
];

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("auth_token") || sessionStorage.getItem("auth_token") || localStorage.getItem("token")}` });

let rowSeq = 0;
const newRow = (uploadMode = false) => {
  rowSeq += 1;
  return {
    key: rowSeq, workDate: uploadMode ? todayIso() : "", type: uploadMode ? "add_sales" : "",
    companyId: "", marketingStaffId: "", area: "", invoiceFile: null, assignTo: "", remarks: "", requisitionNumber: "", requisitions: [],
    // Cash / Credit: one per invoice read from the PDF; billType is for a typed SIL requisition number.
    invoices: [], billType: "",
    // Add Sales: the PDF is uploaded as soon as it is chosen and read to fill Company / Date / Marketing Person.
    uploadedDocument: null, reading: false, readInfo: "",
  };
};

// Signed direct upload to Cloudinary (the server rejects big files), returns the fields the server verifies.
async function uploadInvoiceFile(file) {
  const signatureResponse = await fetch(`${API}/staff/document-assignments/upload-signature`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, mimeType: file.type }),
  });
  const signature = await signatureResponse.json().catch(() => ({}));
  if (!signatureResponse.ok) throw new Error(signature.error || "Unable to prepare the invoice upload.");
  const cloudinaryForm = new FormData();
  cloudinaryForm.append("file", file);
  cloudinaryForm.append("api_key", signature.apiKey);
  cloudinaryForm.append("timestamp", String(signature.timestamp));
  cloudinaryForm.append("signature", signature.signature);
  cloudinaryForm.append("folder", signature.folder);
  cloudinaryForm.append("public_id", signature.public_id);
  const cloudinaryResponse = await fetch(`https://api.cloudinary.com/v1_1/${signature.cloudName}/${signature.resourceType}/upload`, { method: "POST", body: cloudinaryForm });
  const cloudinaryData = await cloudinaryResponse.json().catch(() => ({}));
  if (!cloudinaryResponse.ok || !cloudinaryData.secure_url) throw new Error(cloudinaryData.error?.message || "Invoice upload failed. Please retry.");
  return {
    documentUrl: cloudinaryData.secure_url,
    documentName: file.name,
    uploadPublicId: signature.public_id,
    uploadResourceType: signature.resourceType,
    uploadTimestamp: String(signature.timestamp),
    uploadSignature: signature.signature,
  };
}
const isPdfFile = (file) => Boolean(file) && (file.type === "application/pdf" || /\.pdf$/i.test(file.name || ""));
// Today in India (YYYY-MM-DD). Add Sales can be assigned for today and the next 2 days only.
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const ADD_SALES_FUTURE_DAYS = 2;
const lastAddSalesDay = () => {
  const date = new Date(`${todayIso()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + ADD_SALES_FUTURE_DAYS);
  return date.toISOString().slice(0, 10);
};
const outOfAddSalesRange = (value, allowPast) => Boolean(value) && ((!allowPast && value < todayIso()) || value > lastAddSalesDay());
const addSalesRangeText = (allowPast) => allowPast
  ? `Add Sales can be uploaded only up to ${showIsoDate(lastAddSalesDay())}.`
  : `Add Sales can be assigned only from ${showIsoDate(todayIso())} to ${showIsoDate(lastAddSalesDay())}.`;
const showIsoDate = (iso) => String(iso || "").split("-").reverse().join("-");

// Assign To starts on this person. Whole-name match, so "Sandeep" or "Pradeep" is never picked.
const DEFAULT_ASSIGNEE_NAME = "DEEP";
const findDefaultPerson = (people) => {
  const nameOf = (person) => String(person.name || "").trim().toUpperCase();
  return people.find((person) => nameOf(person) === DEFAULT_ASSIGNEE_NAME)
    || people.find((person) => nameOf(person).split(/\s+/)[0] === DEFAULT_ASSIGNEE_NAME);
};

const headCellSx = { fontWeight: 700, fontSize: "0.75rem", backgroundColor: "#f3f4f6", py: 1 };
const cellSx = { py: 1, verticalAlign: "top" };
const selectSx = { minWidth: 150, height: 38, fontSize: "0.8rem", width: "100%" };
const MAX_DOCUMENT_SIZE = 19 * 1024 * 1024;
const ASSIGNMENT_STATUS = {
  assigned: { label: "Pending", color: "warning" },
  done: { label: "Done", color: "success" },
  cancelled: { label: "Cancelled", color: "error" },
};
const formatDateTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

function AssignDialog({ open, onClose, companies, uploadMode, allowPastDates }) {
  const [rows, setRows] = useState(() => [newRow(uploadMode)]);
  const isSil = (row) => uploadMode && companies.some((company) =>
    String(company.id) === String(row.companyId) && String(company.name).trim().toUpperCase() === "SIL");
  const [areasByStaff, setAreasByStaff] = useState({});
  const [staffByCompany, setStaffByCompany] = useState({});
  const [deliveryBoys, setDeliveryBoys] = useState([]);
  const [message, setMessage] = useState({ type: "", text: "" });
  const [assignments, setAssignments] = useState([]);
  const [saving, setSaving] = useState(false);

  const reopenAssignment = async (item) => {
    if (!window.confirm(`Reopen "${item.document_name}"? It will go back to Pending for ${item.assignee_name || "the assignee"}.`)) return;
    try {
      const res = await fetch(`${API}/staff/document-assignments/${item.id}/reopen`, { method: "PUT", headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to reopen.");
      setAssignments((rows) => rows.map((r) => (r.id === item.id ? { ...r, status: "assigned", completed_at: null } : r)));
      setMessage({ type: "success", text: "Task reopened — it is Pending again." });
    } catch (error) {
      setMessage({ type: "error", text: error.message || "Unable to reopen." });
    }
  };

  // Keep statuses live while the dialog is open (staff mark Done / Cancel on their side).
  useEffect(() => {
    if (!open || uploadMode) return undefined;
    const loadAssignments = () => fetch(`${API}/staff/document-assignments`, { headers: authHeaders() })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (Array.isArray(data)) setAssignments(data); })
      .catch(() => {});
    const timer = setInterval(loadAssignments, 20 * 1000);
    return () => clearInterval(timer);
  }, [open, uploadMode]);

  useEffect(() => {
    if (!open) return;
    if (!uploadMode) {
      fetch(`${API}/staff/document-assignments`, { headers: authHeaders() }).then((res) => res.ok ? res.json() : []).then((data) => setAssignments(Array.isArray(data) ? data : [])).catch(() => setAssignments([]));
      fetch(`${API}/staff/document-assignment-delivery-boys`, { headers: authHeaders() }).then((res) => res.ok ? res.json() : []).then((data) => setDeliveryBoys(Array.isArray(data) ? data : [])).catch(() => setDeliveryBoys([]));
      fetch(`${API}/staff`, { headers: authHeaders() })
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => setStaffByCompany((prev) => ({ ...prev, all: (Array.isArray(data) ? data : []).filter((s) => !s.staff_category || s.staff_category === "company_staff") })))
        .catch(() => setStaffByCompany((prev) => ({ ...prev, all: [] })));
    }
  }, [open, uploadMode]);

  // A row with no person chosen uses this one.
  const defaultAssignee = useMemo(() => {
    const staffMember = findDefaultPerson(staffByCompany.all || []);
    if (staffMember) return `staff:${staffMember.id}`;
    const deliveryBoy = findDefaultPerson(deliveryBoys);
    return deliveryBoy ? `delivery_boy:${deliveryBoy.id}` : "";
  }, [staffByCompany.all, deliveryBoys]);

  const loadCompanyData = (companyId) => {
    if (!companyId) return;
    if (!staffByCompany[companyId]) {
      fetch(`${API}/staff?companyId=${companyId}`, { headers: authHeaders() })
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => setStaffByCompany((prev) => ({ ...prev, [companyId]: (Array.isArray(data) ? data : []).filter((s) => !s.staff_category || s.staff_category === "company_staff") })))
        .catch(() => setStaffByCompany((prev) => ({ ...prev, [companyId]: [] })));
    }
  };

  const updateRow = (key, patch) => {
    setMessage({ type: "", text: "" });
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const handleCompanyChange = (key, companyId) => {
    // Area and marketing staff depend on the company, so reset them.
    updateRow(key, { companyId, marketingStaffId: "", area: "", assignTo: "", requisitionNumber: "" });
    loadCompanyData(companyId);
  };

  const loadAreas = (marketingStaffId, companyId) => {
    const areaCacheKey = `${marketingStaffId}:${companyId}`;
    if (!marketingStaffId || Array.isArray(areasByStaff[areaCacheKey])) return;
    fetch(`${API}/staff/areas/staff/${marketingStaffId}`, { headers: authHeaders() })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load this marketing person's areas.");
        const data = await res.json();
        const staffAreas = Array.isArray(data) ? data : [];
        if (staffAreas.length || !companyId) return staffAreas;
        // Some marketing staff have no personal area rows; offer the company's existing areas.
        const companyResponse = await fetch(`${API}/staff/areas/company/${companyId}`, { headers: authHeaders() });
        if (!companyResponse.ok) throw new Error("Could not load areas for this company.");
        const companyAreas = await companyResponse.json();
        return Array.isArray(companyAreas) ? companyAreas : [];
      })
      .then((areas) => setAreasByStaff((prev) => ({ ...prev, [areaCacheKey]: areas })))
      .catch((error) => {
        setAreasByStaff((prev) => ({ ...prev, [areaCacheKey]: [] }));
        setMessage({ type: "error", text: error.message || "Could not load area options." });
      });
  };

  const handleMarketingChange = (key, marketingStaffId, knownCompanyId) => {
    updateRow(key, { marketingStaffId, area: "" });
    loadAreas(marketingStaffId, knownCompanyId || rows.find((row) => row.key === key)?.companyId);
  };

  // Add Sales + PDF: upload now and read Company, invoice Date and Marketing Person (salesman) from it.
  const readInvoice = async (key, file) => {
    if (!isPdfFile(file)) return;
    updateRow(key, { reading: true, readInfo: "", uploadedDocument: null, invoices: [] });
    try {
      const uploadedDocument = await uploadInvoiceFile(file);
      updateRow(key, { uploadedDocument });
      const res = await fetch(`${API}/staff/document-assignments/read-invoice`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(uploadedDocument),
      });
      const info = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(info.error || "The invoice PDF could not be read.");
      if (Array.isArray(info.requisitions)) {
        const entries = info.requisitions.map((requisition) => ({
          ...requisition,
          companyId: String(requisition.companyId),
          marketingStaffId: String(requisition.marketingStaffId),
          area: requisition.area || "",
        }));
        const skipped = info.skipped?.length ? ` Skipped ${info.skipped.join("; ")}.` : "";
        if (!entries.length) {
          updateRow(key, { reading: false, invoiceFile: null, uploadedDocument: null, requisitionNumber: "", requisitions: [] });
          setMessage({ type: "error", text: `No SIL requisitions are ready to queue.${skipped}` });
          return;
        }
        setRows((previous) => {
          const existing = new Set(previous.filter((row) => row.key !== key)
            .flatMap((row) => row.requisitions.length ? row.requisitions : [row])
            .map((entry) => entry.requisitionNumber.trim().toUpperCase()));
          const added = entries.filter((entry) => !existing.has(entry.requisitionNumber.toUpperCase()));
          return previous.flatMap((row) => row.key !== key ? [row] : added.length
            ? [{ ...row, reading: false, invoiceFile: file, uploadedDocument, requisitionNumber: "", requisitions: added }]
            : []);
        });
        setMessage({ type: "success", text: `Read ${entries.length} SIL requisition(s) from the PDF.${skipped}` });
        return;
      }
      if (info.pastDay) {
        // The PDF contains a date this user cannot upload.
        updateRow(key, { reading: false, readInfo: "", uploadedDocument: null, invoiceFile: null });
        setMessage({ type: "error", text: info.error });
        return;
      }
      if (!info.invoiceCount) {
        updateRow(key, { reading: false, readInfo: "No invoice or requisition number could be read. For SIL, enter the PRQ number manually." });
        return;
      }
      const invoices = new Map((info.invoices || []).map((invoice) => [invoice.invoiceNo, { ...invoice, billType: "" }]));
      const patch = { reading: false, invoices: [...invoices.values()] };
      if (info.invoiceDate) patch.workDate = info.invoiceDate;
      const companyId = info.companyId ? String(info.companyId) : "";
      if (companyId) {
        Object.assign(patch, { companyId, marketingStaffId: "", area: "", assignTo: "" });
        loadCompanyData(companyId);
      }
      patch.readInfo = [
        `${info.invoiceCount} invoice(s)`,
        info.invoiceDate ? showIsoDate(info.invoiceDate) : "",
        info.companyName || "",
        info.marketingStaffName || (info.salesman ? `salesman "${info.salesman}" not matched` : ""),
      ].filter(Boolean).join(" · ");
      updateRow(key, patch);
      if (companyId && info.marketingStaffId) handleMarketingChange(key, String(info.marketingStaffId), companyId);
    } catch (error) {
      updateRow(key, { reading: false, uploadedDocument: null, readInfo: "" });
      setMessage({ type: "error", text: error.message || "The invoice PDF could not be read." });
    }
  };

  const addRow = () => setRows((prev) => [...prev, newRow(uploadMode)]);
  const removeRow = (key) => setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));

  const handleClose = () => {
    setRows([newRow(uploadMode)]);
    setMessage({ type: "", text: "" });
    onClose();
  };

  const handleSave = async () => {
    const incomplete = rows.findIndex((r) => !r.workDate || !r.type || (!r.requisitions.length
      && (!r.companyId || !r.marketingStaffId || !r.area || (!uploadMode && !(r.assignTo || defaultAssignee)))));
    if (incomplete !== -1) {
      setMessage({ type: "error", text: `Row ${incomplete + 1}: ${uploadMode ? "please fill Date, Company, Marketing Person and Area." : "please fill Date, Type, Company, Marketing Person, Area and Assign To."}` });
      return;
    }
    const pastRow = rows.findIndex((row) => row.type === "add_sales" && (
      row.requisitions.length
        ? row.requisitions.some((entry) => outOfAddSalesRange(entry.requisitionDate, allowPastDates))
        : outOfAddSalesRange(row.workDate, allowPastDates)
    ));
    if (pastRow !== -1) {
      setMessage({ type: "error", text: `Row ${pastRow + 1}: ${addSalesRangeText(allowPastDates)}` });
      return;
    }
    if (rows.some((r) => r.reading)) {
      setMessage({ type: "error", text: "Wait until the invoice PDF has been read." });
      return;
    }
    const missingSource = uploadMode ? rows.findIndex((row) => !row.requisitions.length
      && (isSil(row) ? !row.requisitionNumber.trim() : !isPdfFile(row.invoiceFile))) : -1;
    if (missingSource >= 0) {
      setMessage({ type: "error", text: `Row ${missingSource + 1}: ${isSil(rows[missingSource]) ? "enter the SIL requisition number." : "upload an invoice PDF."}` });
      return;
    }
    const missingBillTypes = (row) => {
      if (row.requisitions.length) return row.requisitions.filter((entry) => !entry.billType).length;
      if (isSil(row)) return row.billType ? 0 : 1;
      return row.invoices.filter((invoice) => !invoice.billType).length;
    };
    const notChosen = uploadMode ? rows.findIndex((row) => missingBillTypes(row) > 0) : -1;
    if (notChosen >= 0) {
      const count = missingBillTypes(rows[notChosen]);
      setMessage({ type: "error", text: `Row ${notChosen + 1}: choose Cash or Credit for ${count} bill${count === 1 ? "" : "s"}.` });
      return;
    }
    setSaving(true);
    const submitted = new Set();
    const submittedRequisitions = new Set();
    try {
      for (const row of rows) {
        let uploadedDocument = row.uploadedDocument || null;
        // The server accepts an upload signature for one hour: upload again when it is older.
        if (uploadedDocument && Date.now() / 1000 - Number(uploadedDocument.uploadTimestamp) > 50 * 60) uploadedDocument = null;
        if (row.invoiceFile && !uploadedDocument) {
          uploadedDocument = await uploadInvoiceFile(row.invoiceFile);
        }
        for (const entry of row.requisitions.length ? row.requisitions : [row]) {
          const form = new FormData();
          form.append("workDate", entry.requisitionDate || row.workDate);
          form.append("type", row.type);
          form.append("companyId", entry.companyId);
          form.append("marketingStaffId", entry.marketingStaffId);
          form.append("area", entry.area);
          if (!uploadMode) form.append("assignTo", row.assignTo || defaultAssignee);
          form.append("remarks", row.remarks);
          if (row.requisitions.length || isSil(row)) form.append("requisitionNumber", entry.requisitionNumber.trim());
          if (row.requisitions.length || isSil(row)) form.append("billType", entry.billType);
          else if (uploadMode) form.append("billTypes", JSON.stringify(Object.fromEntries(row.invoices.map((invoice) => [invoice.invoiceNo, invoice.billType]))));
          if (uploadedDocument) Object.entries(uploadedDocument).forEach(([key, value]) => form.append(key, value));
          const path = uploadMode ? "document-assignments/invoice-upload" : "document-assignments";
          const response = await fetch(`${API}/staff/${path}`, { method: "POST", headers: authHeaders(), body: form });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const detail = data.error || (response.status === 413 ? "The server rejected this file size. Keep the invoice under 19 MB." : "Unable to assign document.");
            throw new Error(entry.requisitionNumber ? `${entry.requisitionNumber}: ${detail}` : detail);
          }
          if (row.requisitions.length) submittedRequisitions.add(entry.requisitionNumber);
        }
        submitted.add(row.key);
      }
      if (!uploadMode) {
        const response = await fetch(`${API}/staff/document-assignments`, { headers: authHeaders() });
        setAssignments(response.ok ? await response.json() : []);
      }
      setRows([newRow(uploadMode)]);
      setMessage({ type: "success", text: uploadMode ? `${rows.length} upload(s) submitted. Track approval and stock in Report → Invoice Report.` : `${rows.length} document assignment(s) submitted.` });
    } catch (error) {
      if (submitted.size || submittedRequisitions.size) setRows((previous) => previous
        .filter((row) => !submitted.has(row.key))
        .map((row) => ({ ...row, requisitions: row.requisitions.filter((entry) => !submittedRequisitions.has(entry.requisitionNumber)) })));
      setMessage({ type: "error", text: error.message || "Unable to assign documents." });
    }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="lg">
      <DialogTitle sx={{ fontSize: "1rem", fontWeight: 600, px: 2, py: 1.5, display: "flex", alignItems: "center", gap: 1 }}>
        <Icon>{uploadMode ? "upload_file" : "assignment_ind"}</Icon> {uploadMode ? "Upload Invoice" : "Assign"}
      </DialogTitle>
      <DialogContent dividers>
        {uploadMode && (
          <MDTypography variant="caption" display="block" sx={{ mb: 1.5 }}>
            Upload an invoice PDF or a SIL requisition PDF, choose Cash or Credit for each bill in the list, then Submit. Sales are added only after you submit. SIL bills wait for requisition approval and available stock.
          </MDTypography>
        )}
        <TableContainer component={Paper} sx={{ boxShadow: "none", border: "1px solid #e5e7eb" }}>
          <Table size="small">
            <TableHead sx={{ display: "table-header-group" }}>
              <TableRow>
                <TableCell sx={headCellSx}>Date</TableCell>
                {!uploadMode && <TableCell sx={headCellSx}>Type</TableCell>}
                <TableCell sx={headCellSx}>Company</TableCell>
                <TableCell sx={headCellSx}>Marketing Person</TableCell>
                <TableCell sx={headCellSx}>Area</TableCell>
                <TableCell sx={headCellSx}>Invoice</TableCell>
                {!uploadMode && <TableCell sx={headCellSx}>Assign To</TableCell>}
                <TableCell sx={headCellSx}>Remarks</TableCell>
                <TableCell sx={{ ...headCellSx, width: 48 }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => {
                const companyMarketing = row.companyId ? staffByCompany[row.companyId] : null;
                const areas = row.marketingStaffId ? areasByStaff[`${row.marketingStaffId}:${row.companyId}`] : null;
                const marketingStaff = staffByCompany.all || [];
                const grouped = row.requisitions.length > 0;
                const groupLabel = (field) => [...new Set(row.requisitions.map((entry) => entry[field]).filter(Boolean))].join(", ") || "—";
                const requisitionDates = [...new Set(row.requisitions.map((entry) => entry.requisitionDate))];
                const billItems = grouped
                  ? row.requisitions.map((entry) => ({
                    ...entry, id: entry.requisitionNumber, date: showIsoDate(entry.requisitionDate), note: entry.requisitionStatus,
                  }))
                  : isSil(row) ? [] : row.invoices.map((invoice) => ({ ...invoice, id: invoice.invoiceNo, date: showIsoDate(invoice.date) }));
                const setBillTypes = (ids, billType) => updateRow(row.key, grouped
                  ? { requisitions: row.requisitions.map((entry) => (ids.includes(entry.requisitionNumber) ? { ...entry, billType } : entry)) }
                  : { invoices: row.invoices.map((invoice) => (ids.includes(invoice.invoiceNo) ? { ...invoice, billType } : invoice)) });
                return (
                  <Fragment key={row.key}>
                  <TableRow>
                    <TableCell sx={cellSx}>{grouped
                      ? (requisitionDates.length === 1 ? showIsoDate(requisitionDates[0]) : `${requisitionDates.length} requisition dates`)
                      : <input aria-label="Assignment date" type="date" value={row.workDate} min={row.type === "add_sales" && !allowPastDates ? todayIso() : undefined} max={row.type === "add_sales" ? lastAddSalesDay() : undefined} onChange={(e) => {
                      const value = e.target.value;
                      // A typed date can skip the calendar's limit: Add Sales takes today + 2 days only.
                      if (row.type === "add_sales" && outOfAddSalesRange(value, allowPastDates)) {
                        setMessage({ type: "error", text: addSalesRangeText(allowPastDates) });
                        return;
                      }
                      updateRow(row.key, { workDate: value });
                    }} style={{ height: 36, border: "1px solid #c8cdd2", borderRadius: 4, padding: "0 8px" }} />}</TableCell>
                    {!uploadMode && <TableCell sx={cellSx}>
                      <Select
                        value={row.type}
                        displayEmpty
                        onChange={(e) => updateRow(row.key, { type: e.target.value })}
                        sx={selectSx}
                      >
                        <MenuItem value="" disabled>Select type</MenuItem>
                        {TYPE_OPTIONS.map((opt) => (
                          <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                        ))}
                      </Select>
                    </TableCell>}
                    <TableCell sx={cellSx}>
                      {grouped ? groupLabel("companyName") : <Select
                        value={row.companyId}
                        displayEmpty
                        onChange={(e) => handleCompanyChange(row.key, e.target.value)}
                        sx={selectSx}
                      >
                        <MenuItem value="" disabled>Choose company</MenuItem>
                        {companies.map((c) => (
                          <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>
                        ))}
                      </Select>}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      {grouped ? groupLabel("marketingStaffName") : <Select
                        value={row.marketingStaffId}
                        displayEmpty
                        disabled={!row.companyId}
                        onChange={(e) => handleMarketingChange(row.key, e.target.value)}
                        sx={selectSx}
                      >
                        <MenuItem value="" disabled>
                          {!row.companyId ? "Choose company first" : !companyMarketing ? "Loading..." : "Select marketing person"}
                        </MenuItem>
                        {(companyMarketing || []).map((s) => (
                          <MenuItem key={s.id} value={String(s.id)}>{s.name}</MenuItem>
                        ))}
                        {companyMarketing && companyMarketing.length === 0 && (
                          <MenuItem value="" disabled>No marketing staff for this company</MenuItem>
                        )}
                      </Select>}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      {grouped ? groupLabel("area") : <Select
                        value={row.area}
                        displayEmpty
                        disabled={!row.marketingStaffId}
                        onChange={(e) => updateRow(row.key, { area: e.target.value })}
                        sx={selectSx}
                      >
                        <MenuItem value="" disabled>
                          {!row.marketingStaffId ? "Choose marketing person first" : !areas ? "Loading..." : "Select area"}
                        </MenuItem>
                        {(areas || []).map((name) => (
                          <MenuItem key={name} value={name}>{name}</MenuItem>
                        ))}
                        {areas && areas.length === 0 && (
                          <MenuItem value="" disabled>No areas for this person</MenuItem>
                        )}
                      </Select>}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      {!grouped && isSil(row) && (
                        <TextField size="small" label="SIL requisition no." value={row.requisitionNumber}
                          onChange={(e) => updateRow(row.key, { requisitionNumber: e.target.value })}
                          helperText="Billing starts after approval. PDF optional." sx={{ minWidth: 180, mb: 1 }} />
                      )}
                      {!grouped && isSil(row) && (
                        <Select value={row.billType} displayEmpty inputProps={{ "aria-label": "Cash or Credit" }}
                          onChange={(e) => updateRow(row.key, { billType: e.target.value })} sx={{ ...selectSx, mb: 1 }}>
                          <MenuItem value="" disabled>Cash or Credit *</MenuItem>
                          {BILL_TYPE_OPTIONS.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
                        </Select>
                      )}
                      <MDButton component="label" variant="outlined" color="info" size="small" sx={{ whiteSpace: "nowrap" }}>
                        <Icon sx={{ mr: 0.5 }}>upload_file</Icon> {row.invoiceFile ? "Replace PDF" : "Upload invoice"}
                        <input
                          hidden
                          type="file"
                          accept={uploadMode ? "application/pdf,.pdf" : "image/*,application/pdf"}
                          disabled={row.reading}
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            if (file && file.size > MAX_DOCUMENT_SIZE) {
                              setMessage({ type: "error", text: "Document must not be larger than 19 MB." });
                              e.target.value = "";
                              return;
                            }
                            updateRow(row.key, { invoiceFile: file, uploadedDocument: null, readInfo: "", requisitions: [], invoices: [] });
                            e.target.value = ""; // the same file can be chosen again after a cancelled upload
                            if (file && uploadMode) readInvoice(row.key, file);
                          }}
                        />
                      </MDButton>
                      {row.invoiceFile && (
                        <MDTypography variant="caption" display="block" color="text" sx={{ mt: 0.5, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {row.invoiceFile.name}
                        </MDTypography>
                      )}
                      {row.reading && (
                        <MDTypography variant="caption" display="block" color="info" sx={{ mt: 0.25 }}>Reading the PDF…</MDTypography>
                      )}
                      {!row.reading && row.readInfo && (
                        <MDTypography variant="caption" display="block" sx={{ mt: 0.25, maxWidth: 200, color: "#0f766e", whiteSpace: "normal" }}>
                          From PDF: {row.readInfo}
                        </MDTypography>
                      )}
                    </TableCell>
                    {!uploadMode && <TableCell sx={cellSx}>
                      <Select
                        value={row.assignTo || defaultAssignee}
                        displayEmpty
                        onChange={(e) => updateRow(row.key, { assignTo: e.target.value })}
                        sx={selectSx}
                      >
                        <MenuItem value="" disabled>Select person</MenuItem>
                        <MenuItem value="" disabled>Select staff member</MenuItem>
                        {!staffByCompany.all && <MenuItem value="" disabled>Loading staff…</MenuItem>}
                        <ListSubheader>Staff</ListSubheader>
                        {marketingStaff.map((s) => (
                          <MenuItem key={`st-${s.id}`} value={`staff:${s.id}`}>{s.name}</MenuItem>
                        ))}
                        <ListSubheader>Delivery boys</ListSubheader>
                        {deliveryBoys.map((person) => <MenuItem key={`db-${person.id}`} value={`delivery_boy:${person.id}`}>{person.name}</MenuItem>)}
                      </Select>
                    </TableCell>}
                    <TableCell sx={cellSx}>
                      <TextField
                        size="small"
                        multiline
                        maxRows={3}
                        placeholder="Add remarks"
                        value={row.remarks}
                        inputProps={{ maxLength: 500, "aria-label": "Remarks" }}
                        onChange={(e) => updateRow(row.key, { remarks: e.target.value })}
                        sx={{ minWidth: 170 }}
                      />
                    </TableCell>
                    <TableCell sx={cellSx}>
                      <Tooltip title="Remove row">
                        <span>
                          <IconButton size="small" disabled={rows.length === 1} onClick={() => removeRow(row.key)}>
                            <Icon fontSize="small">delete</Icon>
                          </IconButton>
                        </span>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                  {uploadMode && billItems.length > 0 && (
                    <TableRow>
                      <TableCell colSpan={7} sx={{ pt: 0, pb: 2 }}>
                        <BillTypeList items={billItems} label={grouped ? "SIL requisition" : "invoice"} onChange={setBillTypes} disabled={saving} />
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        {!uploadMode && <>
        <MDBox mt={2} mb={1} display="flex" alignItems="center" justifyContent="space-between">
          <MDTypography variant="h6" fontWeight="medium" color="dark">Assigned documents</MDTypography>
          <MDBox display="flex" gap={0.75} flexWrap="wrap" justifyContent="flex-end">
            {["assigned", "done", "cancelled"].map((key) => {
              const count = assignments.filter((a) => (a.status || "assigned") === key).length;
              return <Chip key={key} size="small" variant="outlined" color={ASSIGNMENT_STATUS[key].color} label={`${ASSIGNMENT_STATUS[key].label} ${count}`} sx={{ fontWeight: 600 }} />;
            })}
            <Chip size="small" label={`${assignments.length} total`} sx={{ fontWeight: 600, bgcolor: "#eef2ff", color: "#3949ab" }} />
          </MDBox>
        </MDBox>
        <TableContainer component={Paper} sx={{ width: "100%", boxSizing: "border-box", boxShadow: "none", border: "1px solid #e1e6ef", borderRadius: "12px", maxHeight: 240, overflowX: "auto" }}>
          {assignments.length ? <Table size="small" stickyHeader sx={{ width: "100%", minWidth: 980, tableLayout: "fixed", "& td": { verticalAlign: "middle" } }}>
            <colgroup>{["6%", "10%", "16%", "15%", "14%", "13%", "13%", "13%"].map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
            <TableHead sx={{ display: "table-header-group", padding: 0 }}><TableRow>{["Sr. No.", "Date", "Document", "Company / Area", "Marketing person", "Assigned to", "Remarks", "Status"].map((label) => <TableCell key={label} sx={{ ...headCellSx, position: "sticky", top: 0, zIndex: 1, whiteSpace: "nowrap" }}>{label}</TableCell>)}</TableRow></TableHead>
            <TableBody>{assignments.map((item, index) => <TableRow key={item.id} hover>
              <TableCell sx={{ py: 1.25, whiteSpace: "nowrap", color: "#6b7280" }}>{index + 1}</TableCell>
              <TableCell sx={{ py: 1.25, whiteSpace: "nowrap" }}>{String(item.work_date).slice(0, 10)}</TableCell>
              <TableCell sx={{ py: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.document_name ? <a href="#view" title={item.document_name} onClick={(e) => { e.preventDefault(); viewAssignmentFile("admin", item.id).catch((err) => setMessage({ type: "error", text: err.message })); }} style={{ color: "#1976d2", fontWeight: 600 }}>{item.document_name}</a> : <MDTypography variant="caption" color="text">No invoice attached</MDTypography>}</TableCell>
              <TableCell sx={{ py: 1.25 }}>{item.company_name || "—"}{item.area ? ` · ${item.area}` : ""}</TableCell>
              <TableCell sx={{ py: 1.25 }}>{item.marketing_staff_name || "—"}</TableCell>
              <TableCell sx={{ py: 1.25 }}>{item.assignee_name || "—"}</TableCell>
              <TableCell sx={{ py: 1.25, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{item.remarks || "—"}</TableCell>
              <TableCell sx={{ py: 1.25 }}>
                <Chip size="small" label={(ASSIGNMENT_STATUS[item.status] || ASSIGNMENT_STATUS.assigned).label} color={(ASSIGNMENT_STATUS[item.status] || ASSIGNMENT_STATUS.assigned).color} />
                {item.status !== "assigned" && item.completed_at ? <MDTypography variant="caption" color="text" display="block" sx={{ mt: 0.5, fontSize: "0.68rem" }}>{formatDateTime(item.completed_at)}</MDTypography> : null}
                {item.status && item.status !== "assigned" ? (
                  <MDTypography component="a" href="#reopen" variant="caption" color="info" fontWeight="medium" display="inline-block" sx={{ mt: 0.25, fontSize: "0.7rem", cursor: "pointer" }}
                    onClick={(e) => { e.preventDefault(); reopenAssignment(item); }}>
                    Reopen
                  </MDTypography>
                ) : null}
              </TableCell>
            </TableRow>)}</TableBody>
          </Table> : <MDBox px={2} py={2.5} display="flex" alignItems="center" gap={1.5} sx={{ minHeight: 82, bgcolor: "#fafbfc" }}>
            <MDBox display="flex" alignItems="center" justifyContent="center" sx={{ width: 38, height: 38, flexShrink: 0, borderRadius: "50%", bgcolor: "#eef2ff", color: "#5263b8" }}><Icon>description</Icon></MDBox>
            <MDBox><MDTypography variant="button" fontWeight="medium" color="dark">No documents assigned yet</MDTypography><MDTypography variant="caption" display="block" color="text">Submitted documents and their status will appear here.</MDTypography></MDBox>
          </MDBox>}
        </TableContainer>
        </>}
        <MDBox mt={1.5} display="flex" justifyContent="space-between" alignItems="center" gap={2}>
          <MDButton variant="text" color="info" size="small" onClick={addRow}>
            <Icon sx={{ mr: 0.5 }}>add</Icon> Add row
          </MDButton>
          {message.text && (
            <MDTypography variant="button" color={message.type === "error" ? "error" : "success"} fontWeight="medium">
              {message.text}
            </MDTypography>
          )}
        </MDBox>
      </DialogContent>
      <DialogActions>
      <MDButton color="dark" variant="outlined" onClick={handleClose}>Close</MDButton>
        <MDButton color="info" variant="gradient" disabled={saving} onClick={handleSave}>{saving ? "Submitting…" : uploadMode ? "Submit" : "Submit assignment"}</MDButton>
      </DialogActions>
    </Dialog>
  );
}

AssignDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  uploadMode: PropTypes.bool,
  allowPastDates: PropTypes.bool,
  companies: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]), name: PropTypes.string })),
};

AssignDialog.defaultProps = { companies: [], uploadMode: false, allowPastDates: false };

export default AssignDialog;
