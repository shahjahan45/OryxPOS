import { notFound } from "next/navigation";
import Link from "next/link";
import { PackageCheck, Pencil, Printer, Send, Ban, CircleStop } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getPurchaseOrder } from "@/server/services/purchase-orders";
import { PageHeader, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { M, D, DT } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { EmailDocButton } from "@/components/shared/email-doc-button";

export default async function PurchaseOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageCtx("purchases.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const po = await getPurchaseOrder(ctx, id).catch(() => null);
  if (!po) notFound();
  const manage = can(ctx.user, "purchases.create");
  const open = po.status === "ordered" || po.status === "partial";
  return (
    <>
      <PageHeader title={`Purchase order ${po.ref_no}`} crumbs={[{ label: "Purchase orders", href: "/purchases/orders" }, { label: po.ref_no }]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={po.status} /><span><Link href={`/suppliers/${po.supplier_id}`} className="hover:underline">{po.supplier_name}</Link> · <D v={po.order_date} /> · {po.branch_name}</span></span>}
        actions={<>
          <LinkButton variant="outline" href={`/print/purchase-orders/${id}`} target="_blank"><Printer className="h-4 w-4" />Print</LinkButton>
          {po.status !== "draft" && po.status !== "cancelled" && <EmailDocButton endpoint={`/api/v1/purchase-orders/${id}/email`} defaultTo={po.supplier_email ?? ""} label="Email to supplier" />}
          {manage && po.status === "draft" && <LinkButton variant="outline" href={`/purchases/orders/${id}/edit`}><Pencil className="h-4 w-4" />Edit</LinkButton>}
          {manage && po.status === "draft" && <ConfirmAction trigger={<Button><Send className="h-4 w-4" />Place order</Button>} title="Place this order?" message="The order is locked for editing and can be received as goods arrive." endpoint={`/api/v1/purchase-orders/${id}/status`} body={{ action: "order" }} confirmLabel="Place order" destructive={false} successMessage="Order placed" />}
          {manage && (po.status === "draft" || po.status === "ordered") && <ConfirmAction trigger={<Button variant="outline"><Ban className="h-4 w-4" />Cancel order</Button>} title="Cancel this purchase order?" message="Nothing has been received on it. This cannot be undone." endpoint={`/api/v1/purchase-orders/${id}/status`} body={{ action: "cancel" }} confirmLabel="Cancel order" successMessage="Order cancelled" />}
          {manage && po.status === "partial" && <ConfirmAction trigger={<Button variant="outline"><CircleStop className="h-4 w-4" />Close short</Button>} title="Close this order short?" message="The quantities not yet delivered will not be received. Use this when the supplier cannot deliver the rest." endpoint={`/api/v1/purchase-orders/${id}/status`} body={{ action: "close" }} confirmLabel="Close order" successMessage="Order closed" />}
          {manage && open && <LinkButton href={`/purchases/new?po=${id}`}><PackageCheck className="h-4 w-4" />Receive goods</LinkButton>}
        </>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Items" />
          <Table>
            <thead><tr><Th>Product</Th><Th align="right">Ordered</Th><Th align="right">Received</Th><Th align="right">Unit cost</Th><Th align="right">Tax %</Th><Th align="right">Total</Th></tr></thead>
            <tbody>{po.items.map((i) => {
              const done = Number(i.received_qty) >= Number(i.qty);
              return (
                <tr key={i.id}>
                  <Td><Link href={`/products/${i.product_id}`} className="font-medium hover:underline">{i.name}</Link><p className="text-xs text-muted">{i.sku}</p></Td>
                  <Td align="right">{formatQty(i.qty)} {i.unit}</Td>
                  <Td align="right" className={done ? "text-success" : Number(i.received_qty) > 0 ? "text-warning" : "text-muted"}>{formatQty(i.received_qty)}</Td>
                  <Td align="right"><M v={i.unit_cost} /></Td><Td align="right">{Number(i.tax_rate)}</Td>
                  <Td align="right" className="font-medium"><M v={Number(i.qty) * Number(i.unit_cost) * (1 + Number(i.tax_rate) / 100)} /></Td>
                </tr>
              );
            })}</tbody>
          </Table>
          <CardBody className="border-t border-line">
            <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd><M v={po.subtotal} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd><M v={po.tax_total} /></dd></div>
              <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><dt>Total</dt><dd><M v={po.grand_total} /></dd></div>
            </dl>
          </CardBody>
        </Card>
        <div className="space-y-5">
          <Card><CardHeader title="Details" /><CardBody><dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-muted">Expected delivery</dt><dd>{po.expected_date ? <D v={po.expected_date} /> : "—"}</dd></div>
            <div><dt className="text-xs text-muted">Created by</dt><dd>{po.created_by_name ?? "—"} · <DT v={po.created_at} /></dd></div>
            {po.ordered_at && <div><dt className="text-xs text-muted">Ordered</dt><dd><DT v={po.ordered_at} /></dd></div>}
            {po.closed_at && <div><dt className="text-xs text-muted">Closed</dt><dd><DT v={po.closed_at} /></dd></div>}
            {po.note && <div><dt className="text-xs text-muted">Note</dt><dd className="whitespace-pre-line">{po.note}</dd></div>}
          </dl></CardBody></Card>
          <Card><CardHeader title="Deliveries received" /><ul className="divide-y divide-line text-sm">
            {po.receipts.length === 0 && <li className="px-5 py-3 text-muted">Nothing received yet.</li>}
            {po.receipts.map((r) => <li key={r.id} className="flex justify-between px-5 py-3"><div><Link href={`/purchases/${r.id}`} className="font-mono text-brand hover:underline">{r.ref_no}</Link><p className="text-xs text-muted"><D v={r.purchase_date} /></p></div><M v={r.grand_total} className="font-medium" /></li>)}
          </ul></Card>
        </div>
      </div>
    </>
  );
}
