"use client";
import * as React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  ScanBarcode, LayoutGrid, ArrowDownUp, ListRestart, Undo2, Printer, Lock, Store, Monitor, User, Clock, Wallet, Receipt, ShoppingBasket,
  TrendingUp, ShieldCheck, LogOut, PlayCircle, RefreshCw, Building2, BellRing,
} from "lucide-react";
import { useApp, useCan } from "@/components/app/app-context";
import { NotificationBell } from "@/components/app/notification-bell";
import { ThemeToggle } from "@/components/app/theme";
import { BrandMark } from "@/components/app/brand-mark";
import { OnlineBadge } from "@/components/app/shell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { formatMoney, formatQty, formatDateTime } from "@/lib/format";
import { printSale, resolvePrinter, devicePrinterId } from "@/components/receipt/printing";
import { OpenRegisterDialog, CashDialog } from "../pos-dialogs";
import { PosTextProvider } from "../pos-text";
import type { Cart, Catalog } from "../types";

interface HomeData {
  user: { id: number; name: string; username: string; email: string; role: string; role_slug: string };
  branch: { id: number; name: string; code: string; address: string | null; phone: string | null };
  today: string; timezone: string;
  registers: { id: number; name: string; pos_mode: "standard" | "supermarket"; open: boolean; mine: boolean; session_user: string | null; opened_at: string | null }[];
  shift: null | {
    session_id: number; register_id: number; register: string; pos_mode: "standard" | "supermarket"; opened_at: string; opening_float: number;
    sales_count: number; sales_total: number; voids: number; refunds: number; expected_cash: number;
    by_method: { method: string; type: string; amount: number; count: number }[];
  };
  day: { count: number; total: number; discounts: number; items: number; average: number };
  hourly: { hour: number; count: number; total: number }[];
  recent: { id: number; invoice_no: string; total: number; created_at: string; status: string; customer: string | null; methods: string | null }[];
  held_bills: number;
  default_mode: "standard" | "supermarket";
}

function useNow() {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => { setNow(new Date()); const i = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(i); }, []);
  return now;
}

function duration(from: string, now: Date) {
  const m = Math.max(0, Math.floor((now.getTime() - new Date(from).getTime()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** Open bills on this computer for this cashier (both tills keep them in this browser). */
function readOpenCarts(branchId: number, userId: number) {
  const out = { bills: 0, items: 0, value: 0 };
  for (const key of [`pos.bills.v2.${branchId}.${userId}`, `pos.market.bills.v1.${branchId}.${userId}`]) {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "null") as { bills: Cart[] } | null;
      for (const b of v?.bills ?? []) {
        if (!b.lines?.length) continue;
        out.bills += 1;
        out.items += b.lines.reduce((a, l) => a + l.qty, 0);
        out.value += b.lines.reduce((a, l) => a + l.qty * l.price, 0);
      }
    } catch { /* ignore */ }
  }
  return out;
}

/** Sales per hour today: one series, thin bars on a quiet baseline, exact values on hover and in a table for screen readers. */
function HourlyBars({ data, fmt }: { data: HomeData["hourly"]; fmt: (n: number) => string }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const first = Math.min(8, ...data.map((d) => d.hour));
  const last = Math.max(20, ...data.map((d) => d.hour));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const by = new Map(data.map((d) => [d.hour, d]));
  const max = Math.max(1, ...data.map((d) => d.total));
  return (
    <div>
      <div className="relative flex h-28 items-end gap-[3px] border-b border-line" onMouseLeave={() => setHover(null)}>
        {hours.map((h) => {
          const d = by.get(h);
          const pct = d ? Math.max(3, (d.total / max) * 100) : 0;
          return (
            <div key={h} className="relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(h)}>
              {d && <motion.div initial={{ height: 0 }} animate={{ height: `${pct}%` }} transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
                className={cn("w-full rounded-t-[4px] bg-brand transition-opacity", hover !== null && hover !== h && "opacity-50")} />}
              {hover === h && d && (
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line bg-surface px-2 py-1 text-xs shadow-pop">
                  <span className="font-semibold">{String(h).padStart(2, "0")}:00</span> · <span className="num">{fmt(d.total)}</span> · {d.count} sale{d.count === 1 ? "" : "s"}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted"><span>{String(first).padStart(2, "0")}:00</span><span>{String(last).padStart(2, "0")}:00</span></div>
      <table className="sr-only"><caption>Sales per hour today</caption><tbody>{data.map((d) => <tr key={d.hour}><th>{d.hour}:00</th><td>{fmt(d.total)}</td><td>{d.count} sales</td></tr>)}</tbody></table>
    </div>
  );
}

function Stat({ icon: Icon, label, value, sub, tone = "neutral" }: { icon: React.ElementType; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "neutral" | "brand" | "success" }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", tone === "brand" ? "bg-brand-soft text-brand" : tone === "success" ? "bg-success-soft text-success" : "bg-surface-2 text-muted")}><Icon className="h-4 w-4" /></span>
        {label}
      </div>
      <p className="num mt-2 text-2xl font-bold tracking-tight">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function PosHome() {
  const { user, currency, timezone } = useApp();
  const can = useCan();
  const now = useNow();
  const [data, setData] = React.useState<HomeData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [ctx, setCtx] = React.useState<Catalog | null>(null);
  const [dialog, setDialog] = React.useState<"open" | "cash" | null>(null);
  const [carts, setCarts] = React.useState({ bills: 0, items: 0, value: 0 });
  const branchId = user.activeBranchId ?? 0;
  const fmt = React.useCallback((n: number) => formatMoney(n, currency), [currency]);

  const load = React.useCallback(async () => {
    try {
      const [h, c] = await Promise.all([api<HomeData>("GET", "/api/v1/pos/home"), api<Catalog>("GET", "/api/v1/pos/context")]);
      setData(h); setCtx(c); setError(null);
    } catch (e) { setError((e as Error).message || "Could not load"); }
  }, []);
  React.useEffect(() => {
    load();
    setCarts(readOpenCarts(branchId, user.id));
    const i = setInterval(load, 60_000);
    return () => clearInterval(i);
  }, [load, branchId, user.id]);

  const backoffice = can("backoffice.access") || user.roleSlug === "super_admin";
  const shift = data?.shift ?? null;
  const mode = shift?.pos_mode ?? data?.default_mode ?? "standard";
  const tillHref = mode === "supermarket" ? "/pos/market" : "/pos";
  const lockTill = async () => { await api("POST", "/api/v1/auth/logout").catch(() => {}); window.location.href = "/cashier"; };
  const reprint = async () => {
    const id = data?.recent.find((r) => r.status === "completed")?.id;
    if (!id) return;
    const reg = ctx?.registers.find((r) => r.session_user_id === user.id) ?? null;
    const p = resolvePrinter(ctx?.printers ?? [], { deviceId: devicePrinterId(branchId), register: reg });
    try { await printSale(id, p ? { ...p, branch_id: branchId } : null); toast.success("Receipt sent to the printer"); } catch (e) { toast.error((e as Error).message); }
  };

  const actions: { key: string; label: string; sub: string; icon: React.ElementType; href?: string; onClick?: () => void; disabled?: boolean; accent?: string }[] = [
    { key: "1", label: "Supermarket POS", sub: "Barcode-first, fast checkout", icon: ScanBarcode, href: "/pos/market", accent: "from-orange-500 to-red-600" },
    { key: "2", label: "Standard POS", sub: "Product tiles and categories", icon: LayoutGrid, href: "/pos", accent: "from-pink-500 to-rose-600" },
    shift
      ? { key: "3", label: "Cash in / out", sub: "Pay-ins and pay-outs", icon: ArrowDownUp, onClick: () => setDialog("cash"), disabled: !can("pos.register"), accent: "from-emerald-500 to-green-600" }
      : { key: "3", label: "Open register", sub: "Count the opening float", icon: PlayCircle, onClick: () => setDialog("open"), disabled: !can("pos.register"), accent: "from-emerald-500 to-green-600" },
    { key: "4", label: "Held bills", sub: `${data?.held_bills ?? 0} waiting`, icon: ListRestart, href: `${tillHref}?open=held`, disabled: !can("pos.hold"), accent: "from-amber-500 to-orange-600" },
    { key: "5", label: "Return / refund", sub: "Find the original sale", icon: Undo2, href: `${tillHref}?open=return`, accent: "from-sky-500 to-blue-600" },
    { key: "6", label: "Reprint receipt", sub: data?.recent[0] ? data.recent[0].invoice_no : "No sale yet", icon: Printer, onClick: reprint, disabled: !data?.recent.length, accent: "from-violet-500 to-purple-600" },
    { key: "7", label: "Switch cashier", sub: "Lock this till", icon: Lock, onClick: lockTill, accent: "from-slate-500 to-slate-700" },
    backoffice
      ? { key: "8", label: "Back office", sub: "Reports, stock, settings", icon: Building2, href: "/home", accent: "from-indigo-500 to-blue-600" }
      : { key: "8", label: "Reminders", sub: "Your to-dos", icon: BellRing, href: "#reminders", onClick: () => document.querySelector<HTMLButtonElement>("[aria-label^='Notifications']")?.click(), accent: "from-indigo-500 to-blue-600" },
  ];

  // number keys 1–8 open the quick actions; Enter starts selling
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.key === "Enter" && shift) { window.location.href = tillHref; return; }
      const a = actions.find((x) => x.key === e.key);
      if (!a || a.disabled) return;
      e.preventDefault();
      if (a.href && !a.href.startsWith("#")) window.location.href = a.href; else a.onClick?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const hour = now ? Number(now.toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: timezone })) : 12;
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <PosTextProvider messages={ctx?.messages}>
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-4 backdrop-blur">
        <BrandMark className="h-8 w-8" />
        <span className="font-bold">OryxPOS</span>
        <span className="hidden text-sm text-muted sm:inline">· POS home</span>
        <div className="ml-auto flex items-center gap-1.5">
          <OnlineBadge />
          <NotificationBell />
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={lockTill}><LogOut className="h-4 w-4" /><span className="hidden sm:inline">Sign out</span></Button>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 p-4 lg:p-6">
        {/* hero: time, who, where */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 p-6 text-white shadow-lg lg:p-8">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-orange-500/25 blur-3xl" />
          <div className="relative grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
            <div>
              <p className="text-sm font-medium text-orange-300">{greeting},</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight lg:text-4xl">{user.name}</h1>
              <div className="mt-4 flex flex-wrap gap-2 text-[13px]">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1"><ShieldCheck className="h-3.5 w-3.5" />{data?.user.role ?? user.roleName}</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1"><Store className="h-3.5 w-3.5" />{data?.branch.name ?? "…"}{data?.branch.code ? ` (${data.branch.code})` : ""}</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1"><Monitor className="h-3.5 w-3.5" />{shift ? shift.register : "No register open"}</span>
                <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1", shift ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/20 text-amber-200")}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", shift ? "bg-emerald-400" : "bg-amber-400")} />{shift ? "On shift" : "Not signed on to a register"}
                </span>
              </div>
            </div>
            <div className="text-left lg:text-right" aria-live="off">
              <p className="num text-5xl font-bold tracking-tight lg:text-6xl" data-testid="pos-home-clock">
                {now ? now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: timezone }) : "--:--:--"}
              </p>
              <p className="mt-1 text-sm text-white/70">{now ? now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone }) : " "}</p>
            </div>
          </div>
          <div className="relative mt-6 flex flex-wrap items-center gap-3">
            {shift ? (
              <Link href={tillHref} className="press inline-flex h-12 items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-5 font-semibold shadow-lg shadow-orange-600/30 transition hover:from-orange-400">
                <PlayCircle className="h-5 w-5" />Start selling · {mode === "supermarket" ? "Supermarket POS" : "Standard POS"}<kbd className="rounded bg-black/20 px-1.5 text-xs">Enter</kbd>
              </Link>
            ) : (
              <button onClick={() => setDialog("open")} disabled={!can("pos.register") || !ctx}
                className="press inline-flex h-12 items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-5 font-semibold shadow-lg shadow-orange-600/30 transition hover:from-orange-400 disabled:opacity-50">
                <PlayCircle className="h-5 w-5" />Open a register to start
              </button>
            )}
            {shift && <span className="text-sm text-white/70">Shift started {formatDateTime(shift.opened_at, timezone)}{now ? ` · ${duration(shift.opened_at, now)}` : ""}</span>}
          </div>
        </section>

        {error && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">{error} <button className="underline" onClick={load}>Try again</button></p>}

        {/* quick actions */}
        <section aria-label="Quick actions" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {actions.map((a, i) => {
            const inner = (
              <>
                <span className={cn("flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md", a.accent)}><a.icon className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{a.label}</span>
                  <span className="block truncate text-xs text-muted">{a.sub}</span>
                </span>
                <kbd className="kbd hidden sm:inline">{a.key}</kbd>
              </>
            );
            const cls = cn("press group flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-pop",
              a.disabled && "pointer-events-none opacity-45");
            return (
              <motion.div key={a.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025, duration: 0.22 }}>
                {a.href && !a.href.startsWith("#") ? <Link href={a.href} className={cls} aria-disabled={a.disabled}>{inner}</Link>
                  : <button type="button" onClick={a.onClick} disabled={a.disabled} className={cn(cls, "w-full")}>{inner}</button>}
              </motion.div>
            );
          })}
        </section>

        {/* figures */}
        {!data ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}</div>
        ) : (
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Today">
            <Stat icon={TrendingUp} tone="brand" label="My sales today" value={fmt(data.day.total)} sub={data.day.discounts > 0 ? `Discounts given ${fmt(data.day.discounts)}` : "Completed sales"} />
            <Stat icon={Receipt} label="Transactions today" value={data.day.count.toLocaleString()} sub={`Average basket ${fmt(data.day.average)}`} />
            <Stat icon={ShoppingBasket} label="Items sold today" value={formatQty(data.day.items)} sub={data.day.count ? `${formatQty(data.day.items / data.day.count)} per sale` : "—"} />
            <Stat icon={Wallet} tone="success" label="Open bills on this till" value={carts.bills ? fmt(carts.value) : "None"} sub={carts.bills ? `${carts.bills} bill${carts.bills === 1 ? "" : "s"} · ${formatQty(carts.items)} items (before tax)` : `${data.held_bills} held bill${data.held_bills === 1 ? "" : "s"} in the branch`} />
          </section>
        )}

        <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-card" aria-label="Current shift">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Current shift</h2>
              {shift && <span className="inline-flex items-center gap-1.5 text-xs text-muted"><Clock className="h-3.5 w-3.5" />{now ? duration(shift.opened_at, now) : ""}</span>}
            </div>
            {!data ? <div className="skeleton mt-4 h-40 rounded-xl" /> : !shift ? (
              <div className="mt-4 rounded-xl bg-surface-2 p-5 text-sm text-muted">
                No register is open for you. {can("pos.register") ? "Choose “Open register” to count the float and start." : "Ask a manager to open a register for you."}
                <ul className="mt-3 space-y-1">
                  {data.registers.map((r) => (
                    <li key={r.id} className="flex items-center gap-2"><span className={cn("h-1.5 w-1.5 rounded-full", r.open ? "bg-success" : "bg-line-strong")} />{r.name}<span className="text-xs">· {r.pos_mode === "supermarket" ? "Supermarket" : "Standard"}</span>{r.open && <span className="ml-auto text-xs">in use by {r.session_user}</span>}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">Register</dt><dd className="mt-0.5 font-semibold">{shift.register}</dd></div>
                  <div className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">Opening float</dt><dd className="num mt-0.5 font-semibold">{fmt(shift.opening_float)}</dd></div>
                  <div className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">Cash expected</dt><dd className="num mt-0.5 font-semibold">{fmt(shift.expected_cash)}</dd></div>
                  <div className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">Shift sales</dt><dd className="num mt-0.5 font-semibold">{fmt(shift.sales_total)}</dd></div>
                  <div className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">Transactions</dt><dd className="num mt-0.5 font-semibold">{shift.sales_count}</dd></div>
                  <div className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">Voids · refunds</dt><dd className="num mt-0.5 font-semibold">{shift.voids} · {fmt(shift.refunds)}</dd></div>
                </dl>
                {shift.by_method.length > 0 && (
                  <ul className="mt-4 divide-y divide-line rounded-xl border border-line text-sm">
                    {shift.by_method.map((m) => (
                      <li key={m.method} className="flex items-center justify-between px-3 py-2"><span>{m.method} <span className="text-xs text-muted">· {m.count}</span></span><span className="num font-medium">{fmt(m.amount)}</span></li>
                    ))}
                  </ul>
                )}
                {backoffice && <Link href={`/registers/${shift.session_id}?close=1`} className="mt-4 inline-flex text-sm font-medium text-danger hover:underline">Close register (Z-report)</Link>}
              </>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-surface p-5 shadow-card" aria-label="Today by hour">
            <h2 className="font-semibold">My sales by hour</h2>
            <p className="text-xs text-muted">Completed sales today, {data ? fmt(data.day.total) : "…"} in total</p>
            <div className="mt-4">{data ? (data.hourly.length ? <HourlyBars data={data.hourly} fmt={fmt} /> : <p className="flex h-28 items-center justify-center text-sm text-muted">No sales yet today.</p>) : <div className="skeleton h-28 rounded-xl" />}</div>
            <h3 className="mt-5 text-sm font-semibold">Recent sales</h3>
            <ul className="mt-2 divide-y divide-line text-sm">
              {(data?.recent ?? []).map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2">
                  <span className="font-mono text-xs">{r.invoice_no}</span>
                  <span className="truncate text-xs text-muted">{r.customer ?? "Walk-in"}{r.methods ? ` · ${r.methods}` : ""}</span>
                  <span className={cn("num ml-auto font-medium", r.status === "voided" && "text-muted line-through")}>{fmt(r.total)}</span>
                </li>
              ))}
              {data && !data.recent.length && <li className="py-3 text-muted">No sales yet.</li>}
            </ul>
          </section>
        </div>
        <p className="flex items-center justify-center gap-1.5 pb-2 text-xs text-muted"><User className="h-3.5 w-3.5" />Signed in as {data?.user.username ?? user.name} · press 1–8 for the quick actions{shift ? ", Enter to start selling" : ""} <RefreshCw className="ml-2 h-3 w-3" />updates every minute</p>
      </main>

      {ctx && <OpenRegisterDialog open={dialog === "open"} registers={ctx.registers} userId={user.id} currency={currency} onCancel={() => setDialog(null)} onOpened={() => { setDialog(null); load(); }} />}
      <CashDialog open={dialog === "cash"} onOpenChange={(o) => { setDialog(o ? "cash" : null); if (!o) load(); }} sessionId={shift?.session_id ?? null} />
    </div>
    </PosTextProvider>
  );
}
