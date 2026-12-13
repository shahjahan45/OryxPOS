import { z } from "zod";
import { api } from "@/server/request";
import { setPurchaseOrderStatus } from "@/server/services/purchase-orders";

const schema = z.object({ action: z.enum(["order", "cancel", "close"]) });
export const POST = api({ perm: "purchases.create", schema }, async ({ ctx, body, params }) => setPurchaseOrderStatus(ctx, Number(params.id), body.action));
