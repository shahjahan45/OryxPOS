import { ZodError } from "zod";
import { describe, it, expect, beforeAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createProduct, updateProduct } from "@/server/services/inventory";
import { createResource, updateResource } from "@/server/services/resources";
import { getReceiptData } from "@/server/services/receipts";
import { saveSettings } from "@/server/services/admin";
import { authorizeRemoval, posCatalog, posHome, scanProduct, searchPosProducts } from "@/server/services/pos";
import { escposReceipt } from "@/lib/receipt/escpos";
import { eanCheckDigit } from "@/lib/domain/barcode";
import { productSchema, settingsSchemas } from "@/lib/schemas";
import { getSettings } from "@/server/settings";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, cart, uuid } from "./helpers";

async function expectError(p: Promise<unknown>, status: number, code?: string) {
  try { await p; } catch (e) {
    // zod validation errors are answered with 422 by the API layer (src/server/request.ts)
    if (e instanceof ZodError) { expect(status).toBe(422); return e; }
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    if (code) expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}

let MAIN: number, OTHER: number, REG: number;
let admin: Ctx, cashier: Ctx, manager: Ctx;
let cash: number, card: number;
let milk: number, rice: number, cheese: number;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v14.admin", "super_admin", [MAIN]), MAIN);
  const other = await createResource(admin, "branches", { code: "V14B", name: "v1.4 branch", is_active: true });
  OTHER = Number(other.id);
  admin = await ctxFor(admin.user.id, MAIN);
  cashier = await ctxFor(await makeUser("v14.cashier", "cashier", [MAIN]), MAIN);
  manager = await ctxFor(await makeUser("v14.manager", "branch_manager", [MAIN], { pin: "8642" }), MAIN);
  REG = Number((await createResource(admin, "registers", { branch_id: MAIN, name: "v1.4 lane 1", pos_mode: "supermarket" })).id);
  cash = await method("cash");
  card = await method("card");
  const [kg] = await sql`insert into units (name, short_name, allow_decimal) values ('Kilogram v14', 'kg', true) returning id`;
  milk = (await createProduct(admin, productSchema.parse({ name: "Fresh milk 1L v14", sku: "V14-MILK", barcode: "4791234500017", selling_price: 1.25, cost_price: 0.8, opening_stock: 100 }))).id;
  rice = (await createProduct(admin, productSchema.parse({ name: "Basmati rice 5kg v14", sku: "V14-RICE", barcode: "4791234500024", selling_price: 12.9, cost_price: 9, opening_stock: 3 }))).id;
  cheese = (await createProduct(admin, productSchema.parse({ name: "Cheddar by weight v14", sku: "04242", unit_id: kg.id, selling_price: 20, cost_price: 12, opening_stock: 10 }))).id;
  await openRegister(cashier, REG, 100);
});

describe("v1.4 upgrade", () => {
  it("records schema 1.4.0, adds pos.void_line to managers only and keeps the till settings", async () => {
    const [v] = await sql`select max(version) as v from schema_migrations`;
    expect(v.v >= "1.4.0").toBe(true);
    const roles = (await sql`select r.slug from roles r join role_permissions rp on rp.role_id = r.id join permissions p on p.id = rp.permission_id where p.key = 'pos.void_line'`).map((r) => r.slug);
    expect(roles).toEqual(expect.arrayContaining(["super_admin", "admin", "branch_manager"]));
    expect(roles).not.toContain("cashier");
    const s = await getSettings();
    expect(s.pos.require_approval_to_remove).toBe(false);
    expect(s.barcode.scale_enabled).toBe(false);
    const idx = (await sql`select indexname from pg_indexes where tablename = 'products'`).map((r) => r.indexname);
    expect(idx).toEqual(expect.arrayContaining(["products_barcode_uq", "products_sku_uq", "products_name_trgm", "products_sku_trgm", "products_barcode_trgm"]));
  });
});

describe("barcode scanning", () => {
  it("finds a product by barcode and by SKU (any case)", async () => {
    const a = await scanProduct(cashier, "4791234500017");
    expect(a.product).toMatchObject({ id: milk, name: "Fresh milk 1L v14", price: 1.25, stock: 100 });
    expect(a.qty).toBeNull();
    expect((await scanProduct(cashier, "v14-rice")).product.id).toBe(rice);
  });

  it("answers UNKNOWN_BARCODE for codes no product has", async () => {
    const e = await expectError(scanProduct(cashier, "0000000000000"), 404, "UNKNOWN_BARCODE");
    expect(e.message).toContain("0000000000000");
    await expectError(scanProduct(cashier, ""), 404, "UNKNOWN_BARCODE");
  });

  it("reads weighing-scale labels only when switched on, and an exact barcode always wins", async () => {
    const label = (body: string) => body + eanCheckDigit(body);
    const code = label("210424201250"); // item 04242, 1.250 kg
    await expectError(scanProduct(cashier, code), 404, "UNKNOWN_BARCODE");
    const s = await getSettings();
    await saveSettings(admin, "barcode", { ...s.barcode, scale_enabled: true });
    const r = await scanProduct(cashier, code);
    expect(r.product.id).toBe(cheese);
    expect(r.qty).toBe(1.25);
    // price labels: 0050.00 / 20.00 per kg = 2.5 kg
    await saveSettings(admin, "barcode", { ...s.barcode, scale_enabled: true, scale_value: "price", scale_decimals: 2 });
    expect((await scanProduct(cashier, label("210424205000"))).qty).toBe(2.5);
    await saveSettings(admin, "barcode", { ...s.barcode, scale_enabled: false });
  });

  it("rejects duplicate barcodes, and barcodes that equal another product's SKU", async () => {
    await expectError(createProduct(admin, productSchema.parse({ name: "Copy milk", barcode: "4791234500017", selling_price: 1 })), 422);
    await expectError(createProduct(admin, productSchema.parse({ name: "Clash", barcode: "V14-RICE", selling_price: 1 })), 422);
    await expectError(createProduct(admin, productSchema.parse({ name: "Clash 2", sku: "4791234500024", selling_price: 1 })), 422);
    const [p] = await sql`select * from products where id = ${rice}`;
    await expectError(updateProduct(admin, rice, productSchema.parse({ name: p.name, sku: p.sku, barcode: "4791234500017", selling_price: 12.9 }), true), 422);
    // saving a product with its own codes is fine
    await updateProduct(admin, rice, productSchema.parse({ name: p.name, sku: p.sku, barcode: p.barcode, selling_price: 12.9, cost_price: 9 }), true);
  });
});

describe("supermarket search", () => {
  it("searches on the server with pages, by name, SKU and part of a barcode", async () => {
    const byName = await searchPosProducts(cashier, { q: "Fresh milk", per: 5 });
    expect(byName.rows.map((r) => r.id)).toContain(milk);
    expect((await searchPosProducts(cashier, { q: "45000" })).rows.map((r) => r.id)).toEqual(expect.arrayContaining([milk, rice]));
    const exact = await searchPosProducts(cashier, { q: "V14-RICE" });
    expect(exact.rows[0].id).toBe(rice);
    const all = await searchPosProducts(cashier, { q: "", per: 2, page: 1 });
    expect(all.rows.length).toBe(2);
    expect(all.pages).toBeGreaterThan(1);
    expect((await searchPosProducts(cashier, { q: "%_" })).total).toBe(0); // wildcards are literal
  });

  it("the supermarket context carries no product list", async () => {
    const c = await posCatalog(cashier, { products: false });
    expect(c.products).toEqual([]);
    expect(c.registers.find((r) => Number(r.id) === REG)?.pos_mode).toBe("supermarket");
    expect(c.settings.barcode).toBeTruthy();
  });
});

describe("removing items and cancelling bills", () => {
  it("is allowed and logged when no approval is required", async () => {
    await authorizeRemoval(cashier, { action: "remove_line", product: "Fresh milk", qty: 1, amount: 1.25 });
    const [a] = await sql`select * from audit_logs where action = 'pos.line_removed' and user_id = ${cashier.user.id} order by id desc limit 1`;
    expect(a.after.product).toBe("Fresh milk");
  });

  it("needs a manager when switched on; the approval is logged with the manager", async () => {
    const s = await getSettings();
    await saveSettings(admin, "pos", { ...s.pos, require_approval_to_remove: true });
    await expectError(authorizeRemoval(cashier, { action: "cancel_bill", amount: 10 }), 403, "APPROVAL_REQUIRED");
    await expectError(authorizeRemoval(cashier, { action: "cancel_bill", approval: { username: "v14.cashier", secret: "Test@12345" } }), 403);
    const r = await authorizeRemoval(cashier, { action: "cancel_bill", amount: 10, approval: { username: "v14.manager", secret: "8642" } });
    expect(r.approved_by).toBe(manager.user.id);
    // managers themselves need no approval
    expect((await authorizeRemoval(manager, { action: "remove_line", product: "x" })).approved_by).toBeNull();
    await saveSettings(admin, "pos", { ...s.pos, require_approval_to_remove: false });
  });
});

describe("selling on the supermarket till", () => {
  it("completes a cash sale once even when the same request is sent twice", async () => {
    const id = uuid();
    const body = cart(REG, [{ product_id: milk, qty: 3 }, { product_id: cheese, qty: 1.25 }], { client_uuid: id, payments: [{ method_id: cash, amount: 50 }] });
    const a = await checkout(cashier, body);
    const b = await checkout(cashier, body);
    expect(b.id).toBe(a.id);
    const [{ n }] = await sql`select count(*)::int as n from sales where client_uuid = ${id}`;
    expect(n).toBe(1);
    expect(a.change).toBeCloseTo(50 - a.grand_total, 4);
  });

  it("pays by card for the exact amount and refuses selling more than the stock", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: rice, qty: 2 }], { payments: [{ method_id: card, amount: 25.8 }] }));
    expect(r.grand_total).toBeCloseTo(25.8, 2);
    await expectError(checkout(cashier, cart(REG, [{ product_id: rice, qty: 5 }], { payments: [{ method_id: card, amount: 64.5 }] })), 409);
  });

  it("the POS home shows the cashier's shift and today's figures", async () => {
    const h = await posHome(cashier);
    expect(h.user.role).toBe("Cashier");
    expect(h.shift?.register).toBe("v1.4 lane 1");
    expect(h.shift?.pos_mode).toBe("supermarket");
    expect(h.day.count).toBeGreaterThanOrEqual(2);
    expect(h.recent[0].invoice_no).toBeTruthy();
    expect(h.hourly.length).toBeGreaterThan(0);
  });

  it("the receipt carries barcodes, and the supermarket layout prints codes in ESC/POS", async () => {
    const [s] = await sql`select id from sales where cashier_id = ${cashier.user.id} order by id desc limit 1`;
    const r = await getReceiptData(cashier, s.id);
    expect(r.data.items[0].barcode).toBe("4791234500024");
    const bytes = escposReceipt(r.data, { ...r.design, thermal_template: "market" }, { cols: 48, cut: true, openDrawer: false, logo: null });
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("4791234500024");
    expect(text).toContain("Code");
  });
});

describe("printers per branch and terminal", () => {
  it("validates purpose, paper, copies and label size", async () => {
    await expectError(createResource(admin, "printers", { branch_id: MAIN, name: "Bad", connection: "browser", purpose: "receipt", paper: "a4", chars_per_line: 48 }), 422);
    await expectError(createResource(admin, "printers", { branch_id: MAIN, name: "Bad label", connection: "browser", purpose: "label", paper: "label", chars_per_line: 48 }), 422);
    await expectError(createResource(admin, "printers", { branch_id: MAIN, name: "Bad net A4", connection: "network", address: "192.168.1.9", purpose: "invoice", paper: "a4", chars_per_line: 48 }), 422);
    await expectError(createResource(admin, "printers", { branch_id: MAIN, name: "Bad copies", connection: "browser", paper: "80mm", copies: 9, chars_per_line: 48 }), 422);
    const rec = await createResource(admin, "printers", { branch_id: MAIN, name: "Lane 1 receipt", connection: "browser", purpose: "receipt", paper: "58mm", chars_per_line: 32, copies: 2, auto_print: "true", template: "market", is_default: true });
    const a4 = await createResource(admin, "printers", { branch_id: MAIN, name: "Office A4", connection: "browser", purpose: "invoice", paper: "a4", chars_per_line: 48, is_default: true });
    const lbl = await createResource(admin, "printers", { branch_id: MAIN, name: "Shelf labels", connection: "browser", purpose: "label", paper: "label", chars_per_line: 48, label_width_mm: 50, label_height_mm: 30 });
    const [p] = await sql`select * from printers where id = ${rec.id}`;
    expect(p).toMatchObject({ paper: "58mm", copies: 2, auto_print: true, template: "market", purpose: "receipt" });
    // one default per branch and purpose: the receipt default stays when an invoice default is added
    const defs = await sql`select purpose from printers where branch_id = ${MAIN} and is_default and deleted_at is null order by purpose`;
    expect(defs.map((d) => d.purpose)).toEqual(expect.arrayContaining(["invoice", "receipt"]));
    // a register uses printers of its own branch only
    await updateResource(admin, "registers", REG, { branch_id: MAIN, name: "v1.4 lane 1", pos_mode: "supermarket", printer_id: rec.id, invoice_printer_id: a4.id, label_printer_id: lbl.id, is_active: true });
    const foreign = await createResource(admin, "printers", { branch_id: OTHER, name: "Other branch", connection: "browser", paper: "80mm", chars_per_line: 48 });
    await expectError(updateResource(admin, "registers", REG, { branch_id: MAIN, name: "v1.4 lane 1", pos_mode: "supermarket", printer_id: foreign.id, is_active: true }), 409);
    const c = await posCatalog(cashier, { products: false });
    const reg = c.registers.find((r) => Number(r.id) === REG)!;
    expect(Number(reg.printer_id)).toBe(Number(rec.id));
    expect(Number(reg.invoice_printer_id)).toBe(Number(a4.id));
    expect(c.printers.find((x) => x.id === Number(rec.id))).toMatchObject({ copies: 2, template: "market", purpose: "receipt" });
    expect(c.printers.some((x) => x.id === Number(foreign.id))).toBe(false);
  });

  it("cashiers cannot change printers or POS settings", async () => {
    await expectError(createResource(cashier, "printers", { branch_id: MAIN, name: "Mine", connection: "browser", paper: "80mm", chars_per_line: 48 }), 403);
    const s = await getSettings();
    await expectError(saveSettings(cashier, "pos", s.pos), 403);
    await expectError(saveSettings(cashier, "barcode", s.barcode), 403);
  });

  it("validates barcode settings", () => {
    expect(() => settingsSchemas.barcode.parse({ scale_enabled: true, scale_prefixes: "2x", scale_item_digits: 5, scale_value: "weight", scale_decimals: 3 })).toThrow();
    expect(settingsSchemas.barcode.parse({ scale_enabled: true, scale_prefixes: "20, 21", scale_item_digits: 5, scale_value: "weight", scale_decimals: 3 }).scale_prefixes).toBe("20, 21");
  });
});

describe("large catalogue (20,000 products)", () => {
  it("scans and searches quickly without loading the catalogue", async () => {
    await sql`insert into products (name, sku, barcode, selling_price, cost_price, track_stock)
      select 'Bulk item ' || g || case when g % 7 = 0 then ' chocolate' else '' end, 'BULK-' || g, (8800000000000 + g)::text, (g % 50) + 0.99, 0.5, false
      from generate_series(1, 20000) g`;
    await sql`analyze products`;
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) {
      const r = await scanProduct(cashier, String(8800000000000 + 1 + i * 397));
      expect((r.product as { sku?: string }).sku).toBe(`BULK-${1 + i * 397}`);
    }
    const scanMs = (performance.now() - t0) / 50;
    const t1 = performance.now();
    const s = await searchPosProducts(cashier, { q: "chocolate", per: 20 });
    const searchMs = performance.now() - t1;
    expect(s.total).toBe(Math.floor(20000 / 7));
    expect(s.rows.length).toBe(20);
    console.log(`20,000 products: barcode scan ${scanMs.toFixed(1)} ms each, name search ${searchMs.toFixed(1)} ms`);
    expect(scanMs).toBeLessThan(50);
    expect(searchMs).toBeLessThan(500);
    const [plan] = await sql`explain select id from products where deleted_at is null and barcode = '8800000000123'`;
    expect(String(plan["QUERY PLAN"])).toMatch(/Index/);
  });
});
