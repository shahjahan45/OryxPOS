"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardList, Trash2 } from "lucide-react";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { ProductPicker, type PickedProduct } from "@/components/shared/product-picker";
import { api, ApiError } from "@/lib/api-client";
import { useApp, useMoney } from "@/components/app/app-context";
import { toISODate } from "@/lib/format";

export interface PoLine { product_id: number; name: string; sku: string; qty: string; unit_cost: string; tax_rate: string }
export interface PoInitial { id: number; supplier_id: number; order_date: string; expected_date: string; note: string; lines: PoLine[] }

export function PurchaseOrderForm({ suppliers, initial, defaultSupplier }: { suppliers: { id: number; name: string }[]; initial?: PoInitial; defaultSupplier?: number }) {
  const { timezone } = useApp();
  const money = useMoney();
  const router = useRouter();
  const [supplier, setSupplier] = React.useState<number | "">(initial?.supplier_id ?? defaultSupplier ?? "");
  const [date, setDate] = React.useState(initial?.order_date ?? toISODate(new Date(), timezone));
  const [expected, setExpected] = React.useState(initial?.expected_date ?? "");
  const [note, setNote] = React.useState(initial?.note ?? "");
  const [lines, setLines] = React.useState<PoLine[]>(initial?.lines ?? []);
  const [busy, setBusy] = React.useState<"draft" | "ordered" | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const add = (p: PickedProduct) => setLines((ls) => ls.some((l) => l.product_id === p.id) ? ls : [...ls, { product_id: p.id, name: p.name, sku: p.sku, qty: "1", unit_cost: String(p.cost_price ?? ""), tax_rate: "0" }]);
  const set = (i: number, patch: Partial<PoLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const subtotal = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0);
  const tax = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0) * (Number(l.tax_rate) || 0) / 100, 0);

  async function save(status: "draft" | "ordered") {
    const errs: Record<string, string> = {};
    if (!supplier) errs.supplier_id = "Choose a supplier";
    if (!lines.length) errs.items = "Add at least one product";
    lines.forEach((l, i) => { if (!(Number(l.qty) > 0)) errs[`items.${i}.qty`] = "Qty > 0"; if (l.unit_cost === "" || Number(l.unit_cost) < 0) errs[`items.${i}.unit_cost`] = "Required"; });
    if (expected && expected < date) errs.expected_date = "Must be on or after the order date";
    setErrors(errs);
    if (Object.keys(errs).length) { toast.error("Please fix the highlighted fields."); return; }
    setBusy(status);
    const body = { supplier_id: supplier, order_date: date, expected_date: expected || null, note, status,
      items: lines.map((l) => ({ product_id: l.product_id, qty: Number(l.qty), unit_cost: Number(l.unit_cost), tax_rate: Number(l.tax_rate) || 0 })) };
    try {
      const r = initial
        ? await api<{ id: number }>("PUT", `/api/v1/purchase-orders/${initial.id}`, body)
        : await api<{ id: number; ref_no: string }>("POST", "/api/v1/purchase-orders", body);
      toast.success(status === "ordered" ? "Purchase order placed" : "Draft saved");
      router.push(`/purchases/orders/${r.id}`);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) { setErrors(e.fieldErrors()); toast.error(e.message); }
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-3">
      <div className="space-y-5 xl:col-span-2">
        <Card>
          <CardHeader title="Order details" />
          <CardBody className="grid gap-4 sm:grid-cols-3">
            <Field label="Supplier" htmlFor="po-s" required error={errors.supplier_id} className="sm:col-span-3">
              <Select id="po-s" value={supplier} onChange={(e) => setSupplier(e.target.value ? Number(e.target.value) : "")} aria-invalid={!!errors.supplier_id}>
                <option value="">Select supplier…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="Order date" htmlFor="po-d" required><Input id="po-d" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="text-left" /></Field>
            <Field label="Expected delivery" htmlFor="po-e" error={errors.expected_date}><Input id="po-e" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} className="text-left" /></Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Items to order" description="Search products to add them. Products with variants are ordered per variant." />
          <div className="border-b border-line p-3"><ProductPicker onPick={add} /></div>
          {lines.length === 0 ? <EmptyState icon={ClipboardList} title="No items yet" description={errors.items ?? "Add the products you want to order."} /> : (
            <Table>
              <thead><tr><Th>Product</Th><Th align="right">Qty</Th><Th align="right">Unit cost</Th><Th align="right">Tax %</Th><Th align="right">Line total</Th><Th /></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.product_id}>
                    <Td><p className="font-medium">{l.name}</p><p className="text-xs text-muted">{l.sku}</p></Td>
                    <Td align="right"><Input type="number" min={0} step="any" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} className="ml-auto h-9 w-24" aria-label={`Quantity of ${l.name}`} aria-invalid={!!errors[`items.${i}.qty`]} /></Td>
                    <Td align="right"><Input type="number" min={0} step="any" value={l.unit_cost} onChange={(e) => set(i, { unit_cost: e.target.value })} className="ml-auto h-9 w-28" aria-label={`Unit cost of ${l.name}`} aria-invalid={!!errors[`items.${i}.unit_cost`]} /></Td>
                    <Td align="right"><Input type="number" min={0} max={100} step="any" value={l.tax_rate} onChange={(e) => set(i, { tax_rate: e.target.value })} className="ml-auto h-9 w-20" aria-label={`Tax rate of ${l.name}`} /></Td>
                    <Td align="right" className="font-medium">{money((Number(l.qty) || 0) * (Number(l.unit_cost) || 0) * (1 + (Number(l.tax_rate) || 0) / 100))}</Td>
                    <Td><Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
      <Card className="h-fit xl:sticky xl:top-20">
        <CardHeader title="Summary" />
        <CardBody className="space-y-3">
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd className="num">{money(subtotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd className="num">{money(tax)}</dd></div>
            <div className="flex justify-between border-t border-line pt-1.5 text-base font-semibold"><dt>Order total</dt><dd className="num">{money(subtotal + tax)}</dd></div>
          </dl>
          <Field label="Note to supplier" htmlFor="po-note"><Textarea id="po-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="text-xs text-muted">An order does not change stock. Stock arrives when you receive the order as a purchase.</p>
          <div className="grid gap-2">
            <Button size="lg" loading={busy === "ordered"} disabled={!!busy} onClick={() => save("ordered")}>Place order</Button>
            <Button variant="outline" loading={busy === "draft"} disabled={!!busy} onClick={() => save("draft")}>Save as draft</Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
