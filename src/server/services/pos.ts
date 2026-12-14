import { smsAvailability } from "./sms-notifications";
import { listPriceLevels } from "./price-levels";
import { maybeAutoUpdateRates } from "./currencies";
import { sql } from "../db";
import { type Ctx } from "../auth";
import { businessToday, getSettings } from "../settings";
import { emailConfigured } from "../email";
import { AppError } from "../errors";
import { can, verifyOverride } from "../auth";
import { auditCtx } from "../audit";
import { sessionSummary } from "./registers";
import { parseScaleBarcode } from "@/lib/domain/barcode";

/** Product columns as the tills use them (stock of batch-tracked products counts only unexpired batches). */
function productCols(branchId: number, today: string) {
  return sql`p.id, p.name, p.sku, p.barcode, p.selling_price as price, coalesce(t.rate,0) as tax_rate, p.category_id, p.image_url,
      p.track_stock, coalesce(u.short_name,'') as unit, coalesce(u.allow_decimal,false) as allow_decimal,
      b.name as brand, p.track_batches,
      -- v1.7: prices at other price levels { levelId: price } (null when none)
      (select jsonb_object_agg(pp.price_level_id::text, pp.price) from product_prices pp join price_levels pl on pl.id = pp.price_level_id
        where pp.product_id = p.id and pl.is_active and not pl.is_default) as level_prices,
      case when p.track_batches then coalesce((select sum(pb.quantity) from product_batches pb where pb.product_id = p.id and pb.branch_id = ${branchId}
        and pb.quantity > 0 and (pb.expiry_date is null or pb.expiry_date >= ${today}::date)), 0) else coalesce(sl.quantity,0) end as stock`;
}
const productJoins = (branchId: number) => sql`products p left join tax_rates t on t.id = p.tax_rate_id left join units u on u.id = p.unit_id left join brands b on b.id = p.brand_id
    left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${branchId}`;
const numProduct = (p: Record<string, unknown>) => ({ ...p, id: Number(p.id), price: Number(p.price), tax_rate: Number(p.tax_rate), stock: Number(p.stock), category_id: p.category_id == null ? null : Number(p.category_id) });

/**
 * Everything the POS screen needs, cached client-side for offline selling.
 * The supermarket till passes products: false and looks products up on the server instead
 * (never loads 10,000+ products into the browser).
 */
export async function posCatalog(ctx: Ctx, opts: { products?: boolean } = {}) {
  const settings = await getSettings();
  const products = opts.products === false ? [] : await sql`
    select p.id, p.name, p.sku, p.barcode, p.selling_price as price, coalesce(t.rate,0) as tax_rate, p.category_id, p.image_url,
      p.track_stock, coalesce(u.short_name,'') as unit, coalesce(u.allow_decimal,false) as allow_decimal,
      b.name as brand, p.track_batches,
      (select jsonb_object_agg(pp.price_level_id::text, pp.price) from product_prices pp join price_levels pl on pl.id = pp.price_level_id
        where pp.product_id = p.id and pl.is_active and not pl.is_default) as level_prices,
      -- batch-tracked: only stock that has not expired can be sold
      case when p.track_batches then coalesce((select sum(pb.quantity) from product_batches pb where pb.product_id = p.id and pb.branch_id = ${ctx.branchId}
        and pb.quantity > 0 and (pb.expiry_date is null or pb.expiry_date >= ${businessToday(settings)}::date)), 0) else coalesce(sl.quantity,0) end as stock
    from products p left join tax_rates t on t.id = p.tax_rate_id left join units u on u.id = p.unit_id left join brands b on b.id = p.brand_id
    left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId}
    where p.deleted_at is null and p.is_active and not p.has_variants order by p.name`;
  const categories = await sql`select id, name, parent_id from categories where deleted_at is null order by sort_order, name`;
  const methods = await sql`select id, code, name, type from payment_methods where is_active order by sort_order`;
  const customers = await sql`select id, code, name, phone, balance, credit_limit, is_walk_in, price_level_id from customers
    where deleted_at is null and is_active order by is_walk_in desc, name limit 2000`;
  const registers = await sql`select r.id, r.name, r.printer_id, r.invoice_printer_id, r.label_printer_id, r.pos_mode, s.id as session_id, s.user_id as session_user_id, u.name as session_user
    from registers r left join register_sessions s on s.register_id = r.id and s.status = 'open' left join users u on u.id = s.user_id
    where r.branch_id = ${ctx.branchId} and r.deleted_at is null and r.is_active order by r.name`;
  const salespeople = await sql`select u.id, u.name from users u join roles r on r.id = u.role_id
    where u.deleted_at is null and u.status = 'active' and r.slug in ('salesperson','cashier','branch_manager')
      and (exists (select 1 from user_branches ub where ub.user_id = u.id and ub.branch_id = ${ctx.branchId})) order by u.name`;
  // v1.6: refresh exchange rates in the background when automatic updates are on and due
  void maybeAutoUpdateRates().catch(() => {});
  const [branch] = await sql`select id, name, code, address, phone, default_currency, country from branches where id = ${ctx.branchId}`;
  const currencies = (await sql`select code, name, symbol, decimals, rate, symbol_position from currencies where is_active and code <> ${settings.currency.code.toUpperCase()} order by sort_order, code`)
    .map((c) => ({ code: c.code, name: c.name, symbol: c.symbol, decimals: Number(c.decimals), rate: Number(c.rate), symbol_position: c.symbol_position as "before" | "after" }));
  const printers = (await sql`select id, name, connection, address, port, paper, chars_per_line, cut, open_drawer, print_logo, baud_rate, is_default,
        purpose, copies, auto_print, template, label_width_mm, label_height_mm
      from printers where branch_id = ${ctx.branchId} and is_active and deleted_at is null order by is_default desc, name`)
    .map((p) => ({ ...p, id: Number(p.id), port: p.port == null ? null : Number(p.port), chars_per_line: Number(p.chars_per_line), baud_rate: p.baud_rate == null ? null : Number(p.baud_rate), copies: Number(p.copies ?? 1) }));
  // v1.7: price levels (Default, Family, Wholesale…) the till can bill at
  const price_levels = (await listPriceLevels(true)).map((l) => ({ id: Number(l.id), name: l.name, is_default: l.is_default }));
  return {
    products, categories, methods, customers, registers, salespeople, branch, currencies, printers, price_levels,
    settings: { currency: settings.currency, tax: settings.tax, pos: settings.pos, receipt: settings.receipt, business: settings.business, barcode: settings.barcode,
      email_receipts: settings.email.send_receipts && emailConfigured(),
      // v1.5: what the till needs for digital bills (no API ids or secrets)
      digital_receipt: { enabled: settings.digital_receipt.enabled, ask_after_sale: settings.digital_receipt.ask_after_sale, default_receipt: settings.digital_receipt.default_receipt,
        country: (branch?.country as string | null) || settings.digital_receipt.country, whatsapp_mode: settings.digital_receipt.whatsapp_mode, whatsapp_open: settings.digital_receipt.whatsapp_open,
        require_consent: settings.digital_receipt.require_consent, sms: await smsAvailability(ctx.branchId).then((a) => (a.enabled ? { enabled: true, ready: a.ready, gateway: a.gateway } : null)) } },
    messages: Object.fromEntries(Object.entries(settings.locale.overrides ?? {}).filter(([k]) => k.startsWith("pos.") || k.startsWith("receipt."))),
    generated_at: new Date().toISOString(),
  };
}

// ------------------------------------------------------------------ supermarket till: server-side lookups

/**
 * One scanned code → one product, using the unique barcode index or the SKU index (no table scan).
 * Scale labels (EAN-13 with an in-store prefix) carry the weight or price: they return the quantity to add.
 */
export async function scanProduct(ctx: Ctx, rawCode: string) {
  const code = rawCode.trim();
  if (!code || code.length > 64) throw new AppError(404, "UNKNOWN_BARCODE", "Scan or type a barcode.");
  const settings = await getSettings();
  const today = businessToday(settings);
  const find = (c: string) => sql`select ${productCols(ctx.branchId, today)}, p.has_variants from ${productJoins(ctx.branchId)}
    where p.deleted_at is null and p.is_active and (p.barcode = ${c} or lower(p.sku) = lower(${c})) order by (p.barcode = ${c}) desc limit 1`;
  let [p] = await find(code);
  let qty: number | null = null;
  let scale: { kind: "weight" | "price"; value: number } | null = null;
  if (!p) {
    const sc = parseScaleBarcode(code, settings.barcode);
    if (sc) {
      const trimmed = sc.item_code.replace(/^0+/, "") || "0";
      [p] = await sql`select ${productCols(ctx.branchId, today)}, p.has_variants from ${productJoins(ctx.branchId)}
        where p.deleted_at is null and p.is_active and (lower(p.sku) in (${sc.item_code.toLowerCase()}, ${trimmed.toLowerCase()}) or p.barcode in (${sc.item_code}, ${trimmed}))
        order by (lower(p.sku) = ${sc.item_code.toLowerCase()}) desc limit 1`;
      if (p) {
        scale = { kind: sc.kind, value: sc.value };
        qty = sc.kind === "weight" ? Number(sc.value.toFixed(3)) : Number(p.price) > 0 ? Number((sc.value / Number(p.price)).toFixed(3)) : null;
        if (!qty || qty <= 0) throw new AppError(422, "SCALE_LABEL_INVALID", `The scale label for ${p.name} cannot be read (price is zero).`);
      }
    }
  }
  if (!p) throw new AppError(404, "UNKNOWN_BARCODE", `Unknown barcode: ${code}. Check the product or add the barcode to it.`, { code });
  if (p.has_variants) throw new AppError(422, "CHOOSE_VARIANT", `${p.name} has variants: scan the variant's own barcode or search for it.`);
  const { has_variants: _hv, ...rest } = p;
  void _hv;
  return { product: numProduct(rest), qty, scale };
}

/** Paged product search for the supermarket till: trigram indexes on name, SKU and barcode, never the whole catalogue. */
export async function searchPosProducts(ctx: Ctx, input: { q: string; category?: number | null; page?: number; per?: number }) {
  const settings = await getSettings();
  const today = businessToday(settings);
  const q = input.q.trim().slice(0, 80);
  const per = Math.min(50, Math.max(1, input.per ?? 20));
  const page = Math.max(1, input.page ?? 1);
  const like = "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const cat = input.category ?? null;
  const where = sql`p.deleted_at is null and p.is_active and not p.has_variants
    and (${q} = '' or p.name ilike ${like} or p.sku ilike ${like} or p.barcode ilike ${like})
    and (${cat}::bigint is null or p.category_id = ${cat} or p.category_id in (select id from categories where parent_id = ${cat}))`;
  const rows = await sql`select ${productCols(ctx.branchId, today)}, count(*) over() as total_count from ${productJoins(ctx.branchId)}
    where ${where}
    order by (p.barcode = ${q} or lower(p.sku) = lower(${q})) desc, (lower(p.name) like lower(${q.replace(/[\\%_]/g, (c) => "\\" + c) + "%"})) desc, p.name
    limit ${per} offset ${(page - 1) * per}`;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return { rows: rows.map(({ total_count: _t, ...r }) => { void _t; return numProduct(r); }), total, page, per, pages: Math.max(1, Math.ceil(total / per)) };
}

/** The cashier's home: who, where, which till, the shift so far and today's own figures. */
export async function posHome(ctx: Ctx) {
  const settings = await getSettings();
  const today = businessToday(settings);
  const tz = settings.business.timezone || "UTC";
  const [me] = await sql`select u.id, u.name, u.username, u.email, r.name as role_name, r.slug as role_slug from users u join roles r on r.id = u.role_id where u.id = ${ctx.user.id}`;
  const [branch] = await sql`select id, name, code, address, phone from branches where id = ${ctx.branchId}`;
  const registers = await sql`select r.id, r.name, r.pos_mode, s.id as session_id, s.user_id as session_user_id, u.name as session_user, s.opened_at
    from registers r left join register_sessions s on s.register_id = r.id and s.status = 'open' left join users u on u.id = s.user_id
    where r.branch_id = ${ctx.branchId} and r.deleted_at is null and r.is_active order by r.name`;
  const mine = registers.find((r) => Number(r.session_user_id) === ctx.user.id) ?? null;
  let shift = null;
  if (mine?.session_id) {
    const sum = await sessionSummary(sql, Number(mine.session_id));
    shift = {
      session_id: Number(mine.session_id), register_id: Number(mine.id), register: mine.name, pos_mode: mine.pos_mode, opened_at: mine.opened_at,
      opening_float: Number(sum.session.opening_float), sales_count: sum.sales.count, sales_total: Number(sum.sales.total),
      voids: sum.sales.voids, refunds: Number(sum.refunds.total), expected_cash: sum.expected_cash,
      by_method: sum.by_method.map((b) => ({ method: b.method, type: b.type, amount: Number(b.amount), count: b.count })),
    };
  }
  const [day] = await sql`select count(*)::int as count, coalesce(sum(grand_total),0) as total, coalesce(sum(discount_total),0) as discounts,
      coalesce((select sum(si.qty) from sale_items si join sales s2 on s2.id = si.sale_id where s2.cashier_id = ${ctx.user.id} and s2.branch_id = ${ctx.branchId}
        and s2.status = 'completed' and (s2.created_at at time zone ${tz})::date = ${today}::date), 0) as items
    from sales where cashier_id = ${ctx.user.id} and branch_id = ${ctx.branchId} and status = 'completed' and (created_at at time zone ${tz})::date = ${today}::date`;
  const hourly = await sql`select extract(hour from created_at at time zone ${tz})::int as hour, count(*)::int as count, coalesce(sum(grand_total),0) as total
    from sales where cashier_id = ${ctx.user.id} and branch_id = ${ctx.branchId} and status = 'completed' and (created_at at time zone ${tz})::date = ${today}::date
    group by 1 order by 1`;
  const recent = await sql`select s.id, s.invoice_no, s.grand_total, s.created_at, s.status, c.name as customer, c.is_walk_in,
      (select string_agg(distinct pm.name, ', ') from sale_payments sp join payment_methods pm on pm.id = sp.method_id where sp.sale_id = s.id) as methods
    from sales s left join customers c on c.id = s.customer_id
    where s.cashier_id = ${ctx.user.id} and s.branch_id = ${ctx.branchId} order by s.created_at desc limit 6`;
  const [held] = await sql`select count(*)::int as n from held_carts where branch_id = ${ctx.branchId} and status = 'held'`;
  return {
    user: { id: Number(me.id), name: me.name, username: me.username, email: me.email, role: me.role_name, role_slug: me.role_slug },
    branch, today, timezone: tz,
    registers: registers.map((r) => ({ id: Number(r.id), name: r.name, pos_mode: r.pos_mode, open: !!r.session_id, mine: Number(r.session_user_id) === ctx.user.id, session_user: r.session_user, opened_at: r.opened_at })),
    shift,
    day: { count: day.count, total: Number(day.total), discounts: Number(day.discounts), items: Number(day.items), average: day.count ? Number(day.total) / day.count : 0 },
    hourly: hourly.map((h) => ({ hour: h.hour, count: h.count, total: Number(h.total) })),
    recent: recent.map((r) => ({ id: Number(r.id), invoice_no: r.invoice_no, total: Number(r.grand_total), created_at: r.created_at, status: r.status, customer: r.is_walk_in ? null : r.customer, methods: r.methods })),
    held_bills: held.n,
    default_mode: settings.pos.default_mode,
  };
}

/**
 * Removing a scanned item or cancelling a bill. Allowed straight away unless Settings > POS asks for approval;
 * then the cashier needs pos.void_line, or a manager's username + password/PIN. Always written to the audit log.
 */
export async function authorizeRemoval(ctx: Ctx, input: { action: "remove_line" | "cancel_bill"; product?: string | null; qty?: number | null; amount?: number | null; approval?: { username: string; secret: string } | null }) {
  const settings = await getSettings();
  let approvedBy: number | null = null;
  if (settings.pos.require_approval_to_remove && !can(ctx.user, "pos.void_line")) {
    if (!input.approval) throw new AppError(403, "APPROVAL_REQUIRED", input.action === "cancel_bill" ? "Manager approval required to cancel the bill." : "Manager approval required to remove an item.", { reason: input.action });
    approvedBy = await verifyOverride(input.approval.username, input.approval.secret, "pos.void_line", ctx.branchId);
  }
  await auditCtx(ctx, { action: input.action === "cancel_bill" ? "pos.bill_cancelled" : "pos.line_removed", entity: "pos", entityId: null,
    after: { product: input.product ?? null, qty: input.qty ?? null, amount: input.amount ?? null, approved_by: approvedBy } });
  return { ok: true, approved_by: approvedBy };
}

