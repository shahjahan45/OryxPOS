import { api } from "@/server/request";
import { getMessage } from "@/server/services/messages";

/** v1.6: one message and its delivery history (live status on the sale-completed screen). */
export const GET = api({}, async ({ ctx, params }) => getMessage(ctx, Number(params.id)));
