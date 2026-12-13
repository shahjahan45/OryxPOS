"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Check, AlarmClock, Repeat, Trash2, Pencil, ChevronRight, CalendarClock, UserRound, BellPlus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea, Select, Checkbox } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/misc";
import { LEVEL, relTime, type AlertItem } from "@/components/app/notification-bell";

interface Reminder {
  id: number; title: string; note: string | null; due_at: string; repeat: "none" | "daily" | "weekly" | "monthly"; done_at: string | null; last_done_at: string | null;
  assigned_to: number | null; created_by: number | null; assigned_name: string | null; created_name: string | null; done_name: string | null; is_due: boolean; branch_id: number | null;
}
type Tab = "due" | "upcoming" | "done";

function localInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function RemindersView({ initial, alerts, users, me, canAllBranches }: { initial: Reminder[]; alerts: AlertItem[]; users: { id: number; name: string }[]; me: number; canAllBranches: boolean }) {
  const router = useRouter();
  const [tab, setTab] = React.useState<Tab>("due");
  const [edit, setEdit] = React.useState<Reminder | "new" | null>(null);
  const now = Date.now();
  const lists: Record<Tab, Reminder[]> = {
    due: initial.filter((r) => !r.done_at && new Date(r.due_at).getTime() <= now + 3600_000),
    upcoming: initial.filter((r) => !r.done_at && new Date(r.due_at).getTime() > now + 3600_000),
    done: initial.filter((r) => r.done_at).sort((a, b) => +new Date(b.done_at!) - +new Date(a.done_at!)),
  };
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try { await fn(); toast.success(msg); router.refresh(); } catch (e) { toast.error((e as Error).message); }
  };
  const shown = lists[tab];
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="relative flex rounded-xl bg-surface-2 p-1" role="tablist">
            {(["due", "upcoming", "done"] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={cn("relative z-10 rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-all duration-200", tab === t ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink")}>
                {t === "due" ? "Due now" : t === "upcoming" ? "Upcoming" : "Done"}
                <span className={cn("ml-1.5 rounded-full px-1.5 text-[11px] tabular-nums", tab === t ? (t === "due" && lists.due.length ? "bg-danger text-white" : "bg-surface-2") : "bg-transparent")}>{lists[t].length}</span>
              </button>
            ))}
          </div>
          <Button onClick={() => setEdit("new")}><Plus className="h-4 w-4" />New reminder</Button>
        </div>
        {shown.length === 0 ? (
          <EmptyState icon={tab === "done" ? Check : BellPlus} title={tab === "due" ? "Nothing due" : tab === "upcoming" ? "No upcoming reminders" : "Nothing completed yet"}
            description={tab === "done" ? "Completed reminders show here." : "Add reminders for things like paying rent, calling a supplier or counting the cash drawer."}
            action={tab !== "done" ? <Button variant="outline" onClick={() => setEdit("new")}><Plus className="h-4 w-4" />New reminder</Button> : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((r, i) => {
              const overdue = !r.done_at && new Date(r.due_at).getTime() < now;
              return (
                <li key={r.id} className="group flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2/50 animate-page-in" style={{ animationDelay: `${Math.min(i, 10) * 25}ms` }}>
                  <button type="button" disabled={!!r.done_at} onClick={() => act(() => api("POST", `/api/v1/reminders/${r.id}/done`), r.repeat !== "none" ? "Done. Moved to the next date." : "Reminder done")}
                    aria-label="Mark done" className={cn("press mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                      r.done_at ? "border-success bg-success text-white" : "border-line-strong hover:border-success hover:bg-success-soft")}>
                    {r.done_at && <Check className="h-3.5 w-3.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-[14px] font-medium", r.done_at && "text-muted line-through")}>{r.title}</p>
                    {r.note && <p className="mt-0.5 whitespace-pre-line text-[13px] text-muted">{r.note}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                      <span className={cn("inline-flex items-center gap-1", overdue && "font-medium text-danger")}><CalendarClock className="h-3.5 w-3.5" />{new Date(r.done_at ?? r.due_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}{!r.done_at && ` · ${relTime(r.due_at)}`}</span>
                      {r.repeat !== "none" && <span className="inline-flex items-center gap-1"><Repeat className="h-3.5 w-3.5" />Every {r.repeat === "daily" ? "day" : r.repeat === "weekly" ? "week" : "month"}</span>}
                      {r.assigned_name && <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" />{r.assigned_name}</span>}
                      {r.done_at && r.done_name && <span>Done by {r.done_name}</span>}
                      {r.branch_id === null && <span className="rounded bg-surface-2 px-1.5">All branches</span>}
                    </div>
                  </div>
                  {!r.done_at && (
                    <div className="flex shrink-0 items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <button type="button" title="Snooze 1 hour" onClick={() => act(() => api("POST", `/api/v1/reminders/${r.id}/snooze`, { minutes: 60 }), "Snoozed for 1 hour")} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink"><AlarmClock className="h-4 w-4" /></button>
                      {r.created_by === me && <button type="button" title="Edit" onClick={() => setEdit(r)} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink"><Pencil className="h-4 w-4" /></button>}
                      {r.created_by === me && <button type="button" title="Delete" onClick={() => act(() => api("DELETE", `/api/v1/reminders/${r.id}`), "Reminder deleted")} className="rounded-lg p-2 text-muted hover:bg-danger-soft hover:text-danger"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">Live alerts</h2>
        {alerts.length === 0 && <Card className="p-5 text-center text-sm text-muted">All clear: nothing needs attention in this branch.</Card>}
        {alerts.map((a, i) => {
          const L = LEVEL[a.level];
          return (
            <Link key={a.key} href={a.href} className="lift group flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-3.5 shadow-card animate-page-in" style={{ animationDelay: `${i * 40}ms` }}>
              <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", L.cls)}><L.icon className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[13.5px] font-semibold">{a.title}<span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", L.cls)}>{a.count}</span></p>
                <p className="truncate text-[12.5px] text-muted">{a.detail}</p>
              </div>
              <ChevronRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5" />
            </Link>
          );
        })}
      </div>

      <ReminderDialog value={edit} onClose={() => setEdit(null)} users={users} me={me} canAllBranches={canAllBranches} onSaved={() => { setEdit(null); router.refresh(); }} />
    </div>
  );
}

function ReminderDialog({ value, onClose, onSaved, users, me, canAllBranches }: { value: Reminder | "new" | null; onClose: () => void; onSaved: () => void; users: { id: number; name: string }[]; me: number; canAllBranches: boolean }) {
  const r = value === "new" ? null : value;
  const [f, setF] = React.useState({ title: "", note: "", due_at: "", repeat: "none", assigned_to: "", all_branches: false });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!value) return;
    setErr(null);
    const due = r ? new Date(r.due_at) : new Date(Date.now() + 3600_000);
    if (!r) due.setMinutes(0, 0, 0);
    setF({ title: r?.title ?? "", note: r?.note ?? "", due_at: localInput(due), repeat: r?.repeat ?? "none", assigned_to: r?.assigned_to ? String(r.assigned_to) : "", all_branches: r ? r.branch_id === null : false });
  }, [value, r]);
  const quick = (label: string, d: () => Date) => (
    <button type="button" onClick={() => setF((x) => ({ ...x, due_at: localInput(d()) }))} className="press rounded-full border border-line px-2.5 py-1 text-[12px] hover:border-brand/40 hover:text-brand">{label}</button>
  );
  const at = (days: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const body = { title: f.title, note: f.note || null, due_at: new Date(f.due_at).toISOString(), repeat: f.repeat, assigned_to: f.assigned_to ? Number(f.assigned_to) : null, all_branches: f.all_branches };
      if (r) await api("PUT", `/api/v1/reminders/${r.id}`, body); else await api("POST", "/api/v1/reminders", body);
      toast.success(r ? "Reminder updated" : "Reminder added");
      onSaved();
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      {value && (
        <DialogContent title={r ? "Edit reminder" : "New reminder"} description="You get a notification in the bell when it is due."
          footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="reminder-form" loading={busy} disabled={f.title.trim().length < 2 || !f.due_at}>Save</Button></>}>
          <form id="reminder-form" onSubmit={save} className="space-y-3.5">
            {err && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{err}</p>}
            <Field label="What" htmlFor="rm-t" required><Input id="rm-t" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Pay shop rent, call supplier about delivery" /></Field>
            <Field label="Note" htmlFor="rm-n"><Textarea id="rm-n" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <Field label="When" htmlFor="rm-d" required>
              <Input id="rm-d" type="datetime-local" value={f.due_at} onChange={(e) => setF({ ...f, due_at: e.target.value })} />
              <div className="mt-2 flex flex-wrap gap-1.5">{quick("In 1 hour", () => new Date(Date.now() + 3600_000))}{quick("Today 6 PM", () => at(0, 18))}{quick("Tomorrow 9 AM", () => at(1, 9))}{quick("Next week", () => at(7, 9))}</div>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Repeat" htmlFor="rm-r">
                <Select id="rm-r" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })}>
                  <option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option><option value="monthly">Every month</option>
                </Select>
              </Field>
              <Field label="For" htmlFor="rm-a">
                <Select id="rm-a" value={f.assigned_to} onChange={(e) => setF({ ...f, assigned_to: e.target.value })}>
                  <option value="">Everyone in this branch</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.id === me ? `Me (${u.name})` : u.name}</option>)}
                </Select>
              </Field>
            </div>
            {canAllBranches && !r && <Checkbox label="Show in all branches" checked={f.all_branches} onChange={(e) => setF({ ...f, all_branches: e.target.checked })} />}
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
