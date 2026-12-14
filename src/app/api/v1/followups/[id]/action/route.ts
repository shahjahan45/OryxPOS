import { api } from "@/server/request";
import { followupActionSchema } from "@/lib/schemas";
import { followupAction } from "@/server/services/followups";
export const POST = api({ perm: "customers.followup", schema: followupActionSchema }, async ({ ctx, body, params }) => followupAction(ctx, Number(params.id), body));
