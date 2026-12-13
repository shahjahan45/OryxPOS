"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Wallet } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { useMoney } from "@/components/app/app-context";

export function PaymentForm({ endpoint, title, balance, methods, label = "Record payment", hint }: {
  endpoint: string; title: string; balance: number; methods: { id: number; name: string }[]; label?: string; hint?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState(methods[0]?.id);
  const [ref, setRef] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string>();
  const money = useMoney();
  const router = useRouter();
  async function go() {
    setBusy(true); setErr(undefined);
    try {
      await api("POST", endpoint, { method_id: method, amount: Number(amount), reference: ref, note });
      toast.success("Payment recorded"); setOpen(false); router.refresh();
    } catch (e) { if (e instanceof ApiError) setErr(e.fieldErrors().amount ?? e.message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setAmount(balance > 0 ? String(balance) : ""); setErr(undefined); }}>
      <Button onClick={() => { setOpen(true); setAmount(balance > 0 ? String(balance) : ""); }}><Wallet className="h-4 w-4" />{label}</Button>
      {open && (
        <DialogContent title={title} description={`Current balance: ${money(balance)}${hint ? ` · ${hint}` : ""}`} size="sm"
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!(Number(amount) > 0)} onClick={go}>Save payment</Button></>}>
          <div className="space-y-3">
            <Field label="Method" htmlFor="pf-m"><Select id="pf-m" value={method} onChange={(e) => setMethod(Number(e.target.value))}>{methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
            <Field label="Amount" htmlFor="pf-a" error={err}><Input id="pf-a" type="number" step="any" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!err} autoFocus /></Field>
            <Field label="Reference" htmlFor="pf-r"><Input id="pf-r" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" /></Field>
            <Field label="Note" htmlFor="pf-n"><Input id="pf-n" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
