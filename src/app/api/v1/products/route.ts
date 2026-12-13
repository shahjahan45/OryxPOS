import { api } from "@/server/request";
import { createProduct } from "@/server/services/inventory";
import { productSchema } from "@/lib/schemas";
export const POST = api({ perm: "products.manage", schema: productSchema }, async ({ ctx, body }) => createProduct(ctx, body));
