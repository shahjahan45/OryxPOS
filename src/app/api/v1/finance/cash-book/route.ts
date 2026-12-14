import { api } from "@/server/request";
import { cashBook } from "@/server/services/finance";
import { unprocessable } from "@/server/errors";
import { toCsv } from "@/lib/csv";

const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
/** v1.7: the cash book of one account. ?format=csv downloads the period (up to 20,000 rows). */
export const GET = api({ perm: "accounts.view" }, async ({ ctx, req }) => {
  const p = new URL(req.url).searchParams;
  const from = day(p.get("from")), to = day(p.get("to"));
  if (!from || !to || !Number(p.get("account_id"))) throw unprocessable("account_id, from and to (YYYY-MM-DD) are required.");
  const csv = p.get("format") === "csv";
  const r = await cashBook(ctx, { account_id: Number(p.get("account_id")), from, to, kind: p.get("kind"), q: p.get("q"),
    page: csv ? 1 : Number(p.get("page") ?? 1), per: csv ? 20000 : Number(p.get("per") ?? 100) });
  if (!csv) return r;
  const text = toCsv(["Date", "Type", "Reference", "Details", "Party", "Branch", "Money in", "Money out", "Balance"], [
    [r.from, "Opening balance", "", "", "", "", "", "", r.filtered ? "" : r.opening],
    ...r.rows.map((x) => [x.entry_date, x.kind, x.reference, x.description, x.party ?? "", x.branch_name ?? "", x.direction === "in" ? x.amount : "", x.direction === "out" ? x.amount : "", x.balance ?? ""]),
    [r.to, "Closing balance", "", "", "", "", r.money_in, r.money_out, r.closing ?? ""],
  ]);
  const name = r.account.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return new Response("﻿" + text, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="cash-book-${name}-${from}-${to}.csv"`, "Cache-Control": "no-store" } });
});
