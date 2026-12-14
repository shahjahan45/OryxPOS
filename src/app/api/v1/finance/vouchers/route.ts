import { api } from "@/server/request";
import { voucherSchema } from "@/lib/schemas";
import { createVoucher, listVouchers } from "@/server/services/finance";

const KINDS = ["other_income", "owner_capital", "owner_drawing", "transfer", "cheque", "asset_purchase", "asset_sale", "adjustment"];
/** v1.7: vouchers (?kind=other_income,owner_capital…). */
export const GET = api({ perm: "accounts.view" }, async ({ ctx, req }) => {
  const p = new URL(req.url).searchParams;
  const kinds = (p.get("kind") ?? "").split(",").filter((k) => KINDS.includes(k));
  return listVouchers(ctx, { kinds: kinds.length ? kinds : KINDS, from: p.get("from"), to: p.get("to"), q: p.get("q"), page: Number(p.get("page") ?? 1), per: Number(p.get("per") ?? 25) });
});
/** Other income, owner capital or drawings, or an adjustment. */
export const POST = api({ perm: "accounts.manage", schema: voucherSchema }, async ({ ctx, body }) => createVoucher(ctx, body));
