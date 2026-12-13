import { api } from "@/server/request";
import { posCatalog } from "@/server/services/pos";
export const GET = api({ perm: "pos.sell" }, async ({ ctx }) => posCatalog(ctx));
