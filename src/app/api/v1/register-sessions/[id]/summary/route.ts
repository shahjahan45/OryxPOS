import { api } from "@/server/request";
import { sql } from "@/server/db";
import { sessionSummary } from "@/server/services/registers";
import { assertBranchAccess, can } from "@/server/auth";
import { forbidden } from "@/server/errors";
export const GET = api({ perm: ["pos.register", "registers.view"] }, async ({ ctx, params }) => {
  const s = await sessionSummary(sql, Number(params.id));
  assertBranchAccess(ctx.user, s.session.branch_id);
  if (s.session.user_id !== ctx.user.id && !can(ctx.user, "registers.view")) throw forbidden();
  return s;
});
