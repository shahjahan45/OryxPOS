import { sql } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { can, type Ctx } from "../auth";
import { audit, auditCtx } from "../audit";
import { runInBackground } from "../background";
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
    await tx`insert into currency_rate_history (code, rate, changed_by, source) select code, rate, ${ctx.user.id}, 'main_change' from currencies`;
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

// ---------------------------------------------------------------- v1.6: automatic exchange rates
/**
 * ExchangeRate-API "open access" endpoint (no key): GET https://open.er-api.com/v6/latest/{BASE}.
 * Documented at https://www.exchangerate-api.com/docs/free . Rates refresh once a day; the service
 * asks for attribution ("Rates By Exchange Rate API") wherever the rates are shown.
 * FX_API_BASE overrides the address (tests use a stand-in).
 */
const FX_BASE = () => (process.env.FX_API_BASE || "https://open.er-api.com/v6").replace(/\/+$/, "");
export const FX_ATTRIBUTION = { text: "Rates By Exchange Rate API", url: "https://www.exchangerate-api.com" };

export interface FxRunResult {
  id: number | null; status: "success" | "partial" | "failed" | "busy";
  updated: { code: string; from: number; to: number }[]; skipped: { code: string; reason: string }[];
  error: string | null; provider_time: string | null;
}

/** Fetches today's rates for the main currency and updates every currency the service offers. */
export async function updateRatesFromService(ctx: Ctx | null): Promise<FxRunResult> {
  if (ctx && !can(ctx.user, "settings.manage")) throw forbidden();
  const s = await getSettings();
  const main = s.currency.code.toUpperCase();
  const maxPct = Number(s.exchange_rates.max_change_percent) || 0;
  // one run at a time
  const [run] = await sql<{ id: number }[]>`
    insert into fx_update_runs (provider, base_code, status, started_by)
    select ${s.exchange_rates.provider}, ${main}, 'running', ${ctx?.user.id ?? null}
    where not exists (select 1 from fx_update_runs where status = 'running' and started_at > now() - interval '2 minutes')
    returning id`;
  if (!run) return { id: null, status: "busy", updated: [], skipped: [], error: "An update is already running.", provider_time: null };

  const updated: FxRunResult["updated"] = [];
  const skipped: FxRunResult["skipped"] = [];
  let error: string | null = null;
  let providerTime: string | null = null;
  try {
    const res = await fetch(`${FX_BASE()}/latest/${encodeURIComponent(main)}`, { signal: AbortSignal.timeout(15_000), headers: { Accept: "application/json" } });
    if (res.status === 429) throw new Error("The rates service is busy (too many requests). It will be tried again later.");
    const body = (await res.json().catch(() => null)) as { result?: string; "error-type"?: string; base_code?: string; rates?: Record<string, number>; time_last_update_unix?: number } | null;
    if (!res.ok || !body || body.result !== "success") throw new Error(`The rates service answered: ${body?.["error-type"] ?? `HTTP ${res.status}`}`);
    if (String(body.base_code).toUpperCase() !== main || !body.rates) throw new Error("The rates service returned rates for another currency.");
    providerTime = body.time_last_update_unix ? new Date(body.time_last_update_unix * 1000).toISOString() : null;
    const rows = await sql<{ code: string; rate: number }[]>`select code, rate from currencies order by code`;
    for (const c of rows) {
      const perMain = Number(body.rates[c.code]);
      if (!Number.isFinite(perMain) || perMain <= 0) { skipped.push({ code: c.code, reason: "Not offered by the rates service" }); continue; }
      const next = Number((1 / perMain).toFixed(8));
      const cur = Number(c.rate);
      if (next === cur) continue;
      const pct = cur > 0 ? Math.abs(next - cur) / cur * 100 : 0;
      if (maxPct > 0 && pct > maxPct) { skipped.push({ code: c.code, reason: `Changed ${pct.toFixed(1)}% (limit ${maxPct}%). Check it and set it by hand.` }); continue; }
      await sql.begin(async (tx) => {
        await tx`update currencies set rate = ${next}, updated_by = ${ctx?.user.id ?? null}, updated_at = now() where code = ${c.code}`;
        await tx`insert into currency_rate_history (code, rate, changed_by, source) values (${c.code}, ${next}, ${ctx?.user.id ?? null}, 'auto')`;
      });
      updated.push({ code: c.code, from: cur, to: next });
    }
  } catch (e) {
    error = e instanceof Error
      ? e.name === "TimeoutError" ? "The rates service did not answer in time."
        : e instanceof TypeError ? "Could not reach the rates service. Check that this computer is connected to the internet."
          : e.message
      : String(e);
  }
  const status: FxRunResult["status"] = error ? "failed" : skipped.some((x) => !x.reason.startsWith("Not offered")) ? "partial" : "success";
  await sql`update fx_update_runs set status = ${status}, updated = ${sql.json(updated as never)}, skipped = ${sql.json(skipped as never)},
    error = ${error}, provider_time = ${providerTime}, finished_at = now() where id = ${run.id}`;
  const entry = { action: "currency.rates_update", entity: "currency", entityId: main, after: { status, updated, skipped, error } };
  if (ctx) await auditCtx(ctx, entry); else await audit(null, entry);
  return { id: run.id, status, updated, skipped, error, provider_time: providerTime };
}

/**
 * Starts an automatic update in the background when it is switched on and due.
 * Called from busy pages (POS, dashboard), so no scheduler is needed on the shop PC.
 * After a failure it waits at least an hour before trying again.
 */
export async function maybeAutoUpdateRates() {
  const s = await getSettings();
  if (!s.exchange_rates.auto_update) return false;
  const hours = Math.max(6, Number(s.exchange_rates.interval_hours) || 24);
  const [last] = await sql<{ status: string; started_at: Date }[]>`select status, started_at from fx_update_runs order by started_at desc limit 1`;
  if (last) {
    const age = (Date.now() - new Date(last.started_at).getTime()) / 3_600_000;
    if (last.status === "running" && age < 2 / 60) return false;
    if (last.status === "failed" ? age < Math.min(1, hours) : age < hours) return false;
  }
  runInBackground("fx-rates", () => updateRatesFromService(null));
  return true;
}

export async function fxRuns(limit = 10) {
  return sql`select r.id, r.status, r.base_code, r.updated, r.skipped, r.error, r.provider_time, r.started_at, r.finished_at, u.name as user_name
    from fx_update_runs r left join users u on u.id = r.started_by order by r.started_at desc limit ${limit}`;
}

/** Converts an amount in `code` to the main currency at today's rate. Returns the rate used. */
export async function toMainCurrency(code: string | null | undefined, amount: number) {
  const s = await getSettings();
  const main = s.currency.code.toUpperCase();
  if (!code || code.toUpperCase() === main) return { code: null, rate: null, main: amount };
  const [c] = await sql<{ rate: number; is_active: boolean }[]>`select rate, is_active from currencies where code = ${code.toUpperCase()}`;
  if (!c) throw unprocessable(`${code} is not set up on Settings > Currencies.`, [{ path: "currency_code", message: "Unknown currency" }]);
  if (!c.is_active) throw unprocessable(`${code} is switched off on Settings > Currencies.`, [{ path: "currency_code", message: "Currency is not active" }]);
  const rate = Number(c.rate);
  return { code: code.toUpperCase(), rate, main: Number((amount * rate).toFixed(s.currency.decimals)) };
}
