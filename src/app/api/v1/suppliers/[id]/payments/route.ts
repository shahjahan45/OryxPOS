import { api } from "@/server/request";
import { paySupplier } from "@/server/services/inventory";
import { purchasePaymentSchema } from "@/lib/schemas";
export const POST = api({ perm: "purchases.payment", schema: purchasePaymentSchema }, async ({ ctx, body, params }) => paySupplier(ctx, Number(params.id), body));
