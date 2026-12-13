import { z } from "zod";
import { api } from "@/server/request";
import { createVariants } from "@/server/services/inventory";

const schema = z.object({
  labels: z.array(z.string().trim().min(1).max(120)).min(1, "Enter at least one variant").max(200),
  selling_price: z.union([z.coerce.number().min(0), z.null()]).optional(),
  cost_price: z.union([z.coerce.number().min(0), z.null()]).optional(),
});
export const POST = api({ perm: "products.manage", schema }, async ({ ctx, body, params }) => createVariants(ctx, Number(params.id), body));
