import { api } from "@/server/request";
import { sql } from "@/server/db";
import { can } from "@/server/auth";
export const GET = api({ perm: ["products.view", "pos.sell", "purchases.create", "inventory.adjust", "inventory.transfer"] }, async ({ ctx, req }) => {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const like = "%" + q + "%";
  const rows = await sql`
    select p.id, p.name, p.sku, p.barcode, p.selling_price, ${can(ctx.user, "products.view_cost") ? sql`p.cost_price` : sql`null::numeric`} as cost_price,
      coalesce(t.rate,0) as tax_rate, coalesce(sl.quantity,0) as stock, p.track_stock, p.track_batches, u.short_name as unit, coalesce(u.allow_decimal,false) as allow_decimal
    from products p left join tax_rates t on t.id = p.tax_rate_id left join units u on u.id = p.unit_id
    left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId}
    where p.deleted_at is null and p.is_active and not p.has_variants and (${q} = '' or p.name ilike ${like} or p.sku ilike ${like} or p.barcode = ${q})
    order by (p.barcode = ${q}) desc, p.name limit 20`;
  return rows;
});
