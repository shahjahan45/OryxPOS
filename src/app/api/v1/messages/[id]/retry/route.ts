import { api } from "@/server/request";
import { retryMessage } from "@/server/services/messages";

/** v1.6: send a failed message again (once; repeating the request returns the same retry). */
export const POST = api({ perm: "comms.view" }, async ({ ctx, params }) => retryMessage(ctx, Number(params.id)));
