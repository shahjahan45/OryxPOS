import { describe, it, expect, beforeAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { login } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createProduct } from "@/server/services/inventory";
import { createResource } from "@/server/services/resources";
import { getReceiptData } from "@/server/services/receipts";
import { globalSearch } from "@/server/services/search";
import { createReminder, completeReminder, deleteReminder, listReminders, reminderSummary, snoozeReminder, systemAlerts, reminderSchema } from "@/server/services/reminders";
import { escposReceipt } from "@/lib/receipt/escpos";
import { DESIGN_DEFAULTS } from "@/lib/receipt/types";
import { productSchema, settingsSchemas } from "@/lib/schemas";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, cart } from "./helpers";

const meta = { ip: "10.0.0.13", userAgent: "vitest" };
async function expectError(p: Promise<unknown>, status: number, code?: string) {
  try { await p; } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    if (code) expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}

let MAIN: number, REG: number;
let admin: Ctx, cashier: Ctx, manager: Ctx;
let cash: number, item: number;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v13.admin", "super_admin", [MAIN]), MAIN);
  cashier = await ctxFor(await makeUser("v13.cashier", "cashier", [MAIN], { pin: "4321" }), MAIN);
  manager = await ctxFor(await makeUser("v13.manager", "branch_manager", [MAIN], { pin: "9753" }), MAIN);
  await makeUser("v13.adminpin", "admin", [MAIN], { pin: "1357" });
  REG = (await createResource(admin, "registers", { branch_id: MAIN, name: "v1.3 till" })).id;
  cash = await method("cash");
  item = (await createProduct(admin, productSchema.parse({ name: "Oryx mug", sku: "ORYX-MUG", selling_price: 20, cost_price: 8, opening_stock: 50 }))).id;
  await openRegister(cashier, REG, 50);
});

describe("v1.3 upgrade", () => {
  it("records schema 1.3.0 and adds the back-office permission to management roles only", async () => {
    const [v] = await sql`select max(version) as v from schema_migrations`;
    expect(v.v >= "1.3.0").toBe(true);
    const roles = (await sql`select r.slug from roles r join role_permissions rp on rp.role_id = r.id join permissions p on p.id = rp.permission_id where p.key = 'backoffice.access'`).map((r) => r.slug);
    for (const s of ["super_admin", "admin", "branch_manager", "accountant", "inventory_manager"]) expect(roles).toContain(s);
    expect(roles).not.toContain("cashier");
    expect(roles).not.toContain("salesperson");
  });
});

describe("discount reason is optional", () => {
  it("accepts a discount without a reason", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: item, qty: 1, discount_type: "percent", discount_value: 5 }], { payments: [{ method_id: cash, amount: 19 }] }));
    const [s] = await sql`select discount_total, discount_reason from sales where id = ${r.id}`;
    expect(Number(s.discount_total)).toBe(1);
    expect(s.discount_reason).toBeNull();
  });
});

describe("separate cashier and back-office sign-in", () => {
  it("sends a cashier account to the cashier sign-in", async () => {
    await expectError(login("v13.cashier", "Test@12345", meta, "backoffice"), 403, "USE_CASHIER_LOGIN");
    const r = await login("v13.cashier", "Test@12345", meta, "pos");
    expect(r.token).toBeTruthy();
  });
  it("lets a cashier use the PIN on the cashier screen only", async () => {
    expect((await login("v13.cashier", "4321", meta, "pos")).token).toBeTruthy();
    await expectError(login("v13.cashier", "4321", meta, "backoffice"), 401);
  });
  it("never accepts a PIN for admin-level accounts", async () => {
    await expectError(login("v13.adminpin", "1357", meta, "pos"), 401);
    expect((await login("v13.adminpin", "Test@12345", meta, "pos")).token).toBeTruthy();
  });
  it("respects the PIN switch in Settings > POS", async () => {
    await sql`insert into settings (key, value) values ('pos', '{"allow_pin_login": false}') on conflict (key) do update set value = settings.value || '{"allow_pin_login": false}'`;
    await expectError(login("v13.manager", "9753", meta, "pos"), 401);
    await sql`update settings set value = value || '{"allow_pin_login": true}' where key = 'pos'`;
    expect((await login("v13.manager", "9753", meta, "pos")).token).toBeTruthy();
  });
  it("managers keep back-office access", async () => {
    expect((await login("v13.manager", "Test@12345", meta, "backoffice")).token).toBeTruthy();
  });
  it("refuses the cashier screen for accounts that cannot sell", async () => {
    await makeUser("v13.acct", "accountant", [MAIN]);
    await expectError(login("v13.acct", "Test@12345", meta, "pos"), 403, "NOT_A_CASHIER");
  });
});

describe("reminders and alerts", () => {
  it("creates, lists, snoozes, completes and deletes reminders", async () => {
    const past = new Date(Date.now() - 60_000);
    const { id } = await createReminder(manager, reminderSchema.parse({ title: "Pay shop rent", due_at: past.toISOString() }));
    const summary = await reminderSummary(manager);
    expect(summary.reminders.map((r) => r.id)).toContain(id);
    // everyone in the branch sees an unassigned reminder
    expect((await listReminders(cashier)).map((r) => r.id)).toContain(id);
    await snoozeReminder(manager, id, 60);
    expect((await reminderSummary(manager)).reminders.map((r) => r.id)).not.toContain(id);
    await completeReminder(cashier, id);
    expect((await listReminders(manager)).map((r) => r.id)).not.toContain(id);
    expect((await listReminders(manager, { includeDone: true })).find((r) => r.id === id)?.done_at).toBeTruthy();
    // only the creator (or a user manager) may delete it
    await expectError(deleteReminder(cashier, id), 403);
    await deleteReminder(manager, id);
  });
  it("moves a repeating reminder to its next future date when done", async () => {
    const due = new Date(Date.now() - 3 * 86400_000);
    const { id } = await createReminder(manager, reminderSchema.parse({ title: "Count the safe", due_at: due.toISOString(), repeat: "daily" }));
    const r = await completeReminder(manager, id);
    expect(r.done).toBe(false);
    const [row] = await sql`select due_at, done_at from reminders where id = ${id}`;
    expect(row.done_at).toBeNull();
    expect(new Date(row.due_at).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(row.due_at).getTime()).toBeLessThan(Date.now() + 86400_000 + 60_000);
  });
  it("keeps a reminder assigned to someone else private", async () => {
    const { id } = await createReminder(manager, reminderSchema.parse({ title: "Manager only", due_at: new Date().toISOString(), assigned_to: manager.user.id }));
    expect((await listReminders(cashier)).map((r) => r.id)).not.toContain(id);
    await expectError(createReminder(cashier, reminderSchema.parse({ title: "For the boss", due_at: new Date().toISOString(), assigned_to: manager.user.id })), 403);
  });
  it("reports live stock alerts only to users who may see stock", async () => {
    await createProduct(admin, productSchema.parse({ name: "Empty shelf item", selling_price: 5, cost_price: 2, opening_stock: 0 }));
    const a = await systemAlerts(manager);
    expect(a.find((x) => x.key === "out_of_stock")?.count).toBeGreaterThan(0);
    const c = await systemAlerts(await ctxFor((await makeUser("v13.sales", "salesperson", [MAIN])), MAIN));
    expect(c.find((x) => x.key === "overdue_sales")).toBeUndefined();
  });
});

describe("global search (Ctrl+K)", () => {
  it("finds products by SKU and respects permissions", async () => {
    const r = await globalSearch(admin, "ORYX-MUG");
    expect(r.products.map((p) => p.id)).toContain(item);
    const c = await globalSearch(cashier, "ORYX");
    expect(c.suppliers).toHaveLength(0);
    expect(c.purchases).toHaveLength(0);
  });
});

describe("receipt promotion and elegant template", () => {
  it("validates the new design fields and defaults", () => {
    expect(DESIGN_DEFAULTS.thermal_template).toBe("elegant");
    expect(DESIGN_DEFAULTS.auto_print).toBe(true);
    const parsed = settingsSchemas.receipt.parse({ ...DESIGN_DEFAULTS, show_promo: true, promo_title: "10% off", promo_text: "Next visit", promo_style: "inverted", social_text: "@oryx" });
    expect(parsed.promo_style).toBe("inverted");
    expect(() => settingsSchemas.receipt.parse({ ...DESIGN_DEFAULTS, promo_style: "rainbow" })).toThrow();
  });
  it("prints the promotion and social line in ESC/POS", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { payments: [{ method_id: cash, amount: 20 }] }));
    const { data } = await getReceiptData(admin, r.id);
    const design = { ...DESIGN_DEFAULTS, show_promo: true, promo_title: "Weekend sale", promo_text: "Up to 30% off", social_text: "@oryxpos" };
    const text = Buffer.from(escposReceipt(data, design, { cols: 48, cut: true, openDrawer: false, logo: null })).toString("latin1");
    expect(text).toContain("WEEKEND SALE");
    expect(text).toContain("Up to 30% off");
    expect(text).toContain("@oryxpos");
    expect(text).toContain(" 8< ");
  });
});
