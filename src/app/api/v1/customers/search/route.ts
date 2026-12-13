import { api } from "@/server/request";
import { sql } from "@/server/db";
export const GET = api({ perm: ["customers.view", "pos.sell"] }, async ({ req }) => {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const like = "%" + q + "%";
  return sql`select id, code, name, phone, email, balance, credit_limit, is_walk_in from customers
    where deleted_at is null and is_active and (${q} = '' or name ilike ${like} or phone ilike ${like} or code ilike ${like} or email ilike ${like})
    order by is_walk_in desc, name limit 20`;
});
