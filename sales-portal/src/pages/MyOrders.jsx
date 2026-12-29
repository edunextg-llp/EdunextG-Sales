import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/common";
import { portalApi } from "@/lib/api";
import { CancelOrderDialog, OrderList } from "@/pages/Orders";

// My Orders: every order this sales person placed, for all their distributors, with its status
// and order copy. (Distributor Order > Orders shows one distributor's orders, by anyone.)
export default function MyOrders() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");
  const [distributorId, setDistributorId] = useState("");
  const [search, setSearch] = useState("");
  const [toCancel, setToCancel] = useState(null);

  const load = useCallback(
    () =>
      portalApi("/orders")
        .then((d) => {
          setOrders(d.orders || []);
          setError("");
        })
        .catch((err) => {
          setOrders((o) => o || []);
          setError(err.message);
        }),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  const distributors = [...new Map((orders || []).map((o) => [o.distributor_id, o.distributor_name])).entries()];
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = orders?.filter((o) => {
    if (distributorId && String(o.distributor_id) !== distributorId) return false;
    const hay = [o.order_number, o.requisition_number, o.invoice_number, o.distributor_name, ...o.items.map((it) => it.variant_name || it.product_name)].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });

  return (
    <div>
      <PageHeader title="My Orders" description="All the orders you placed, for all your distributors.">
        <Button variant="outline" size="sm" onClick={load}>
          <RotateCcw /> Refresh
        </Button>
        <Button size="sm" onClick={() => navigate("/orders")}>
          <Plus /> New order
        </Button>
      </PageHeader>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Order no., requisition no., bill no., item" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {distributors.length > 1 && (
          <select
            className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
            aria-label="Show orders of"
            value={distributorId}
            onChange={(e) => setDistributorId(e.target.value)}
          >
            <option value="">All distributors</option>
            {distributors.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>
      <OrderList orders={shown} error={error} filtered={Boolean(orders?.length)} onNew={() => navigate("/orders")} onCancel={setToCancel} />
      <CancelOrderDialog order={toCancel} onClose={() => setToCancel(null)} onDone={load} />
    </div>
  );
}
