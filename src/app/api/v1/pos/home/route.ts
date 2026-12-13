import { api } from "@/server/request";
import { posHome } from "@/server/services/pos";
export const GET = api({ perm: "pos.sell" }, async ({ ctx }) => posHome(ctx));
