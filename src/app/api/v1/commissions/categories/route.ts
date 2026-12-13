import { z } from "zod";
import { api } from "@/server/request";
import { sql } from "@/server/db";
import { auditCtx } from "@/server/audit";

const schema = z.object({ rates: z.array(z.object({ id: z.number().int().positive(), pct: z.union([z.number().min(0).max(100), z.null()]) })).max(1000) });
export const PUT = api({ perm: "settings.manage", schema }, async ({ ctx, body }) => {
  await sql.begin(async (tx) => {
    for (const r of body.rates) await tx`update categories set commission_pct = ${r.pct} where id = ${r.id}`;
    await auditCtx(ctx, { action: "commission.category_rates", entity: "settings", entityId: "commission", after: body.rates }, tx);
  });
  return { ok: true };
});
