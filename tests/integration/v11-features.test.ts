import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { login, loadSession } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout, createReturn, voidSale } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import {
  createProduct, updateProduct, deleteProduct, createVariants, createPurchase, createTransfer, receiveTransfer, cancelTransfer,
  createAdjustment, createPurchaseReturn,
} from "@/server/services/inventory";
import { createPurchaseOrder, setPurchaseOrderStatus, updatePurchaseOrder } from "@/server/services/purchase-orders";
import { saveCurrency } from "@/server/services/currencies";
import { createResource } from "@/server/services/resources";
import { saveSettings } from "@/server/services/admin";
import { runReport } from "@/server/services/reports";
import { posCatalog } from "@/server/services/pos";
import { emailReceipt } from "@/server/services/mail-documents";
import { confirmTotpSetup, startTotpSetup, verifyMfaLogin, requestPasswordReset, resetPassword, adminResetTotp } from "@/server/services/account-security";
import { totpAt, currentStep, verifyTotp, base32Encode, encryptSecret, decryptSecret } from "@/server/totp";
import { getT } from "@/server/settings";
import { hashToken } from "@/server/auth";
import { productSchema, purchaseSchema, purchaseOrderSchema, currencySchema, returnSchema } from "@/lib/schemas";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, stock, ledger, cart, uuid } from "./helpers";

async function expectError(p: Promise<unknown>, status: number, code?: string) {
  try { await p; } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    if (code) expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}${code ? " " + code : ""}, but the call succeeded`);
}
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
async function batchSum(productId: number, branchId: number) {
  const [r] = await sql`select coalesce(sum(quantity),0) as q from product_batches where product_id = ${productId} and branch_id = ${branchId}`;
  return Number(r.q);
}
async function batchQty(productId: number, branchId: number, batchNo: string) {
  const [r] = await sql`select quantity from product_batches where product_id = ${productId} and branch_id = ${branchId} and batch_no = ${batchNo}`;
  return r ? Number(r.quantity) : null;
}

let MAIN: number, WEST: number, REG: number;
let admin: Ctx, cashier: Ctx, adminWest: Ctx;
let cash: number, card: number;
let supplier: number;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  const adminId = await makeUser("v11.admin", "super_admin", [MAIN]);
  admin = await ctxFor(adminId, MAIN);
  WEST = (await createResource(admin, "branches", { code: "WST", name: "West" })).id;
  admin = await ctxFor(adminId, MAIN);
  adminWest = await ctxFor(adminId, WEST);
  REG = (await createResource(admin, "registers", { branch_id: MAIN, name: "v1.1 test till" })).id; // own till, independent of other test files
  cashier = await ctxFor(await makeUser("v11.cashier", "cashier", [MAIN]), MAIN);
  cash = await method("cash"); card = await method("card");
  supplier = (await createResource(admin, "suppliers", { name: "Fresh Foods Ltd" })).id;
  await openRegister(cashier, REG, 50);
});
afterAll(async () => { await sql.end({ timeout: 5 }); });

const buy = (ctx: Ctx, items: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  createPurchase(ctx, purchaseSchema.parse({ supplier_id: supplier, purchase_date: day(0), items, payment: null, ...extra }));

// ------------------------------------------------------------------ batches and expiry
describe("batch and expiry tracking", () => {
  let milk: number;
  it("opening stock goes into a named batch", async () => {
    milk = (await createProduct(admin, productSchema.parse({ name: "Milk 1L", selling_price: 2, cost_price: 1, track_batches: true,
      opening_stock: 10, opening_batch_no: "OPEN-A", opening_expiry_date: day(20) }))).id;
    expect(await batchQty(milk, MAIN, "OPEN-A")).toBe(10);
    expect(await stock(milk, MAIN)).toBe(10);
  });

  it("purchases record batch and expiry; sales take the earliest expiry first (FEFO)", async () => {
    await buy(admin, [{ product_id: milk, qty: 5, unit_cost: 1, batch_no: "LOT-EARLY", expiry_date: day(5) }]);
    const r = await checkout(cashier, cart(REG, [{ product_id: milk, qty: 7 }], { payments: [{ method_id: cash, amount: 14 }] }));
    expect(await batchQty(milk, MAIN, "LOT-EARLY")).toBe(0);
    expect(await batchQty(milk, MAIN, "OPEN-A")).toBe(8);
    expect(await batchSum(milk, MAIN)).toBe(await stock(milk, MAIN));
    // a partial return goes back into the batch it came from (the last-allocated one first is fine as long as totals match)
    const [line] = await sql`select id from sale_items where sale_id = ${r.id}`;
    await createReturn(admin, r.id, returnSchema.parse({ idempotency_key: uuid(), items: [{ sale_item_id: line.id, qty: 2 }], refund_method_id: card, reason: "Leaking" }));
    expect(await stock(milk, MAIN)).toBe(10);
    expect(await batchSum(milk, MAIN)).toBe(10);
    expect((await batchQty(milk, MAIN, "LOT-EARLY"))! + (await batchQty(milk, MAIN, "OPEN-A"))!).toBe(10);
  });

  it("expired stock cannot be sold and the till is told why", async () => {
    await buy(admin, [{ product_id: milk, qty: 4, unit_cost: 1, batch_no: "LOT-OLD", expiry_date: day(-1) }]);
    expect(await stock(milk, MAIN)).toBe(14);
    const e = await expectError(checkout(cashier, cart(REG, [{ product_id: milk, qty: 12 }], { payments: [{ method_id: cash, amount: 24 }] })), 409, "EXPIRED_STOCK");
    expect(e.message).toMatch(/expired/i);
    // the POS catalogue only counts sellable (unexpired) stock
    const cat = await posCatalog(cashier);
    const row = cat.products.find((p) => Number(p.id) === milk)!;
    expect(Number(row.stock)).toBe(10);
  });

  it("expired batches are written off with an adjustment, and the expiry report lists them first", async () => {
    const rep = await runReport(admin, "expiry", { branch: "current" });
    expect(rep.rows.some((r) => r.batch_no === "LOT-OLD" && r.status === "expired")).toBe(true);
    const [old] = await sql`select id from product_batches where product_id = ${milk} and batch_no = 'LOT-OLD'`;
    await createAdjustment(admin, { reason: "expired", items: [{ product_id: milk, qty_change: -4, batch_id: old.id }] });
    expect(await batchQty(milk, MAIN, "LOT-OLD")).toBe(0);
    const [mv] = await sql`select type from stock_movements where product_id = ${milk} and batch_id = ${old.id} order by id desc limit 1`;
    expect(mv.type).toBe("expired");
    expect(await batchSum(milk, MAIN)).toBe(await stock(milk, MAIN));
  });

  it("a void puts stock back into the same batches", async () => {
    const before = await batchQty(milk, MAIN, "LOT-EARLY");
    const r = await checkout(cashier, cart(REG, [{ product_id: milk, qty: 1 }], { payments: [{ method_id: cash, amount: 2 }] }));
    expect(await batchQty(milk, MAIN, "LOT-EARLY")).toBe(before! - 1);
    await voidSale(admin, r.id, "Wrong item");
    expect(await batchQty(milk, MAIN, "LOT-EARLY")).toBe(before);
  });

  it("transfers carry batch number and expiry to the other branch; cancelling restores the source batches", async () => {
    const t = await createTransfer(admin, { to_branch_id: WEST, items: [{ product_id: milk, qty: 3 }] });
    await receiveTransfer(adminWest, t.id);
    const [west] = await sql`select batch_no, to_char(expiry_date,'YYYY-MM-DD') as exp, quantity from product_batches where product_id = ${milk} and branch_id = ${WEST} and quantity > 0`;
    expect(west.batch_no).toBe("LOT-EARLY");
    expect(west.exp).toBe(day(5));
    expect(await batchSum(milk, WEST)).toBe(await stock(milk, WEST));
    const before = await batchSum(milk, MAIN);
    const t2 = await createTransfer(admin, { to_branch_id: WEST, items: [{ product_id: milk, qty: 2 }] });
    expect(await batchSum(milk, MAIN)).toBe(before - 2);
    await cancelTransfer(admin, t2.id);
    expect(await batchSum(milk, MAIN)).toBe(before);
    expect(await batchSum(milk, MAIN)).toBe(await stock(milk, MAIN));
  });

  it("supplier returns leave from the batch they arrived in, expired or not", async () => {
    const p = await buy(admin, [{ product_id: milk, qty: 6, unit_cost: 1, batch_no: "LOT-RET", expiry_date: day(-3) }]);
    const [pi] = await sql`select id from purchase_items where purchase_id = ${p.id}`;
    await createPurchaseReturn(admin, p.id, { reason: "Arrived expired", items: [{ purchase_item_id: pi.id, qty: 6 }] });
    expect(await batchQty(milk, MAIN, "LOT-RET")).toBe(0);
    expect(await ledger(milk, MAIN)).toBe(await stock(milk, MAIN));
  });

  it("turning batch tracking on moves existing stock into an UNBATCHED batch", async () => {
    const id = (await createProduct(admin, productSchema.parse({ name: "Yogurt", selling_price: 1, cost_price: 0.5, opening_stock: 9 }))).id;
    await updateProduct(admin, id, productSchema.parse({ name: "Yogurt", sku: "", selling_price: 1, cost_price: 0.5, track_batches: true }), true);
    expect(await batchQty(id, MAIN, "UNBATCHED")).toBe(9);
  });
});

// ------------------------------------------------------------------ variants
describe("product variants", () => {
  let shirt: number;
  it("a parent with variants is not sellable; generated variants are", async () => {
    shirt = (await createProduct(admin, productSchema.parse({ name: "T-shirt", selling_price: 15, cost_price: 6, has_variants: true, opening_stock: 5 }))).id;
    const [p] = await sql`select track_stock, has_variants from products where id = ${shirt}`;
    expect(p.track_stock).toBe(false);
    expect(await stock(shirt, MAIN)).toBe(0);
    const r = await createVariants(admin, shirt, { labels: ["S / Red", "M / Red", "S / Blue"] });
    expect(r.created).toHaveLength(3);
    expect(r.created[0].name).toBe("T-shirt - S / Red");
    await expectError(createVariants(admin, shirt, { labels: ["s / red"] }), 422);
    await expectError(checkout(cashier, cart(REG, [{ product_id: shirt, qty: 1 }], { payments: [{ method_id: cash, amount: 15 }] })), 422);
    const v = r.created[1].id;
    await buy(admin, [{ product_id: v, qty: 4, unit_cost: 6 }]);
    await checkout(cashier, cart(REG, [{ product_id: v, qty: 1 }], { payments: [{ method_id: cash, amount: 15 }] }));
    expect(await stock(v, MAIN)).toBe(3);
    const cat = await posCatalog(cashier);
    expect(cat.products.some((x) => Number(x.id) === shirt)).toBe(false);
    expect(cat.products.some((x) => Number(x.id) === v)).toBe(true);
  });
  it("renaming the parent renames its variants; a parent with variants cannot be deleted", async () => {
    await updateProduct(admin, shirt, productSchema.parse({ name: "Classic Tee", sku: "", selling_price: 15, cost_price: 6, has_variants: true }), true);
    const names = (await sql`select name from products where parent_id = ${shirt} order by id`).map((r) => r.name);
    expect(names[0]).toBe("Classic Tee - S / Red");
    await expectError(deleteProduct(admin, shirt), 409);
    await expectError(createProduct(admin, productSchema.parse({ name: "x", parent_id: shirt, selling_price: 1 })), 422); // label required
  });
  it("a product with sales cannot become a parent", async () => {
    const [v] = await sql`select id from products where parent_id = ${shirt} and variant_label = 'M / Red'`;
    await expectError(updateProduct(admin, v.id, productSchema.parse({ name: "x", sku: "", selling_price: 15, has_variants: true }), true), 422); // a variant
    const sold = (await createProduct(admin, productSchema.parse({ name: "Cap", selling_price: 5, opening_stock: 3 }))).id;
    await checkout(cashier, cart(REG, [{ product_id: sold, qty: 1 }], { payments: [{ method_id: cash, amount: 5 }] }));
    await expectError(updateProduct(admin, sold, productSchema.parse({ name: "Cap", sku: "", selling_price: 5, has_variants: true }), true), 409);
  });
});

// ------------------------------------------------------------------ purchase orders
describe("purchase orders", () => {
  let a: number, b: number, po: number;
  it("draft → ordered → partly received → received", async () => {
    a = (await createProduct(admin, productSchema.parse({ name: "Rice 5kg", selling_price: 9, cost_price: 5 }))).id;
    b = (await createProduct(admin, productSchema.parse({ name: "Oil 1L", selling_price: 4, cost_price: 2 }))).id;
    const r = await createPurchaseOrder(admin, purchaseOrderSchema.parse({ supplier_id: supplier, order_date: day(0), expected_date: day(3),
      items: [{ product_id: a, qty: 10, unit_cost: 5 }, { product_id: b, qty: 20, unit_cost: 2, tax_rate: 10 }] }));
    po = r.id;
    expect(r.ref_no).toMatch(/^PO-/);
    const [o] = await sql`select status, grand_total from purchase_orders where id = ${po}`;
    expect(o.status).toBe("draft");
    expect(Number(o.grand_total)).toBe(94); // 50 + 40 + 4 tax
    expect(await stock(a, MAIN)).toBe(0); // an order never moves stock
    await updatePurchaseOrder(admin, po, purchaseOrderSchema.parse({ supplier_id: supplier, order_date: day(0), items: [{ product_id: a, qty: 10, unit_cost: 5 }, { product_id: b, qty: 20, unit_cost: 2 }] }));
    await setPurchaseOrderStatus(admin, po, "order");
    await expectError(updatePurchaseOrder(admin, po, purchaseOrderSchema.parse({ supplier_id: supplier, order_date: day(0), items: [{ product_id: a, qty: 1, unit_cost: 5 }] })), 409);
    const items = await sql`select id, product_id from purchase_order_items where po_id = ${po} order by id`;
    const ia = items.find((i) => Number(i.product_id) === a)!.id, ib = items.find((i) => Number(i.product_id) === b)!.id;
    await expectError(buy(admin, [{ product_id: a, qty: 11, unit_cost: 5, po_item_id: ia }], { purchase_order_id: po }), 422);
    await buy(admin, [{ product_id: a, qty: 10, unit_cost: 5, po_item_id: ia }, { product_id: b, qty: 5, unit_cost: 2, po_item_id: ib }], { purchase_order_id: po });
    expect((await sql`select status from purchase_orders where id = ${po}`)[0].status).toBe("partial");
    expect(await stock(a, MAIN)).toBe(10);
    await expectError(setPurchaseOrderStatus(admin, po, "cancel"), 409);
    await buy(admin, [{ product_id: b, qty: 15, unit_cost: 2, po_item_id: ib }], { purchase_order_id: po });
    const [done] = await sql`select status, closed_at from purchase_orders where id = ${po}`;
    expect(done.status).toBe("received");
    expect(done.closed_at).not.toBeNull();
    await expectError(buy(admin, [{ product_id: b, qty: 1, unit_cost: 2, po_item_id: ib }], { purchase_order_id: po }), 409);
  });
  it("lines must belong to the order and the supplier must match", async () => {
    const r = await createPurchaseOrder(admin, purchaseOrderSchema.parse({ supplier_id: supplier, order_date: day(0), status: "ordered", items: [{ product_id: a, qty: 4, unit_cost: 5 }] }));
    const other = (await createResource(admin, "suppliers", { name: "Other Supplier" })).id;
    await expectError(buy(admin, [{ product_id: a, qty: 1, unit_cost: 5 }], { purchase_order_id: r.id, supplier_id: other }), 422);
    const [{ id: lineId }] = await sql`select id from purchase_order_items where po_id = ${po} limit 1`;
    await expectError(buy(admin, [{ product_id: a, qty: 1, unit_cost: 5, po_item_id: lineId }], { purchase_order_id: r.id }), 422);
    await buy(admin, [{ product_id: a, qty: 1, unit_cost: 5, po_item_id: (await sql`select id from purchase_order_items where po_id = ${r.id}`)[0].id }], { purchase_order_id: r.id });
    await setPurchaseOrderStatus(admin, r.id, "close");
    expect((await sql`select status from purchase_orders where id = ${r.id}`)[0].status).toBe("received");
    const open = await runReport(admin, "open-purchase-orders", { branch: "current" });
    expect(open.rows.some((x) => x.ref_no === r.ref_no)).toBe(false);
  });
  it("cashiers cannot create purchase orders", async () => {
    await expectError(createPurchaseOrder(cashier, purchaseOrderSchema.parse({ supplier_id: supplier, order_date: day(0), items: [{ product_id: a, qty: 1, unit_cost: 1 }] })), 403);
  });
});

// ------------------------------------------------------------------ multi-currency
describe("foreign-currency payments", () => {
  let item: number;
  beforeAll(async () => {
    item = (await createProduct(admin, productSchema.parse({ name: "Souvenir", selling_price: 20, cost_price: 8, opening_stock: 50 }))).id;
    await saveCurrency(admin, currencySchema.parse({ code: "eur", name: "Euro", symbol: "€", rate: 1.1 }));
  });
  it("converts at the server's rate, books the main currency and keeps the foreign amount", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { payments: [{ method_id: cash, amount: 999, currency_code: "EUR", foreign_amount: 20 }] }));
    expect(Number(r.change)).toBe(2); // €20 × 1.1 = 22.00 for a 20.00 sale
    const [p] = await sql`select amount, tendered, currency_code, fx_rate, foreign_amount from sale_payments where sale_id = ${r.id}`;
    expect(Number(p.amount)).toBe(20);
    expect(Number(p.tendered)).toBe(22);
    expect(p.currency_code).toBe("EUR");
    expect(Number(p.fx_rate)).toBe(1.1);
    expect(Number(p.foreign_amount)).toBe(20);
    const rep = await runReport(admin, "foreign-currency", { branch: "current" });
    expect(rep.rows.length).toBeGreaterThan(0);
  });
  it("rate changes are kept in history; inactive or unknown currencies are refused", async () => {
    await saveCurrency(admin, currencySchema.parse({ code: "EUR", name: "Euro", symbol: "€", rate: 1.2, is_active: false }), "EUR");
    expect((await sql`select count(*)::int as n from currency_rate_history where code = 'EUR'`)[0].n).toBe(2);
    await expectError(checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { payments: [{ method_id: cash, amount: 20, currency_code: "EUR", foreign_amount: 20 }] })), 422);
    await expectError(checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { payments: [{ method_id: cash, amount: 20, currency_code: "XYZ", foreign_amount: 20 }] })), 422);
    await expectError(saveCurrency(admin, currencySchema.parse({ code: "USD", name: "Dollar", symbol: "$", rate: 1 })), 422);
    await expectError(saveCurrency(cashier, currencySchema.parse({ code: "GBP", name: "Pound", symbol: "£", rate: 1.3 })), 403);
  });
});

// ------------------------------------------------------------------ commissions
describe("commissions", () => {
  it("uses category rate, then personal rate, then default; returns reduce it", async () => {
    await saveSettings(admin, "commission", { enabled: true, default_pct: 1, basis: "net_sales" });
    const cat = (await createResource(admin, "categories", { name: "Premium" })).id;
    await sql`update categories set commission_pct = 10 where id = ${cat}`;
    const sp = await makeUser("v11.sales", "salesperson", [MAIN]);
    await sql`update users set commission_pct = 5 where id = ${sp}`;
    const prem = (await createProduct(admin, productSchema.parse({ name: "Premium watch", selling_price: 100, cost_price: 60, category_id: cat, opening_stock: 5 }))).id;
    const plain = (await createProduct(admin, productSchema.parse({ name: "Strap", selling_price: 20, cost_price: 5, opening_stock: 5 }))).id;
    const r = await checkout(cashier, cart(REG, [{ product_id: prem, qty: 1 }, { product_id: plain, qty: 1 }], { salesperson_id: sp, payments: [{ method_id: card, amount: 120 }] }));
    const rep = await runReport(admin, "commissions", { branch: "current" });
    const row = rep.rows.find((x) => x.person === "v11.sales")!;
    expect(Number(row.commission)).toBeCloseTo(10 + 1, 4); // 10% of 100 + 5% of 20
    const [strap] = await sql`select id from sale_items where sale_id = ${r.id} and product_id = ${plain}`;
    await createReturn(admin, r.id, returnSchema.parse({ idempotency_key: uuid(), items: [{ sale_item_id: strap.id, qty: 1 }], refund_method_id: card, reason: "Changed mind" }));
    const rep2 = await runReport(admin, "commissions", { branch: "current" });
    expect(Number(rep2.rows.find((x) => x.person === "v11.sales")!.commission)).toBeCloseTo(10, 4);
  });
});

// ------------------------------------------------------------------ two-factor sign-in
describe("two-factor sign-in", () => {
  it("matches the RFC 6238 test vector and refuses replays", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    const step = currentStep();
    expect(verifyTotp(secret, totpAt(secret, step), null)).toBe(step);
    expect(verifyTotp(secret, totpAt(secret, step), step)).toBeNull();
    expect(decryptSecret(encryptSecret(secret))).toBe(secret);
  });
  it("set-up, sign-in with a code, then a one-time recovery code; an admin can reset it", async () => {
    resetRateLimits();
    const id = await makeUser("v11.mfa", "branch_manager", [MAIN]);
    const ctx = await ctxFor(id, MAIN);
    const s = await startTotpSetup(ctx.user);
    expect(s.qr_data_url).toMatch(/^data:image\/png;base64,/);
    await expectError(confirmTotpSetup(ctx.user, "000000", {}), 422);
    const { recovery_codes } = await confirmTotpSetup(ctx.user, totpAt(s.secret, currentStep()), {});
    expect(recovery_codes).toHaveLength(10);

    const l1 = await login("v11.mfa", "Test@12345", {});
    expect(l1.mfaRequired).toBe(true);
    expect(await loadSession(l1.token)).toBeNull(); // half-signed-in session is useless
    await expectError(verifyMfaLogin(l1.token, "123456", {}), 401, "INVALID_CODE");
    // the code used during set-up cannot be replayed; the next step's code works
    await verifyMfaLogin(l1.token, totpAt(s.secret, currentStep() + 1), {});
    expect((await loadSession(l1.token))?.id).toBe(id);

    const l2 = await login("v11.mfa", "Test@12345", {});
    await verifyMfaLogin(l2.token, recovery_codes[0].toLowerCase(), {});
    const l3 = await login("v11.mfa", "Test@12345", {});
    await expectError(verifyMfaLogin(l3.token, recovery_codes[0], {}), 401);

    await adminResetTotp(admin, id);
    const l4 = await login("v11.mfa", "Test@12345", {});
    expect(l4.mfaRequired).toBe(false);
    expect(await loadSession(l2.token)).toBeNull(); // reset signs the user out everywhere
  });
  it("administrators are sent to set it up when the business requires it", async () => {
    await saveSettings(admin, "security", { require_2fa_for_admins: true });
    const id = await makeUser("v11.admin2", "admin", [MAIN]);
    const l = await login("v11.admin2", "Test@12345", {});
    expect((await loadSession(l.token))?.mfaSetupRequired).toBe(true);
    await saveSettings(admin, "security", { require_2fa_for_admins: false });
    expect((await loadSession(l.token))?.mfaSetupRequired).toBe(false);
    void id;
  });
});

// ------------------------------------------------------------------ email and password reset
describe("email and password reset", () => {
  it("without SMTP the action says so clearly", async () => {
    delete process.env.SMTP_HOST;
    const [s] = await sql`select id from sales order by id desc limit 1`;
    await expectError(emailReceipt(admin, s.id, "customer@example.com"), 503, "EMAIL_NOT_CONFIGURED");
    await expectError(requestPasswordReset("v11.admin@test.local", "http://localhost:3000", { ip: "10.0.0.9" }), 503);
  });
  it("sends a receipt and logs it (SMTP_HOST=log records without delivering)", async () => {
    process.env.SMTP_HOST = "log";
    await saveSettings(admin, "email", { from_name: "Test Shop", from_email: "shop@example.com", send_receipts: true });
    const [s] = await sql`select id from sales order by id desc limit 1`;
    await emailReceipt(admin, s.id, "customer@example.com");
    const [log] = await sql`select status, kind, to_address from email_log order by id desc limit 1`;
    expect(log).toMatchObject({ status: "sent", kind: "receipt", to_address: "customer@example.com" });
    await expectError(emailReceipt(admin, s.id, "not-an-email"), 422);
  });
  it("password reset: same answer for unknown addresses, single-use token, signs out everywhere", async () => {
    resetRateLimits();
    const id = await makeUser("v11.forgot", "cashier", [MAIN]);
    expect(await requestPasswordReset("nobody@example.com", "http://x", { ip: "10.0.0.1" })).toEqual({ ok: true });
    expect(await requestPasswordReset("v11.forgot@test.local", "http://x", { ip: "10.0.0.1" })).toEqual({ ok: true });
    expect((await sql`select count(*)::int as n from password_resets where user_id = ${id}`)[0].n).toBe(1);
    // the emailed token is random and only its hash is stored, so the test plants a known one
    await sql`insert into password_resets (token_hash, user_id, expires_at) values (${hashToken("known-token-abcdefghijklmnopqrstuvwxyz")}, ${id}, now() + interval '10 minutes')`;
    const session = await login("v11.forgot", "Test@12345", {}, "pos");
    await expectError(resetPassword("known-token-abcdefghijklmnopqrstuvwxyz", "short", {}), 422);
    await resetPassword("known-token-abcdefghijklmnopqrstuvwxyz", "NewPass123", {});
    expect(await loadSession(session.token)).toBeNull();
    await expectError(resetPassword("known-token-abcdefghijklmnopqrstuvwxyz", "Another123", {}), 400, "INVALID_TOKEN");
    expect((await login("v11.forgot", "NewPass123", {}, "pos")).userId).toBe(id);
  });
});

// ------------------------------------------------------------------ language
describe("language", () => {
  it("overrides replace built-in texts and fill placeholders", async () => {
    await saveSettings(admin, "locale", { language: "fr", direction: "ltr", overrides: { "receipt.total": "Total TTC", "portal.hello": "Bonjour, {name}" } });
    const t = await getT();
    expect(t("receipt.total")).toBe("Total TTC");
    expect(t("portal.hello", { name: "Ana" })).toBe("Bonjour, Ana");
    expect(t("receipt.subtotal")).toBe("Subtotal");
    const cat = await posCatalog(cashier);
    expect(cat.messages?.["receipt.total"]).toBe("Total TTC");
    expect(cat.messages?.["portal.hello"]).toBeUndefined();
  });
});

// keep helper import used
void uuid;
