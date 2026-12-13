import { api } from "@/server/request";
import { deleteProduct } from "@/server/services/inventory";
export const POST = api({ perm: "products.manage" }, async ({ ctx, params }) => deleteProduct(ctx, Number(params.id), true));
