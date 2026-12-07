// Dashboard > Bills by Amount / Credit by Amount: the bills behind one bar of the range chart.
// Tailwind content inside an MUI Dialog shell (same pattern as the rest of the dashboard).
import { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import Dialog from "@mui/material/Dialog";
import { Icon, BILL_RANGE_LABELS, formatRs } from "./ui";

const API = process.env.REACT_APP_API_URL;

const STATUS_STYLES = {
  delivered: { label: "Delivered", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  out_for_delivery: { label: "Out for delivery", cls: "bg-blue-50 text-blue-700 ring-blue-600/20" },
  packing_done: { label: "Packed", cls: "bg-indigo-50 text-indigo-700 ring-indigo-600/20" },
  packing: { label: "Packing", cls: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  not_packing: { label: "Not packed", cls: "bg-slate-100 text-slate-600 ring-slate-500/20" },
  cancelled: { label: "Cancelled", cls: "bg-red-50 text-red-700 ring-red-600/20" },
};

const KIND_TEXT = {
  bill: { title: "Bills", amountLabel: "Bill amount", totalLabel: "Total value" },
  credit: { title: "Credit bills", amountLabel: "Credit due", totalLabel: "Total credit" },
};

function shortDate(value) {
  if (!value) return "-";
  const [y, m, d] = String(value).split("T")[0].split(" ")[0].split("-").map(Number);
  if (!y || !m || !d) return String(value);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-0.5 text-[15px] font-bold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}
Stat.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.node.isRequired, tone: PropTypes.string };
Stat.defaultProps = { tone: "text-slate-900" };

function BillRangeDialog({ open, kind, rangeKey, ranges, startDate, endDate, companyId, periodLabel, companyName, onClose }) {
  const [activeRange, setActiveRange] = useState(rangeKey);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const requestId = useRef(0);
  const text = KIND_TEXT[kind] || KIND_TEXT.bill;

  useEffect(() => {
    if (open) {
      setActiveRange(rangeKey);
      setSearch("");
    }
  }, [open, rangeKey]);

  useEffect(() => {
    if (!open || !activeRange) return;
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    setRows([]);
    const params = new URLSearchParams({ range: activeRange, kind });
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (companyId) params.set("companyId", companyId);
    fetch(`${API}/staff/reports/bills-by-range?${params.toString()}`, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => { if (id === requestId.current) setRows(Array.isArray(data) ? data : []); })
      .catch((err) => {
        console.error("Error fetching bills by range:", err);
        if (id === requestId.current) setError("Unable to load bills for this range. Please retry.");
      })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [open, activeRange, kind, startDate, endDate, companyId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => [row.invoice_number, row.sticker_number, row.outlet_name, row.location_name, row.staff_name]
      .some((v) => String(v || "").toLowerCase().includes(q)));
  }, [rows, search]);

  const stats = useMemo(() => {
    const total = filtered.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    const highest = filtered.reduce((max, row) => Math.max(max, Number(row.amount) || 0), 0);
    return { total, highest, average: filtered.length ? total / filtered.length : 0 };
  }, [filtered]);

  const rangeName = BILL_RANGE_LABELS[activeRange] || activeRange || "";
  const isCredit = kind === "credit";

  return (
    <Dialog
      open={open} onClose={onClose} fullWidth maxWidth="lg"
      PaperProps={{ sx: { borderRadius: "16px", m: 1.5, width: "calc(100% - 24px)", maxHeight: "calc(100% - 24px)" } }}
    >
      <div className="flex h-[calc(100vh-24px)] max-h-[900px] min-h-0 flex-col font-[Poppins,Roboto,sans-serif] text-slate-700">
        {/* Header */}
        <div className="flex shrink-0 items-start gap-3 border-b border-slate-200 px-5 py-4">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isCredit ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"}`}>
            <Icon name={isCredit ? "credit_card" : "receipt_long"} className="text-[22px]" />
          </span>
          <div className="min-w-0 grow">
            <h3 className="m-0 text-[16px] font-bold text-slate-900">{text.title} of Rs. {rangeName}</h3>
            <p className="m-0 mt-0.5 text-[12px] text-slate-500">{periodLabel} · {companyName}</p>
          </div>
          <button
            type="button" onClick={onClose} aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>

        <div className="shrink-0 space-y-3 px-5 pt-4">
          {/* Range tabs: switch range without closing */}
          <div className="flex flex-wrap gap-2">
            {ranges.map((r) => {
              const active = r.range_key === activeRange;
              return (
                <button
                  key={r.range_key} type="button" onClick={() => setActiveRange(r.range_key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold transition ${active
                    ? (isCredit ? "border-red-600 bg-red-600 text-white" : "border-blue-600 bg-blue-600 text-white")
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"}`}
                >
                  {BILL_RANGE_LABELS[r.range_key] || r.range_key}
                  <span className={`rounded-full px-1.5 text-[10.5px] tabular-nums ${active ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>{r.count}</span>
                </button>
              );
            })}
          </div>

          {/* Summary + search */}
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Stat label={search ? "Matching bills" : "Bills"} value={filtered.length.toLocaleString("en-IN")} />
            <Stat label={text.totalLabel} value={formatRs(stats.total)} tone={isCredit ? "text-red-600" : "text-blue-700"} />
            <Stat label="Average" value={formatRs(stats.average)} />
            <Stat label="Highest" value={formatRs(stats.highest)} />
          </div>

          <label className="relative block">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-slate-400" />
            <input
              type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no., sticker, outlet, location or staff"
              className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-[13px] text-slate-800 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </label>
        </div>

        {/* Table */}
        <div className="mx-5 mb-3 mt-3 min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200">
          {loading && (
            <div className="flex h-48 items-center justify-center gap-2 text-[13px] text-slate-500">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" /> Loading bills...
            </div>
          )}
          {!loading && error && <div className="flex h-48 items-center justify-center text-[13px] text-red-600">{error}</div>}
          {!loading && !error && filtered.length === 0 && (
            <div className="flex h-48 flex-col items-center justify-center gap-1 text-slate-400">
              <Icon name="search_off" className="text-[28px]" />
              <span className="text-[13px]">{search ? "No bills match your search" : "No bills in this range"}</span>
            </div>
          )}
          {!loading && !error && filtered.length > 0 && (
            <table className="w-full border-collapse text-[12.5px]">
              <thead className="sticky top-0 z-10 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2.5">#</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Date</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Invoice / Sticker</th>
                  <th className="px-3 py-2.5">Outlet</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Staff</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Status</th>
                  {isCredit && <th className="whitespace-nowrap px-3 py-2.5 text-right">Bill amount</th>}
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">{text.amountLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row, index) => {
                  const status = STATUS_STYLES[row.packaging_status] || { label: row.packaging_status || "-", cls: "bg-slate-100 text-slate-600 ring-slate-500/20" };
                  return (
                    <tr key={row.sale_id} className="transition hover:bg-blue-50/40">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-400">{index + 1}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{shortDate(row.sale_date)}</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <div className="font-semibold text-slate-800">{row.invoice_number || "-"}</div>
                        <div className="text-[11px] text-slate-500">{row.sticker_number || "No sticker"}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-800">{row.outlet_name || "-"}</div>
                        {row.location_name && <div className="text-[11px] text-slate-500">{row.location_name}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{row.staff_name || "-"}</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${status.cls}`}>{status.label}</span>
                      </td>
                      {isCredit && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-500">{formatRs(row.price)}</td>}
                      <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${isCredit ? "text-red-600" : "text-slate-900"}`}>{formatRs(row.amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 px-5 py-3">
          <span className="text-[12px] text-slate-500">
            Showing {filtered.length.toLocaleString("en-IN")} of {rows.length.toLocaleString("en-IN")} bills · highest first
          </span>
          <button
            type="button" onClick={onClose}
            className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}

BillRangeDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  kind: PropTypes.oneOf(["bill", "credit"]).isRequired,
  rangeKey: PropTypes.string,
  ranges: PropTypes.arrayOf(PropTypes.object).isRequired,
  startDate: PropTypes.string,
  endDate: PropTypes.string,
  companyId: PropTypes.string,
  periodLabel: PropTypes.string.isRequired,
  companyName: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
};
BillRangeDialog.defaultProps = { rangeKey: "", startDate: "", endDate: "", companyId: "" };

export default BillRangeDialog;
