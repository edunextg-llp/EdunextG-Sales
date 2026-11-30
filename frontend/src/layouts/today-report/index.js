import { useEffect, useMemo, useState } from "react";
import { useAuth } from "context/AuthContext";
import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import { downloadWorkbook } from "utils/downloadSalesExcel";

const API = process.env.REACT_APP_API_URL;
const today = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (value) => currency.format(Number(value) || 0);
const modes = [["cash", "Cash"], ["cheque", "Cheque"], ["upi", "UPI"]];
const collectionFields = [["total", "Total collected"], ...modes];
const assigneeKey = (bill) => bill.delivery_staff_id
  ? `staff-${bill.delivery_staff_id}` : `delivery-${bill.delivery_boy_id}`;
const assigneeRole = (bill) => bill.delivery_staff_id ? "Marketing staff" : "Delivery boy";
const assigneeLabel = (bill) => bill.delivery_boy_name || `${assigneeRole(bill)} #${bill.delivery_staff_id || bill.delivery_boy_id}`;

const isPaid = (bill) => Number(bill.balance_amount) <= 0 && Number(bill.paid_amount) > 0;
const isCredit = (bill) => !isPaid(bill) && (Number(bill.credit_count) > 0 || bill.payment_mode === "credit");

function paymentStatus(bill) {
  if (isPaid(bill)) return "Paid";
  if (isCredit(bill)) return Number(bill.paid_amount) > 0 ? "Partial payment · Credit" : "Credit";
  return Number(bill.paid_amount) > 0 ? "Partial payment" : "Unpaid";
}

// Colour-coded report status, like the Bill Report: [label, background, text colour, description]
const statuses = [
  ["Delivered · Paid", "#18810a", "#ffffff", "Delivered and fully paid"],
  ["Delivered · Credit", "#f5cf59", "#713f12", "Delivered on credit; balance pending"],
  ["Delivered · Partial", "#0f766e", "#ffffff", "Delivered; part payment collected"],
  ["Delivered · Unpaid", "#995700", "#ffffff", "Delivered; payment not updated"],
  ["Returned", "#f18b61", "#7c2d12", "Material returned"],
  ["Cancelled", "#dc2626", "#ffffff", "Bill cancelled"],
  ["Out for delivery", "#e456db", "#4a044e", "On the way to the outlet"],
  ["Assigned", "#0794c7", "#ffffff", "Assigned or packed, not yet out"],
  ["Suspense", "#fa5a5c", "#7f1d1d", "Bill is in suspense"],
];
function getStatus(bill) {
  if (Number(bill.in_suspense) === 1) return 8;
  if (bill.packaging_status === "cancelled") return 5;
  if (bill.packaging_status === "returned") return 4;
  if (bill.packaging_status === "out_for_delivery") return 6;
  if (bill.packaging_status === "delivered") {
    if (isPaid(bill)) return 0;
    if (isCredit(bill)) return 1;
    return Number(bill.paid_amount) > 0 ? 2 : 3;
  }
  return 7;
}
const paymentBadge = {
  Paid: "bg-emerald-100 text-emerald-900",
  Credit: "bg-amber-200 text-amber-950 ring-1 ring-amber-400",
  "Partial payment · Credit": "bg-amber-200 text-amber-950 ring-1 ring-amber-400",
  "Partial payment": "bg-teal-100 text-teal-900",
  Unpaid: "bg-slate-100 text-slate-700",
};

export default function TodayReport() {
  const { token } = useAuth();
  const [date, setDate] = useState(today);
  const [reload, setReload] = useState(0);
  const [assignee, setAssignee] = useState("");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    setReport(null);
    setError("");
    setExportError("");
    if (!date || !token) return undefined;
    fetch(`${API}/staff/reports/today?${new URLSearchParams({ date })}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: request.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Unable to load Today Report.");
        if (!request.signal.aborted) setReport({ ...body, date });
      })
      .catch((err) => {
        if (!request.signal.aborted) setError(err.message);
      });
    return () => request.abort();
  }, [date, reload, token]);

  const staff = useMemo(() => {
    const names = new Map();
    for (const bill of report?.bills || []) {
      names.set(assigneeKey(bill), `${assigneeLabel(bill)} · ${assigneeRole(bill)}`);
    }
    return [...names].sort((left, right) => left[1].localeCompare(right[1]));
  }, [report]);
  const [statusFilter, setStatusFilter] = useState("all");
  const assigneeBills = (report?.bills || []).filter((bill) => !assignee || assigneeKey(bill) === assignee);
  const statusCounts = statuses.map(() => 0);
  let creditCount = 0;
  assigneeBills.forEach((bill) => {
    statusCounts[getStatus(bill)] += 1;
    if (isCredit(bill)) creditCount += 1;
  });
  const bills = assigneeBills.filter((bill) => statusFilter === "all"
    || (statusFilter === "credit" ? isCredit(bill) : String(getStatus(bill)) === statusFilter));

  const exportExcel = async () => {
    if (report?.date !== date || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      const assigned = workbook.addWorksheet("Assigned Bills", { views: [{ state: "frozen", ySplit: 1 }] });
      const amountFormat = "#,##0.00";
      assigned.columns = [
        { header: "Sr No", width: 8 },
        { header: "Date", width: 14 },
        { header: "Bill", width: 22 },
        { header: "Company", width: 26 },
        { header: "Outlet", width: 30 },
        { header: "Assigned to", width: 24 },
        { header: "Role", width: 19 },
        { header: "Delivery status", width: 22 },
        { header: "Payment status", width: 26 },
        ...[...modes.map(([, label]) => label), "Collected on date", "Balance due"]
          .map((header) => ({ header, width: 20, style: { numFmt: amountFormat } })),
      ];
      assigned.addRows(bills.map((bill, index) => [
        index + 1, date, String(bill.invoice_number || bill.sticker_number || `#${bill.id}`),
        bill.company_name || "", bill.outlet_name || "", assigneeLabel(bill), assigneeRole(bill),
        statuses[getStatus(bill)][0], paymentStatus(bill), ...modes.map(([key]) => Number(bill.collections[key]) || 0),
        Number(bill.collections.total) || 0, Number(bill.balance_amount) || 0,
      ]));
      bills.forEach((bill, index) => {
        const [, background, text] = statuses[getStatus(bill)];
        const cell = assigned.getRow(index + 2).getCell(8);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${background.slice(1)}` } };
        cell.font = { bold: true, color: { argb: `FF${text.slice(1)}` } };
        if (isCredit(bill)) {
          const paymentCell = assigned.getRow(index + 2).getCell(9);
          paymentCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } };
          paymentCell.font = { bold: true, color: { argb: "FF78350F" } };
        }
      });
      assigned.getRow(1).font = { bold: true };
      assigned.autoFilter = `A1:N${assigned.rowCount}`;

      const summary = workbook.addWorksheet("Daily Collections");
      summary.columns = [
        { header: "Date", width: 14 }, { header: "Payment mode", width: 23 },
        { header: "Amount (INR)", width: 18, style: { numFmt: amountFormat } },
      ];
      summary.addRows(collectionFields.map(([key, label]) => [date, label, Number(report.collections[key]) || 0]));
      summary.getRow(1).font = { bold: true };
      summary.addRow([]);
      summary.addRow(["Includes all collections recorded on the selected date."]);
      await downloadWorkbook(workbook, `Today_Report_${date}`);
    } catch {
      setExportError("Unable to download Today Report. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <main className="py-6 text-slate-800">
        <header className="mb-5">
          <h1 className="m-0 text-2xl font-bold">Today Report</h1>
          <p className="m-0 mt-1 text-sm text-slate-500">Bill assignments, delivery progress, and collections by date.</p>
        </header>
        <div className="mb-5 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Report date
            <input type="date" className="input input-sm" value={date} onChange={(event) => {
              setDate(event.target.value);
              setAssignee("");
              setStatusFilter("all");
            }} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Assigned to
            <select className="select select-sm" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
              <option value="">All assigned staff</option>
              {staff.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-outline btn-sm" disabled={!date} onClick={() => {
            setAssignee("");
            setReload((value) => value + 1);
          }}>Refresh</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={report?.date !== date || exporting} onClick={exportExcel}>
            {exporting ? "Preparing Excel…" : "Download Excel"}
          </button>
        </div>

        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        {exportError && <p role="alert" className="text-sm font-medium text-red-700">{exportError}</p>}
        {!date && <p className="text-sm text-slate-500">Choose a report date.</p>}
        {date && !report && !error && <p role="status" className="text-sm text-slate-500">Loading Today Report…</p>}
        {report && (
          <>
            <section className="mb-5" aria-labelledby="collection-heading">
              <h2 id="collection-heading" className="m-0 text-lg font-bold">Collections</h2>
              <p className="mb-3 mt-1 text-xs text-slate-500">All payments recorded on the selected date, including payments on earlier bills.</p>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {collectionFields.map(([key, label]) => (
                  <div key={key} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                    <dt className="text-sm text-slate-600">{label}</dt>
                    <dd className="m-0 mt-1 text-lg font-bold tabular-nums">{money(report.collections[key])}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-label="Status guide">
              <h2 className="col-span-full m-0 mb-1 text-sm font-semibold text-slate-600">Status guide · bill counts (click to filter)</h2>
              {statuses.map(([label, color, , description], index) => {
                const active = statusFilter === String(index);
                return (
                  <button key={label} type="button" title={description} aria-pressed={active}
                    onClick={() => setStatusFilter(active ? "all" : String(index))}
                    className={`flex items-center gap-2 rounded-lg border bg-white p-3 text-left shadow-sm transition hover:border-slate-400 hover:shadow ${active ? "border-blue-500 ring-2 ring-blue-200" : "border-slate-200"}`}>
                    <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700">{label}</span>
                    <strong className="text-lg text-slate-900">{statusCounts[index]}</strong>
                  </button>
                );
              })}
              <button type="button" title="All bills with credit and balance pending" aria-pressed={statusFilter === "credit"}
                onClick={() => setStatusFilter(statusFilter === "credit" ? "all" : "credit")}
                className={`flex items-center gap-2 rounded-lg border bg-amber-50 p-3 text-left shadow-sm transition hover:border-amber-500 hover:shadow ${statusFilter === "credit" ? "border-blue-500 ring-2 ring-blue-200" : "border-amber-300"}`}>
                <span className="size-3 shrink-0 rounded-full bg-amber-500" />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-amber-900">All credit bills</span>
                <strong className="text-lg text-amber-950">{creditCount}</strong>
              </button>
            </section>
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" aria-labelledby="assigned-heading">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 id="assigned-heading" className="m-0 text-lg font-bold">Assigned bills ({bills.length})</h2>
              </div>
              {bills.length ? (
                <div className="overflow-x-auto">
                  <table className="table table-sm">
                    <thead><tr>
                      <th scope="col" className="w-12 text-center">Sr No</th><th scope="col">Bill</th><th scope="col">Company</th><th scope="col">Outlet</th><th scope="col">Assigned to</th>
                      <th scope="col">Delivery status</th><th scope="col">Payment status</th>
                      <th scope="col" className="text-right">Collected on date</th>
                      <th scope="col" className="text-right">Balance due</th>
                    </tr></thead>
                    <tbody>
                      {bills.map((bill, index) => {
                        const [statusLabel, statusColor, statusText] = statuses[getStatus(bill)];
                        const payment = paymentStatus(bill);
                        return (
                        <tr key={bill.id} style={{ backgroundColor: `${statusColor}22` }}>
                          <td className="text-center tabular-nums">{index + 1}</td>
                          <th scope="row" className="whitespace-nowrap font-semibold">
                            {bill.invoice_number || bill.sticker_number || `#${bill.id}`}
                          </th>
                          <td>{bill.company_name || "—"}</td>
                          <td>{bill.outlet_name || "—"}</td>
                          <td>{assigneeLabel(bill)}<span className="block text-xs text-slate-500">{assigneeRole(bill)}</span></td>
                          <td>
                            <span className="inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold"
                              style={{ backgroundColor: statusColor, color: statusText }}>{statusLabel}</span>
                          </td>
                          <td>
                            <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${paymentBadge[payment]}`}>{payment}</span>
                          </td>
                          <td className="whitespace-nowrap text-right tabular-nums">
                            {money(bill.collections.total)}
                            {modes.map(([key, label]) => bill.collections[key] !== 0 && (
                              <span key={key} className="block text-xs text-slate-500">{label} {money(bill.collections[key])}</span>
                            ))}
                          </td>
                          <td className="whitespace-nowrap text-right tabular-nums">{money(bill.balance_amount)}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : <p className="m-0 p-4 text-sm text-slate-500">No assigned bills for this selection.</p>}
            </section>
          </>
        )}
      </main>
    </DashboardLayout>
  );
}
