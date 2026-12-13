import { z } from "zod";
import { api } from "@/server/request";
import { sql } from "@/server/db";
import { notFound } from "@/server/errors";
export const POST = api({ perm: "pos.hold", schema: z.object({ action: z.enum(["retrieve", "cancel"]) }) }, async ({ ctx, body, params }) => {
  const [h] = await sql`update held_carts set status = ${body.action === "retrieve" ? "retrieved" : "cancelled"}
    where id = ${Number(params.id)} and branch_id = ${ctx.branchId} and status = 'held' returning id, payload`;
  if (!h) throw notFound("This held bill was already retrieved or removed.");
  return h;
});
