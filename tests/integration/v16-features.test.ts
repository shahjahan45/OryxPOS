import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { ZodError } from "zod";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout, voidSale, recordReceiptPrint } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createResource } from "@/server/services/resources";
import { drainBackground } from "@/server/background";
import { ensureInvoicePdf, invoiceVersions } from "@/server/services/invoice-documents";
import { saveSettings } from "@/server/services/admin";
import { createExpense } from "@/server/services/inventory";
import { maybeAutoUpdateRates, saveCurrency, updateRatesFromService } from "@/server/services/currencies";
import { getSettings } from "@/server/settings";
import { ctxFor, makeUser, mainBranch, method, cart, product } from "./helpers";

async function expectError(p: Promise<unknown>, status: number, code?: string) {
  try { await p; } catch (e) {
    if (e instanceof ZodError) { expect(status).toBe(422); return e; }
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    if (code) expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}

let MAIN: number, OTHER: number, REG: number;
let admin: Ctx, cashier: Ctx, farCashier: Ctx;
let cash: number, tea: number, saleId: number;

beforeAll(async () => {
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v16.admin", "super_admin", [MAIN]), MAIN);
  OTHER = Number((await createResource(admin, "branches", { code: "V16B", name: "v1.6 branch", is_active: true })).id);
  admin = await ctxFor(admin.user.id, MAIN);
  cashier = await ctxFor(await makeUser("v16.cashier", "cashier", [MAIN]), MAIN);
  farCashier = await ctxFor(await makeUser("v16.far", "cashier", [OTHER]), OTHER);
  REG = Number((await createResource(admin, "registers", { branch_id: MAIN, name: "v1.6 till" })).id);
  cash = await method("cash");
  tea = await product(admin, "Karak tea v16", 2.5, { stock: 100 });
  await openRegister(cashier, REG, 50);
  saleId = (await checkout(cashier, cart(REG, [{ product_id: tea, qty: 2 }], { payments: [{ method_id: cash, amount: 10 }] }))).id;
});

describe("v1.6 phase 1: PDF invoices", () => {
  it("saves the PDF invoice automatically after the sale, in the background", async () => {
    await drainBackground();
    const rows = await sql`select version, format, reason, size_bytes, sha256, pdf from invoice_documents where sale_id = ${saleId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ version: 1, format: "a4", reason: "sale" });
    const pdf = rows[0].pdf as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(rows[0].size_bytes).toBe(pdf.length);
    expect(rows[0].sha256).toBe(createHash("sha256").update(pdf).digest("hex"));
  });

  it("returns the same saved file every time, even after reprints", async () => {
    const a = await ensureInvoicePdf(cashier, saleId);
    await recordReceiptPrint(cashier, saleId, "thermal");
    const b = await ensureInvoicePdf(cashier, saleId);
    expect(b.version).toBe(1);
    expect(b.sha256).toBe(a.sha256);
    expect(b.invoice_no).toMatch(/\S/);
  });

  it("keeps the old version and saves a new one when the invoice changes", async () => {
    const s2 = (await checkout(cashier, cart(REG, [{ product_id: tea, qty: 1 }], { payments: [{ method_id: cash, amount: 2.5 }] }))).id;
    await drainBackground();
    await voidSale(admin, s2, "Customer changed mind");
    const v2 = await ensureInvoicePdf(admin, s2, "a4", "updated");
    expect(v2.version).toBe(2);
    expect(v2.reason).toBe("updated");
    const list = await invoiceVersions(admin, s2);
    expect(list.map((r) => r.version)).toEqual([2, 1]);
  });

  it("makes an A5 copy separately", async () => {
    const a5 = await ensureInvoicePdf(cashier, saleId, "a5");
    expect(a5).toMatchObject({ format: "a5", version: 1 });
  });

  it("refuses users from another branch", async () => {
    await expectError(ensureInvoicePdf(farCashier, saleId), 403);
  });
});

// ---------------------------------------------------------------- phase 2: currencies
// a stand-in for ExchangeRate-API's open endpoint: today's rates = the current ones, except two test currencies
let fxMode: "ok" | "error" | "down" = "ok";
let fxHits = 0;
const fx = http.createServer(async (req, res) => {
  fxHits++;
  res.setHeader("Content-Type", "application/json");
  if (fxMode === "down") { res.statusCode = 503; res.end("{}"); return; }
  if (fxMode === "error") { res.end(JSON.stringify({ result: "error", "error-type": "unsupported-code" })); return; }
  const base = (req.url ?? "").split("/").pop();
  const rows = await sql`select code, rate from currencies`;
  const rates: Record<string, number> = { [String(base)]: 1 };
  for (const r of rows) rates[r.code] = 1 / Number(r.rate);
  rates.QQA = 1 / 0.525; // 0.50 -> 0.525 (+5%)
  rates.QQB = 1 / 1.0;   // 0.50 -> 1.00 (+100%, above the safety limit)
  delete rates.QQD;      // not offered by the service
  res.end(JSON.stringify({ result: "success", base_code: base, rates, time_last_update_unix: 1765584001 }));
});

let restricted: Ctx, QQC_BRANCH: number, cashierQ: Ctx;
beforeAll(async () => {
  await new Promise<void>((r) => fx.listen(0, "127.0.0.1", () => r()));
  process.env.FX_API_BASE = `http://127.0.0.1:${(fx.address() as AddressInfo).port}/v6`;
  for (const code of ["QQA", "QQB", "QQC", "QQD"]) {
    await saveCurrency(admin, { code, name: `Test ${code}`, symbol: code, decimals: 2, rate: 0.5, is_active: true, symbol_position: "before" });
  }
  QQC_BRANCH = Number((await createResource(admin, "branches", { code: "V16Q", name: "v1.6 QQC branch", is_active: true, default_currency: "QQC" })).id);
  // a till role without pos.change_currency
  const [role] = await sql`insert into roles (name, slug) values ('v1.6 fixed till', 'v16_fixed_till') returning id`;
  await sql`insert into role_permissions (role_id, permission_id)
    select ${role.id}, rp.permission_id from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id
    where r.slug = 'cashier' and p.key <> 'pos.change_currency'`;
  restricted = await ctxFor(await makeUser("v16.fixed", "v16_fixed_till", [QQC_BRANCH]), QQC_BRANCH);
  cashierQ = await ctxFor(await makeUser("v16.cashq", "cashier", [QQC_BRANCH]), QQC_BRANCH);
  admin = await ctxFor(admin.user.id, MAIN);
});
afterAll(async () => {
  fx.close();
  delete process.env.FX_API_BASE;
});

describe("v1.6 phase 2: currencies", () => {
  it("adds the currency permission to every role that sells, so nothing changes after the upgrade", async () => {
    const roles = (await sql`select r.slug from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id
      where p.key = 'pos.change_currency'`).map((r) => r.slug);
    expect(roles).toEqual(expect.arrayContaining(["super_admin", "admin", "cashier"]));
    expect((await getSettings()).exchange_rates).toMatchObject({ auto_update: false, interval_hours: 24, max_change_percent: 15 });
  });

  it("keeps a till without the permission on the branch currency", async () => {
    const reg = Number((await createResource(admin, "registers", { branch_id: QQC_BRANCH, name: "QQC till" })).id);
    await sql`insert into user_branches values (${admin.user.id}, ${QQC_BRANCH}) on conflict do nothing`;
    const adminQ = await ctxFor(admin.user.id, QQC_BRANCH);
    await openRegister(adminQ, reg, 0);
    const teaQ = await product(adminQ, "Karak tea QQC", 2.5, { stock: 20 });
    // the till sells in QQC: the customer pays 5.00 QQC for a 2.50 product (rate 0.5)
    const ok = await checkout(restricted, cart(reg, [{ product_id: teaQ, qty: 1 }], { currency_code: "QQC", payments: [{ method_id: cash, amount: 2.5, currency_code: "QQC", foreign_amount: 5 }] }));
    expect(ok).toMatchObject({ currency_code: "QQC", doc_grand_total: 5 });
    const [row] = await sql`select currency_code, fx_rate, grand_total from sales where id = ${ok.id}`;
    expect(row).toMatchObject({ currency_code: "QQC", fx_rate: 0.5, grand_total: 2.5 });
    // the main currency is refused for this role
    await expectError(checkout(restricted, cart(reg, [{ product_id: teaQ, qty: 1 }], { payments: [{ method_id: cash, amount: 2.5 }] })), 403);
    await expectError(checkout(restricted, cart(reg, [{ product_id: teaQ, qty: 1 }], { currency_code: "QQA", payments: [{ method_id: cash, amount: 2.5, currency_code: "QQA", foreign_amount: 5 }] })), 403);
    // a role with the permission may switch
    const other = await checkout(cashierQ, cart(reg, [{ product_id: teaQ, qty: 1 }], { payments: [{ method_id: cash, amount: 2.5 }] }));
    expect(other.currency_code).toBeNull();
  });

  it("books an expense paid in another currency at today's rate and keeps that rate", async () => {
    const e = await createExpense(admin, { category_id: await expenseCategory(), method_id: cash, amount: 100, tax_amount: 10, expense_date: "2026-12-13", currency_code: "QQD" });
    expect(e).toMatchObject({ amount: 50, currency_code: "QQD", fx_rate: 0.5 });
    await saveCurrency(admin, { code: "QQD", name: "Test QQD", symbol: "QQD", decimals: 2, rate: 0.8, is_active: true, symbol_position: "before" }, "QQD");
    const [row] = await sql`select amount, tax_amount, currency_code, fx_rate, foreign_amount, foreign_tax from expenses where id = ${e.id}`;
    expect(row).toMatchObject({ amount: 50, tax_amount: 5, currency_code: "QQD", fx_rate: 0.5, foreign_amount: 100, foreign_tax: 10 });
    await expectError(createExpense(admin, { category_id: await expenseCategory(), method_id: cash, amount: 1, tax_amount: 0, expense_date: "2026-12-13", currency_code: "ZZZ" }), 422);
  });

  it("updates rates from the rates service, keeps history, and holds back suspicious jumps", async () => {
    const r = await updateRatesFromService(admin);
    expect(r.status).toBe("partial");
    expect(r.updated.map((u) => u.code)).toEqual(["QQA"]);
    expect(r.skipped).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "QQB", reason: expect.stringMatching(/Changed 100\.0%/) }),
      expect.objectContaining({ code: "QQD", reason: "Not offered by the rates service" }),
    ]));
    const rates = Object.fromEntries((await sql`select code, rate from currencies where code like 'QQ%'`).map((c) => [c.code, Number(c.rate)]));
    expect(rates).toMatchObject({ QQA: 0.525, QQB: 0.5 });
    const [h] = await sql`select rate, source, changed_by from currency_rate_history where code = 'QQA' order by id desc limit 1`;
    expect(h).toMatchObject({ rate: 0.525, source: "auto", changed_by: admin.user.id });
    const [audit] = await sql`select action from audit_logs where action = 'currency.rates_update' order by id desc limit 1`;
    expect(audit).toBeTruthy();
  });

  it("reports a failed update without changing any rate", async () => {
    fxMode = "error";
    const r = await updateRatesFromService(admin);
    expect(r).toMatchObject({ status: "failed", updated: [] });
    expect(r.error).toMatch(/unsupported-code/);
    fxMode = "down";
    expect((await updateRatesFromService(admin)).status).toBe("failed");
    fxMode = "ok";
    const [q] = await sql`select rate from currencies where code = 'QQA'`;
    expect(Number(q.rate)).toBe(0.525);
    await expectError(updateRatesFromService(cashier), 403);
  });

  it("runs automatic updates only when switched on and due", async () => {
    const before = fxHits;
    expect(await maybeAutoUpdateRates()).toBe(false); // off
    await saveSettings(admin, "exchange_rates", { auto_update: true, interval_hours: 24, max_change_percent: 15 });
    // the last run failed a moment ago: waits an hour before trying again
    expect(await maybeAutoUpdateRates()).toBe(false);
    await sql`update fx_update_runs set started_at = started_at - interval '2 hours'`;
    expect(await maybeAutoUpdateRates()).toBe(true);
    await drainBackground();
    expect(fxHits).toBe(before + 1);
    expect(await maybeAutoUpdateRates()).toBe(false); // succeeded just now
    await saveSettings(admin, "exchange_rates", { auto_update: false, interval_hours: 24, max_change_percent: 15 });
  });
});

async function expenseCategory() {
  const [c] = await sql`select id from expense_categories where deleted_at is null order by id limit 1`;
  if (c) return Number(c.id);
  return Number((await createResource(admin, "expense_categories", { name: "v1.6 costs" })).id);
}
