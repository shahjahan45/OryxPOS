import { notFound, redirect } from "next/navigation";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { PageHeader } from "@/components/ui/misc";
import { getPurchaseOrder } from "@/server/services/purchase-orders";
import { PurchaseOrderForm } from "../../po-form";

export const metadata = { title: "Edit purchase order" };

export default async function EditPurchaseOrder({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageCtx("purchases.create");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const po = await getPurchaseOrder(ctx, id).catch(() => null);
  if (!po) notFound();
  if (po.status !== "draft") redirect(`/purchases/orders/${id}`);
  const suppliers = await sql`select id, name from suppliers where deleted_at is null and is_active order by name`;
  return (
    <>
      <PageHeader title={`Edit ${po.ref_no}`} crumbs={[{ label: "Purchase orders", href: "/purchases/orders" }, { label: po.ref_no, href: `/purchases/orders/${id}` }, { label: "Edit" }]} />
      <PurchaseOrderForm suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        initial={{ id, supplier_id: po.supplier_id, order_date: po.order_day, expected_date: po.expected_day ?? "", note: po.note ?? "",
          lines: po.items.map((i) => ({ product_id: i.product_id, name: i.name, sku: i.sku, qty: String(Number(i.qty)), unit_cost: String(Number(i.unit_cost)), tax_rate: String(Number(i.tax_rate)) })) }} />
    </>
  );
}
