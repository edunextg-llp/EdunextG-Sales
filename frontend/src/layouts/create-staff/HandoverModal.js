// Employee handover: when an employee leaves, their outlets (with contact, location, timings),
// open credit, beat areas and companies go to the new employee from the handover date.
// Bills keep the employee who sold them, so reports before the handover show the old name.
import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";

import { Icon, Modal, btn, fieldClass } from "components/tw";

const API = process.env.REACT_APP_API_URL;
const todayIst = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
const rupees = (value) => `₹${(Number(value) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const companyNamesOf = (staff) => String(staff?.company_name || "")
  .split(",").map((name) => name.trim().toUpperCase()).filter(Boolean);

function Tile({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      <span className="block text-[17px] font-bold tabular-nums text-slate-900">{value}</span>
      {hint && <span className="block text-[11.5px] text-slate-500">{hint}</span>}
    </div>
  );
}
Tile.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.node.isRequired, hint: PropTypes.node };
Tile.defaultProps = { hint: null };

function HandoverModal({ staff, staffList, onClose, onDone }) {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toStaffId, setToStaffId] = useState("");
  const [handoverDate, setHandoverDate] = useState(todayIst());
  const [deactivateFrom, setDeactivateFrom] = useState(true);
  const [moveTakenBills, setMoveTakenBills] = useState(true);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`${API}/staff/${staff.id}/handover`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load the handover details.");
        if (!cancelled) setPreview(data);
      })
      .catch((fetchError) => { if (!cancelled) setError(fetchError.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [staff.id]);

  // Active employees; those working the same company first.
  const candidates = useMemo(() => {
    const ownCompanies = new Set((preview?.companies || []).map((c) => String(c.name).toUpperCase()));
    return staffList
      .filter((item) => item.is_active && item.id !== staff.id && item.staff_category !== "bawarchee_staff" && item.staff_category !== "operator")
      .map((item) => ({ ...item, sameCompany: companyNamesOf(item).some((name) => ownCompanies.has(name)) }))
      .sort((a, b) => Number(b.sameCompany) - Number(a.sameCompany) || String(a.name).localeCompare(String(b.name)));
  }, [staffList, staff.id, preview]);

  const target = candidates.find((item) => String(item.id) === String(toStaffId));
  const nothingToMove = preview && preview.outlet_count === 0 && preview.location_count === 0;

  const submit = async () => {
    if (!target) return;
    const confirmText = `Hand over ${preview.outlet_count} outlets`
      + (preview.open_credit_bills ? ` and ${preview.open_credit_bills} open credit bills (${rupees(preview.open_credit_amount)})` : "")
      + ` from ${staff.name} to ${target.name} from ${handoverDate}?`
      + (deactivateFrom ? `\n\n${staff.name} will be marked inactive.` : "")
      + "\n\nThis cannot be undone from here.";
    if (!window.confirm(confirmText)) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`${API}/staff/${staff.id}/handover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStaffId: target.id, handoverDate, deactivateFrom, moveTakenBills, remarks }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to hand over the employee.");
      onDone(data);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      locked={saving}
      onClose={onClose}
      title={`Hand over ${staff.name}`}
      actions={(
        <>
          <button type="button" className={btn.outline} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={btn.primary} onClick={submit} disabled={saving || loading || !target || nothingToMove}>
            <Icon name="swap_horiz" className="text-[18px]" />{saving ? "Handing over…" : "Hand over"}
          </button>
        </>
      )}
    >
      {loading && <p className="m-0 py-8 text-center text-[13px] text-slate-400">Loading…</p>}
      {error && <p className="m-0 mb-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">{error}</p>}

      {preview && (
        <div className="flex flex-col gap-4">
          <p className="m-0 text-[13px] text-slate-600">
            Everything <b>{staff.name}</b> looks after moves to the new employee. Bills keep the employee who
            sold them, so reports and collections <b>before the handover date</b> still show <b>{staff.name}</b>.
          </p>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="Outlets" value={preview.outlet_count} hint={`${preview.outlets_with_location} with location`} />
            <Tile label="Beat areas" value={preview.location_count} />
            <Tile label="Open credit" value={rupees(preview.open_credit_amount)} hint={`${preview.open_credit_bills} bills`} />
            <Tile
              label="Companies"
              value={preview.companies.length}
              hint={preview.companies.map((c) => c.name).join(", ") || "—"}
            />
          </div>

          {nothingToMove && (
            <p className="m-0 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">This employee has no outlets or beat areas to hand over.</p>
          )}
          {preview.unsettled_collections > 0 && (
            <p className="m-0 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
              <b>{preview.unsettled_collections}</b> payments ({rupees(preview.unsettled_amount)}) collected by {staff.name} are
              not settled yet in D.B. Collection. They stay with {staff.name}: settle them before or after the handover.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-slate-600">New employee *</span>
              <select className={fieldClass} value={toStaffId} onChange={(e) => setToStaffId(e.target.value)} disabled={saving}>
                <option value="">Choose employee</option>
                {candidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}{item.company_name ? ` (${item.company_name})` : ""}{item.sameCompany ? "" : " (other company)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-slate-600">Handover date (new employee joins) *</span>
              <input
                type="date" className={fieldClass} value={handoverDate} max={todayIst()}
                onChange={(e) => setHandoverDate(e.target.value)} disabled={saving}
              />
            </label>
          </div>

          {target && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5 text-[12.5px] text-slate-700">
              <b>Before {handoverDate}:</b> sales and collections show <b>{staff.name}</b>.<br />
              <b>From {handoverDate}:</b> the outlets, their open credit and new collections belong to <b>{target.name}</b>.
            </div>
          )}

          <div className="flex flex-col gap-2">
            {preview.taken_bills > 0 && (
              <label className="flex cursor-pointer items-start gap-2 text-[13px] text-slate-700">
                <input type="checkbox" className="mt-0.5" checked={moveTakenBills} onChange={(e) => setMoveTakenBills(e.target.checked)} disabled={saving} />
                <span>
                  Also give the new employee the <b>{preview.taken_bills}</b> credit bills {staff.name} has taken out to collect
                  (otherwise return them first in Taken Bills).
                </span>
              </label>
            )}
            <label className="flex cursor-pointer items-start gap-2 text-[13px] text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={deactivateFrom} onChange={(e) => setDeactivateFrom(e.target.checked)} disabled={saving} />
              <span>Mark <b>{staff.name}</b> inactive (resigned)</span>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-slate-600">Remarks</span>
            <input
              type="text" className={fieldClass} value={remarks} maxLength={500}
              placeholder="e.g. Resigned on 05-12-2026" onChange={(e) => setRemarks(e.target.value)} disabled={saving}
            />
          </label>

          {preview.history?.length > 0 && (
            <div>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Earlier handovers</span>
              {preview.history.map((row) => (
                <div key={row.id} className="text-[12.5px] text-slate-600">
                  {row.handover_date}: {row.from_staff_name} → {row.to_staff_name} ({row.outlet_count} outlets, {rupees(row.open_credit_amount)} credit)
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

HandoverModal.propTypes = {
  staff: PropTypes.shape({ id: PropTypes.number.isRequired, name: PropTypes.string }).isRequired,
  staffList: PropTypes.arrayOf(PropTypes.object).isRequired,
  onClose: PropTypes.func.isRequired,
  onDone: PropTypes.func.isRequired,
};

export default HandoverModal;
