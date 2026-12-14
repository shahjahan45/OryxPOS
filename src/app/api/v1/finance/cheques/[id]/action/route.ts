import { api } from "@/server/request";
import { chequeActionSchema } from "@/lib/schemas";
import { chequeAction } from "@/server/services/finance";
/** v1.7: deposit, clear, bounce or cancel a cheque. */
export const POST = api({ perm: "cheques.manage", schema: chequeActionSchema }, async ({ ctx, body, params }) => chequeAction(ctx, Number(params.id), body));
