"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Layers } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** Builds every combination of up to two option lists (e.g. sizes × colours) and creates them as variants. */
export function VariantGenerator({ productId, defaultPrice }: { productId: number; defaultPrice: number }) {
  const [open, setOpen] = React.useState(false);
  const [a, setA] = React.useState("");
  const [b, setB] = React.useState("");
  const [price, setPrice] = React.useState(String(defaultPrice));
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  const A = split(a), B = split(b);
  const labels = A.length && B.length ? A.flatMap((x) => B.map((y) => `${x} / ${y}`)) : A.length ? A : B;
  async function create() {
    setBusy(true);
    try {
      const r = await api<{ created: unknown[] }>("POST", `/api/v1/products/${productId}/variants`, { labels, selling_price: price === "" ? null : Number(price) });
      toast.success(`${r.created.length} variant${r.created.length === 1 ? "" : "s"} created`);
      setOpen(false); setA(""); setB(""); router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not create variants."); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" onClick={() => setOpen(true)}><Layers className="h-4 w-4" />Add variants</Button>
      {open && (
        <DialogContent title="Add variants" description="Type option values separated by commas. Every combination becomes a variant with its own SKU and stock; set barcodes and prices per variant afterwards if they differ." size="md"
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!labels.length || labels.length > 200} loading={busy} onClick={create}>Create {labels.length || ""} variant{labels.length === 1 ? "" : "s"}</Button></>}>
          <div className="space-y-4">
            <Field label="Option 1 (e.g. size)" htmlFor="vg-a"><Input id="vg-a" placeholder="S, M, L, XL" value={a} onChange={(e) => setA(e.target.value)} autoFocus /></Field>
            <Field label="Option 2 (optional, e.g. colour)" htmlFor="vg-b"><Input id="vg-b" placeholder="Red, Blue" value={b} onChange={(e) => setB(e.target.value)} /></Field>
            <Field label="Selling price for the new variants" htmlFor="vg-p"><Input id="vg-p" type="number" min={0} step="any" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
            {labels.length > 0 && <div><p className="mb-1 text-xs text-muted">Will create:</p><div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">{labels.map((l) => <span key={l} className="rounded-full bg-surface-2 px-2 py-0.5 text-xs">{l}</span>)}</div></div>}
            {labels.length > 200 && <p className="text-sm text-danger">At most 200 at a time.</p>}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
