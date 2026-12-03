import { useEffect, useState } from "react";
import { useAuth } from "context/AuthContext";
import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";

const API = process.env.REACT_APP_API_URL;
const today = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const toPaise = (amount) => Math.round((Number(amount) || 0) * 100);

export default function OutBillReport() {
  const { token } = useAuth();
  const [date, setDate] = useState(today);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!date || !token) return undefined;
    const request = new AbortController();
    const params = new URLSearchParams({ startDate: date, endDate: date });
    fetch(`${API}/staff/reports/out-bills?${params}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: request.signal,
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to load Out Bill Report.");
      if (!request.signal.aborted) setResult({ date, bills: body });
    }).catch((error) => {
      if (!request.signal.aborted) setResult({ date, error: error.message });
    });
    return () => request.abort();
  }, [date, token]);

  const current = result?.date === date ? result : null;
  const bills = current?.bills || [];
  const total = bills.reduce((sum, bill) => sum + toPaise(bill.credit_amount), 0);
  const returnedCount = bills.filter((bill) => bill.returned_at).length;

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <main className="py-6 text-slate-800">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="m-0 text-2xl font-bold">Out Bill Report</h1>
            <p className="m-0 mt-1 text-sm text-slate-600">Credit bills issued for collection on the selected date.</p>
          </div>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Issued date
            <input type="date" className="input input-sm" value={date} onChange={(event) => {
              setResult(null);
              setDate(event.target.value);
            }} />
          </label>
        </header>
        {!date && <p>Choose an issued date.</p>}
        {date && !current && <p role="status">Loading Out Bill Report…</p>}
        {current?.error && <p role="alert" className="text-red-700">{current.error}</p>}
        {current?.bills && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" aria-label="Issued credit bills">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-100 bg-indigo-50 px-4 py-3 font-semibold text-indigo-950">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1">{bills.length} {bills.length === 1 ? "bill" : "bills"}</span>
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs text-amber-950">Still out {bills.length - returnedCount}</span>
                <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs text-emerald-950">Returned {returnedCount}</span>
              </div>
              <span>Total credit amount {currency.format(total / 100)}</span>
            </div>
            {bills.length ? (
              <div className="overflow-x-auto">
                <table className="table table-sm w-full">
                  <thead className="bg-slate-50"><tr>
                    <th scope="col">Sr No</th><th scope="col">Invoice</th><th scope="col">Company</th>
                    <th scope="col">Outlet</th><th scope="col">Issued to</th><th scope="col">Taken on</th>
                    <th scope="col">Returned on</th><th scope="col">Status</th>
                    <th scope="col" className="text-right">Credit amount</th>
                  </tr></thead>
                  <tbody>{bills.map((bill, index) => (
                    <tr key={bill.id}>
                      <td>{index + 1}</td><td className="whitespace-nowrap font-semibold">{bill.invoice_number || "—"}</td>
                      <td>{bill.company_name || "—"}</td><td>{bill.outlet_name || "—"}</td><td>{bill.staff_name || "—"}</td>
                      <td className="whitespace-nowrap tabular-nums">{bill.taken_date || "—"}</td>
                      <td className="whitespace-nowrap tabular-nums">{bill.returned_at ? bill.returned_at.split(" ")[0] : "—"}</td>
                      <td>
                        <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${bill.returned_at ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}>
                          {bill.returned_at ? "Returned" : "Still out"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">{currency.format(toPaise(bill.credit_amount) / 100)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="m-0 p-4 text-sm text-slate-600">No Out Bills were issued on this date.</p>}
          </section>
        )}
      </main>
    </DashboardLayout>
  );
}
