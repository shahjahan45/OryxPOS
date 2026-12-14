import { sql } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { assertBranchAccess, can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { getSettings, businessToday } from "../settings";
import { nextDocNumber } from "../sequences";
import { calculateCart } from "@/lib/domain/cart";
import { M } from "../money";
import { levelPricesFor, resolveSaleLevel } from "./price-levels";
import type { QuotationInput } from "@/lib/schemas";

/**
 * v1.7: quotations (price offers). Made from the till's cart or the back office, priced like a sale (price level,
 * discounts, tax) but they never move stock or money. "Open on POS" loads one into a bill; the sale then marks it
 * converted. Statuses: open → accepted → converted, or cancelled. Main currency only.
 */
export async function createQuotation(ctx: Ctx, input: QuotationInput) {
  if (!can(ctx.user, "quotations.manage")) throw forbidden();
  assertBranchAccess(ctx.user, ctx.branchId);
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    let customer: { id: number; name: string; phone: string | null; price_level_id: number | null } | null = null;
    if (input.customer_id) {
      const [c] = await tx`select id, name, phone, price_level_id, is_walk_in from customers where id = ${input.customer_id} and deleted_at is null`;
      if (!c) throw unprocessable("Customer not found.", [{ path: "customer_id", message: "Not found" }]);
      if (!c.is_walk_in) customer = { id: Number(c.id), name: c.name, phone: c.phone, price_level_id: c.price_level_id ? Number(c.price_level_id) : null };
    }
    const { level, isDefault } = await resolveSaleLevel(tx, ctx, input.price_level_id, customer?.price_level_id ?? null, false);
    const ids = [...new Set(input.lines.map((l) => l.product_id))];
    const products = await tx<{ id: number; name: string; sku: string; selling_price: number; tax_rate: number | null; ok: boolean }[]>`
      select p.id, p.name, p.sku, p.selling_price, t.rate as tax_rate, (p.is_active and not p.has_variants and p.deleted_at is null) as ok
      from products p left join tax_rates t on t.id = p.tax_rate_id where p.id in ${tx(ids)}`;
    const byId = new Map(products.map((p) => [Number(p.id), p]));
    for (const l of input.lines) if (!byId.get(l.product_id)?.ok) throw unprocessable(`Product #${l.product_id} is not available.`);
    const lp = level && !isDefault ? await levelPricesFor(ids, tx) : new Map<number, Record<string, number>>();
    const priced = input.lines.map((l) => {
      const p = byId.get(l.product_id)!;
      return { ...l, p, price: Number(lp.get(l.product_id)?.[String(level?.id)] ?? p.selling_price) };
    });
    const discountOk = can(ctx.user, "pos.discount") || can(ctx.user, "pos.discount_override");
    if (!discountOk && (input.cart_discount_type || priced.some((l) => l.discount_type))) throw forbidden("You are not allowed to give discounts.");
    const calc = calculateCart({
      lines: priced.map((l) => ({ qty: l.qty, unitPrice: l.price, taxRate: Number(l.p.tax_rate ?? 0), discountType: l.discount_type ?? null, discountValue: Number(l.discount_value ?? 0) })),
      cartDiscountType: input.cart_discount_type ?? null, cartDiscountValue: Number(input.cart_discount_value ?? 0),
      pricesIncludeTax: settings.tax.prices_include_tax, decimals: d, roundingIncrement: 0,
    });
    const quoteNo = await nextDocNumber(tx, ctx.branchId, "quotation");
    const validUntil = input.valid_until ?? addDays(businessToday(settings), input.valid_days ?? 14);
    const [q] = await tx`insert into quotations (quote_no, branch_id, customer_id, customer_name, customer_phone, price_level_id, valid_until, note,
        subtotal, discount_total, tax_total, grand_total, cart_discount_type, cart_discount_value, created_by)
      values (${quoteNo}, ${ctx.branchId}, ${customer?.id ?? null}, ${input.customer_name ?? customer?.name ?? null}, ${input.customer_phone ?? customer?.phone ?? null},
        ${level && !isDefault ? level.id : null}, ${validUntil}, ${input.note ?? null},
        ${M(calc.subtotal, d)}, ${M(calc.discountTotal, d)}, ${M(calc.taxTotal, d)}, ${M(calc.grandTotal, d)},
        ${input.cart_discount_type ?? null}, ${input.cart_discount_value ?? 0}, ${ctx.user.id})
      returning id`;
    for (let i = 0; i < priced.length; i++) {
      const l = priced[i];
      await tx`insert into quotation_items (quotation_id, product_id, name, sku, qty, unit_price, discount_type, discount_value, tax_rate, line_total)
        values (${q.id}, ${l.product_id}, ${l.p.name}, ${l.p.sku}, ${l.qty}, ${l.price}, ${l.discount_type ?? null}, ${l.discount_value ?? 0},
          ${Number(l.p.tax_rate ?? 0)}, ${M(calc.lines[i].total, d)})`;
    }
    await auditCtx(ctx, { action: "quotation.create", entity: "quotation", entityId: Number(q.id), after: { quote_no: quoteNo, total: M(calc.grandTotal, d) } }, tx);
    return { id: Number(q.id), quote_no: quoteNo, grand_total: M(calc.grandTotal, d) };
  });
}

function addDays(day: string, n: number) {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export interface QuotationItem {
  id: number; product_id: number; name: string; sku: string | null; qty: number; unit_price: number; discount_type: "percent" | "fixed" | null; discount_value: number;
  tax_rate: number; line_total: number; barcode: string | null; base_price: number; track_stock: boolean; unit: string; allow_decimal: boolean; stock: number;
  available: boolean; level_prices: Record<string, number> | null;
}
export interface QuotationDetail {
  id: number; quote_no: string; branch_id: number; branch_name: string; branch_address: string | null; branch_phone: string | null;
  customer_id: number | null; customer_name: string | null; customer_phone: string | null; customer_email: string | null; customer_address: string | null;
  price_level_id: number | null; price_level_name: string | null; status: "open" | "accepted" | "converted" | "cancelled"; valid_until: string | null;
  note: string | null; subtotal: string; discount_total: string; tax_total: string; grand_total: string; cart_discount_type: "percent" | "fixed" | null;
  cart_discount_value: string; converted_sale_id: number | null; converted_invoice_no: string | null; created_by_name: string | null; created_at: string; expired: boolean;
  items: QuotationItem[];
}

/** One quotation with its lines; for the till, each line also carries what the cart needs (unit, stock, level prices). */
export async function getQuotation(ctx: Ctx, id: number): Promise<QuotationDetail> {
  if (!can(ctx.user, "quotations.manage") && !can(ctx.user, "sales.view")) throw forbidden();
  const [q] = await sql`select q.*, b.name as branch_name, b.address as branch_address, b.phone as branch_phone, c.email as customer_email, c.address as customer_address, u.name as created_by_name, pl.name as price_level_name, s.invoice_no as converted_invoice_no,
      to_char(q.valid_until, 'YYYY-MM-DD') as valid_until
    from quotations q join branches b on b.id = q.branch_id left join users u on u.id = q.created_by left join customers c on c.id = q.customer_id
    left join price_levels pl on pl.id = q.price_level_id left join sales s on s.id = q.converted_sale_id where q.id = ${id}`;
  if (!q) throw notFound("Quotation not found.");
  assertBranchAccess(ctx.user, Number(q.branch_id));
  const items = await sql`select qi.*, p.barcode, p.selling_price as base_price, p.track_stock, coalesce(u.short_name,'') as unit, coalesce(u.allow_decimal,false) as allow_decimal,
      coalesce(sl.quantity,0) as stock, p.is_active and p.deleted_at is null as available,
      (select jsonb_object_agg(pp.price_level_id::text, pp.price) from product_prices pp join price_levels l on l.id = pp.price_level_id
        where pp.product_id = p.id and l.is_active and not l.is_default) as level_prices
    from quotation_items qi join products p on p.id = qi.product_id left join units u on u.id = p.unit_id
    left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${q.branch_id}
    where qi.quotation_id = ${id} order by qi.id`;
  return {
    ...(q as unknown as QuotationDetail), id: Number(q.id), branch_id: Number(q.branch_id), customer_id: q.customer_id ? Number(q.customer_id) : null,
    price_level_id: q.price_level_id ? Number(q.price_level_id) : null, converted_sale_id: q.converted_sale_id ? Number(q.converted_sale_id) : null,
    expired: !!(q.status === "open" && q.valid_until && q.valid_until < businessToday(await getSettings())),
    items: items.map((i) => ({ ...(i as unknown as QuotationItem), level_prices: i.level_prices ? Object.fromEntries(Object.entries(i.level_prices as Record<string, unknown>).map(([k, v]) => [k, Number(v)])) : null, id: Number(i.id), product_id: Number(i.product_id), qty: Number(i.qty), unit_price: Number(i.unit_price), tax_rate: Number(i.tax_rate),
      discount_value: Number(i.discount_value), line_total: Number(i.line_total), base_price: Number(i.base_price), stock: Number(i.stock) })),
  };
}

export interface QuotationRow {
  id: number; quote_no: string; status: string; customer_name: string | null; customer_phone: string | null; grand_total: string; valid_until: string | null;
  created_at: string; branch_name: string; created_by_name: string | null; converted_invoice_no: string | null; converted_sale_id: number | null; lines: number;
}
export async function listQuotations(ctx: Ctx, f: { q?: string; status?: string; from?: string; to?: string; page?: number; per?: number }) {
  if (!can(ctx.user, "quotations.manage") && !can(ctx.user, "sales.view")) throw forbidden();
  const per = Math.min(100, Math.max(1, f.per ?? 25));
  const page = Math.max(1, f.page ?? 1);
  const like = f.q ? `%${f.q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
  const branches = ctx.user.allBranches ? null : (ctx.user.branchIds.length ? ctx.user.branchIds : [-1]);
  const where = sql`true
    ${branches ? sql`and q.branch_id in ${sql(branches)}` : sql``}
    ${f.status ? sql`and q.status = ${f.status}` : sql``}
    ${like ? sql`and (q.quote_no ilike ${like} or q.customer_name ilike ${like} or q.customer_phone ilike ${like})` : sql``}
    ${f.from ? sql`and q.created_at >= ${f.from}::date` : sql``}
    ${f.to ? sql`and q.created_at < ${f.to}::date + 1` : sql``}`;
  const rows = await sql<(QuotationRow & { total_count: string })[]>`select q.id, q.quote_no, q.status, q.customer_name, q.customer_phone, q.grand_total, to_char(q.valid_until, 'YYYY-MM-DD') as valid_until,
      q.created_at, b.name as branch_name, u.name as created_by_name, s.invoice_no as converted_invoice_no, q.converted_sale_id,
      (select count(*)::int from quotation_items qi where qi.quotation_id = q.id) as lines, count(*) over() as total_count
    from quotations q join branches b on b.id = q.branch_id left join users u on u.id = q.created_by left join sales s on s.id = q.converted_sale_id
    where ${where} order by q.created_at desc, q.id desc limit ${per} offset ${(page - 1) * per}`;
  return { rows: rows.map(({ total_count: _t, ...r }) => { void _t; return { ...r, id: Number(r.id) }; }), total: rows.length ? Number(rows[0].total_count) : 0, page, per };
}

/** accept (the customer agreed), reopen, or cancel. Converting happens through a sale. */
export async function setQuotationStatus(ctx: Ctx, id: number, action: "accept" | "reopen" | "cancel") {
  if (!can(ctx.user, "quotations.manage")) throw forbidden();
  return sql.begin(async (tx) => {
    const [q] = await tx`select id, status, branch_id from quotations where id = ${id} for update`;
    if (!q) throw notFound("Quotation not found.");
    assertBranchAccess(ctx.user, Number(q.branch_id));
    if (q.status === "converted") throw conflict("This quotation is already a sale.");
    const next = action === "accept" ? "accepted" : action === "cancel" ? "cancelled" : "open";
    await tx`update quotations set status = ${next}, updated_at = now() where id = ${id}`;
    await auditCtx(ctx, { action: `quotation.${action}`, entity: "quotation", entityId: id, before: { status: q.status }, after: { status: next } }, tx);
    return { id, status: next };
  });
}
