import { api } from "@/server/request";
import { globalSearch } from "@/server/services/search";
export const GET = api({}, async ({ ctx, req }) => {
  const u = new URL(req.url);
  return globalSearch(ctx, u.searchParams.get("q") ?? "", Math.min(20, Math.max(1, Number(u.searchParams.get("limit")) || 8)));
});
