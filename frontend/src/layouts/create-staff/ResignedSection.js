// Resigned employees: inactive company staff with their resign (handover) date, remarks,
// who took over, and their bills' totals (bills they sold, all time).
import { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";

import { Card, Icon, fieldClass, td, th } from "components/tw";

const API = process.env.REACT_APP_API_URL;
const rupees = (value) => `₹${(Number(value) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateLabel = (iso) => (iso ? iso.split("-").reverse().join("-") : "");

function ResignedSection({ refreshKey }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API}/staff/resigned`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load resigned employees.");
      setRows(Array.isArray(data) ? data : []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) => [row.name, row.company_name, row.contact_no, row.remarks, row.to_staff_name]
      .some((value) => String(value || "").toLowerCase().includes(term)));
  }, [rows, search]);

  const totals = useMemo(() => shown.reduce((sum, row) => ({
    bills: sum.bills + row.bill_count,
    billAmount: sum.billAmount + row.bill_amount,
    collected: sum.collected + row.collected_amount,
    credit: sum.credit + row.credit_amount,
    creditBills: sum.creditBills + row.credit_bills,
  }), { bills: 0, billAmount: 0, collected: 0, credit: 0, creditBills: 0 }), [shown]);

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-red-50 text-red-600">
            <Icon name="person_off" className="text-[19px]" />
          </span>
          <div>
            <h3 className="m-0 text-[15px] font-semibold text-slate-900">Resigned employees</h3>
            <p className="m-0 text-[12px] text-slate-500">Bills they sold (all time): amount, collected and credit still open</p>
          </div>
        </div>
        <div className="relative ml-auto w-full max-w-xs">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[18px] text-slate-400" />
          <input
            type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, company, remarks" aria-label="Search resigned employee" className={`${fieldClass} pl-8`}
          />
        </div>
        <button type="button" className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100" title="Refresh" onClick={load}>
          <Icon name="refresh" className="text-[19px]" />
        </button>
      </div>

      {error && <p className="m-0 px-4 py-3 text-[13px] font-medium text-red-700">{error}</p>}
      {loading && !rows.length ? (
        <p className="m-0 py-10 text-center text-[13px] text-slate-400">Loading…</p>
      ) : !shown.length ? (
        <p className="m-0 py-10 text-center text-[13px] text-slate-400">{rows.length ? "No resigned employee for this search." : "No resigned employees."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] border-collapse">
            <thead>
              <tr className="bg-slate-50">
                <th className={th}>Employee</th>
                <th className={th}>Resign date</th>
                <th className={th}>Handed over to</th>
                <th className={th}>Remarks</th>
                <th className={`${th} text-right`}>Total bills</th>
                <th className={`${th} text-right`}>Bill amount</th>
                <th className={`${th} text-right`}>Collected</th>
                <th className={`${th} text-right`}>Credit (open)</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 align-top hover:bg-slate-50/70">
                  <td className={td}>
                    <span className="block font-semibold text-slate-800">{row.name}</span>
                    <span className="block text-[11.5px] text-slate-500">{row.company_name || "—"}{row.contact_no ? ` · ${row.contact_no}` : ""}</span>
                  </td>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>
                    {row.resign_date ? dateLabel(row.resign_date) : <span className="text-[12px] text-slate-400">Inactive (no handover)</span>}
                  </td>
                  <td className={td}>
                    {row.to_staff_name ? (
                      <>
                        <span className="block font-medium text-slate-800">{row.to_staff_name}</span>
                        <span className="block text-[11.5px] text-slate-500">{row.outlet_count} outlets</span>
                      </>
                    ) : "—"}
                  </td>
                  <td className={`${td} max-w-60 whitespace-pre-wrap text-[12.5px]`}>{row.remarks || "—"}</td>
                  <td className={`${td} text-right tabular-nums`}>{row.bill_count}</td>
                  <td className={`${td} text-right tabular-nums`}>{rupees(row.bill_amount)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    <span className="block font-semibold text-emerald-700">{rupees(row.collected_amount)}</span>
                    {row.resign_date && row.collected_after > 0 && (
                      <span className="block text-[11.5px] text-slate-500">
                        {rupees(row.collected_before)} by them · {rupees(row.collected_after)} after
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>
                    <span className={`block font-semibold ${row.credit_amount > 0 ? "text-red-600" : "text-slate-500"}`}>{rupees(row.credit_amount)}</span>
                    <span className="block text-[11.5px] text-slate-500">
                      {row.credit_bills} bills{row.credit_at_handover != null ? ` · ${rupees(row.credit_at_handover)} at handover` : ""}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className={td} colSpan={4}>Total ({shown.length} employees)</td>
                <td className={`${td} text-right tabular-nums`}>{totals.bills}</td>
                <td className={`${td} text-right tabular-nums`}>{rupees(totals.billAmount)}</td>
                <td className={`${td} text-right tabular-nums text-emerald-700`}>{rupees(totals.collected)}</td>
                <td className={`${td} text-right tabular-nums text-red-600`}>
                  {rupees(totals.credit)}
                  <span className="block text-[11.5px] font-normal text-slate-500">{totals.creditBills} bills</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

ResignedSection.propTypes = { refreshKey: PropTypes.number };
ResignedSection.defaultProps = { refreshKey: 0 };

export default ResignedSection;
