"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2, Truck } from "lucide-react";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { ProductPicker, type PickedProduct } from "@/components/shared/product-picker";
import { api, ApiError } from "@/lib/api-client";
import { useApp, useMoney } from "@/components/app/app-context";
import { toISODate } from "@/lib/format";

interface Line {
  product_id: number; name: string; sku: string; qty: string; unit_cost: string; tax_rate: string; selling_price: string;
  track_batches: boolean; batch_no: string; mfg_date: string; expiry_date: string; po_item_id: number | null; outstanding: number | null;
}
export interface PoPrefill {
  id: number; ref_no: string; supplier_id: number;
  items: { po_item_id: number; product_id: number; name: string; sku: string; outstanding: number; unit_cost: number; tax_rate: number; selling_price: number; track_batches: boolean }[];
}

export function PurchaseForm({ suppliers, methods, canPay, defaultSupplier, po }: { suppliers: { id: number; name: string }[]; methods: { id: number; name: string }[]; canPay: boolean; defaultSupplier?: number; po?: PoPrefill }) {
  const { timezone } = useApp();
  const money = useMoney();
  const router = useRouter();
  const [supplier, setSupplier] = React.useState<number | "">(po?.supplier_id ?? defaultSupplier ?? "");
  const [inv, setInv] = React.useState("");
  const [date, setDate] = React.useState(toISODate(new Date(), timezone));
  const [due, setDue] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>(() => (po?.items ?? []).map((it) => ({
    product_id: it.product_id, name: it.name, sku: it.sku, qty: String(it.outstanding), unit_cost: String(it.unit_cost), tax_rate: String(it.tax_rate),
    selling_price: String(it.selling_price), track_batches: it.track_batches, batch_no: "", mfg_date: "", expiry_date: "", po_item_id: it.po_item_id, outstanding: it.outstanding,
  })));
  const [discount, setDiscount] = React.useState("0");
  const [shipping, setShipping] = React.useState("0");
  const [note, setNote] = React.useState("");
  const [updatePrice, setUpdatePrice] = React.useState(false);
  const [payNow, setPayNow] = React.useState(false);
  const [payMethod, setPayMethod] = React.useState(methods[0]?.id);
  const [payAmount, setPayAmount] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const add = (p: PickedProduct) => setLines((ls) => ls.some((l) => l.product_id === p.id) ? ls : [...ls, { product_id: p.id, name: p.name, sku: p.sku, qty: "1", unit_cost: String(p.cost_price ?? ""), tax_rate: "0", selling_price: String(p.selling_price), track_batches: !!p.track_batches, batch_no: "", mfg_date: "", expiry_date: "", po_item_id: null, outstanding: null }]);
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const subtotal = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0);
  const tax = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0) * (Number(l.tax_rate) || 0) / 100, 0);
  const total = subtotal - (Number(discount) || 0) + tax + (Number(shipping) || 0);

  async function save() {
    const errs: Record<string, string> = {};
    if (!supplier) errs.supplier_id = "Choose a supplier";
    if (!lines.length) errs.items = "Add at least one product";
    lines.forEach((l, i) => { if (!(Number(l.qty) > 0)) errs[`items.${i}.qty`] = "Qty > 0"; if (l.unit_cost === "" || Number(l.unit_cost) < 0) errs[`items.${i}.unit_cost`] = "Required";
      if (l.outstanding != null && Number(l.qty) > l.outstanding) errs[`items.${i}.qty`] = `Max ${l.outstanding}`;
      if (l.track_batches && l.mfg_date && l.expiry_date && l.expiry_date < l.mfg_date) errs[`items.${i}.expiry_date`] = "Before manufacture date"; });
    setErrors(errs);
    if (Object.keys(errs).length) { toast.error("Please fix the highlighted fields."); return; }
    setBusy(true);
    try {
      const r = await api<{ id: number; ref_no: string }>("POST", "/api/v1/purchases", {
        supplier_id: supplier, supplier_invoice_no: inv, purchase_date: date, due_date: due || null, discount: Number(discount) || 0, shipping: Number(shipping) || 0, note,
        update_selling_price: updatePrice,
        items: lines.map((l) => ({ product_id: l.product_id, qty: Number(l.qty), unit_cost: Number(l.unit_cost), tax_rate: Number(l.tax_rate) || 0, selling_price: Number(l.selling_price),
          batch_no: l.track_batches ? l.batch_no || null : null, mfg_date: l.track_batches ? l.mfg_date || null : null, expiry_date: l.track_batches ? l.expiry_date || null : null, po_item_id: l.po_item_id })),
        purchase_order_id: po?.id ?? null,
        payment: payNow && canPay ? { method_id: payMethod, amount: Number(payAmount || total) } : null,
      });
      toast.success(`Purchase ${r.ref_no} saved and stock received`);
      router.push(`/purchases/${r.id}`);
    } catch (e) {
      if (e instanceof ApiError) { setErrors(e.fieldErrors()); toast.error(e.message); }
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-3">
      <div className="space-y-5 xl:col-span-2">
        <Card>
          <CardHeader title="Supplier invoice" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Supplier" htmlFor="pu-s" required error={errors.supplier_id}>
              <Select id="pu-s" value={supplier} disabled={!!po} onChange={(e) => setSupplier(e.target.value ? Number(e.target.value) : "")} aria-invalid={!!errors.supplier_id}>
                <option value="">Select supplier…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="Supplier invoice no." htmlFor="pu-i"><Input id="pu-i" value={inv} onChange={(e) => setInv(e.target.value)} /></Field>
            <Field label="Purchase date" htmlFor="pu-d" required><Input id="pu-d" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="text-left" /></Field>
            <Field label="Due date" htmlFor="pu-due"><Input id="pu-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="text-left" /></Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Items" description={po ? `Receiving against ${po.ref_no}. Adjust quantities to what actually arrived; remove lines that did not arrive.` : "Search products to add them. Batch-tracked products ask for a batch number and expiry date."} />
          <div className="border-b border-line p-3"><ProductPicker onPick={add} /></div>
          {lines.length === 0 ? <EmptyState icon={Truck} title="No items yet" description={errors.items ?? "Add the products you received."} /> : (
            <Table>
              <thead><tr><Th>Product</Th><Th align="right">Qty</Th><Th align="right">Unit cost</Th><Th align="right">Tax %</Th>{updatePrice && <Th align="right">New sell price</Th>}<Th align="right">Line total</Th><Th /></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.product_id}>
                    <Td>
                      <p className="font-medium">{l.name}</p><p className="text-xs text-muted">{l.sku}{l.outstanding != null && ` · ${l.outstanding} outstanding on order`}</p>
                      {l.track_batches && (
                        <div className="mt-2 grid max-w-md grid-cols-3 gap-1.5">
                          <Input value={l.batch_no} onChange={(e) => set(i, { batch_no: e.target.value })} placeholder="Batch / lot no." className="h-8 text-xs" aria-label={`Batch number of ${l.name}`} />
                          <Input type="date" value={l.mfg_date} onChange={(e) => set(i, { mfg_date: e.target.value })} className="h-8 text-left text-xs" aria-label={`Manufacture date of ${l.name}`} title="Manufacture date" />
                          <Input type="date" value={l.expiry_date} onChange={(e) => set(i, { expiry_date: e.target.value })} className="h-8 text-left text-xs" aria-label={`Expiry date of ${l.name}`} title="Expiry date" aria-invalid={!!errors[`items.${i}.expiry_date`]} />
                          <p className="col-span-3 text-[11px] text-muted">{errors[`items.${i}.expiry_date`] ? <span className="text-danger">{errors[`items.${i}.expiry_date`]}</span> : "Batch no. (blank = this purchase's reference) · manufactured · expires"}</p>
                        </div>
                      )}
                    </Td>
                    <Td align="right"><Input type="number" min={0} step="any" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} className="ml-auto h-9 w-24" aria-label={`Quantity of ${l.name}`} aria-invalid={!!errors[`items.${i}.qty`]} /></Td>
                    <Td align="right"><Input type="number" min={0} step="any" value={l.unit_cost} onChange={(e) => set(i, { unit_cost: e.target.value })} className="ml-auto h-9 w-28" aria-label={`Unit cost of ${l.name}`} aria-invalid={!!errors[`items.${i}.unit_cost`]} /></Td>
                    <Td align="right"><Input type="number" min={0} max={100} step="any" value={l.tax_rate} onChange={(e) => set(i, { tax_rate: e.target.value })} className="ml-auto h-9 w-20" aria-label={`Tax rate of ${l.name}`} /></Td>
                    {updatePrice && <Td align="right"><Input type="number" min={0} step="any" value={l.selling_price} onChange={(e) => set(i, { selling_price: e.target.value })} className="ml-auto h-9 w-28" aria-label={`Selling price of ${l.name}`} /></Td>}
                    <Td align="right" className="font-medium">{money((Number(l.qty) || 0) * (Number(l.unit_cost) || 0) * (1 + (Number(l.tax_rate) || 0) / 100))}</Td>
                    <Td><Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
      <div className="space-y-5">
        <Card className="xl:sticky xl:top-20">
          <CardHeader title="Summary" />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Discount" htmlFor="pu-disc"><Input id="pu-disc" type="number" min={0} step="any" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
              <Field label="Shipping / other" htmlFor="pu-ship"><Input id="pu-ship" type="number" min={0} step="any" value={shipping} onChange={(e) => setShipping(e.target.value)} /></Field>
            </div>
            <dl className="space-y-1.5 border-t border-line pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd className="num">{money(subtotal)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd className="num">−{money(Number(discount) || 0)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd className="num">{money(tax)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Shipping</dt><dd className="num">{money(Number(shipping) || 0)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1.5 text-base font-semibold"><dt>Total</dt><dd className="num">{money(total)}</dd></div>
            </dl>
            <Checkbox label="Update selling prices from this invoice" checked={updatePrice} onChange={(e) => setUpdatePrice(e.target.checked)} />
            {canPay && (
              <div className="rounded-lg border border-line p-3">
                <Checkbox label="Record a payment now" checked={payNow} onChange={(e) => setPayNow(e.target.checked)} />
                {payNow && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Select aria-label="Payment method" value={payMethod} onChange={(e) => setPayMethod(Number(e.target.value))}>{methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
                    <Input aria-label="Payment amount" type="number" min={0} step="any" placeholder={total.toFixed(2)} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                  </div>
                )}
              </div>
            )}
            <Field label="Note" htmlFor="pu-note"><Textarea id="pu-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Button size="lg" className="w-full" loading={busy} onClick={save}>Save and receive stock</Button>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
