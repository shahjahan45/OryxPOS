import { api } from "@/server/request";
import { addPurchasePayment } from "@/server/services/inventory";
import { purchasePaymentSchema } from "@/lib/schemas";
export const POST = api({ perm: "purchases.payment", schema: purchasePaymentSchema }, async ({ ctx, body, params }) => addPurchasePayment(ctx, Number(params.id), body));
