import { api } from "@/server/request";
import { searchPosProducts } from "@/server/services/pos";
export const GET = api({ perm: "pos.sell" }, async ({ ctx, req }) => {
  const sp = new URL(req.url).searchParams;
  const cat = Number(sp.get("category"));
  return searchPosProducts(ctx, { q: sp.get("q") ?? "", category: cat > 0 ? cat : null, page: Number(sp.get("page")) || 1, per: Number(sp.get("per")) || 20 });
});
