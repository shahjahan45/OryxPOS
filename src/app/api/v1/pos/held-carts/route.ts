import { api } from "@/server/request";
import { sql } from "@/server/db";
import { holdSchema } from "@/lib/schemas";
import { auditCtx } from "@/server/audit";
export const GET = api({ perm: "pos.hold" }, async ({ ctx }) => sql`
  select h.id, h.reference, h.payload, h.created_at, u.name as user_name, r.name as register_name
  from held_carts h join users u on u.id = h.user_id left join registers r on r.id = h.register_id
  where h.branch_id = ${ctx.branchId} and h.status = 'held' order by h.created_at desc`);
export const POST = api({ perm: "pos.hold", schema: holdSchema }, async ({ ctx, body }) => {
  const [h] = await sql`insert into held_carts (branch_id, register_id, user_id, reference, payload)
    values (${ctx.branchId}, ${body.register_id ?? null}, ${ctx.user.id}, ${body.reference}, ${sql.json(body.payload as never)}) returning id`;
  await auditCtx(ctx, { action: "pos.hold", entity: "held_cart", entityId: h.id, after: { reference: body.reference } });
  return { id: h.id };
});
