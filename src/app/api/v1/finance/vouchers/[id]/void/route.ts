import { api } from "@/server/request";
import { voidSchema } from "@/lib/schemas";
import { voidVoucher } from "@/server/services/finance";
export const POST = api({ perm: "accounts.manage", schema: voidSchema }, async ({ ctx, body, params }) => voidVoucher(ctx, Number(params.id), body.reason));
