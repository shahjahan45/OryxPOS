import { api } from "@/server/request";
import { createPurchase } from "@/server/services/inventory";
import { purchaseSchema } from "@/lib/schemas";
import { can } from "@/server/auth";
export const POST = api({ perm: "purchases.create", schema: purchaseSchema }, async ({ ctx, body }) => {
  if (body.payment && !can(ctx.user, "purchases.payment")) body.payment = null;
  return createPurchase(ctx, body);
});
