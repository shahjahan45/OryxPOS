import { api } from "@/server/request";
import { listDigitalReceipts } from "@/server/services/digital-receipts";

/** v1.5: history of digital bills with paper-saving figures. `?from&to&status&q&page&per` */
export const GET = api({ perm: "sales.view" }, async ({ ctx, req }) => {
  const p = new URL(req.url).searchParams;
  return listDigitalReceipts(ctx, { from: p.get("from"), to: p.get("to"), status: p.get("status"), search: p.get("q"), page: Number(p.get("page")) || 1, per: Number(p.get("per")) || 25 });
});
