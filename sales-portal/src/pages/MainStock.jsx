import { useEffect, useState } from "react";
import { Package, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, PageHeader, TableSkeleton } from "@/components/common";
import { api } from "@/lib/api";
import { OfferBadge } from "@/pages/Orders";
import { qty, rupees } from "@/lib/format";
import { orderRate, rateWithGst } from "@/lib/orderCopy";

// Main Stock: what the company has now, with the MRP, the rate the distributor is billed at
// (before and after GST) and the free goods offers running today.
export default function MainStock() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    api("/order-items")
      .then(setData)
      .catch((err) => {
        setError(err.message);
        setData({ items: [] });
      });
  }, []);

  const offers = new Map((data?.schemes || []).map((s) => [s.productErpId.trim().toLowerCase(), s]));
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const items = (data?.items || []).filter((it) => {
    const hay = [it.productName, it.variantName, it.productErpId, it.itemCode].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });

  return (
    <div>
      <PageHeader title="Main Stock" description={`${data?.companyName ? `${data.companyName}: ` : ""}items in the company's stock now. Prices are per piece.`} />
      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <div className="relative min-w-56 flex-1 sm:max-w-sm">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search item, ERP ID, code" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {data && <span className="text-xs text-muted-foreground">{items.length} items</span>}
        </div>
        {error && <p className="p-4 text-sm text-destructive">{error}</p>}
        {!data ? (
          <TableSkeleton />
        ) : !items.length ? (
          <EmptyState icon={Package} title={data.items.length ? "No matches" : "No items in stock"} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Item</TableHead>
                <TableHead className="text-right">In stock</TableHead>
                <TableHead className="text-right">MRP</TableHead>
                <TableHead className="text-right">Rate (before GST)</TableHead>
                <TableHead className="pr-4 text-right">Rate (after GST)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((it) => {
                const offer = offers.get(it.productErpId.trim().toLowerCase());
                return (
                <TableRow key={it.productErpId}>
                  <TableCell className="pl-4 whitespace-normal">
                    <div className="font-medium">{it.variantName || it.productName || it.productErpId}</div>
                    <div className="font-mono text-xs text-muted-foreground">{it.itemCode || it.productErpId}</div>
                    {offer && <div className="mt-1"><OfferBadge scheme={offer} /></div>}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{qty(it.available)} pcs</TableCell>
                  <TableCell className="text-right tabular-nums">{rupees(it.mrp)}</TableCell>
                  <TableCell className="text-right tabular-nums">{it.wholesalePrice > 0 ? `₹${orderRate(it.wholesalePrice)}` : "—"}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{it.wholesalePrice > 0 ? `₹${orderRate(rateWithGst(it.wholesalePrice, it.gstPercent))}` : "—"}</TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
