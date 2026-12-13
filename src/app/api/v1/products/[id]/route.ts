import { api } from "@/server/request";
import { can } from "@/server/auth";
import { deleteProduct, updateProduct } from "@/server/services/inventory";
import { productSchema } from "@/lib/schemas";
export const PUT = api({ perm: "products.manage", schema: productSchema }, async ({ ctx, body, params }) => updateProduct(ctx, Number(params.id), body, can(ctx.user, "products.view_cost")));
export const DELETE = api({ perm: "products.manage" }, async ({ ctx, params }) => deleteProduct(ctx, Number(params.id)));
