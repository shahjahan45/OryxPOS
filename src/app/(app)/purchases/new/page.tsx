import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader } from "@/components/ui/misc";
import { notFound } from "next/navigation";
import { PurchaseForm, type PoPrefill } from "./purchase-form";

export const metadata = { title: "New purchase" };

export default async function NewPurchase({ searchParams }: { searchParams: Promise<{ supplier?: string; po?: string }> }) {
  const ctx = await pageCtx("purchases.create");
  const sp = await searchParams;
  const [suppliers, methods] = await Promise.all([
    sql`select id, name from suppliers where deleted_at is null and is_active order by name`,
    sql`select id, name from payment_methods where is_active and type <> 'credit' order by sort_order`,
  ]);
  let po: PoPrefill | undefined;
  if (sp.po) {
    const [o] = await sql`select id, ref_no, supplier_id, status from purchase_orders where id = ${Number(sp.po) || 0} and branch_id = ${ctx.branchId}`;
    if (!o || (o.status !== "ordered" && o.status !== "partial")) notFound();
    const items = await sql`select i.id, i.product_id, p.name, p.sku, i.qty - i.received_qty as outstanding, i.unit_cost, i.tax_rate, p.selling_price, p.track_batches
      from purchase_order_items i join products p on p.id = i.product_id where i.po_id = ${o.id} and i.received_qty < i.qty order by i.id`;
    po = { id: o.id, ref_no: o.ref_no, supplier_id: o.supplier_id, items: items.map((i) => ({ po_item_id: i.id, product_id: i.product_id, name: i.name, sku: i.sku,
      outstanding: Number(i.outstanding), unit_cost: Number(i.unit_cost), tax_rate: Number(i.tax_rate), selling_price: Number(i.selling_price), track_batches: i.track_batches })) };
  }
  return (
    <>
      <PageHeader title={po ? `Receive ${po.ref_no}` : "New purchase"} crumbs={[{ label: "Purchases", href: "/purchases" }, { label: "New" }]} description="Receiving stock updates quantities and the weighted-average cost immediately." />
      <PurchaseForm suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} methods={methods.map((m) => ({ id: m.id, name: m.name }))}
        canPay={can(ctx.user, "purchases.payment")} defaultSupplier={sp.supplier ? Number(sp.supplier) : undefined} po={po} />
    </>
  );
}
