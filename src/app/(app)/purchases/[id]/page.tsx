import { notFound } from "next/navigation";
import Link from "next/link";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { PaymentForm } from "@/components/shared/payment-form";
import { M, D, DT } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { PurchaseReturnForm } from "./purchase-return";
import { Tag } from "lucide-react";
import { LinkButton } from "@/components/ui/button";

export default async function PurchaseDetail({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageCtx("purchases.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [p] = await sql`select p.*, s.name as supplier, b.name as branch, u.name as user_name, po.ref_no as po_ref from purchases p join suppliers s on s.id = p.supplier_id
    join branches b on b.id = p.branch_id left join users u on u.id = p.created_by left join purchase_orders po on po.id = p.purchase_order_id where p.id = ${id}`;
  if (!p || !ctx.user.branchIds.includes(p.branch_id)) notFound();
  const [items, payments, returns, methods] = await Promise.all([
    sql`select pi.*, to_char(pi.expiry_date, 'YYYY-MM-DD') as expiry, pr.name, pr.sku from purchase_items pi join products pr on pr.id = pi.product_id where purchase_id = ${id} order by pi.id`,
    sql`select pp.*, pm.name as method, u.name as user_name from purchase_payments pp join payment_methods pm on pm.id = pp.method_id left join users u on u.id = pp.user_id where purchase_id = ${id} order by pp.id`,
    sql`select r.*, u.name as user_name from purchase_returns r left join users u on u.id = r.user_id where purchase_id = ${id} order by r.id`,
    sql`select id, name from payment_methods where is_active and type <> 'credit' order by sort_order`,
  ]);
  return (
    <>
      <PageHeader title={`Purchase ${p.ref_no}`} crumbs={[{ label: "Purchases", href: "/purchases" }, { label: p.ref_no }]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={p.payment_status} /><span><Link href={`/suppliers/${p.supplier_id}`} className="hover:underline">{p.supplier}</Link> · <D v={p.purchase_date} /> · {p.branch}</span></span>}
        actions={<>
          <LinkButton variant="outline" href={`/print/labels?purchase=${id}`} target="_blank"><Tag className="h-4 w-4" />Print labels</LinkButton>
          {can(ctx.user, "purchases.return") && items.some((i) => Number(i.returned_qty) < Number(i.qty)) && <PurchaseReturnForm purchaseId={id} items={items.map((i) => ({ id: i.id, name: i.name, qty: Number(i.qty), returned: Number(i.returned_qty) }))} />}
          {can(ctx.user, "purchases.payment") && Number(p.balance_due) > 0 && <PaymentForm endpoint={`/api/v1/purchases/${id}/payments`} title="Pay this purchase" balance={Number(p.balance_due)} methods={[...methods] as { id: number; name: string }[]} />}
        </>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Items received" />
          <Table>
            <thead><tr><Th>Product</Th><Th align="right">Qty</Th><Th align="right">Unit cost</Th><Th align="right">Tax</Th><Th align="right">Total</Th></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id}><Td><Link href={`/products/${i.product_id}`} className="font-medium hover:underline">{i.name}</Link><p className="text-xs text-muted">{i.sku}{i.batch_no && <> · Batch {i.batch_no}</>}{i.expiry && <> · Exp. <D v={i.expiry} /></>}{Number(i.returned_qty) > 0 && <span className="text-warning"> · {formatQty(i.returned_qty)} returned</span>}</p></Td>
                <Td align="right">{formatQty(i.qty)}</Td><Td align="right"><M v={i.unit_cost} /></Td><Td align="right"><M v={i.tax_amount} /></Td><Td align="right" className="font-medium"><M v={i.line_total} /></Td></tr>
            ))}</tbody>
          </Table>
          <CardBody className="border-t border-line">
            <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd><M v={p.subtotal} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd>−<M v={p.discount} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd><M v={p.tax_total} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Shipping</dt><dd><M v={p.shipping} /></dd></div>
              <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><dt>Total</dt><dd><M v={p.grand_total} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Paid</dt><dd><M v={p.paid_total} /></dd></div>
              {Number(p.returned_total) > 0 && <div className="flex justify-between"><dt className="text-muted">Returned</dt><dd>−<M v={p.returned_total} /></dd></div>}
              <div className="flex justify-between font-semibold"><dt>Balance due</dt><dd className={Number(p.balance_due) > 0 ? "text-warning" : ""}><M v={p.balance_due} /></dd></div>
            </dl>
          </CardBody>
        </Card>
        <div className="space-y-5">
          <Card><CardHeader title="Details" /><CardBody><dl className="space-y-3 text-sm">
            {p.po_ref && <div><dt className="text-xs text-muted">Purchase order</dt><dd><Link href={`/purchases/orders/${p.purchase_order_id}`} className="font-mono text-brand hover:underline">{p.po_ref}</Link></dd></div>}
            <div><dt className="text-xs text-muted">Supplier invoice</dt><dd>{p.supplier_invoice_no ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted">Due date</dt><dd>{p.due_date ? <D v={p.due_date} /> : "—"}</dd></div>
            <div><dt className="text-xs text-muted">Recorded by</dt><dd>{p.user_name} · <DT v={p.created_at} /></dd></div>
            {p.note && <div><dt className="text-xs text-muted">Note</dt><dd>{p.note}</dd></div>}
          </dl></CardBody></Card>
          <Card><CardHeader title="Payments" /><ul className="divide-y divide-line text-sm">
            {payments.length === 0 && <li className="px-5 py-3 text-muted">No payments yet.</li>}
            {payments.map((x) => <li key={x.id} className="flex justify-between px-5 py-3"><div><p>{x.method}{x.reference ? ` · ${x.reference}` : ""}</p><p className="text-xs text-muted"><DT v={x.created_at} /> · {x.user_name}</p></div><M v={x.amount} className="font-medium" /></li>)}
          </ul></Card>
          {returns.length > 0 && <Card><CardHeader title="Returns to supplier" /><ul className="divide-y divide-line text-sm">
            {returns.map((r) => <li key={r.id} className="px-5 py-3"><div className="flex justify-between"><span className="font-mono">{r.ref_no}</span><M v={r.total} /></div><p className="text-xs text-muted"><DT v={r.created_at} /> · {r.user_name} · {r.reason}</p></li>)}
          </ul></Card>}
        </div>
      </div>
    </>
  );
}
