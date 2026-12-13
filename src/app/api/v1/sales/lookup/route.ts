import { api } from "@/server/request";
import { sql } from "@/server/db";
export const GET = api({ perm: ["sales.view", "sales.view_own", "pos.sell"] }, async ({ ctx, req }) => {
  const inv = (new URL(req.url).searchParams.get("invoice") ?? "").trim();
  return sql`select id, invoice_no, branch_id from sales where (invoice_no = ${inv} or offline_receipt_no = ${inv} or upper(invoice_no) = upper(${inv}))
    and branch_id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])} order by (branch_id = ${ctx.branchId}) desc limit 5`;
});
