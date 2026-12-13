import { z } from "zod";
import { api } from "@/server/request";
import { checkout } from "@/server/services/sales";
import { checkoutSchema } from "@/lib/schemas";
import { AppError } from "@/server/errors";
import { sql } from "@/server/db";

/** Batched upload of sales made while offline. Each item is processed in its own transaction; the
 * client removes an item from its queue only when the result says ok (or duplicate). */
export const POST = api({ perm: "pos.sell", schema: z.object({ device_id: z.string().max(80), items: z.array(z.unknown()).max(200) }) }, async ({ ctx, body }) => {
  const results = [];
  for (const raw of body.items) {
    const parsed = checkoutSchema.safeParse(raw);
    if (!parsed.success) {
      results.push({ client_uuid: (raw as { client_uuid?: string })?.client_uuid ?? null, ok: false, permanent: true, error: parsed.error.issues[0]?.message });
      continue;
    }
    try {
      const r = await checkout(ctx, { ...parsed.data, source: "offline" });
      results.push({ client_uuid: parsed.data.client_uuid, ok: true, duplicate: r.duplicate, invoice_no: r.invoice_no, sale_id: r.id });
    } catch (e) {
      const err = e as AppError;
      results.push({ client_uuid: parsed.data.client_uuid, ok: false, permanent: err instanceof AppError && err.status < 500, error: err.message });
    }
  }
  const okCount = results.filter((r) => r.ok).length;
  await sql`insert into audit_logs (user_id, user_name, role_name, branch_id, action, entity, after)
    values (${ctx.user.id}, ${ctx.user.name}, ${ctx.user.roleName}, ${ctx.branchId}, 'sync.push', 'sync', ${sql.json({ device_id: body.device_id, items: body.items.length, ok: okCount })})`;
  return { results };
});
