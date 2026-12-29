import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpenText, Boxes, ShoppingCart, Store } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/common";
import { useAuth } from "@/lib/auth";
import { rupees } from "@/lib/format";

// My Distributors: the distributors assigned to this sales person, what each one owes the
// company, and the work that can be done for it.
const ACTIONS = [
  { to: "/orders", label: "Order", icon: ShoppingCart },
  { to: "/outlet-sales", label: "Outlet sale", icon: Store },
  { to: "/stock", label: "Stock", icon: Boxes },
  { to: "/ledger", label: "Ledger", icon: BookOpenText },
];

export default function Home() {
  const { profile, distributors, current, select, reload } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    reload().catch(() => {});
  }, [reload]);

  return (
    <div>
      <PageHeader title="My Distributors" description={`${profile.companyName || ""} · choose a distributor to work for.`} />
      <div className="grid gap-4 md:grid-cols-2">
        {distributors.map((d) => (
          <Card key={d.id} className="gap-0 py-0">
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{d.name}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{d.loginId}</span>
                    {d.city ? ` · ${d.city}` : ""} · {d.phone}
                  </p>
                </div>
                {current?.id === d.id && <Badge>Selected</Badge>}
              </div>
              <p className="mt-4 text-xs text-muted-foreground">Due to the company</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">{rupees(d.balance)}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {ACTIONS.map((a) => (
                  <Button
                    key={a.to}
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      select(d.id);
                      navigate(a.to);
                    }}
                  >
                    <a.icon /> {a.label}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
