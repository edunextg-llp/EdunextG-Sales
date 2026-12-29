import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ClipboardList, Loader2, Package, Plus, Save, Search, Store } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DateRange, EmptyState, PageHeader, TableSkeleton } from "@/components/common";
import { DistributorBox } from "@/components/distributor-picker";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { qty, rupees, showDate } from "@/lib/format";

// Outlet Sale: a sale from the distributor's stock to one of its outlets. Saving it lowers the
// distributor's stock; cancelling puts the pieces back.

const round = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const nameOf = (it) => it.variantName || it.productName || it.productErpId;
// One key per sale, so the same sale sent twice is saved once.
const newKey = () => `${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join("")}`.padEnd(20, "0");

function NewSale({ onSaved }) {
  const [items, setItems] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [outletId, setOutletId] = useState("");
  const [cart, setCart] = useState({}); // productErpId -> { qty, rate } as typed
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  // A changed sale is a new sale.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const clientKey = useMemo(newKey, [cart, outletId, remarks]);

  const load = useCallback(
    () =>
      Promise.all([api("/outlet-sale-items"), api("/outlets")])
        .then(([stock, out]) => {
          setItems(stock.items || []);
          setOutlets((out.outlets || []).filter((o) => o.isActive));
          setError("");
        })
        .catch((err) => {
          setItems((x) => x || []);
          setError(err.message);
        }),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (items || []).filter((it) => words.every((w) => [it.productName, it.variantName, it.productErpId, it.itemCode].join(" ").toLowerCase().includes(w)));
  }, [items, search]);

  const rateOf = (it) => cart[it.productErpId]?.rate ?? (it.suggestedRate ? String(it.suggestedRate) : "");
  const set = (it, field, value) => setCart((c) => ({ ...c, [it.productErpId]: { qty: "", rate: rateOf(it), ...c[it.productErpId], [field]: value } }));

  const lines = (items || [])
    .map((it) => ({ it, pcs: Number(cart[it.productErpId]?.qty) || 0, rate: Number(rateOf(it)) || 0 }))
    .filter((l) => l.pcs > 0)
    .map((l) => {
      const factor = 1 + l.it.gstPercent / 100;
      const amount = round(l.pcs * round(l.rate * factor));
      return { ...l, amount, taxable: round(amount / factor) };
    });
  const total = round(lines.reduce((t, l) => t + l.amount, 0));
  const taxable = round(lines.reduce((t, l) => t + l.taxable, 0));
  const problem = !outletId
    ? "Choose the outlet."
    : !lines.length
      ? "Enter a quantity for at least one item."
      : lines.some((l) => l.pcs > l.it.available)
        ? "A quantity is more than the distributor's stock."
        : lines.some((l) => !(l.rate > 0))
          ? "Enter a rate for every item on the sale."
          : "";

  const save = async () => {
    if (problem) return toast.error(problem);
    setBusy(true);
    try {
      const res = await api("/outlet-sales", {
        method: "POST",
        body: { outletId: Number(outletId), remarks, clientKey, items: lines.map((l) => ({ productErpId: l.it.productErpId, qty: l.pcs, rate: l.rate })) },
      });
      toast.success(res.message);
      setCart({});
      setRemarks("");
      setOutletId("");
      load();
      onSaved();
    } catch (err) {
      toast.error(err.message);
      load(); // the stock may have changed
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="min-w-0 gap-0 py-0">
        <div className="border-b p-3">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search item, ERP ID, code" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        {error && <p className="p-4 text-sm text-destructive">{error}</p>}
        {!items ? (
          <TableSkeleton />
        ) : !shown.length ? (
          <EmptyState icon={Package} title={items.length ? "No matches" : "The distributor has no stock"}>
            {items.length ? "Try another search." : "Stock appears here when the company bills the distributor."}
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {shown.map((it) => {
              const pcs = Number(cart[it.productErpId]?.qty) || 0;
              return (
                <li key={it.productErpId} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${pcs > 0 ? "bg-primary/5" : ""}`}>
                  <div className="w-full sm:w-auto sm:min-w-40 sm:flex-1">
                    <div className="font-medium">{nameOf(it)}</div>
                    <div className="text-xs text-muted-foreground">
                      <span className="font-mono">{it.itemCode || it.productErpId}</span> · {qty(it.available)} pcs left · GST {qty(it.gstPercent)}%
                    </div>
                    {pcs > it.available && <div className="mt-1 text-xs text-destructive">Only {qty(it.available)} pcs left.</div>}
                  </div>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Rate before GST
                    <Input
                      inputMode="decimal"
                      className="h-8 w-28 text-right tabular-nums"
                      value={rateOf(it)}
                      placeholder="0.00"
                      onChange={(e) => /^\d*\.?\d{0,4}$/.test(e.target.value) && set(it, "rate", e.target.value)}
                    />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Pieces
                    <Input
                      inputMode="numeric"
                      className="h-8 w-20 text-right tabular-nums"
                      value={cart[it.productErpId]?.qty || ""}
                      placeholder="0"
                      onChange={(e) => set(it, "qty", e.target.value.replace(/\D/g, ""))}
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="gap-0 py-0 lg:sticky lg:top-20">
        <CardHeader className="border-b px-4 py-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Store className="size-4" /> This sale
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 p-4">
          <div className="grid gap-1.5">
            <Label htmlFor="outlet">Outlet</Label>
            <select id="outlet" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={outletId} onChange={(e) => setOutletId(e.target.value)}>
              <option value="">{items && !outlets.length ? "This distributor has no outlets yet" : "Choose the outlet"}</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {[o.name, o.area].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </div>
          <ul className="grid gap-1.5 text-sm">
            {lines.map((l) => (
              <li key={l.it.productErpId} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">
                  {nameOf(l.it)} <span className="text-muted-foreground">× {qty(l.pcs)}</span>
                </span>
                <span className="shrink-0 tabular-nums">{rupees(l.amount)}</span>
              </li>
            ))}
          </ul>
          <div className="grid gap-1 rounded-lg bg-muted/50 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Before GST</span>
              <span className="tabular-nums">{rupees(taxable)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">GST</span>
              <span className="tabular-nums">{rupees(total - taxable)}</span>
            </div>
            <div className="flex justify-between border-t pt-1 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{rupees(total)}</span>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sale-note">Note (optional)</Label>
            <Input id="sale-note" maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
          <Button disabled={busy || !lines.length} onClick={save}>
            {busy ? <Loader2 className="animate-spin" /> : <Save />} Save sale
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function SaleCard({ sale, onCancel }) {
  const [open, setOpen] = useState(false);
  const cancelled = sale.status === "cancelled";
  return (
    <Card className="gap-0 py-0">
      <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{sale.outlet_name}</span>
            {cancelled && <Badge variant="destructive">Cancelled</Badge>}
          </div>
          <div className="text-xs text-muted-foreground">
            <span className="font-mono">{sale.sale_number}</span> · {showDate(sale.sale_date)} · {qty(sale.total_qty)} pcs · by {sale.created_by_name}
          </div>
        </div>
        <span className={`font-semibold tabular-nums ${cancelled ? "text-muted-foreground line-through" : ""}`}>{rupees(sale.total_amount)}</span>
        {open ? <ChevronUp className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
      </button>
      {open && (
        <CardContent className="border-t px-4 py-3 text-sm">
          <ul className="grid gap-2">
            {sale.items.map((it, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-medium">{it.variant_name || it.product_name || it.product_erp_id}</span>
                  <span className="block text-xs text-muted-foreground">
                    {qty(it.qty)} pcs × {rupees(it.rate_before_gst)} + GST {qty(it.gst_percent)}%
                    {it.mrp != null && ` · MRP ${rupees(it.mrp)}`}
                    {it.batch_number && ` · Batch ${it.batch_number}`}
                    {it.expiry_date && ` · Expiry ${showDate(it.expiry_date)}`}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{rupees(it.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            Before GST {rupees(sale.taxable_amount)} · GST {rupees(sale.gst_amount)}
          </p>
          {sale.remarks && <p className="mt-1 text-xs text-muted-foreground">Note: “{sale.remarks}”</p>}
          {cancelled && <p className="mt-1 text-xs text-destructive">Cancelled: {sale.cancel_reason}</p>}
          {sale.can_cancel && (
            <div className="mt-3 text-right">
              <Button size="sm" variant="destructive" onClick={() => onCancel(sale)}>
                Cancel sale
              </Button>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}

export default function OutletSales() {
  const { current } = useAuth();
  const [tab, setTab] = useState("new");
  const [sales, setSales] = useState(null);
  const [error, setError] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cancelling, setCancelling] = useState(null); // { sale, reason }
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return api(`/outlet-sales?${params}`)
      .then((d) => {
        setSales(d.sales || []);
        setError("");
      })
      .catch((err) => {
        setSales([]);
        setError(err.message);
      });
  }, [from, to]);
  useEffect(() => {
    load();
  }, [load]);

  const cancel = async () => {
    setBusy(true);
    try {
      const res = await api(`/outlet-sales/${cancelling.sale.id}/cancel`, { method: "POST", body: { reason: cancelling.reason } });
      toast.success(res.message);
      setCancelling(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const total = (sales || []).filter((s) => s.status === "active").reduce((t, s) => t + Number(s.total_amount), 0);

  return (
    <div>
      <PageHeader title="Outlet Sale" description={`Sell to an outlet of ${current.name}. The pieces come off the distributor's stock.`} />
      <DistributorBox title="Sale from the stock of" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="new">
            <Plus /> New sale
          </TabsTrigger>
          <TabsTrigger value="list">
            <ClipboardList /> Sales
          </TabsTrigger>
        </TabsList>
        <TabsContent value="new">
          <NewSale
            onSaved={() => {
              load();
              setTab("list");
            }}
          />
        </TabsContent>
        <TabsContent value="list">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
            {sales && (
              <span className="text-sm text-muted-foreground">
                {sales.length} sales · <b className="text-foreground tabular-nums">{rupees(total)}</b>
              </span>
            )}
          </div>
          {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
          <div className="grid gap-3">
            {!sales ? (
              <TableSkeleton />
            ) : !sales.length ? (
              <Card>
                <EmptyState icon={Store} title="No sales">
                  {from || to ? "No sales in these dates." : "Sales to outlets will show here."}
                </EmptyState>
              </Card>
            ) : (
              sales.map((s) => <SaleCard key={s.id} sale={s} onCancel={(sale) => setCancelling({ sale, reason: "" })} />)
            )}
          </div>
        </TabsContent>
      </Tabs>

      <AlertDialog open={Boolean(cancelling)} onOpenChange={(open) => !open && !busy && setCancelling(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel sale {cancelling?.sale.sale_number}?</AlertDialogTitle>
            <AlertDialogDescription>The pieces go back to the distributor&apos;s stock. This can&apos;t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="cancel-reason">Reason</Label>
            <Input id="cancel-reason" maxLength={500} value={cancelling?.reason || ""} onChange={(e) => setCancelling((c) => ({ ...c, reason: e.target.value }))} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep sale</AlertDialogCancel>
            <Button variant="destructive" disabled={busy || !cancelling?.reason.trim()} onClick={cancel}>
              Cancel sale
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
