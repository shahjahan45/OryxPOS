"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { formatQty } from "@/lib/format";

export function PurchaseReturnForm({ purchaseId, items }: { purchaseId: number; items: { id: number; name: string; qty: number; returned: number }[] }) {
  const [open, setOpen] = React.useState(false);
  const [qty, setQty] = React.useState<Record<number, string>>({});
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  const selected = items.filter((i) => Number(qty[i.id]) > 0);
  async function go() {
    setBusy(true);
    try {
      const r = await api<{ ref_no: string }>("POST", `/api/v1/purchases/${purchaseId}/returns`, { reason, items: selected.map((i) => ({ purchase_item_id: i.id, qty: Number(qty[i.id]) })) });
      toast.success(`Return ${r.ref_no} recorded`); setOpen(false); setQty({}); setReason(""); router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Failed"); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" onClick={() => setOpen(true)}><Undo2 className="h-4 w-4" />Return to supplier</Button>
      {open && (
        <DialogContent title="Return to supplier" description="Stock is removed and the supplier balance reduced (debit note)." size="md"
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!selected.length || reason.trim().length < 2} onClick={go}>Record return</Button></>}>
          <div className="space-y-3">
            {items.map((i) => {
              const left = i.qty - i.returned;
              return (
                <div key={i.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 flex-1 truncate">{i.name} <span className="text-muted">(max {formatQty(left)})</span></span>
                  <Input type="number" min={0} max={left} step="any" disabled={left <= 0} value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} className="h-9 w-24" aria-label={`Return quantity of ${i.name}`} />
                </div>
              );
            })}
            <Field label="Reason" htmlFor="prt-r" required><Textarea id="prt-r" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
