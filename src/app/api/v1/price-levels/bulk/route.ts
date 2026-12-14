import { z } from "zod";
import { api } from "@/server/request";
import { bulkLevelPrices } from "@/server/services/price-levels";

const schema = z.object({
  level_id: z.coerce.number().int().positive(),
  percent_off: z.coerce.number().min(-500, "Too low").max(100, "At most 100 %"),
  category_id: z.union([z.coerce.number().int().positive(), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  round_to: z.coerce.number().min(0).max(1000).optional(),
  overwrite: z.coerce.boolean().optional(),
});
/** v1.7: set a price level's prices for many products from the selling price (e.g. Wholesale = 10 % off). */
export const POST = api({ perm: "products.manage", schema }, async ({ ctx, body }) => bulkLevelPrices(ctx, body));
