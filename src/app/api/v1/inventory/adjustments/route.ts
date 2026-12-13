import { api } from "@/server/request";
import { createAdjustment } from "@/server/services/inventory";
import { adjustmentSchema } from "@/lib/schemas";
export const POST = api({ perm: "inventory.adjust", schema: adjustmentSchema }, async ({ ctx, body }) => createAdjustment(ctx, body));
