"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Undo2, Wallet } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { useMoney } from "@/components/app/app-context";
import { formatQty } from "@/lib/format";

export function SalePaymentForm({ saleId, due, methods }: { saleId: number; due: number; methods: { id: number; name: string }[] }) {
  const [open, setOpen] = React.useState(false);
  const [amount, setAmount] = React.useState(String(due));
  const [method, setMethod] = React.useState(methods[0]?.id);
  const [ref, setRef] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string>();
  const money = useMoney();
  const router = useRouter();
  async function go() {
    setBusy(true); setErr(undefined);
    try {
      await api("POST", `/api/v1/sales/${saleId}/payments`, { method_id: method, amount: Number(amount), reference: ref });
      toast.success("Payment recorded"); setOpen(false); router.refresh();
    } catch (e) { if (e instanceof ApiError) setErr(e.fieldErrors().amount ?? e.message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setAmount(String(due)); setErr(undefined); }}>
      <Button onClick={() => setOpen(true)}><Wallet className="h-4 w-4" />Record payment</Button>
      {open && (
        <DialogContent title="Record payment" description={`Balance due: ${money(due)}`} size="sm" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} onClick={go}>Save payment</Button></>}>
          <div className="space-y-3">
            <Field label="Method" htmlFor="sp-m"><Select id="sp-m" value={method} onChange={(e) => setMethod(Number(e.target.value))}>{methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
            <Field label="Amount" htmlFor="sp-a" error={err}><Input id="sp-a" type="number" step="any" min={0} max={due} value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!err} /></Field>
            <Field label="Reference" htmlFor="sp-r"><Input id="sp-r" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

export function ReturnForm({ saleId, items, methods, due, needsApproval, walkIn, open: initialOpen }: {
  saleId: number; items: { id: number; name: string; qty: number; returned: number; line_total: number }[]; methods: { id: number; name: string; type: string }[];
  due: number; needsApproval: boolean; walkIn: boolean; open?: boolean;
}) {
  const [open, setOpen] = React.useState(!!initialOpen);
  const [qty, setQty] = React.useState<Record<number, string>>({});
  const [restock, setRestock] = React.useState<Record<number, boolean>>({});
  const [reason, setReason] = React.useState("");
  const [method, setMethod] = React.useState<number | "">(methods.find((m) => m.type === "cash")?.id ?? "");
  const [mgr, setMgr] = React.useState({ username: "", secret: "" });
  const [busy, setBusy] = React.useState(false);
  const key = React.useMemo(() => (typeof crypto !== "undefined" ? crypto.randomUUID() : String(Date.now())), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const money = useMoney();
  const router = useRouter();
  const est = items.reduce((a, i) => a + (Number(qty[i.id]) || 0) * (i.line_total / i.qty), 0);
  const refund = Math.max(0, est - due);
  const selected = items.filter((i) => Number(qty[i.id]) > 0);
  async function go() {
    setBusy(true);
    try {
      const r = await api<{ return_no: string; refund_amount: number }>("POST", `/api/v1/sales/${saleId}/returns`, {
        idempotency_key: key, reason, refund_method_id: method || null,
        items: selected.map((i) => ({ sale_item_id: i.id, qty: Number(qty[i.id]), restock: restock[i.id] ?? true })),
        approval: needsApproval ? mgr : null,
      });
      toast.success(`Return ${r.return_no} saved. Refund ${money(r.refund_amount)}.`);
      setOpen(false); router.replace(`/sales/${saleId}`); router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Return failed"); } finally { setBusy(false); }
  }
  const methodList = methods.filter((m) => m.type !== "credit" || !walkIn);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" onClick={() => setOpen(true)}><Undo2 className="h-4 w-4" />Return / refund</Button>
      {open && (
        <DialogContent title="Return items" description="Choose quantities to return. Refund is calculated from what the customer paid per item." size="lg"
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!selected.length || reason.trim().length < 2 || (refund > 0 && !method) || (needsApproval && (!mgr.username || !mgr.secret))} onClick={go}>Process return</Button></>}>
          <div className="space-y-4">
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-3 py-2 text-left">Item</th><th className="px-3 py-2 text-right">Returnable</th><th className="px-3 py-2 text-right">Return qty</th><th className="px-3 py-2 text-left">Restock</th></tr></thead>
                <tbody>
                  {items.map((i) => {
                    const left = Number((i.qty - i.returned).toFixed(4));
                    return (
                      <tr key={i.id} className="border-t border-line">
                        <td className="px-3 py-2">{i.name}</td>
                        <td className="num px-3 py-2 text-right">{formatQty(left)}</td>
                        <td className="px-3 py-2"><Input type="number" min={0} max={left} step="any" disabled={left <= 0} aria-label={`Return quantity for ${i.name}`} value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} className="ml-auto h-9 w-24" /></td>
                        <td className="px-3 py-2"><Checkbox label="Back to stock" checked={restock[i.id] ?? true} onChange={(e) => setRestock({ ...restock, [i.id]: e.target.checked })} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Reason" htmlFor="rt-r" required><Textarea id="rt-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Damaged, wrong size" /></Field>
              <div className="space-y-3">
                <Field label="Refund method" htmlFor="rt-m" hint={due > 0 ? `First ${money(Math.min(due, est))} reduces the unpaid balance.` : undefined}>
                  <Select id="rt-m" value={method} onChange={(e) => setMethod(e.target.value ? Number(e.target.value) : "")}>{methodList.map((m) => <option key={m.id} value={m.id}>{m.type === "credit" ? "Store credit (customer account)" : m.name}</option>)}</Select>
                </Field>
                <div className="rounded-lg bg-surface-2 p-3 text-sm"><div className="flex justify-between"><span>Return value (approx.)</span><span className="num font-semibold">{money(est)}</span></div><div className="flex justify-between text-muted"><span>To refund</span><span className="num">{money(refund)}</span></div></div>
              </div>
            </div>
            {needsApproval && (
              <div className="rounded-lg border border-warning/30 bg-warning-soft p-3">
                <p className="mb-2 text-[13px] font-medium text-warning">Manager approval required</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input placeholder="Manager username" aria-label="Manager username" value={mgr.username} onChange={(e) => setMgr({ ...mgr, username: e.target.value })} autoComplete="off" />
                  <Input placeholder="Password or PIN" aria-label="Manager password or PIN" type="password" value={mgr.secret} onChange={(e) => setMgr({ ...mgr, secret: e.target.value })} autoComplete="off" className="text-left" />
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
