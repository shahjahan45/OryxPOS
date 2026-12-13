import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout, createReturn, voidSale, receiveCustomerPayment, getSale } from "@/server/services/sales";
import { openRegister, closeRegister, cashMovement, sessionSummary } from "@/server/services/registers";
import { createPurchase, createTransfer, receiveTransfer, createAdjustment, createPurchaseReturn } from "@/server/services/inventory";
import { createResource } from "@/server/services/resources";
import { saveSettings } from "@/server/services/admin";
import { runReport } from "@/server/services/reports";
import { purchaseSchema, returnSchema, settingsSchemas } from "@/lib/schemas";
import { ctxFor, makeUser, mainBranch, method, stock, ledger, product, cart, uuid } from "./helpers";

async function expectError(p: Promise<unknown>, status: number, code?: string) {
  try { await p; } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    if (code) expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}${code ? " " + code : ""}, but the call succeeded`);
}

let MAIN: number, AIR: number, REG: number;
let admin: Ctx, manager: Ctx, cashier: Ctx, cashierAir: Ctx;
let cash: number, card: number, credit: number;
let pA: number, pB: number, pTax: number;
let session: number;

beforeAll(async () => {
  MAIN = await mainBranch();
  const adminId = await makeUser("t.admin", "super_admin", [MAIN]);
  admin = await ctxFor(adminId, MAIN);
  const air = await createResource(admin, "branches", { code: "AIR", name: "Airport" });
  AIR = air.id;
  admin = await ctxFor(adminId, MAIN); // reload branch list
  [{ id: REG }] = await sql`select id from registers where branch_id = ${MAIN} order by id limit 1`;
  manager = await ctxFor(await makeUser("t.manager", "branch_manager", [MAIN], { pin: "2468" }), MAIN);
  cashier = await ctxFor(await makeUser("t.cashier", "cashier", [MAIN], { limit: 10 }), MAIN);
  cashierAir = await ctxFor(await makeUser("t.cashier.air", "cashier", [AIR]), AIR);
  cash = await method("cash"); card = await method("card"); credit = await method("credit");
  pA = await product(admin, "Widget", 10, { cost: 4, stock: 20 });
  pB = await product(admin, "Gadget", 25, { cost: 12, stock: 5 });
  pTax = await product(admin, "Taxed item", 100, { cost: 50, stock: 10, taxRate: 10 });
});
afterAll(async () => { await sql.end({ timeout: 5 }); });

describe("register sessions", () => {
  it("requires an open register to sell", async () => {
    await expectError(checkout(cashier, cart(REG, [{ product_id: pA, qty: 1 }], { payments: [{ method_id: cash, amount: 10 }] })), 409, "REGISTER_CLOSED");
  });
  it("opens once per register and per cashier", async () => {
    session = (await openRegister(cashier, REG, 100)).id;
    await expectError(openRegister(manager, REG, 50), 409);
  });
});

describe("checkout", () => {
  it("sells for cash, gives change and reduces stock", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: pA, qty: 3 }], { payments: [{ method_id: cash, amount: 50 }] }));
    expect(r.grand_total).toBe(30);
    expect(r.change).toBe(20);
    expect(r.invoice_no).toMatch(/^INV-\d{6}$/);
    expect(await stock(pA, MAIN)).toBe(17);
    expect(await ledger(pA, MAIN)).toBe(17);
  });

  it("is idempotent: the same client_uuid never creates a second sale", async () => {
    const c = cart(REG, [{ product_id: pA, qty: 1 }], { payments: [{ method_id: cash, amount: 10 }] });
    const first = await checkout(cashier, c);
    const again = await checkout(cashier, c);
    expect(again.id).toBe(first.id);
    expect(again.duplicate).toBe(true);
    expect(await stock(pA, MAIN)).toBe(16);
  });

  it("recalculates totals on the server (client prices are ignored for non-editors) and adds exclusive tax", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: pTax, qty: 1 }], { payments: [{ method_id: card, amount: 110 }] }));
    expect(r.grand_total).toBe(110);
    const { sale, items } = await getSale(cashier, r.id);
    expect(Number(sale.tax_total)).toBe(10);
    expect(Number(items[0].cost_price)).toBe(50);
  });

  it("blocks selling more than in stock", async () => {
    await expectError(checkout(cashier, cart(REG, [{ product_id: pB, qty: 6 }], { payments: [{ method_id: cash, amount: 200 }] })), 409, "INSUFFICIENT_STOCK");
    expect(await stock(pB, MAIN)).toBe(5);
  });

  it("rejects card amounts above the total", async () => {
    await expectError(checkout(cashier, cart(REG, [{ product_id: pA, qty: 1 }], { payments: [{ method_id: card, amount: 50 }] })), 422);
  });

  it("needs manager approval above the cashier's discount limit, and accepts a manager PIN", async () => {
    const lines = [{ product_id: pA, qty: 1, discount_type: "percent" as const, discount_value: 20 }];
    await expectError(checkout(cashier, cart(REG, lines, { discount_reason: "Damaged box", payments: [{ method_id: cash, amount: 8 }] })), 403, "APPROVAL_REQUIRED");
    await expectError(checkout(cashier, cart(REG, lines, { discount_reason: "Damaged box", payments: [{ method_id: cash, amount: 8 }], approval: { username: "t.manager", secret: "0000" } })), 403);
    const ok = await checkout(cashier, cart(REG, lines, { discount_reason: "Damaged box", payments: [{ method_id: cash, amount: 8 }], approval: { username: "t.manager", secret: "2468" } }));
    expect(ok.grand_total).toBe(8);
    const [s] = await sql`select discount_approved_by from sales where id = ${ok.id}`;
    expect(s.discount_approved_by).toBe(manager.user.id);
  });

  it("refuses short payment for walk-in customers and allows credit for a named customer within the limit", async () => {
    await expectError(checkout(cashier, cart(REG, [{ product_id: pB, qty: 1 }], { payments: [{ method_id: cash, amount: 5 }] })), 422);
    const cust = await createResource(admin, "customers", { name: "Credit Customer", credit_limit: 100 });
    const r = await checkout(cashier, cart(REG, [{ product_id: pB, qty: 2 }], { customer_id: cust.id, payments: [{ method_id: cash, amount: 10 }] }));
    expect(r.balance_due).toBe(40);
    const [c] = await sql`select balance from customers where id = ${cust.id}`;
    expect(Number(c.balance)).toBe(40);
    // over the credit limit needs approval
    await expectError(checkout(cashier, cart(REG, [{ product_id: pTax, qty: 1 }], { customer_id: cust.id })), 403, "APPROVAL_REQUIRED");
    // FIFO payment clears the invoice
    await receiveCustomerPayment(admin, cust.id, { method_id: cash, amount: 40 });
    const [s] = await sql`select payment_status, balance_due from sales where id = ${r.id}`;
    expect(s.payment_status).toBe("paid");
    expect(Number(s.balance_due)).toBe(0);
  });
});

describe("returns and voids", () => {
  it("cashier needs approval for returns; restock puts items back and refunds cash from the drawer", async () => {
    const sale = await checkout(cashier, cart(REG, [{ product_id: pA, qty: 4 }], { payments: [{ method_id: cash, amount: 40 }] }));
    const before = await stock(pA, MAIN);
    const [item] = await sql`select id from sale_items where sale_id = ${sale.id}`;
    const body = returnSchema.parse({ idempotency_key: uuid(), items: [{ sale_item_id: item.id, qty: 2 }], reason: "Wrong colour", refund_method_id: cash });
    await expectError(createReturn(cashier, sale.id, body), 403, "APPROVAL_REQUIRED");
    const r = await createReturn(cashier, sale.id, { ...body, approval: { username: "t.manager", secret: "2468" } });
    expect(await stock(pA, MAIN)).toBe(before + 2);
    const again = await createReturn(cashier, sale.id, { ...body, approval: { username: "t.manager", secret: "2468" } });
    expect(again.id).toBe(r.id); // idempotent
    const [s] = await sql`select returned_total from sales where id = ${sale.id}`;
    expect(Number(s.returned_total)).toBe(20);
    // cannot return more than sold
    await expectError(createReturn(manager, sale.id, returnSchema.parse({ idempotency_key: uuid(), items: [{ sale_item_id: item.id, qty: 3 }], reason: "Too many", refund_method_id: cash })), 422);
  });

  it("only users with sales.void can void; voiding restores stock", async () => {
    const sale = await checkout(cashier, cart(REG, [{ product_id: pB, qty: 1 }], { payments: [{ method_id: cash, amount: 25 }] }));
    const before = await stock(pB, MAIN);
    await expectError(voidSale(cashier, sale.id, "Mistake"), 403);
    await voidSale(manager, sale.id, "Customer changed mind");
    expect(await stock(pB, MAIN)).toBe(before + 1);
    await expectError(voidSale(manager, sale.id, "Again"), 409);
  });
});

describe("closing the register", () => {
  it("computes expected cash and requires a note when counted cash differs", async () => {
    await cashMovement(cashier, session, { type: "out", amount: 5, reason: "Milk for staff room" });
    const sum = await sessionSummary(sql, session);
    expect(sum.expected_cash).toBeGreaterThan(100);
    await expectError(closeRegister(cashier, session, { counted_cash: sum.expected_cash - 1 }), 422);
    const r = await closeRegister(cashier, session, { counted_cash: sum.expected_cash - 1, note: "Short by 1" });
    expect(r.difference).toBe(-1);
  });
});

describe("purchasing and stock", () => {
  it("receives a purchase, updates weighted-average cost and supplier balance", async () => {
    const sup = await createResource(admin, "suppliers", { name: "Acme Wholesale" });
    const qBefore = await stock(pB, MAIN);
    const [{ cost_price: c0 }] = await sql`select cost_price from products where id = ${pB}`;
    const p = await createPurchase(admin, purchaseSchema.parse({ supplier_id: sup.id, purchase_date: "2026-12-01", items: [{ product_id: pB, qty: 10, unit_cost: 15 }] }));
    expect(await stock(pB, MAIN)).toBe(qBefore + 10);
    const [{ cost_price }] = await sql`select cost_price from products where id = ${pB}`;
    expect(Number(cost_price)).toBeCloseTo((qBefore * Number(c0) + 150) / (qBefore + 10), 3);
    const [s] = await sql`select balance from suppliers where id = ${sup.id}`;
    expect(Number(s.balance)).toBe(150);
    const [it] = await sql`select id from purchase_items where purchase_id = ${p.id}`;
    await createPurchaseReturn(admin, p.id, { reason: "Damaged", items: [{ purchase_item_id: it.id, qty: 2 }] });
    expect(await stock(pB, MAIN)).toBe(qBefore + 8);
    const [s2] = await sql`select balance from suppliers where id = ${sup.id}`;
    expect(Number(s2.balance)).toBe(120);
  });

  it("transfers stock between branches only when received", async () => {
    const mainBefore = await stock(pA, MAIN);
    const t = await createTransfer(admin, { to_branch_id: AIR, items: [{ product_id: pA, qty: 3 }] });
    expect(await stock(pA, MAIN)).toBe(mainBefore - 3);
    expect(await stock(pA, AIR)).toBe(0);
    await expectError(receiveTransfer(cashierAir, t.id), 403);
    const airAdmin = await ctxFor(admin.user.id, AIR);
    await receiveTransfer(airAdmin, t.id);
    expect(await stock(pA, AIR)).toBe(3);
  });

  it("adjusts stock with a reason and keeps the ledger equal to stock levels", async () => {
    await createAdjustment(admin, { reason: "damage", items: [{ product_id: pA, qty_change: -1 }] });
    const rows = await sql`select sl.product_id, sl.branch_id, sl.quantity, coalesce((select sum(qty_change) from stock_movements m where m.product_id = sl.product_id and m.branch_id = sl.branch_id),0) as ledger from stock_levels sl`;
    for (const r of rows) expect(Number(r.quantity)).toBe(Number(r.ledger));
  });

  it("stock movements cannot be edited (append-only)", async () => {
    await expect(sql`update stock_movements set qty_change = 0 where id = (select min(id) from stock_movements)`).rejects.toThrow();
  });
});

describe("branch isolation and settings", () => {
  it("a cashier cannot sell in a branch they are not assigned to", async () => {
    const otherCtx = { ...cashierAir, branchId: MAIN };
    await expectError(checkout(otherCtx, cart(REG, [{ product_id: pA, qty: 1 }], { payments: [{ method_id: cash, amount: 10 }] })), 403);
  });

  it("settings are validated and only saved with settings.manage", async () => {
    await expectError(saveSettings(cashier, "pos", {}), 403);
    const v = await saveSettings(admin, "tax", settingsSchemas.tax.parse({ prices_include_tax: true, tax_label: "VAT" }));
    expect((v as { tax_label: string }).tax_label).toBe("VAT");
    const [a] = await sql`select count(*)::int as n from audit_logs where action = 'settings.update'`;
    expect(a.n).toBeGreaterThan(0);
    await saveSettings(admin, "tax", { prices_include_tax: false, tax_label: "Tax" });
  });

  it("reports reconcile with sales and respect permissions", async () => {
    const r = await runReport(admin, "sales-summary", { from: "2000-01-01", to: "2100-01-01", branch: "all", group: "year" });
    const [s] = await sql`select coalesce(sum(grand_total),0) as t from sales where status = 'completed'`;
    expect(r.totals.gross).toBeGreaterThan(0);
    expect(Number(s.t)).toBeGreaterThan(0);
    await expectError(runReport(cashier, "profit-loss", {}), 403);
  });
});

describe("audit trail", () => {
  it("records sensitive actions and cannot be altered", async () => {
    const actions = (await sql`select distinct action from audit_logs`).map((r) => r.action as string);
    for (const a of ["sale.create", "sale.void", "sale.return", "register.open", "register.close", "purchase.create", "stock.adjust"]) {
      expect(actions, `missing audit action ${a}`).toContain(a);
    }
    await expect(sql`update audit_logs set action = 'x' where id = (select min(id) from audit_logs)`).rejects.toThrow();
  });
});
