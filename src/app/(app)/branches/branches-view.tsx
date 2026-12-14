"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, Users, MonitorSmartphone, Printer, AlertTriangle, Plus, Pencil, Power, ArrowRightLeft, Receipt, Wallet, UserCheck, Search } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Checkbox, Input } from "@/components/ui/input";
import { EntityForm, type FieldDef } from "@/components/shared/entity-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { useMoney } from "@/components/app/app-context";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export interface BranchRow {
  id: number; code: string; name: string; address: string; phone: string; email: string; is_active: boolean;
  manager_name: string; tax_number: string; default_currency: string; country: string; receipt_header: string; receipt_footer: string;
  staff: number; registers: number; open_registers: number; printers: number;
  today_sales: number; today_bills: number; month_sales: number; month_bills: number; month_expenses: number; low_stock: number;
}

export function BranchesView({ branches, trend, activeBranchId, canManage, canStaff, currencies }: {
  branches: BranchRow[]; trend: { branch_id: number; date: string; total: number }[]; activeBranchId: number;
  canManage: boolean; canStaff: boolean; currencies: string[];
}) {
  const money = useMoney();
  const router = useRouter();
  const [staffFor, setStaffFor] = React.useState<BranchRow | null>(null);

  // keep the figures fresh while the page is open
  React.useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 60_000);
    return () => clearInterval(t);
  }, [router]);

  const fields: FieldDef[] = [
    { name: "code", label: "Code", required: true, hint: "Short code used in invoice numbers, e.g. AIR" },
    { name: "name", label: "Name", required: true },
    { name: "manager_name", label: "Branch manager" },
    { name: "phone", label: "Phone" },
    { name: "email", label: "Email", type: "email" },
    { name: "tax_number", label: "Tax / VAT number", hint: "Printed on this branch's bills (empty = business number)." },
    { name: "address", label: "Address", type: "textarea" },
    { name: "country", label: "Country", type: "select", emptyOption: "Same as local mobile numbers", options: [["QA", "Qatar"], ["LK", "Sri Lanka"], ["SA", "Saudi Arabia"], ["AE", "United Arab Emirates"], ["KW", "Kuwait"], ["BH", "Bahrain"], ["OM", "Oman"], ["IN", "India"]].map(([value, label]) => ({ value, label })) },
    { name: "default_currency", label: "Default bill currency", type: "select", emptyOption: "Main currency", options: currencies.map((c) => ({ value: c, label: c })) },
    { name: "receipt_header", label: "Bill header text", type: "textarea" },
    { name: "receipt_footer", label: "Bill footer text", type: "textarea" },
    { name: "is_active", label: "Active", type: "checkbox" },
  ];

  const active = branches.filter((b) => b.is_active);
  const totals = active.reduce((a, b) => ({ today: a.today + b.today_sales, bills: a.bills + b.today_bills, month: a.month + b.month_sales, staff: a.staff + b.staff, open: a.open + b.open_registers }), { today: 0, bills: 0, month: 0, staff: 0, open: 0 });
  const maxMonth = Math.max(1, ...active.map((b) => b.month_sales));

  const switchTo = async (b: BranchRow) => {
    try { await api("POST", "/api/v1/auth/branch", { branch_id: b.id }); toast.success(`Switched to ${b.name}`); router.push("/dashboard"); router.refresh(); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not switch branch"); }
  };

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Receipt} label="Sales today, all branches" value={money(totals.today)} sub={`${totals.bills} bill${totals.bills === 1 ? "" : "s"}`} />
        <Kpi icon={Wallet} label="Sales this month" value={money(totals.month)} sub={`${active.length} active branch${active.length === 1 ? "" : "es"}`} />
        <Kpi icon={MonitorSmartphone} label="Registers open now" value={String(totals.open)} sub="across all branches" />
        <Kpi icon={Users} label="Staff assignments" value={String(totals.staff)} sub="active accounts per branch" />
      </div>

      {active.length > 1 && (
        <Card>
          <CardHeader title="Branch comparison" description="Sales this month (completed sales, main currency)." />
          <ul className="grid gap-3 px-5 pb-5 pt-4">
            {[...active].sort((a, b) => b.month_sales - a.month_sales).map((b) => (
              <li key={b.id} className="grid grid-cols-[minmax(7rem,12rem)_1fr_auto] items-center gap-3 text-sm">
                <span className="truncate font-medium">{b.name}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full bg-brand transition-[width] duration-700" style={{ width: `${(b.month_sales / maxMonth) * 100}%` }} />
                </span>
                <span className="num w-32 text-right font-semibold">{money(b.month_sales)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">All branches</h2>
        {canManage && (
          <EntityForm title="New branch" endpoint="/api/v1/resources/branches" fields={fields} initial={{ is_active: true }} successMessage="Branch created with Register 1"
            trigger={<Button size="sm"><Plus className="h-4 w-4" />New branch</Button>} />
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {branches.map((b) => {
          const points = trend.filter((t) => t.branch_id === b.id).map((t) => t.total);
          return (
            <Card key={b.id} className={cn("lift flex flex-col overflow-hidden", !b.is_active && "opacity-75")}>
              <div className="flex items-start gap-3 p-5 pb-3">
                <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white", b.is_active ? "bg-gradient-to-br from-brand to-violet-500" : "bg-muted")}>
                  <Building2 className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-semibold">{b.name}</h3>
                    <span className="rounded bg-surface-2 px-1.5 font-mono text-[11px] text-muted">{b.code}</span>
                    {b.id === activeBranchId && <Badge tone="info">Current</Badge>}
                    {b.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted">{[b.manager_name && `Manager: ${b.manager_name}`, b.phone].filter(Boolean).join(" · ") || b.address || "No contact details yet"}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-px border-y border-line bg-line">
                <Metric label="Today" value={money(b.today_sales)} sub={`${b.today_bills} bill${b.today_bills === 1 ? "" : "s"}`} />
                <Metric label="This month" value={money(b.month_sales)} sub={`Expenses ${money(b.month_expenses)}`} />
              </div>
              <div className="flex items-center gap-4 px-5 py-3 text-xs text-muted">
                <span className="inline-flex items-center gap-1"><UserCheck className="h-3.5 w-3.5" />{b.staff} staff</span>
                <span className="inline-flex items-center gap-1"><MonitorSmartphone className="h-3.5 w-3.5" />{b.open_registers}/{b.registers} open</span>
                <span className="inline-flex items-center gap-1"><Printer className="h-3.5 w-3.5" />{b.printers}</span>
                {b.low_stock > 0 && <span className="inline-flex items-center gap-1 text-warning"><AlertTriangle className="h-3.5 w-3.5" />{b.low_stock} low</span>}
                <Sparkline points={points} className="ml-auto" />
              </div>
              <div className="mt-auto flex flex-wrap gap-1 border-t border-line px-3 py-2">
                {b.is_active && b.id !== activeBranchId && <Button variant="ghost" size="sm" onClick={() => switchTo(b)}><ArrowRightLeft className="h-4 w-4" />Open</Button>}
                {b.id === activeBranchId && <LinkButton href="/dashboard" variant="ghost" size="sm">Dashboard</LinkButton>}
                {canManage && <EntityForm title={`Edit ${b.name}`} endpoint="/api/v1/resources/branches" id={b.id} fields={fields} initial={b as never} successMessage="Branch saved"
                  trigger={<Button variant="ghost" size="sm"><Pencil className="h-4 w-4" />Edit</Button>} />}
                {(canStaff || canManage) && <Button variant="ghost" size="sm" onClick={() => setStaffFor(b)}><Users className="h-4 w-4" />Staff</Button>}
                {canManage && (
                  <ConfirmAction endpoint={`/api/v1/branches/${b.id}/status`} body={{ active: !b.is_active }} destructive={b.is_active}
                    title={b.is_active ? `Deactivate ${b.name}?` : `Activate ${b.name}?`}
                    message={b.is_active ? "No one can sell or open a register in this branch until you activate it again. Its data and reports are kept." : "Staff assigned to this branch can sell in it again."}
                    confirmLabel={b.is_active ? "Deactivate" : "Activate"} successMessage={b.is_active ? "Branch deactivated" : "Branch activated"}
                    trigger={<Button variant="ghost" size="sm" className={cn("ml-auto", b.is_active ? "text-danger" : "text-success")}><Power className="h-4 w-4" />{b.is_active ? "Deactivate" : "Activate"}</Button>} />
                )}
              </div>
            </Card>
          );
        })}
      </div>
      <StaffDialog branch={staffFor} canEdit={canStaff} onClose={() => setStaffFor(null)} onSaved={() => { setStaffFor(null); router.refresh(); }} />
    </div>
  );
}

function Kpi({ icon: Icon, label, value, sub }: { icon: React.ElementType; label: string; value: string; sub: string }) {
  return (
    <div className="lift rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center gap-2 text-xs font-medium text-muted"><Icon className="h-4 w-4 text-brand" aria-hidden />{label}</div>
      <p className="num mt-2 text-2xl font-bold tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{sub}</p>
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-surface px-5 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="num text-lg font-semibold">{value}</p>
      <p className="num text-xs text-muted">{sub}</p>
    </div>
  );
}

/** 14-day sales line: one series, so no legend; the title attribute names it. */
function Sparkline({ points, className }: { points: number[]; className?: string }) {
  if (points.length < 2) return null;
  const w = 88, h = 24, max = Math.max(1, ...points);
  const d = points.map((v, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={className} role="img" aria-label="Sales over the last 14 days">
      <title>Sales over the last 14 days</title>
      <path d={d} fill="none" stroke="var(--brand)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface StaffRow { id: number; name: string; username: string; role: string; role_slug: string; status: string; assigned: boolean; all_branches: boolean }

function StaffDialog({ branch, canEdit, onClose, onSaved }: { branch: BranchRow | null; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = React.useState<StaffRow[] | null>(null);
  const [sel, setSel] = React.useState<Set<number>>(new Set());
  const [q, setQ] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (!branch) { setRows(null); setQ(""); return; }
    api<StaffRow[]>("GET", `/api/v1/branches/${branch.id}/staff`)
      .then((r) => { setRows(r); setSel(new Set(r.filter((x) => x.assigned).map((x) => x.id))); })
      .catch((e) => { toast.error((e as Error).message); onClose(); });
  }, [branch, onClose]);
  const save = async () => {
    if (!branch) return;
    setSaving(true);
    try { await api("PUT", `/api/v1/branches/${branch.id}/staff`, { user_ids: [...sel] }); toast.success("Staff updated"); onSaved(); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); }
    finally { setSaving(false); }
  };
  const list = (rows ?? []).filter((r) => !q || `${r.name} ${r.username} ${r.role}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={!!branch} onOpenChange={(o) => !o && onClose()}>
      {branch && (
        <DialogContent title={`Staff of ${branch.name}`} description="Tick the people who work in this branch. They only see and sell in their own branches." size="md"
          footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>{canEdit && <Button loading={saving} onClick={save}>Save staff</Button>}</>}>
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" aria-label="Search staff" className="pl-9" />
          </div>
          {!rows ? (
            <div className="grid gap-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-10 rounded-lg" />)}</div>
          ) : (
            <ul className="scroll-thin max-h-[50vh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {list.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-3">
                  <Checkbox className="flex-1" disabled={!canEdit || r.all_branches} checked={r.all_branches || sel.has(r.id)}
                    onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })}
                    label={<span><span className="font-medium">{r.name}</span> <span className="text-xs text-muted">@{r.username}</span></span>} />
                  <span className="text-xs text-muted">{r.all_branches ? "All branches" : r.role}</span>
                  {r.status !== "active" && <Badge tone="neutral">Inactive</Badge>}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
