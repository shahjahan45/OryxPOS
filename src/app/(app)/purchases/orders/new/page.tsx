import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { PageHeader } from "@/components/ui/misc";
import { PurchaseOrderForm } from "../po-form";

export const metadata = { title: "New purchase order" };

export default async function NewPurchaseOrder({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
  await pageCtx("purchases.create");
  const sp = await searchParams;
  const suppliers = await sql`select id, name from suppliers where deleted_at is null and is_active order by name`;
  return (
    <>
      <PageHeader title="New purchase order" crumbs={[{ label: "Purchase orders", href: "/purchases/orders" }, { label: "New" }]} description="Order stock from a supplier. Receive it later as a purchase, in one or several deliveries." />
      <PurchaseOrderForm suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} defaultSupplier={sp.supplier ? Number(sp.supplier) : undefined} />
    </>
  );
}
