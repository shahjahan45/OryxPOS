import { sql } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { getSettings } from "../settings";
import type { z } from "zod";
import type { currencySchema } from "@/lib/schemas";

type CurrencyInput = z.infer<typeof currencySchema>;

/**
 * Extra currencies a sale can be paid in. Amounts are always booked in the main currency
 * (Settings > Business > Currency); the foreign amount and the rate used are kept on the payment.
 * rate = how many units of the main currency one unit of this currency is worth.
 */
export async function listCurrencies(activeOnly = false) {
  return sql`select code, name, symbol, decimals, rate, is_active, symbol_position, updated_at from currencies ${activeOnly ? sql`where is_active` : sql``} order by sort_order, code`;
}

export interface CurrencyInfo { code: string; name: string; symbol: string; decimals: number; rate: number; symbol_position: "before" | "after" }

/** The main currency plus every active currency, in the shape the POS and receipts need. */
export async function currencyOptions(): Promise<{ main: CurrencyInfo; others: CurrencyInfo[] }> {
  const s = await getSettings();
  const rows = await listCurrencies(true);
  return {
    main: { code: s.currency.code.toUpperCase(), name: s.currency.code.toUpperCase(), symbol: s.currency.symbol, decimals: s.currency.decimals, rate: 1, symbol_position: s.currency.symbol_position },
    others: rows.map((r) => ({ code: r.code, name: r.name, symbol: r.symbol, decimals: Number(r.decimals), rate: Number(r.rate), symbol_position: r.symbol_position })),
  };
}

/**
 * Makes another currency the main (book-keeping) currency. Only allowed before the first
 * transaction, because stored amounts are never re-valued. Exchange rates of the other
 * currencies are converted to the new main currency; the old main currency stays available
 * as a foreign currency. Optionally converts product prices/costs and customer credit limits.
 */
export async function setMainCurrency(ctx: Ctx, code: string, convertPrices: boolean) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const s = await getSettings();
  const oldMain = s.currency.code.toUpperCase();
  code = code.toUpperCase();
  if (code === oldMain) return { code };
  return sql.begin(async (tx) => {
    const [txn] = await tx`select (select count(*) from sales) + (select count(*) from purchases) + (select count(*) from expenses) + (select count(*) from register_sessions) as n`;
    if (Number(txn.n) > 0) throw conflict("The main currency can only be changed before the first sale, purchase, expense or register shift, because recorded amounts are not converted. Bill in other currencies from the POS instead, or start a new database.");
    const [target] = await tx`select * from currencies where code = ${code} for update`;
    if (!target) throw notFound("Add the currency first, then make it the main currency.");
    const k = Number(target.rate); // old-main units per 1 unit of the new main
    // every other currency: rate expressed in the new main currency
    await tx`update currencies set rate = round(rate / ${k}, 8), updated_by = ${ctx.user.id}, updated_at = now() where code <> ${code}`;
    await tx`insert into currencies (code, name, symbol, decimals, rate, is_active, symbol_position, updated_by)
      values (${oldMain}, ${oldMain}, ${s.currency.symbol}, ${s.currency.decimals}, round(1 / ${k}::numeric, 8), false, ${s.currency.symbol_position}, ${ctx.user.id})
      on conflict (code) do update set rate = excluded.rate`;
    await tx`delete from currencies where code = ${code}`;
    await tx`insert into currency_rate_history (code, rate, changed_by) select code, rate, ${ctx.user.id} from currencies`;
    const value = { ...s.currency, code, symbol: target.symbol, decimals: Number(target.decimals), symbol_position: target.symbol_position };
    await tx`update settings set value = ${tx.json(value as never)}, updated_by = ${ctx.user.id}, updated_at = now() where key = 'currency'`;
    let converted = 0;
    if (convertPrices) {
      const d = Number(target.decimals);
      const r = await tx`update products set selling_price = round(selling_price / ${k}, ${d}), cost_price = round(cost_price / ${k}, 4), updated_at = now()`;
      await tx`update customers set credit_limit = round(credit_limit / ${k}, ${d})`;
      converted = r.count;
    }
    await auditCtx(ctx, { action: "currency.main_change", entity: "settings", entityId: "currency", before: { code: oldMain }, after: { code, convertPrices, converted } }, tx);
    return { code, converted };
  });
}

export async function saveCurrency(ctx: Ctx, input: CurrencyInput, existingCode?: string) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const main = (await getSettings()).currency.code.toUpperCase();
  if (input.code === main) throw unprocessable(`${main} is the main currency; add other currencies here.`, [{ path: "code", message: "This is the main currency" }]);
  return sql.begin(async (tx) => {
    if (existingCode) {
      const [cur] = await tx`select * from currencies where code = ${existingCode} for update`;
      if (!cur) throw notFound("Currency not found.");
      if (input.code !== existingCode) throw unprocessable("The currency code cannot be changed. Add a new currency instead.");
      await tx`update currencies set name = ${input.name}, symbol = ${input.symbol}, decimals = ${input.decimals}, rate = ${input.rate},
        is_active = ${input.is_active}, symbol_position = ${input.symbol_position}, updated_by = ${ctx.user.id}, updated_at = now() where code = ${existingCode}`;
      if (Number(cur.rate) !== input.rate) await tx`insert into currency_rate_history (code, rate, changed_by) values (${input.code}, ${input.rate}, ${ctx.user.id})`;
      await auditCtx(ctx, { action: "currency.update", entity: "currency", entityId: input.code, before: { rate: cur.rate, is_active: cur.is_active }, after: input }, tx);
    } else {
      const [dup] = await tx`select 1 from currencies where code = ${input.code}`;
      if (dup) throw conflict(`${input.code} already exists.`);
      await tx`insert into currencies (code, name, symbol, decimals, rate, is_active, symbol_position, updated_by) values (${input.code}, ${input.name}, ${input.symbol}, ${input.decimals}, ${input.rate}, ${input.is_active}, ${input.symbol_position}, ${ctx.user.id})`;
      await tx`insert into currency_rate_history (code, rate, changed_by) values (${input.code}, ${input.rate}, ${ctx.user.id})`;
      await auditCtx(ctx, { action: "currency.create", entity: "currency", entityId: input.code, after: input }, tx);
    }
    return { code: input.code };
  });
}

export async function deleteCurrency(ctx: Ctx, code: string) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const [used] = await sql`select 1 where exists (select 1 from sale_payments where currency_code = ${code}) or exists (select 1 from sales where currency_code = ${code})`;
  if (used) throw conflict("This currency has been used for payments. Deactivate it instead.");
  const [c] = await sql`delete from currencies where code = ${code} returning code`;
  if (!c) throw notFound("Currency not found.");
  await auditCtx(ctx, { action: "currency.delete", entity: "currency", entityId: code });
  return { ok: true };
}
