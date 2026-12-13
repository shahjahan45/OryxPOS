import { api } from "@/server/request";
import { scanProduct } from "@/server/services/pos";
export const GET = api({ perm: "pos.sell" }, async ({ ctx, req }) => scanProduct(ctx, new URL(req.url).searchParams.get("code") ?? ""));
