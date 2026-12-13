"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface FilterDef {
  name: string;
  label: string;
  type: "select" | "date";
  options?: { value: string; label: string }[];
}

export function ListControls({ placeholder = "Search…", filters = [], search = true, children }: { placeholder?: string; filters?: FilterDef[]; search?: boolean; children?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = React.useState(sp.get("q") ?? "");
  const set = React.useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    next.delete("page");
    router.replace(`${pathname}?${next.toString()}`);
  }, [pathname, router, sp]);
  React.useEffect(() => {
    const t = setTimeout(() => { if ((sp.get("q") ?? "") !== q) set({ q: q || null }); }, 300);
    return () => clearTimeout(t);
  }, [q, set, sp]);
  const active = filters.some((f) => sp.get(f.name)) || !!sp.get("q");
  return (
    <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:flex-wrap sm:items-center">
      {search && (
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="h-9 pl-9" aria-label="Search" />
        </div>
      )}
      {filters.map((f) => (
        <div key={f.name} className={cn("min-w-0", f.type === "date" ? "sm:w-40" : "sm:w-44")}>
          {f.type === "select" ? (
            <Select aria-label={f.label} className="h-9" value={sp.get(f.name) ?? ""} onChange={(e) => set({ [f.name]: e.target.value || null })}>
              <option value="">{f.label}: all</option>
              {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          ) : (
            <Input type="date" aria-label={f.label} title={f.label} className="h-9 text-left" value={sp.get(f.name) ?? ""} onChange={(e) => set({ [f.name]: e.target.value || null })} />
          )}
        </div>
      ))}
      {active && (
        <button onClick={() => { setQ(""); router.replace(pathname); }} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-[13px] text-muted hover:bg-surface-2 hover:text-ink">
          <X className="h-3.5 w-3.5" /> Clear
        </button>
      )}
      {children && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{children}</div>}
    </div>
  );
}
