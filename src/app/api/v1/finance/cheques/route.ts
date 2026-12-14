import { api } from "@/server/request";
import { chequeSchema } from "@/lib/schemas";
import { createCheque, listCheques } from "@/server/services/finance";
/** v1.7: cheque register (?direction=received|issued, status=open|pending|…, due=overdue|week, q). */
export const GET = api({ perm: ["cheques.manage", "accounts.view"] }, async ({ ctx, req }) => {
  const p = new URL(req.url).searchParams;
  return listCheques(ctx, { direction: p.get("direction"), status: p.get("status"), due: p.get("due"), q: p.get("q"), page: Number(p.get("page") ?? 1), per: Number(p.get("per") ?? 25) });
});
export const POST = api({ perm: "cheques.manage", schema: chequeSchema }, async ({ ctx, body }) => createCheque(ctx, body));
