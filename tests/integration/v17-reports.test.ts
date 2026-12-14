import { describe, it, expect, beforeAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { createAsset, createVoucher, listAccounts, transferMoney } from "@/server/services/finance";
import { runReport } from "@/server/services/reports";
import { assetSchema, voucherSchema } from "@/lib/schemas";
import { businessToday, getSettings } from "@/server/settings";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch } from "./helpers";

let MAIN: number, today: string, CASH_ACC: number, BANK_ACC: number;
let admin: Ctx, cashier: Ctx;
type Row = Record<string, unknown>;
const line = (rows: Row[], text: string) => Number(rows.find((r) => r.line === text)?.amount ?? NaN);
const r2 = (n: number) => Math.round(n * 100) / 100;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v17r.admin", "super_admin", [MAIN]), MAIN);
  cashier = await ctxFor(await makeUser("v17r.cashier", "cashier", [MAIN]), MAIN);
  today = businessToday(await getSettings());
  CASH_ACC = Number((await sql`select id from money_accounts where name = 'Cash in hand'`)[0].id);
  BANK_ACC = Number((await sql`select id from money_accounts where name = 'Bank account'`)[0].id);
});

describe("v1.7 financial statements", () => {
  it("income statement adds other income and depreciation to the net profit", async () => {
    const before = await runReport(admin, "profit-loss", { from: today, to: today, branch: "current" });
    const [cat] = await sql`select id from income_categories where name = 'Rent received'`;
    await createVoucher(admin, voucherSchema.parse({ kind: "other_income", account_id: BANK_ACC, amount: 210, entry_date: today, income_category_id: cat.id }));
    // bought 3 months ago for 1,200 over 12 months: 100 a month
    const d = new Date(`${today.slice(0, 8)}01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 3);
    await createAsset(admin, assetSchema.parse({ name: "Shelving v17r", category: "Furniture", purchase_date: d.toISOString().slice(0, 10), cost: 1200, useful_life_months: 12 }));
    const month = await runReport(admin, "profit-loss", { from: today.slice(0, 8) + "01", to: today, branch: "current" });
    expect(line(month.rows, "Income: Rent received")).toBeGreaterThanOrEqual(210);
    expect(line(month.rows, "Depreciation of fixed assets")).toBeLessThanOrEqual(-100);
    const after = await runReport(admin, "profit-loss", { from: today, to: today, branch: "current" });
    expect(r2(line(after.rows, "Net profit") - line(before.rows, "Net profit"))).toBe(210);
    const net = line(month.rows, "Net profit");
    expect(r2(line(month.rows, "Operating profit") + line(month.rows, "Total other income"))).toBe(r2(net));
  });

  it("daybook lists every money movement with the account and adds up to the ledger", async () => {
    const r = await runReport(admin, "daybook", { from: today, to: today, branch: "all" });
    const [l] = await sql`select coalesce(sum(amount) filter (where direction = 'in'),0) as i, coalesce(sum(amount) filter (where direction = 'out'),0) as o
      from account_ledger where entry_date = ${today}::date`;
    expect(r2(r.totals.money_in)).toBe(r2(Number(l.i)));
    expect(r2(r.totals.money_out)).toBe(r2(Number(l.o)));
    const rent = r.rows.find((x) => x.type === "Other income" && x.money_in && Number(x.money_in) === 210);
    expect(rent?.account).toBe("Bank account");
  });

  it("cash flow leaves transfers out and ends at today's cash and bank balances", async () => {
    const before = await runReport(admin, "cash-flow", { from: today, to: today, branch: "all" });
    await transferMoney(admin, { from_account_id: CASH_ACC, to_account_id: BANK_ACC, amount: 40, entry_date: today });
    const after = await runReport(admin, "cash-flow", { from: today, to: today, branch: "all" });
    expect(line(after.rows, "Net change in cash and bank")).toBe(line(before.rows, "Net change in cash and bank"));
    const all = await runReport(admin, "cash-flow", { from: "2000-01-01", to: today, branch: "all" });
    const balances = (await listAccounts(admin)).reduce((t, a) => t + Number(a.balance), 0);
    expect(r2(line(all.rows, "Cash and bank at the end"))).toBe(r2(balances));
    expect(line(all.rows, "Cash and bank at the start")).toBe(0);
    // one branch: no opening or closing lines, because shared accounts belong to every branch
    const one = await runReport(admin, "cash-flow", { from: today, to: today, branch: String(MAIN) });
    expect(one.rows.some((x) => x.line === "Cash and bank at the end")).toBe(admin.user.branchIds.length === 1);
  });

  it("balance sheet balances and shows each account at its cash-book balance", async () => {
    const r = await runReport(admin, "balance-sheet", { branch: String(MAIN) });
    expect(r.params.branchIds.sort()).toEqual([...admin.user.branchIds].sort());
    expect(line(r.rows, "Total assets")).toBe(line(r.rows, "Total liabilities and equity"));
    const accs = await listAccounts(admin);
    for (const a of accs) expect(r2(line(r.rows, `${a.name} (${a.type})`))).toBe(r2(Number(a.balance)));
    const [st] = await sql`select coalesce(sum(sl.quantity * p.cost_price),0) as v from stock_levels sl join products p on p.id = sl.product_id
      where p.deleted_at is null and p.track_stock and sl.quantity > 0`;
    expect(r2(line(r.rows, "Stock at cost"))).toBe(r2(Number(st.v)));
    expect(line(r.rows, "Fixed assets at book value (cost less depreciation)")).toBeGreaterThan(0);
  });

  it("keeps the statements away from cashiers", async () => {
    for (const key of ["daybook", "cash-flow", "balance-sheet"]) {
      await expect(runReport(cashier, key, {})).rejects.toBeInstanceOf(AppError);
    }
  });
});
