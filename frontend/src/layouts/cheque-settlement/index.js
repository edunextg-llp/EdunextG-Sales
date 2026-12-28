// Payment > Cheque Settlement: collected cheques wait here, on the outlet's credit, until the bank
// clears them (Settle) or returns them (Bounce, with an optional bank charge).
import { useCallback, useEffect, useRef, useState } from "react";

import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import Footer from "examples/Footer";
import { useAuth } from "context/AuthContext";
import { ROWS_PER_PAGE } from "utils/tablePagination";
import { Badge, Card, Field, Icon, Modal, Notice, PageHeader, Pagination, SearchBox, Segmented, Spinner, StatBox, btn, fieldClass, td, th } from "components/tw";

const API = process.env.REACT_APP_API_URL;
const TABS = [["pending", "Pending"], ["settled", "Settled"], ["bounced", "Bounced"]];
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const money = (value) => `₹${(Number(value) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const showDate = (value) => (value ? value.split("-").reverse().join("-") : "—");
const DATE_LABEL = { pending: "Collected", settled: "Settled", bounced: "Bounced" };

function ChequeSettlement() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [page, setPage] = useState(1);
  // { type: "settle" | "bounce", row, date, reason, charge }
  const [action, setAction] = useState(null);
  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    latest.current += 1;
    const request = latest.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ status });
      if (search.trim()) params.set("search", search.trim());
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);
      const response = await fetch(`${API}/staff/cheque-settlements?${params.toString()}`);
      const body = await response.json().catch(() => ({}));
      if (request !== latest.current) return;
      if (!response.ok) throw new Error(body.error || "Unable to load cheques.");
      setRows(body);
      setError("");
    } catch (err) {
      if (request !== latest.current) return;
      setRows([]);
      setError(err.message);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [status, search, fromDate, toDate]);

  useEffect(() => {
    setPage(1);
    const timer = setTimeout(load, 300);
    return () => clearTimeout(timer);
  }, [load]);

  const openAction = (type, row) => {
    setActionError("");
    setAction({ type, row, date: today(), reason: "", charge: "" });
  };

  const submit = async () => {
    if (saving) return;
    const { type, row, date, reason, charge } = action;
    if (type === "bounce" && !reason.trim()) {
      setActionError("Enter the bounce reason.");
      return;
    }
    setSaving(true);
    setActionError("");
    try {
      const path = row.id ? `${row.id}/${type}` : `payments/${row.payment_id}/${type}`;
      const response = await fetch(`${API}/staff/cheque-settlements/${path}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(type === "settle" ? { settledDate: date } : { bouncedDate: date, reason: reason.trim(), charge }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Unable to save.");
      setMessage(body.message);
      setAction(null);
      load();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const visible = rows.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE);
  const isBounce = action?.type === "bounce";
  const chargeAmount = Number(action?.charge) || 0;

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <div className="py-4 font-[Poppins,Roboto,sans-serif] text-slate-700">
        <PageHeader
          title="Cheque Settlement"
          description="Collected cheques stay on the outlet's credit until you settle them here. If the bank returns a cheque, mark it bounced."
          actions={<StatBox label={`${rows.length} cheque${rows.length === 1 ? "" : "s"}`} value={money(total)} icon="payments" />}
        />
        {message && <Notice tone="success" className="mb-4" onClose={() => setMessage("")}>{message}</Notice>}
        {error && <Notice tone="error" className="mb-4">{error}</Notice>}
        <Card>
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-4 py-3">
            <Segmented options={TABS} value={status} onChange={(value) => { setRows([]); setStatus(value); }} label="Cheque status" />
            <SearchBox value={search} onChange={setSearch} placeholder="Outlet, invoice, sale ID or cheque no" className="w-full max-w-sm" />
            <Field label={`${DATE_LABEL[status]} from`} width="w-40"><input type="date" className={fieldClass} value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} /></Field>
            <Field label={`${DATE_LABEL[status]} to`} width="w-40"><input type="date" className={fieldClass} value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} /></Field>
            {loading && <Spinner className="mb-2 size-5" />}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead className="bg-slate-50">
                <tr>
                  <th className={th}>Outlet</th><th className={th}>Invoice</th><th className={th}>Cheque</th>
                  <th className={`${th} text-right`}>Amount</th><th className={th}>Collected</th>
                  <th className={th}>{status === "pending" ? "Status" : DATE_LABEL[status]}</th>
                  {status !== "bounced" && <th className={th}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id ? `c${row.id}` : `p${row.payment_id}`} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className={td}>
                      <span className="block font-semibold text-slate-900">{row.outlet_name || "N/A"}</span>
                      <span className="block text-[11.5px] text-slate-500">{[row.outlet_erp_id, row.location_name].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className={td}>
                      {row.invoice_number || "N/A"}
                      <span className="block text-[11.5px] text-slate-500">BP{row.sale_id} · {row.company_name}</span>
                    </td>
                    <td className={td}>
                      {row.cheque_no || "N/A"}
                      <span className="block text-[11.5px] text-slate-500">Date: {showDate(row.cheque_date)}</span>
                    </td>
                    <td className={`${td} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900`}>{money(row.amount)}</td>
                    <td className={td}>
                      {showDate(row.collected_date)}
                      <span className="block text-[11.5px] text-slate-500">{row.collector_name || "N/A"}</span>
                    </td>
                    <td className={td}>
                      {status === "pending" && <Badge tone="amber">On credit</Badge>}
                      {status === "settled" && (
                        <>
                          {showDate(row.settled_date)}
                          <span className="block text-[11.5px] text-slate-500">{row.id ? row.settled_by_name || "N/A" : "Old cheque"}</span>
                        </>
                      )}
                      {status === "bounced" && (
                        <>
                          {showDate(row.bounced_date)}
                          <span className="block text-[12px] text-red-700">Reason: {row.bounce_reason}</span>
                          <span className="block text-[12px]">Bank charge: {row.bounce_charge > 0 ? money(row.bounce_charge) : "NA"}</span>
                          <span className="block text-[11.5px] text-slate-500">{row.bounced_by_name || "N/A"}</span>
                        </>
                      )}
                    </td>
                    {status !== "bounced" && (
                      <td className={td}>
                        <span className="inline-flex gap-2">
                          {status === "pending" && (
                            <button type="button" className={`${btn.primary} bg-emerald-600 hover:bg-emerald-700`} onClick={() => openAction("settle", row)}>
                              <Icon name="check" className="text-[17px]" />Settle
                            </button>
                          )}
                          <button type="button" className={btn.danger} onClick={() => openAction("bounce", row)}>
                            <Icon name="undo" className="text-[17px]" />Bounce
                          </button>
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
                {!rows.length && !loading && (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-[13px] text-slate-400">No {status} cheques found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {rows.length >= 1000 && <p className="m-0 px-4 py-2 text-[12px] text-amber-700">Showing the first 1000 cheques. Use search or dates to find others.</p>}
          <Pagination page={page} totalPages={Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE))} total={rows.length} onPageChange={setPage} limit={ROWS_PER_PAGE} />
        </Card>
      </div>

      <Modal
        open={Boolean(action)} locked={saving} onClose={() => setAction(null)}
        title={isBounce ? "Cheque bounced" : "Settle cheque"}
        actions={(
          <>
            <button type="button" className={btn.ghost} disabled={saving} onClick={() => setAction(null)}>Cancel</button>
            <button type="button" className={isBounce ? btn.danger : btn.primary} disabled={saving} onClick={submit}>
              {saving ? "Saving..." : isBounce ? "Mark bounced" : "Settle"}
            </button>
          </>
        )}
      >
        {action && (
          <div className="space-y-3">
            <p className="m-0 text-[13px]">
              <b>{action.row.outlet_name}</b> · {action.row.invoice_number}<br />
              Cheque {action.row.cheque_no || "N/A"} · <b>{money(action.row.amount)}</b> · collected {showDate(action.row.collected_date)}
            </p>
            <Field label={isBounce ? "Bounce date" : "Settlement date"} width="w-48" hint={isAdmin ? null : "Only Admin can use an earlier date."}>
              <input type="date" className={fieldClass} value={action.date} min={action.row.collected_date} max={today()} disabled={!isAdmin || saving} onChange={(e) => setAction({ ...action, date: e.target.value })} />
            </Field>
            {isBounce && (
              <>
                <Field label="Bounce reason" width="w-full">
                  <input type="text" maxLength={255} className={fieldClass} value={action.reason} disabled={saving} placeholder="e.g. Insufficient funds" onChange={(e) => { setActionError(""); setAction({ ...action, reason: e.target.value }); }} />
                </Field>
                <Field label="Bank charge (optional)" width="w-48" hint="Leave empty if NA.">
                  <input type="number" min="0" step="0.01" className={fieldClass} value={action.charge} disabled={saving} placeholder="NA" onChange={(e) => setAction({ ...action, charge: e.target.value })} />
                </Field>
              </>
            )}
            <Notice tone={isBounce ? "warning" : "info"}>
              {isBounce
                ? `${money(action.row.amount)}${chargeAmount > 0 ? ` + ${money(chargeAmount)} bank charge` : ""} will be on this outlet's credit. This cannot be undone.`
                : "The amount will come off the outlet's credit and show as a cheque payment in Collection and Update Payment."}
            </Notice>
            {actionError && <Notice tone="error">{actionError}</Notice>}
          </div>
        )}
      </Modal>
      <Footer />
    </DashboardLayout>
  );
}

export default ChequeSettlement;
