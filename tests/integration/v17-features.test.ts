import { ZodError } from "zod";
import { describe, it, expect, beforeAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createProduct, updateProduct } from "@/server/services/inventory";
import { createResource } from "@/server/services/resources";
import { posCatalog } from "@/server/services/pos";
import { bulkLevelPrices, levelPricesFor, listPriceLevels } from "@/server/services/price-levels";
import { createQuotation, getQuotation, listQuotations, setQuotationStatus } from "@/server/services/quotations";
import { productSchema, quotationSchema } from "@/lib/schemas";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, cart, stock } from "./helpers";

async function expectError(p: Promise<unknown>, status: number) {
  try { await p; } catch (e) {
    if (e instanceof ZodError) { expect(status).toBe(422); return e; }
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}

let MAIN: number, REG: number;
let admin: Ctx, cashier: Ctx, manager: Ctx;
let cash: number;
let DEF: number, FAMILY: number, WHOLESALE: number;
let sugar: number, oil: number;
let wholesaleCustomer: number;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v17.admin", "super_admin", [MAIN]), MAIN);
  cashier = await ctxFor(await makeUser("v17.cashier", "cashier", [MAIN]), MAIN);
  manager = await ctxFor(await makeUser("v17.manager", "branch_manager", [MAIN]), MAIN);
  REG = Number((await createResource(admin, "registers", { branch_id: MAIN, name: "v1.7 lane" })).id);
  cash = await method("cash");
  const levels = await listPriceLevels(true);
  DEF = levels.find((l) => l.code === "default")!.id;
  FAMILY = levels.find((l) => l.code === "family")!.id;
  WHOLESALE = levels.find((l) => l.code === "wholesale")!.id;
  sugar = (await createProduct(admin, productSchema.parse({ name: "Sugar 1kg v17", sku: "V17-SUGAR", selling_price: 10, cost_price: 6, opening_stock: 100, [`price_level_${WHOLESALE}`]: 8.5, [`price_level_${FAMILY}`]: "" }))).id;
  oil = (await createProduct(admin, productSchema.parse({ name: "Sunflower oil 1L v17", sku: "V17-OIL", selling_price: 20, cost_price: 15, opening_stock: 100 }))).id;
  wholesaleCustomer = Number((await createResource(admin, "customers", { name: "Wholesale buyer v17", phone: "+97455500017", price_level_id: WHOLESALE })).id);
  await openRegister(cashier, REG, 50);
});

describe("v1.7 upgrade", () => {
  it("records 1.7.0 and seeds Default, Family and Wholesale with one default", async () => {
    const [v] = await sql`select max(version) as v from schema_migrations`;
    expect(v.v >= "1.7.0").toBe(true);
    const levels = await listPriceLevels(false);
    expect(levels.filter((l) => l.is_default).map((l) => l.code)).toEqual(["default"]);
    expect(levels.map((l) => l.code)).toEqual(expect.arrayContaining(["default", "family", "wholesale"]));
    await expect(sql`update price_levels set is_default = true where id = ${WHOLESALE}`).rejects.toThrow();
  });
  it("gives price levels to managers and quotations to every role that sells", async () => {
    const holders = async (key: string) => (await sql`select r.slug from roles r join role_permissions rp on rp.role_id = r.id join permissions p on p.id = rp.permission_id where p.key = ${key}`).map((r) => r.slug);
    expect(await holders("pos.price_level")).toEqual(expect.arrayContaining(["branch_manager"]));
    expect(await holders("pos.price_level")).not.toContain("cashier");
    expect(await holders("quotations.manage")).toEqual(expect.arrayContaining(["cashier", "branch_manager"]));
  });
});

describe("price levels", () => {
  it("saves a product's level prices from the form fields", async () => {
    const lp = (await levelPricesFor([sugar])).get(sugar);
    expect(lp).toEqual({ [String(WHOLESALE)]: 8.5 });
    await updateProduct(admin, sugar, productSchema.parse({ name: "Sugar 1kg v17", sku: "V17-SUGAR", selling_price: 10, cost_price: 6, [`price_level_${FAMILY}`]: 9.5, [`price_level_${WHOLESALE}`]: 8.5 }), true);
    expect((await levelPricesFor([sugar])).get(sugar)).toEqual({ [String(WHOLESALE)]: 8.5, [String(FAMILY)]: 9.5 });
  });

  it("sends the levels and level prices to the till", async () => {
    const c = (await posCatalog(cashier)) as unknown as { price_levels: { id: number }[]; products: { id: number; level_prices: Record<string, number> }[]; customers: { id: number; price_level_id: number | null }[] };
    expect(c.price_levels.map((l) => l.id)).toEqual(expect.arrayContaining([DEF, FAMILY, WHOLESALE]));
    const p = c.products.find((x) => x.id === sugar)!;
    expect(Number(p.level_prices[String(WHOLESALE)])).toBe(8.5);
    expect(c.customers.find((x) => x.id === wholesaleCustomer)?.price_level_id).toBe(WHOLESALE);
  });

  it("prices a sale at the customer's level, even for a cashier", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: sugar, qty: 2 }, { product_id: oil, qty: 1 }], { customer_id: wholesaleCustomer, payments: [{ method_id: cash, amount: 37 }] }));
    const [s] = await sql`select price_level_id, grand_total from sales where id = ${r.id}`;
    expect(Number(s.price_level_id)).toBe(WHOLESALE);
    expect(Number(s.grand_total)).toBe(37); // 2 × 8.50 + oil at its normal 20 (no wholesale price)
    const items = await sql`select product_id, unit_price from sale_items where sale_id = ${r.id} order by product_id`;
    expect(items.map((i) => Number(i.unit_price)).sort()).toEqual([20, 8.5].sort());
  });

  it("does not let a cashier choose another level, but a manager can", async () => {
    await expectError(checkout(cashier, cart(REG, [{ product_id: sugar, qty: 1 }], { price_level_id: FAMILY, payments: [{ method_id: cash, amount: 9.5 }] })), 403);
    const r = await checkout(manager, cart(REG, [{ product_id: sugar, qty: 1 }], { price_level_id: FAMILY, payments: [{ method_id: cash, amount: 9.5 }] }));
    expect(Number((await sql`select grand_total from sales where id = ${r.id}`)[0].grand_total)).toBe(9.5);
    // the default level is always allowed, even for a wholesale customer
    const d = await checkout(cashier, cart(REG, [{ product_id: sugar, qty: 1 }], { customer_id: wholesaleCustomer, price_level_id: DEF, payments: [{ method_id: cash, amount: 10 }] }));
    const [s] = await sql`select price_level_id, grand_total from sales where id = ${d.id}`;
    expect(s.price_level_id).toBeNull();
    expect(Number(s.grand_total)).toBe(10);
  });

  it("sets a level's prices in bulk, keeping own prices unless asked", async () => {
    const r = await bulkLevelPrices(admin, { level_id: FAMILY, percent_off: 5, round_to: 0.25 });
    expect(r.count).toBeGreaterThan(0);
    const lp = (await levelPricesFor([sugar, oil]));
    expect(lp.get(sugar)?.[String(FAMILY)]).toBe(9.5); // kept
    expect(lp.get(oil)?.[String(FAMILY)]).toBe(19); // 20 − 5 % = 19.00
    await expectError(bulkLevelPrices(cashier, { level_id: FAMILY, percent_off: 5 }), 403);
    await expectError(bulkLevelPrices(admin, { level_id: DEF, percent_off: 5 }), 422);
  });
});

describe("quotations", () => {
  it("prices a quotation like a sale without moving stock", async () => {
    const before = await stock(sugar, MAIN);
    const q = await createQuotation(cashier, quotationSchema.parse({ customer_id: wholesaleCustomer, lines: [{ product_id: sugar, qty: 10 }, { product_id: oil, qty: 2 }], note: "Delivery on Thursday" }));
    expect(q.quote_no).toMatch(/^QUO-/);
    expect(Number(q.grand_total)).toBe(125); // 10 × 8.50 + 2 × 20
    expect(await stock(sugar, MAIN)).toBe(before);
    const d = await getQuotation(cashier, q.id);
    expect(d.status).toBe("open");
    expect(d.customer_name).toBe("Wholesale buyer v17");
    expect(d.price_level_id).toBe(WHOLESALE);
    expect(d.items).toHaveLength(2);
    expect(d.items.find((i) => i.product_id === sugar)?.unit_price).toBe(8.5);
    expect(d.valid_until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const list = await listQuotations(cashier, { q: q.quote_no });
    expect(list.rows.map((r) => r.id)).toEqual([q.id]);
  });

  it("becomes a sale once; a second sale or a status change is refused", async () => {
    const q = await createQuotation(cashier, quotationSchema.parse({ customer_name: "Walk-in Ahmed", customer_phone: "55512345", lines: [{ product_id: oil, qty: 1 }] }));
    const r = await checkout(cashier, cart(REG, [{ product_id: oil, qty: 1 }], { quotation_id: q.id, payments: [{ method_id: cash, amount: 20 }] }));
    const d = await getQuotation(cashier, q.id);
    expect(d.status).toBe("converted");
    expect(d.converted_sale_id).toBe(r.id);
    expect(Number((await sql`select quotation_id from sales where id = ${r.id}`)[0].quotation_id)).toBe(q.id);
    await expectError(checkout(cashier, cart(REG, [{ product_id: oil, qty: 1 }], { quotation_id: q.id, payments: [{ method_id: cash, amount: 20 }] })), 409);
    await expectError(setQuotationStatus(cashier, q.id, "cancel"), 409);
    // a sale made offline is kept; only the link to the already billed quotation is dropped
    const off = await checkout(cashier, cart(REG, [{ product_id: oil, qty: 1 }], { quotation_id: q.id, source: "offline", offline_receipt_no: "OFF-V17-1", payments: [{ method_id: cash, amount: 20 }] }));
    expect((await sql`select quotation_id from sales where id = ${off.id}`)[0].quotation_id).toBeNull();
  });

  it("can be accepted, cancelled and reopened; a cancelled one cannot be billed", async () => {
    const q = await createQuotation(cashier, quotationSchema.parse({ lines: [{ product_id: sugar, qty: 1 }] }));
    expect((await setQuotationStatus(cashier, q.id, "accept")).status).toBe("accepted");
    expect((await setQuotationStatus(cashier, q.id, "cancel")).status).toBe("cancelled");
    await expectError(checkout(cashier, cart(REG, [{ product_id: sugar, qty: 1 }], { quotation_id: q.id, payments: [{ method_id: cash, amount: 10 }] })), 409);
    expect((await setQuotationStatus(cashier, q.id, "reopen")).status).toBe("open");
    const [a] = await sql`select count(*)::int as n from audit_logs where entity = 'quotation' and entity_id = ${q.id}`;
    expect(a.n).toBeGreaterThanOrEqual(4);
  });

  it("checks the level and discount rights of whoever makes it", async () => {
    await expectError(createQuotation(cashier, quotationSchema.parse({ price_level_id: FAMILY, lines: [{ product_id: sugar, qty: 1 }] })), 403);
    const m = await createQuotation(manager, quotationSchema.parse({ price_level_id: FAMILY, lines: [{ product_id: sugar, qty: 2 }], cart_discount_type: "fixed", cart_discount_value: 1 }));
    expect(Number(m.grand_total)).toBe(18); // 2 × 9.50 − 1
    expect(() => quotationSchema.parse({ lines: [] })).toThrow();
  });
});
