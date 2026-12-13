import { api } from "@/server/request";
import { sql } from "@/server/db";
import { notFound } from "@/server/errors";
export const GET = api({ perm: ["products.view", "pos.sell"] }, async ({ ctx, req }) => {
  const code = new URL(req.url).searchParams.get("barcode") ?? "";
  const [p] = await sql`select p.id, p.name, p.sku, p.barcode, p.selling_price, coalesce(sl.quantity,0) as stock
    from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId}
    where p.deleted_at is null and not p.has_variants and (p.barcode = ${code} or lower(p.sku) = lower(${code}))`;
  if (!p) throw notFound(`No product with barcode ${code}.`);
  return p;
});
