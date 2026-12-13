"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ProductPicker } from "./product-picker";
import { api, ApiError } from "@/lib/api-client";
import { formatQty } from "@/lib/format";

/** Shared form for stock adjustments (signed quantities) and transfers (positive quantities to another branch). */
export function StockDocForm({ mode, branches, reasons }: { mode: "adjustment" | "transfer"; branches?: { id: number; name: string }[]; reasons?: { value: string; label: string }[] }) {
  const [open, setOpen] = React.useState(false);
  type Batch = { id: number; batch_no: string; expiry_date: string | null; quantity: number; expired: boolean };
  type Line = { product_id: number; name: string; stock: number; qty: string; track_batches?: boolean; batches?: Batch[]; batch_id?: string; batch_no?: string; expiry_date?: string };
  const [lines, setLines] = React.useState<Line[]>([]);
  const patch = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const [reason, setReason] = React.useState(reasons?.[0]?.value ?? "");
  const [direction, setDirection] = React.useState<"add" | "remove">("remove");
  const [to, setTo] = React.useState<number | "">(branches?.[0]?.id ?? "");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  const reset = () => { setLines([]); setNote(""); };
  const valid = lines.length > 0 && lines.every((l) => Number(l.qty) > 0) && (mode === "adjustment" || !!to);
  async function save() {
    setBusy(true);
    try {
      const r = mode === "adjustment"
        ? await api<{ ref_no: string }>("POST", "/api/v1/inventory/adjustments", { reason, note, items: lines.map((l) => ({ product_id: l.product_id, qty_change: (direction === "add" ? 1 : -1) * Number(l.qty),
            batch_id: l.track_batches && l.batch_id ? Number(l.batch_id) : null,
            batch_no: l.track_batches && direction === "add" && !l.batch_id ? l.batch_no || null : null,
            expiry_date: l.track_batches && direction === "add" && !l.batch_id ? l.expiry_date || null : null })) })
        : await api<{ ref_no: string }>("POST", "/api/v1/inventory/transfers", { to_branch_id: to, note, items: lines.map((l) => ({ product_id: l.product_id, qty: Number(l.qty) })) });
      toast.success(`${mode === "adjustment" ? "Adjustment" : "Transfer"} ${r.ref_no} saved`);
      setOpen(false); reset(); router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Failed"); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />{mode === "adjustment" ? "New adjustment" : "New transfer"}</Button>
      {open && (
        <DialogContent title={mode === "adjustment" ? "Stock adjustment" : "Send stock to another branch"} size="lg"
          description={mode === "adjustment" ? "Correct stock after a count, or remove damaged, expired or lost items." : "Stock leaves this branch now and arrives when the other branch receives it."}
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!valid} onClick={save}>{mode === "adjustment" ? "Save adjustment" : "Send transfer"}</Button></>}>
          <div className="space-y-4">
            {mode === "adjustment" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Reason" htmlFor="sd-r"><Select id="sd-r" value={reason} onChange={(e) => { setReason(e.target.value); if (["damage", "expired", "theft", "internal_use", "gift"].includes(e.target.value)) setDirection("remove"); }}>{reasons?.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></Field>
                <Field label="Direction" htmlFor="sd-d"><Select id="sd-d" value={direction} onChange={(e) => setDirection(e.target.value as "add" | "remove")}><option value="remove">Remove from stock (−)</option><option value="add">Add to stock (+)</option></Select></Field>
              </div>
            ) : (
              <Field label="Destination branch" htmlFor="sd-to"><Select id="sd-to" value={to} onChange={(e) => setTo(Number(e.target.value))}>{branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
            )}
            <ProductPicker onPick={async (p) => {
              if (lines.some((l) => l.product_id === p.id)) return;
              let batches: Batch[] | undefined;
              if (p.track_batches && mode === "adjustment") batches = await api<Batch[]>("GET", `/api/v1/products/${p.id}/batches`).catch(() => []);
              setLines((ls) => ls.some((l) => l.product_id === p.id) ? ls : [...ls, { product_id: p.id, name: p.name, stock: p.stock, qty: "1", track_batches: p.track_batches, batches, batch_id: "" }]);
            }} />
            {lines.length > 0 && (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {lines.map((l, i) => (
                  <li key={l.product_id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.name}</span><span className="text-xs text-muted">On hand: {formatQty(l.stock)}{l.track_batches && mode === "transfer" && " · batches travel first-expiry-first"}</span></span>
                    {l.track_batches && mode === "adjustment" && (
                      <span className="flex basis-full flex-wrap gap-2 sm:basis-auto">
                        <Select aria-label={`Batch of ${l.name}`} value={l.batch_id ?? ""} onChange={(e) => patch(i, { batch_id: e.target.value })} className="h-9 w-52">
                          <option value="">{direction === "add" ? "New batch…" : "Earliest expiry first"}</option>
                          {l.batches?.map((b) => <option key={b.id} value={b.id}>{b.batch_no} · {b.expiry_date ?? "no expiry"} · {formatQty(b.quantity)}{b.expired ? " (expired)" : ""}</option>)}
                        </Select>
                        {direction === "add" && !l.batch_id && <>
                          <Input aria-label={`New batch number for ${l.name}`} placeholder="Batch no." value={l.batch_no ?? ""} onChange={(e) => patch(i, { batch_no: e.target.value })} className="h-9 w-28" />
                          <Input aria-label={`Expiry date for ${l.name}`} type="date" value={l.expiry_date ?? ""} onChange={(e) => patch(i, { expiry_date: e.target.value })} className="h-9 w-36 text-left" />
                        </>}
                      </span>
                    )}
                    <Input type="number" min={0} step="any" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} className="h-9 w-24" aria-label={`Quantity of ${l.name}`} />
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                  </li>
                ))}
              </ul>
            )}
            <Field label="Note" htmlFor="sd-n"><Textarea id="sd-n" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
