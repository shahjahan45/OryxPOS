import { api } from "@/server/request";
import { followupSchema } from "@/lib/schemas";
import { createFollowup, customerTimeline, listFollowups } from "@/server/services/followups";
/** v1.7: a customer's open follow-ups and visit history (contacts and purchases). */
export const GET = api({ perm: "customers.view" }, async ({ ctx, params }) => {
  const id = Number(params.id);
  const [open, history] = await Promise.all([listFollowups(ctx, { customerId: id, status: "open" }), customerTimeline(ctx, id)]);
  return { open, history };
});
export const POST = api({ perm: "customers.followup", schema: followupSchema }, async ({ ctx, body, params }) => createFollowup(ctx, Number(params.id), body));
