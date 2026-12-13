import { api } from "@/server/request";
import { createPurchaseReturn } from "@/server/services/inventory";
import { purchaseReturnSchema } from "@/lib/schemas";
export const POST = api({ perm: "purchases.return", schema: purchaseReturnSchema }, async ({ ctx, body, params }) => createPurchaseReturn(ctx, Number(params.id), body));
