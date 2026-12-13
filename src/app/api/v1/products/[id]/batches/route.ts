import { api } from "@/server/request";
import { sql } from "@/server/db";
import { businessToday, getSettings } from "@/server/settings";
export const GET = api({ perm: ["products.view", "inventory.adjust", "inventory.view"] }, async ({ ctx, params }) => {
  const today = businessToday(await getSettings());
  return sql`select id, batch_no, to_char(expiry_date, 'YYYY-MM-DD') as expiry_date, quantity, (expiry_date < ${today}::date) as expired
    from product_batches where product_id = ${Number(params.id)} and branch_id = ${ctx.branchId} and quantity > 0 order by expiry_date nulls last, id`;
});
