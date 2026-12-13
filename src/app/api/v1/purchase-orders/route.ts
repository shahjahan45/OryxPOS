import { api } from "@/server/request";
import { sql } from "@/server/db";
import { createPurchaseOrder } from "@/server/services/purchase-orders";
import { purchaseOrderSchema } from "@/lib/schemas";

export const GET = api({ perm: "purchases.view" }, async ({ ctx, req }) => {
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const supplier = Number(sp.get("supplier_id")) || null;
  return sql`select po.id, po.ref_no, po.status, po.order_date, po.expected_date, po.grand_total, s.name as supplier_name
    from purchase_orders po join suppliers s on s.id = po.supplier_id
    where po.branch_id = ${ctx.branchId} ${status ? sql`and po.status = ${status}` : sql``} ${supplier ? sql`and po.supplier_id = ${supplier}` : sql``}
    order by po.id desc limit 200`;
});

export const POST = api({ perm: "purchases.create", schema: purchaseOrderSchema }, async ({ ctx, body }) => createPurchaseOrder(ctx, body));
