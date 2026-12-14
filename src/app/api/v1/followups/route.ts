import { api } from "@/server/request";
import { listFollowups } from "@/server/services/followups";
/** v1.7: follow-ups across customers (?status=open|done|all, scope=overdue|today|week|mine). */
export const GET = api({ perm: "customers.followup" }, async ({ ctx, req }) => {
  const p = new URL(req.url).searchParams;
  return listFollowups(ctx, { status: p.get("status") ?? "open", scope: p.get("scope") ?? undefined, per: Number(p.get("per") ?? 200) });
});
