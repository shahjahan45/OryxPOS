import { sql } from "../db";
import type { Tx } from "../db";
import { forbidden, notFound, unprocessable } from "../errors";
import { auditCtx } from "../audit";
import { can, type Ctx } from "../auth";

/**
 * v1.7: price levels. The default level is the product's normal selling price; other levels (Family,
 * Wholesale, …) have their own price per product. A product without a price at a level sells at its
 * normal price there. Customers can have a level, which the till picks when the customer is chosen.
 */
export interface PriceLevel { id: number; code: string; name: string; is_default: boolean; is_active: boolean; sort_order: number }

export async function listPriceLevels(activeOnly = false, tx: Tx = sql): Promise<PriceLevel[]> {
  return tx<PriceLevel[]>`select id, code, name, is_default, is_active, sort_order from price_levels
    ${activeOnly ? tx`where is_active` : tx``} order by sort_order, id`;
}

/** Level prices of some products: { productId: { levelId: price } } (default level not included). */
export async function levelPricesFor(productIds: number[], tx: Tx = sql): Promise<Map<number, Record<string, number>>> {
  const out = new Map<number, Record<string, number>>();
  if (!productIds.length) return out;
  const rows = await tx<{ product_id: number; price_level_id: number; price: number }[]>`
    select pp.product_id, pp.price_level_id, pp.price from product_prices pp join price_levels l on l.id = pp.price_level_id
    where pp.product_id in ${tx(productIds)} and l.is_active and not l.is_default`;
  for (const r of rows) {
    const m = out.get(Number(r.product_id)) ?? {};
    m[String(r.price_level_id)] = Number(r.price);
    out.set(Number(r.product_id), m);
  }
  return out;
}

/** Saves a product's prices at the levels given (null = no own price at that level). */
export async function saveLevelPrices(tx: Tx, ctx: Ctx, productId: number, prices: Record<string, number | null> | undefined) {
  if (!prices) return;
  const levels = new Map((await listPriceLevels(false, tx)).map((l) => [l.id, l]));
  for (const [k, v] of Object.entries(prices)) {
    const l = levels.get(Number(k));
    if (!l || l.is_default) continue;
    if (v === null || v === undefined) await tx`delete from product_prices where product_id = ${productId} and price_level_id = ${l.id}`;
    else await tx`insert into product_prices (product_id, price_level_id, price, updated_by) values (${productId}, ${l.id}, ${v}, ${ctx.user.id})
      on conflict (product_id, price_level_id) do update set price = excluded.price, updated_by = excluded.updated_by, updated_at = now()`;
  }
}

/**
 * The level a sale is priced at. The customer's own level is always allowed; choosing another level on
 * the till needs pos.price_level (offline sales were checked on the till).
 */
export async function resolveSaleLevel(tx: Tx, ctx: Ctx, requested: number | null | undefined, customerLevel: number | null, offline: boolean) {
  const levels = await listPriceLevels(true, tx);
  const def = levels.find((l) => l.is_default) ?? null;
  const wanted = requested ?? customerLevel ?? def?.id ?? null;
  if (wanted === null) return { level: null as PriceLevel | null, isDefault: true };
  const level = levels.find((l) => l.id === Number(wanted));
  if (!level) throw unprocessable("This price level is switched off. Choose another one.");
  if (!level.is_default && Number(wanted) !== customerLevel && !offline && !can(ctx.user, "pos.price_level")) {
    throw forbidden(`You are not allowed to sell at the ${level.name} price. Ask a manager.`);
  }
  return { level, isDefault: level.is_default };
}

/**
 * Sets the prices of a level for many products at once: the selling price minus a percentage (e.g. Wholesale =
 * 10 % off), optionally for one category, rounded to a step. Products that already have their own price at the
 * level keep it unless overwrite is on. Returns how many prices were set.
 */
export async function bulkLevelPrices(ctx: Ctx, input: { level_id: number; percent_off: number; category_id?: number | null; round_to?: number; overwrite?: boolean }) {
  if (!can(ctx.user, "products.manage")) throw forbidden();
  return sql.begin(async (tx) => {
    const [l] = await tx`select id, name, is_default from price_levels where id = ${input.level_id}`;
    if (!l) throw notFound("Price level not found.");
    if (l.is_default) throw unprocessable("The Default level is the selling price itself. Choose another level.");
    const factor = 1 - input.percent_off / 100;
    const step = input.round_to && input.round_to > 0 ? input.round_to : 0.01;
    const cat = input.category_id ?? null;
    const rows = await tx`
      insert into product_prices (product_id, price_level_id, price, updated_by)
      select p.id, ${l.id}, greatest(0, round(p.selling_price * ${factor} / ${step}) * ${step}), ${ctx.user.id}
      from products p
      where p.deleted_at is null and not p.has_variants
        and (${cat}::bigint is null or p.category_id = ${cat} or p.category_id in (select id from categories where parent_id = ${cat}))
        and (${!!input.overwrite} or not exists (select 1 from product_prices x where x.product_id = p.id and x.price_level_id = ${l.id}))
      on conflict (product_id, price_level_id) do update set price = excluded.price, updated_by = excluded.updated_by, updated_at = now()
      returning product_id`;
    await auditCtx(ctx, { action: "price_level.bulk", entity: "price_level", entityId: Number(l.id), after: { ...input, count: rows.length } }, tx);
    return { count: rows.length };
  });
}
