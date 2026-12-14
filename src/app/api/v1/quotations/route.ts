import { api } from "@/server/request";
import { quotationSchema } from "@/lib/schemas";
import { createQuotation, listQuotations } from "@/server/services/quotations";

/** v1.7: list quotations (filters: q, status, from, to, page, per). */
export const GET = api({ perm: ["quotations.manage", "sales.view"] }, async ({ ctx, req }) => {
  const u = new URL(req.url).searchParams;
  return listQuotations(ctx, {
    q: u.get("q") ?? undefined, status: u.get("status") ?? undefined, from: u.get("from") ?? undefined, to: u.get("to") ?? undefined,
    page: Number(u.get("page") ?? 1) || 1, per: Number(u.get("per") ?? 25) || 25,
  });
});
/** v1.7: save a quotation (priced on the server like a sale; no stock or money moves). */
export const POST = api({ perm: "quotations.manage", schema: quotationSchema }, async ({ ctx, body }) => createQuotation(ctx, body));
