import { api } from "@/server/request";
import { posCatalog } from "@/server/services/pos";
/** Supermarket till: registers, methods, customers, printers and settings, but no product list (products are looked up on scan). */
export const GET = api({ perm: "pos.sell" }, async ({ ctx }) => posCatalog(ctx, { products: false }));
