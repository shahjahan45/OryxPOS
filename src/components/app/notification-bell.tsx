"use client";
import * as React from "react";
import Link from "next/link";
import * as DM from "@radix-ui/react-dropdown-menu";
import { Bell, AlertTriangle, AlertOctagon, Info, Check, AlarmClock, ChevronRight, BellRing } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";

export interface AlertItem { key: string; level: "danger" | "warning" | "info"; title: string; detail: string; href: string; count: number }
interface DueReminder { id: number; title: string; due_at: string; repeat: string }
interface Summary { alerts: AlertItem[]; reminders: DueReminder[]; count: number }

export const LEVEL = {
  danger: { icon: AlertOctagon, cls: "bg-danger-soft text-danger" },
  warning: { icon: AlertTriangle, cls: "bg-warning-soft text-warning" },
  info: { icon: Info, cls: "bg-info-soft text-info" },
} as const;

export function relTime(iso: string) {
  const diff = (new Date(iso).getTime() - Date.now()) / 60000;
  const abs = Math.abs(diff);
  const s = abs < 1 ? "now" : abs < 60 ? `${Math.round(abs)} min` : abs < 1440 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} d`;
  return s === "now" ? "now" : diff < 0 ? `${s} ago` : `in ${s}`;
}

/** Header bell: live stock/expiry/credit alerts and reminders that are due. Refreshes every minute. */
export function NotificationBell({ tone = "default" }: { tone?: "default" | "dark" }) {
  const [data, setData] = React.useState<Summary | null>(null);
  const [open, setOpen] = React.useState(false);
  const announced = React.useRef(new Set<number>());
  const load = React.useCallback(async () => {
    try {
      const s = await api<Summary>("GET", "/api/v1/reminders/summary");
      setData(s);
      // Pop a toast once for each reminder that has just become due.
      for (const r of s.reminders) {
        if (!announced.current.has(r.id) && new Date(r.due_at).getTime() <= Date.now()) {
          announced.current.add(r.id);
          toast(r.title, { description: "Reminder due", icon: <BellRing className="h-4 w-4 text-brand" /> });
        }
      }
    } catch { /* offline: keep the last data */ }
  }, []);
  React.useEffect(() => {
    void load();
    const t = setInterval(load, 60_000);
    const vis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [load]);
  React.useEffect(() => { if (open) void load(); }, [open, load]);

  const done = async (id: number) => {
    try { await api("POST", `/api/v1/reminders/${id}/done`); toast.success("Reminder done"); void load(); }
    catch (e) { toast.error((e as Error).message); }
  };
  const count = data?.count ?? 0;
  return (
    <DM.Root open={open} onOpenChange={setOpen}>
      <DM.Trigger aria-label={count ? `Notifications, ${count} need attention` : "Notifications"}
        className={cn("press relative rounded-lg p-2 transition-colors", tone === "dark" ? "text-slate-300 hover:bg-white/10 hover:text-white" : "text-muted hover:bg-surface-2 hover:text-ink")}>
        <Bell className={cn("h-5 w-5", count > 0 && "origin-top animate-[bell_2.4s_ease-in-out_1]")} />
        {count > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white ring-2 ring-surface">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-line bg-surface shadow-pop">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {count > 0 && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger">{count} need attention</span>}
          </div>
          <div className="scroll-thin max-h-[60vh] overflow-y-auto p-1.5">
            {!data ? <div className="space-y-2 p-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 rounded-xl" />)}</div> : (
              <>
                {data.reminders.length > 0 && <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Reminders</p>}
                {data.reminders.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-surface-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"><AlarmClock className="h-[18px] w-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{r.title}</p>
                      <p className="text-[11.5px] text-muted">Due {relTime(r.due_at)}{r.repeat !== "none" ? ` · repeats ${r.repeat}` : ""}</p>
                    </div>
                    <button type="button" onClick={() => done(r.id)} className="press inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[12px] font-medium hover:border-success/40 hover:text-success"><Check className="h-3.5 w-3.5" />Done</button>
                  </div>
                ))}
                {data.alerts.length > 0 && <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Alerts</p>}
                {data.alerts.map((a) => {
                  const L = LEVEL[a.level];
                  return (
                    <DM.Item key={a.key} asChild>
                      <Link href={a.href} className="group flex items-center gap-3 rounded-xl px-2.5 py-2 outline-none data-[highlighted]:bg-surface-2">
                        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", L.cls)}><L.icon className="h-[18px] w-[18px]" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium">{a.title}</p>
                          <p className="truncate text-[11.5px] text-muted">{a.detail}</p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    </DM.Item>
                  );
                })}
                {data.alerts.length === 0 && data.reminders.length === 0 && (
                  <div className="px-4 py-10 text-center">
                    <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-success-soft text-success"><Check className="h-5 w-5" /></span>
                    <p className="mt-3 text-sm font-medium">All clear</p>
                    <p className="text-xs text-muted">No alerts and no reminders due.</p>
                  </div>
                )}
              </>
            )}
          </div>
          <DM.Item asChild>
            <Link href="/reminders" className="flex items-center justify-center gap-1.5 border-t border-line px-4 py-2.5 text-[13px] font-medium text-brand outline-none data-[highlighted]:bg-surface-2">Open reminders<ChevronRight className="h-4 w-4" /></Link>
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
