// Cheques of one bill that are not a payment: waiting for the bank, or bounced (with reason and bank charge).
// Settled cheques are normal rows of the payment history.
import PropTypes from "prop-types";
import { Badge, Icon, btn } from "components/tw";

const money = (value) => `₹${(Number(value) || 0).toFixed(2)}`;
const showDate = (value) => (value ? String(value).slice(0, 10).split("-").reverse().join("-") : "—");
const head = "whitespace-nowrap bg-slate-50 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const cell = "border-t border-slate-100 px-3 py-2 align-top text-[12.5px] text-slate-700";

function ChequeHistory({ cheques, onDelete, deletingId }) {
  if (!cheques.length) return null;
  return (
    <div className="overflow-x-auto rounded-xl border border-amber-200 bg-white">
      <table className="w-full min-w-[640px] border-collapse">
        <thead>
          <tr>
            <th className={head}>Collected</th><th className={head}>Cheque</th><th className={`${head} text-right`}>Amount</th>
            <th className={head}>Collector</th><th className={head}>Status</th>{onDelete && <th className={head} aria-label="Action" />}
          </tr>
        </thead>
        <tbody>
          {cheques.map((cheque) => {
            const bounced = cheque.status === "bounced";
            return (
              <tr key={cheque.id} className={bounced ? "bg-red-50/50" : "bg-amber-50/50"}>
                <td className={`${cell} whitespace-nowrap`}>{showDate(cheque.collected_date)}</td>
                <td className={cell}>
                  #{cheque.cheque_no || "N/A"}
                  {cheque.cheque_date && <span className="block text-[11.5px] text-slate-500">Date: {showDate(cheque.cheque_date)}</span>}
                </td>
                <td className={`${cell} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900`}>{money(cheque.amount)}</td>
                <td className={cell}>{cheque.collector_name || "N/A"}</td>
                <td className={cell}>
                  <Badge tone={bounced ? "red" : "amber"}>{bounced ? "Cheque bounced" : "Cheque pending"}</Badge>
                  <span className="mt-0.5 block text-[12px]">
                    {bounced
                      ? `${showDate(cheque.bounced_date)} · Reason: ${cheque.bounce_reason || "N/A"}`
                      : "On credit until settled in Cheque Settlement."}
                  </span>
                  {bounced && (
                    <span className={`block text-[12px] ${cheque.bounce_charge > 0 ? "font-semibold text-red-700" : "text-slate-500"}`}>
                      {cheque.bounce_charge > 0 ? `Bank bounce charge ${money(cheque.bounce_charge)} added to credit` : "Bank bounce charge: NA"}
                    </span>
                  )}
                </td>
                {onDelete && (
                  <td className={`${cell} text-center`}>
                    {!bounced && (
                      <button type="button" className={`${btn.icon} text-red-500 hover:bg-red-50 hover:text-red-600`} title="Delete pending cheque" aria-label="Delete pending cheque" disabled={deletingId === cheque.id} onClick={() => onDelete(cheque)}>
                        <Icon name="delete" className="text-[18px]" />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
ChequeHistory.propTypes = {
  cheques: PropTypes.arrayOf(PropTypes.object).isRequired,
  onDelete: PropTypes.func,
  deletingId: PropTypes.number,
};
ChequeHistory.defaultProps = { onDelete: null, deletingId: null };

export default ChequeHistory;
