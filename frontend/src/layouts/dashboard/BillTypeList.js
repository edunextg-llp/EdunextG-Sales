// Upload Invoice: the invoices (or SIL requisitions) read from one PDF. Each needs Cash or
// Credit before it is submitted; tick several to set them together.
import { useState } from "react";
import PropTypes from "prop-types";
import { BILL_TYPE_OPTIONS } from "utils/billType";

const th = { padding: "6px 10px", textAlign: "left", fontSize: 12, fontWeight: 700, background: "#f3f4f6", position: "sticky", top: 0, zIndex: 1, whiteSpace: "nowrap" };
const td = { padding: "6px 10px", fontSize: 13, borderTop: "1px solid #eef0f3" };
const selectStyle = { height: 32, borderRadius: 6, padding: "0 8px", fontSize: 13, background: "#fff" };
const buttonStyle = { height: 30, borderRadius: 6, border: "1px solid #1976d2", background: "#fff", color: "#1976d2", padding: "0 12px", fontSize: 12.5, fontWeight: 600 };

function BillTypeList({ items, label, onChange, disabled }) {
  const [picked, setPicked] = useState([]);
  // Items already submitted leave the list, so only count what is still shown.
  const selected = items.filter((item) => picked.includes(item.id)).map((item) => item.id);
  const allSelected = selected.length === items.length;
  const left = items.filter((item) => !item.billType).length;

  const toggle = (id) => setPicked(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]);
  const apply = (billType) => {
    onChange(selected, billType);
    setPicked([]);
  };

  return (
    <div style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "hidden" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "8px 10px", background: "#fafbfc" }}>
        <strong style={{ fontSize: 13 }}>{items.length} {label}{items.length === 1 ? "" : "s"}</strong>
        <span style={{ fontSize: 12.5, color: left ? "#b45309" : "#047857" }}>
          {left ? `Choose Cash or Credit for ${left}` : "Cash / Credit chosen for all"}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 12.5, color: "#475569" }}>{selected.length} selected</span>
        {BILL_TYPE_OPTIONS.map((option) => (
          <button
            key={option.value} type="button" disabled={disabled || !selected.length} onClick={() => apply(option.value)}
            style={{ ...buttonStyle, opacity: disabled || !selected.length ? 0.45 : 1, cursor: disabled || !selected.length ? "default" : "pointer" }}
          >
            Set {option.label}
          </button>
        ))}
      </div>
      <div style={{ maxHeight: 300, overflow: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 36 }}>
                <input type="checkbox" aria-label={`Select all ${label}s`} checked={allSelected} disabled={disabled} onChange={() => setPicked(allSelected ? [] : items.map((item) => item.id))} />
              </th>
              <th style={th}>No.</th>
              <th style={th}>Outlet</th>
              <th style={th}>Date</th>
              <th style={{ ...th, textAlign: "right" }}>Items</th>
              <th style={{ ...th, textAlign: "right" }}>Amount</th>
              <th style={th}>Cash / Credit *</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td style={td}>
                  <input type="checkbox" aria-label={`Select ${item.id}`} checked={selected.includes(item.id)} disabled={disabled} onChange={() => toggle(item.id)} />
                </td>
                <td style={{ ...td, fontWeight: 600, whiteSpace: "nowrap" }}>
                  {item.id}
                  {item.note ? <span style={{ display: "block", fontSize: 11.5, fontWeight: 400, color: "#64748b" }}>{item.note}</span> : null}
                </td>
                <td style={td}>
                  {item.outletName || "—"}
                  {item.outletErpId ? <span style={{ display: "block", fontSize: 11.5, color: "#64748b" }}>{item.outletErpId}</span> : null}
                </td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{item.date || "—"}</td>
                <td style={{ ...td, textAlign: "right" }}>{item.itemCount ?? "—"}</td>
                <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                  {item.amount == null ? "—" : `₹${Number(item.amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </td>
                <td style={td}>
                  <select
                    aria-label={`Cash or Credit for ${item.id}`} value={item.billType || ""} disabled={disabled}
                    onChange={(event) => onChange([item.id], event.target.value)}
                    style={{ ...selectStyle, border: `1px solid ${item.billType ? "#c8cdd2" : "#f59e0b"}` }}
                  >
                    <option value="" disabled>Choose</option>
                    {BILL_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

BillTypeList.propTypes = {
  items: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired, billType: PropTypes.string })).isRequired,
  label: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
};

BillTypeList.defaultProps = { disabled: false };

export default BillTypeList;
