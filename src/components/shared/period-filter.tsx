"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Input, Select } from "@/components/ui/input";
import { useApp } from "@/components/app/app-context";
import { cn } from "@/lib/utils";

function iso(d: Date) { return d.toISOString().slice(0, 10); }
function todayIn(tz: string) { return new Date().toLocaleDateString("en-CA", { timeZone: tz || "UTC" }); }
function shift(date: string, days: number) { const d = new Date(date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return iso(d); }

export function presets(tz: string) {
  const t = todayIn(tz);
  const d = new Date(t + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Monday start
  const monthStart = t.slice(0, 8) + "01";
  const lastMonthEnd = shift(monthStart, -1);
  return [
    { key: "today", label: "Today", from: t, to: t },
    { key: "yesterday", label: "Yesterday", from: shift(t, -1), to: shift(t, -1) },
    { key: "7d", label: "Last 7 days", from: shift(t, -6), to: t },
    { key: "week", label: "This week", from: shift(t, -dow), to: t },
    { key: "month", label: "This month", from: monthStart, to: t },
    { key: "lastmonth", label: "Last month", from: lastMonthEnd.slice(0, 8) + "01", to: lastMonthEnd },
    { key: "30d", label: "Last 30 days", from: shift(t, -29), to: t },
    { key: "90d", label: "Last 90 days", from: shift(t, -89), to: t },
    { key: "year", label: "This year", from: t.slice(0, 5) + "01-01", to: t },
  ];
}

/** Date range + branch scope in the URL (?from&to&branch). Used by the dashboard and every report. */
export function PeriodFilter({ from, to, branch, showBranch = true, showDates = true, extra, className }: {
  from: string; to: string; branch?: string; showBranch?: boolean; showDates?: boolean; extra?: React.ReactNode; className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { timezone, branches, user } = useApp();
  const list = presets(timezone);
  const current = list.find((p) => p.from === from && p.to === to)?.key ?? "custom";
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (!v) next.delete(k); else next.set(k, v); }
    next.delete("page");
    router.replace(`${pathname}?${next.toString()}`);
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {showDates && <>
      <Select aria-label="Period" className="h-9 w-40" value={current} onChange={(e) => {
        const p = list.find((x) => x.key === e.target.value);
        if (p) set({ from: p.from, to: p.to });
      }}>
        {list.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        <option value="custom" disabled>Custom range</option>
      </Select>
      <Input type="date" aria-label="From" className="h-9 w-[9.5rem]" value={from} max={to} onChange={(e) => e.target.value && set({ from: e.target.value })} />
      <span className="text-muted" aria-hidden>–</span>
      <Input type="date" aria-label="To" className="h-9 w-[9.5rem]" value={to} min={from} onChange={(e) => e.target.value && set({ to: e.target.value })} />
      </>}
      {showBranch && branches.length > 1 && (
        <Select aria-label="Branch" className="h-9 w-44" value={branch || "current"} onChange={(e) => set({ branch: e.target.value === "current" ? null : e.target.value })}>
          <option value="current">Current branch</option>
          {(user.allBranches || branches.length > 1) && <option value="all">All my branches</option>}
          {branches.map((b) => <option key={b.id} value={String(b.id)}>{b.name}</option>)}
        </Select>
      )}
      {extra}
    </div>
  );
}
