import { api } from "@/server/request";
import { getPurchaseOrder, updatePurchaseOrder } from "@/server/services/purchase-orders";
import { purchaseOrderSchema } from "@/lib/schemas";

export const GET = api({ perm: "purchases.view" }, async ({ ctx, params }) => getPurchaseOrder(ctx, Number(params.id)));
export const PUT = api({ perm: "purchases.create", schema: purchaseOrderSchema }, async ({ ctx, body, params }) => updatePurchaseOrder(ctx, Number(params.id), body));
