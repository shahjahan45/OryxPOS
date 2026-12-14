"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { useApp, useMoney } from "@/components/app/app-context";
import { denominationsFor } from "@/lib/denominations";

export function CloseRegisterForm({ sessionId, expected, defaultOpen }: { sessionId: number; expected: number; defaultOpen?: boolean }) {
  const [open, setOpen] = React.useState(!!defaultOpen);
  const [counts, setCounts] = React.useState<Record<string, string>>({});
  const [manual, setManual] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string>();
  const money = useMoney();
  const { currency } = useApp();
  const DENOMS = React.useMemo(() => denominationsFor(currency.code), [currency.code]);
  const router = useRouter();
  const fromDenoms = DENOMS.reduce((a, d) => a + d * (Number(counts[String(d)]) || 0), 0);
  const counted = manual !== "" ? Number(manual) : Math.round(fromDenoms * 100) / 100;
  const diff = Math.round((counted - expected) * 100) / 100;
  async function go() {
    setBusy(true); setErr(undefined);
    try {
      const denominations = Object.fromEntries(Object.entries(counts).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]));
      await api("POST", `/api/v1/register-sessions/${sessionId}/close`, { counted_cash: counted, denominations, note });
      toast.success("Register closed");
      setOpen(false);
      window.open(`/print/register/${sessionId}`, "_blank");
      router.replace(`/registers/${sessionId}`);
      router.refresh();
    } catch (e) { if (e instanceof ApiError) setErr(e.fieldErrors().note ?? e.message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="destructive" onClick={() => setOpen(true)}><Lock className="h-4 w-4" />Close register</Button>
      {open && (
        <DialogContent title="Close register" description="Count the cash in the drawer. The session is locked after closing." size="lg"
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={go}>Close and print Z-report</Button></>}>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-[13px] font-medium">Count by denomination</p>
              <div className="grid grid-cols-2 gap-2">
                {DENOMS.map((d) => (
                  <label key={d} className="flex items-center gap-2 text-sm">
                    <span className="num w-14 shrink-0 whitespace-nowrap text-right text-muted">{d >= 1 ? d : d.toFixed(2)} ×</span>
                    <Input type="number" min={0} step={1} value={counts[String(d)] ?? ""} onChange={(e) => { setCounts({ ...counts, [String(d)]: e.target.value }); setManual(""); }} className="h-9" aria-label={`Count of ${d}`} />
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              <Field label="Counted cash total" htmlFor="cr-c" hint="Calculated from the denominations, or type the total."><Input id="cr-c" type="number" step="any" min={0} value={manual !== "" ? manual : String(counted)} onChange={(e) => setManual(e.target.value)} className="text-base" /></Field>
              <dl className="space-y-1.5 rounded-lg bg-surface-2 p-3 text-sm">
                <div className="flex justify-between"><dt>Expected</dt><dd className="num">{money(expected)}</dd></div>
                <div className="flex justify-between"><dt>Counted</dt><dd className="num">{money(counted)}</dd></div>
                <div className={"flex justify-between font-semibold " + (diff < 0 ? "text-danger" : diff > 0 ? "text-warning" : "text-success")}><dt>{diff === 0 ? "Balanced" : diff < 0 ? "Short" : "Over"}</dt><dd className="num">{money(diff)}</dd></div>
              </dl>
              <Field label="Note" htmlFor="cr-n" error={err} hint={diff !== 0 ? "Required when there is a difference." : undefined}><Textarea id="cr-n" value={note} onChange={(e) => setNote(e.target.value)} aria-invalid={!!err} /></Field>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
