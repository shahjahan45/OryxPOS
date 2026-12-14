import { ZodError } from "zod";
import { describe, it, expect, beforeAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout, createReturn, voidSale } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createExpense, createProduct } from "@/server/services/inventory";
import { createResource } from "@/server/services/resources";
import {
  cashBook, chequeAction, createAsset, createCheque, createVoucher, disposeAsset, listAccounts, listAssets, listCheques, saveMethodAccounts, transferMoney, voidVoucher,
} from "@/server/services/finance";
import { assetSchema, chequeSchema, productSchema, voucherSchema } from "@/lib/schemas";
import { businessToday, getSettings } from "@/server/settings";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, cart, uuid } from "./helpers";

async function expectError(p: Promise<unknown>, status: number) {
  try { await p; } catch (e) {
    if (e instanceof ZodError) { expect(status).toBe(422); return e; }
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}

let MAIN: number, OTHER: number, REG: number, today: string;
let admin: Ctx, accountant: Ctx, cashier: Ctx, manager: Ctx;
let cash: number, card: number;
let CASH_ACC: number, BANK_ACC: number;
let item: number;

const balanceOf = async (ctx: Ctx, id: number) => (await listAccounts(ctx)).find((a) => a.id === id)!.balance;
const ledgerFor = async (kind: string, sourceId: number) => sql`select account_id, direction, amount from account_ledger where kind = ${kind} and source_id = ${sourceId}`;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v17f.admin", "super_admin", [MAIN]), MAIN);
  OTHER = Number((await createResource(admin, "branches", { code: "V17F", name: "v1.7 finance branch", is_active: true })).id);
  admin = await ctxFor(admin.user.id, MAIN);
  accountant = await ctxFor(await makeUser("v17f.acc", "accountant", [MAIN]), MAIN);
  cashier = await ctxFor(await makeUser("v17f.cashier", "cashier", [MAIN]), MAIN);
  manager = await ctxFor(await makeUser("v17f.manager", "branch_manager", [MAIN]), MAIN);
  REG = Number((await createResource(admin, "registers", { branch_id: MAIN, name: "v1.7 finance lane" })).id);
  cash = await method("cash");
  card = await method("card");
  today = businessToday(await getSettings());
  CASH_ACC = Number((await sql`select id from money_accounts where name = 'Cash in hand'`)[0].id);
  BANK_ACC = Number((await sql`select id from money_accounts where name = 'Bank account'`)[0].id);
  item = (await createProduct(admin, productSchema.parse({ name: "Rice 5kg v17f", sku: "V17F-RICE", selling_price: 25, cost_price: 18, opening_stock: 500 }))).id;
  await openRegister(cashier, REG, 0);
});

describe("v1.7 cash & bank upgrade", () => {
  it("starts with a cash and a bank account and links the payment methods", async () => {
    const methods = await sql`select type, account_id from payment_methods where code in ('cash','card','bank','wallet','credit')`;
    for (const mth of methods) {
      if (mth.type === "cash") expect(Number(mth.account_id)).toBe(CASH_ACC);
      else if (mth.type === "credit") expect(mth.account_id).toBeNull();
      else expect(Number(mth.account_id)).toBe(BANK_ACC);
    }
    const [chq] = await sql`select is_active, account_id from payment_methods where code = 'cheque_register'`;
    expect(chq.is_active).toBe(false);
    expect(chq.account_id).toBeNull();
  });
  it("gives finance to admins and accountants, cheques also to branch managers", async () => {
    expect(accountant.user.permissions).toEqual(expect.arrayContaining(["accounts.view", "accounts.manage", "cheques.manage", "assets.manage"]));
    expect(manager.user.permissions).toContain("cheques.manage");
    expect(manager.user.permissions).not.toContain("accounts.view");
    expect(cashier.user.permissions).not.toContain("cheques.manage");
    await expectError(listAccounts(cashier), 403);
  });
});

describe("cash book from recorded payments", () => {
  it("puts cash sales in the cash account and card sales in the bank", async () => {
    const c0 = await balanceOf(accountant, CASH_ACC), b0 = await balanceOf(accountant, BANK_ACC);
    const s1 = await checkout(cashier, cart(REG, [{ product_id: item, qty: 2 }], { payments: [{ method_id: cash, amount: 50 }] }));
    const s2 = await checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { payments: [{ method_id: card, amount: 25 }] }));
    expect((await ledgerFor("sale", s1.id)).map((r) => [Number(r.account_id), r.direction, Number(r.amount)])).toEqual([[CASH_ACC, "in", 50]]);
    expect((await ledgerFor("sale", s2.id)).map((r) => Number(r.account_id))).toEqual([BANK_ACC]);
    expect(await balanceOf(accountant, CASH_ACC)).toBeCloseTo(c0 + 50, 4);
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(b0 + 25, 4);
  });

  it("takes refunds and expenses out, and leaves voided sales out", async () => {
    const s = await checkout(cashier, cart(REG, [{ product_id: item, qty: 2 }], { payments: [{ method_id: cash, amount: 50 }] }));
    const [it] = await sql`select id from sale_items where sale_id = ${s.id}`;
    const r = await createReturn(cashier, s.id, { idempotency_key: uuid(), items: [{ sale_item_id: Number(it.id), qty: 1, restock: true }], reason: "Damaged", refund_method_id: cash, approval: { username: "v17f.manager", secret: "Test@12345" } });
    expect((await sql`select direction, amount from account_ledger where kind = 'refund' and reference = ${r.return_no}`).map((x) => [x.direction, Number(x.amount)])).toEqual([["out", 25]]);
    const v = await checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { payments: [{ method_id: cash, amount: 25 }] }));
    await voidSale(admin, v.id, "Entered twice");
    expect(await ledgerFor("sale", v.id)).toHaveLength(0);
    const [cat] = await sql`select id from expense_categories order by id limit 1`;
    const e = await createExpense(admin, { category_id: Number(cat.id), method_id: cash, amount: 12, tax_amount: 0, expense_date: today });
    expect((await ledgerFor("expense", Number(e.id))).map((x) => [Number(x.account_id), x.direction])).toEqual([[CASH_ACC, "out"]]);
  });

  it("lets one branch send its cash to its own account", async () => {
    const ctxO = { ...admin, branchId: OTHER };
    const own = Number((await createResource(admin, "money_accounts", { name: "v1.7 branch cash", type: "cash", branch_id: OTHER })).id);
    await saveMethodAccounts(accountant, { defaults: {}, overrides: [{ branch_id: OTHER, method_id: cash, account_id: own }] });
    const reg = Number((await createResource(admin, "registers", { branch_id: OTHER, name: "v1.7 other lane" })).id);
    await sql`insert into stock_levels (product_id, branch_id, quantity) values (${item}, ${OTHER}, 10) on conflict (product_id, branch_id) do update set quantity = 10`;
    await sql`insert into stock_movements (product_id, branch_id, type, qty_change, qty_before, qty_after, note) values (${item}, ${OTHER}, 'opening', 10, 0, 10, 'test stock')`;
    await openRegister(ctxO, reg, 0);
    const s = await checkout(ctxO, cart(reg, [{ product_id: item, qty: 1 }], { payments: [{ method_id: cash, amount: 25 }] }));
    expect((await ledgerFor("sale", s.id)).map((r) => Number(r.account_id))).toEqual([own]);
    await expectError(createVoucher(accountant, voucherSchema.parse({ kind: "owner_capital", account_id: own, amount: 5, entry_date: today })), 422); // another branch's account
  });

  it("shows opening, running and closing balances", async () => {
    const acc = Number((await createResource(admin, "money_accounts", { name: "v1.7 petty cash", type: "cash", opening_balance: 100, opening_date: "2026-01-01" })).id);
    await createVoucher(accountant, voucherSchema.parse({ kind: "owner_capital", account_id: acc, amount: 400, entry_date: today, party_name: "Owner" }));
    await createVoucher(accountant, voucherSchema.parse({ kind: "owner_drawing", account_id: acc, amount: 150, entry_date: today, party_name: "Owner" }));
    const b = await cashBook(accountant, { account_id: acc, from: "2026-01-01", to: today });
    expect(b.opening).toBe(100);
    expect(b.rows.map((r) => r.balance)).toEqual([500, 350]);
    expect(b.closing).toBe(350);
    expect(await balanceOf(accountant, acc)).toBe(350);
    const later = await cashBook(accountant, { account_id: acc, from: today, to: today, kind: "owner_drawing" });
    expect(later.filtered).toBe(true);
    expect(later.rows).toHaveLength(1);
    expect(later.closing).toBeNull();
  });
});

describe("vouchers", () => {
  it("records other income with a type, refuses future dates and needs a reason for adjustments", async () => {
    const [cat] = await sql`select id from income_categories where name = 'Commission received'`;
    const before = await balanceOf(accountant, BANK_ACC);
    const v = await createVoucher(accountant, voucherSchema.parse({ kind: "other_income", account_id: BANK_ACC, amount: 75.5, entry_date: today, income_category_id: cat.id, party_name: "Supplier rebate" }));
    expect(v.voucher_no).toMatch(/^VOU-/);
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(before + 75.5, 4);
    await expectError(createVoucher(accountant, voucherSchema.parse({ kind: "other_income", account_id: BANK_ACC, amount: 1, entry_date: today })), 422);
    await expectError(createVoucher(accountant, voucherSchema.parse({ kind: "owner_capital", account_id: BANK_ACC, amount: 1, entry_date: "2099-01-01" })), 422);
    await expectError(createVoucher(accountant, voucherSchema.parse({ kind: "adjustment", account_id: BANK_ACC, amount: 1, entry_date: today, direction: "out" })), 422);
    await expectError(createVoucher(manager, voucherSchema.parse({ kind: "owner_capital", account_id: BANK_ACC, amount: 1, entry_date: today })), 403);
  });

  it("moves money between accounts and voids both halves together", async () => {
    const c0 = await balanceOf(accountant, CASH_ACC), b0 = await balanceOf(accountant, BANK_ACC);
    const t = await transferMoney(accountant, { from_account_id: CASH_ACC, to_account_id: BANK_ACC, amount: 30, entry_date: today, reference: "Deposit slip 991" });
    expect(await balanceOf(accountant, CASH_ACC)).toBeCloseTo(c0 - 30, 4);
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(b0 + 30, 4);
    const r = await voidVoucher(accountant, t.in.id, "Wrong amount");
    expect(r.voided).toBe(2);
    expect(await balanceOf(accountant, CASH_ACC)).toBeCloseTo(c0, 4);
    await expectError(transferMoney(accountant, { from_account_id: CASH_ACC, to_account_id: CASH_ACC, amount: 1, entry_date: today }), 422);
  });
});

describe("cheques", () => {
  it("clears a customer's cheque into the bank and only then reduces what they owe", async () => {
    const cust = Number((await createResource(admin, "customers", { name: "Cheque customer v17", phone: "+97455507177", credit_limit: 1000 })).id);
    const s = await checkout(cashier, cart(REG, [{ product_id: item, qty: 4 }], { customer_id: cust, payments: [] }));
    const owe = async () => Number((await sql`select balance from customers where id = ${cust}`)[0].balance);
    expect(await owe()).toBe(100);
    const c = await createCheque(manager, chequeSchema.parse({ direction: "received", cheque_no: "000123", bank_name: "QNB", customer_id: cust, amount: 100, issue_date: today, due_date: today }));
    expect(await owe()).toBe(100);
    await expectError(createCheque(manager, chequeSchema.parse({ direction: "received", cheque_no: "000123", bank_name: "QNB", customer_id: cust, amount: 100, issue_date: today, due_date: today })), 409);
    await chequeAction(manager, c.id, { action: "deposit", account_id: BANK_ACC });
    const b0 = await balanceOf(accountant, BANK_ACC);
    await chequeAction(manager, c.id, { action: "clear" });
    expect(await owe()).toBe(0);
    expect((await sql`select payment_status from sales where id = ${s.id}`)[0].payment_status).toBe("paid");
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(b0 + 100, 4); // once: the cheque voucher, not the payment as well
    await expectError(chequeAction(manager, c.id, { action: "bounce", reason: "Late" }), 409);
    const cash0 = await sql`select count(*)::int as n from sale_payments sp join payment_methods pm on pm.id = sp.method_id where sp.sale_id = ${s.id} and sp.session_id is not null`;
    expect(cash0[0].n).toBe(0); // never in the cash drawer
  });

  it("records a bounced cheque without touching the money", async () => {
    const c = await createCheque(manager, chequeSchema.parse({ direction: "received", cheque_no: "778899", party_name: "Walk-in buyer", amount: 60, issue_date: today, due_date: today }));
    const b0 = await balanceOf(accountant, BANK_ACC);
    await expectError(chequeAction(manager, c.id, { action: "bounce" }), 422);
    await chequeAction(manager, c.id, { action: "bounce", reason: "Insufficient funds" });
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(b0, 4);
    const list = await listCheques(manager, { status: "bounced" });
    expect(list.rows.some((r) => r.id === c.id && (r as { bounce_reason?: string }).bounce_reason === "Insufficient funds")).toBe(true);
  });

  it("clears an issued cheque out of the bank and off the supplier's balance", async () => {
    const sup = Number((await createResource(admin, "suppliers", { name: "Cheque supplier v17" })).id);
    await sql`update suppliers set balance = 300 where id = ${sup}`;
    await expectError(createCheque(manager, chequeSchema.parse({ direction: "issued", cheque_no: "5001", supplier_id: sup, amount: 300, issue_date: today, due_date: today })), 422); // drawn on which account?
    const c = await createCheque(manager, chequeSchema.parse({ direction: "issued", cheque_no: "5001", supplier_id: sup, amount: 300, issue_date: today, due_date: today, account_id: BANK_ACC }));
    const b0 = await balanceOf(accountant, BANK_ACC);
    await chequeAction(manager, c.id, { action: "clear" });
    expect(Number((await sql`select balance from suppliers where id = ${sup}`)[0].balance)).toBe(0);
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(b0 - 300, 4);
    const sum = (await listCheques(manager, {})).summary;
    expect(sum.bounced).toBeGreaterThanOrEqual(1);
  });
});

describe("fixed assets", () => {
  it("books the purchase from an account, depreciates monthly and shows the gain on sale", async () => {
    const b0 = await balanceOf(accountant, BANK_ACC);
    const a = await createAsset(accountant, assetSchema.parse({ name: "Chiller 2-door v17", category: "Equipment", purchase_date: "2026-01-10", cost: 2400, useful_life_months: 24, paid_from_account_id: BANK_ACC }));
    expect(await balanceOf(accountant, BANK_ACC)).toBeCloseTo(b0 - 2400, 4);
    const row = (await listAssets(accountant, "2026-07-01")).find((x) => x.id === a.id)!;
    expect(row).toMatchObject({ monthly: 100, accumulated: 600, book_value: 1800 });
    await expectError(disposeAsset(accountant, a.id, { disposed_on: today, amount: 2000 }), 422); // which account got the money?
    await disposeAsset(accountant, a.id, { disposed_on: "2026-07-01", amount: 2000, account_id: BANK_ACC });
    const sold = (await listAssets(accountant, today)).find((x) => x.id === a.id)!;
    expect(sold.status).toBe("disposed");
    expect(sold.gain).toBe(200);
    expect(sold.book_value).toBe(0);
    await expectError(disposeAsset(accountant, a.id, { disposed_on: today, amount: 0 }), 409);
    await expectError(createAsset(cashier, assetSchema.parse({ name: "x", category: "Equipment", purchase_date: today, cost: 1 })), 403);
  });
});
