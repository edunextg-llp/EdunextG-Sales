import { Users } from "lucide-react";
import { useAuth } from "@/lib/auth";

// Chooses the distributor being worked for. In the page header, and as a large box
// (DistributorBox) on the pages where something is saved for that distributor.
export function DistributorSelect({ id, label = "Distributor", className = "" }) {
  const { distributors, current, select } = useAuth();
  return (
    <select
      id={id}
      className={`h-9 min-w-0 truncate rounded-md border bg-background px-2 font-medium ${className}`}
      aria-label={label}
      value={current?.id}
      onChange={(e) => select(Number(e.target.value))}
    >
      {distributors.map((d) => (
        <option key={d.id} value={d.id}>
          {[d.name, d.city].filter(Boolean).join(" · ")}
        </option>
      ))}
    </select>
  );
}

export function DistributorBox({ title }) {
  const { distributors, current } = useAuth();
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
      <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Users className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{title}</p>
        <p className="truncate text-lg font-semibold">{current.name}</p>
        <p className="text-xs text-muted-foreground">
          <span className="font-mono">{current.loginId}</span>
          {current.city ? ` · ${current.city}` : ""}
        </p>
      </div>
      {distributors.length > 1 && (
        <label className="grid w-full gap-1 text-xs text-muted-foreground sm:w-64">
          Change distributor
          <DistributorSelect label="Change distributor" className="w-full text-sm text-foreground" />
        </label>
      )}
    </div>
  );
}
