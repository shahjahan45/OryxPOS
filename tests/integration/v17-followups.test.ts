import { ZodError } from "zod";
import { describe, it, expect, beforeAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout } from "@/server/services/sales";
import { openRegister, closeRegister, sessionSummary } from "@/server/services/registers";
import { createResource } from "@/server/services/resources";
import { createFollowup, customerTimeline, followupAction, followupSummary, listFollowups } from "@/server/services/followups";
import { systemAlerts } from "@/server/services/reminders";
import { runReport } from "@/server/services/reports";
import { followupSchema } from "@/lib/schemas";
import { businessToday, getSettings } from "@/server/settings";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, cart, product, uuid } from "./helpers";

async function expectError(p: Promise<unknown>, status: number) {
  try { await p; } catch (e) {
    if (e instanceof ZodError) { expect(status).toBe(422); return; }
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    return;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}
const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

let MAIN: number, REG: number, today: string, customer: number;
let admin: Ctx, sales: Ctx, cashier: Ctx;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v17e.admin", "super_admin", [MAIN]), MAIN);
  sales = await ctxFor(await makeUser("v17e.sales", "salesperson", [MAIN]), MAIN);
  cashier = await ctxFor(await makeUser("v17e.cashier", "cashier", [MAIN]), MAIN);
  REG = Number((await createResource(admin, "registers", { branch_id: MAIN, name: "v1.7 E lane" })).id);
  today = businessToday(await getSettings());
  customer = Number((await createResource(admin, "customers", { name: "Pearl Bakery v17e", phone: "+97455001122", address: "Shop 4, Salwa Road\nDoha" })).id);
});

describe("v1.7 customer follow-ups and visit history", () => {
  it("logs a visit into the history and plans a follow-up", async () => {
    await createFollowup(sales, customer, followupSchema.parse({ mode: "log", kind: "visit", subject: "Showed the bread flour offer", due_date: shift(today, -2) }));
    const f = await createFollowup(sales, customer, followupSchema.parse({ mode: "plan", kind: "call", subject: "Call about the flour order", due_date: shift(today, -1) }));
    const open = await listFollowups(sales, { customerId: customer, status: "open" });
    expect(open.map((x) => x.id)).toEqual([f.id]);
    expect(open[0].overdue).toBe(true);
    expect(open[0].assigned_to).toBe(sales.user.id);
    const s = await followupSummary(sales);
    expect(s.overdue).toBeGreaterThanOrEqual(1);
    expect((await systemAlerts(sales)).some((a) => a.key === "followups")).toBe(true);
  });

  it("checks the input and who may do it", async () => {
    expect(() => followupSchema.parse({ mode: "plan", subject: "No date" })).toThrow(ZodError);
    await expectError(createFollowup(sales, customer, followupSchema.parse({ mode: "log", subject: "Tomorrow?", due_date: shift(today, 1) })), 422);
    await expectError(createFollowup(cashier, customer, followupSchema.parse({ mode: "log", subject: "Cashier note" })), 403);
    const [walkIn] = await sql`select id from customers where is_walk_in limit 1`;
    await expectError(createFollowup(sales, Number(walkIn.id), followupSchema.parse({ mode: "log", subject: "Walk-in" })), 404);
  });

  it("marks a follow-up done, plans the next one, and can reopen it", async () => {
    const [f] = await listFollowups(sales, { customerId: customer, status: "open" });
    const r = await followupAction(sales, f.id, { action: "done", outcome: "Ordered 10 bags", next_date: shift(today, 7) });
    expect(r.next_id).toBeTruthy();
    await expectError(followupAction(sales, f.id, { action: "done" }), 409);
    const open = await listFollowups(sales, { customerId: customer, status: "open" });
    expect(open).toHaveLength(1);
    expect(open[0].subject).toBe("Call about the flour order");
    expect((await listFollowups(sales, { status: "open", scope: "week" })).some((x) => x.id === r.next_id)).toBe(true);
    await followupAction(sales, f.id, { action: "reopen" });
    await followupAction(sales, f.id, { action: "cancel", outcome: "Duplicate" });
    const [logged] = await sql`select id from customer_followups where customer_id = ${customer} and due_date = ${shift(today, -2)}::date`;
    await expectError(followupAction(sales, Number(logged.id), { action: "cancel" }), 409);
    const [a] = await sql`select count(*)::int as n from audit_logs where action like 'customer.followup_%' and entity_id = ${String(customer)}`;
    expect(a.n).toBeGreaterThanOrEqual(3);
  });

  it("shows purchases and contacts together, newest first", async () => {
    const cash = await method("cash");
    const p = await product(admin, "Flour 10kg v17e", 30, { stock: 50 });
    await openRegister(cashier, REG, 0);
    const sale = await checkout(cashier, { ...cart(REG, [{ product_id: p, qty: 2 }], { payments: [{ method_id: cash, amount: 60 }] }), customer_id: customer, client_uuid: uuid() });
    const t = await customerTimeline(admin, customer);
    expect((await customerTimeline(sales, customer)).some((x) => x.type === "sale")).toBe(false); // not their sale
    expect(t[0]).toMatchObject({ type: "sale", id: sale.id });
    expect(t.filter((x) => x.type === "contact").map((x) => x.title)).toEqual(expect.arrayContaining(["Showed the bread flour offer", "Call about the flour order"]));
    const visit = t.find((x) => x.title === "Showed the bread flour offer")!;
    expect(new Date(visit.at).getTime()).toBeLessThan(Date.now() - 86400000);
  });
});

describe("v1.7 cash count history", () => {
  it("lists each closing with its notes and coins, and totals by denomination", async () => {
    const [sess] = await sql`select id from register_sessions where register_id = ${REG} and status = 'open'`;
    const sum = await sessionSummary(sql, Number(sess.id));
    const counted = sum.expected_cash;
    const notes = { "50": 1, "10": 1 };
    await closeRegister(cashier, Number(sess.id), { counted_cash: counted, denominations: notes, note: counted === 60 ? null : "Test count" });
    const r = await runReport(admin, "cash-counts", { from: today, to: today, branch: "current" });
    expect(r.rows.some((x) => x.breakdown === "50 × 1, 10 × 1")).toBe(true);
    const d = await runReport(admin, "cash-counts", { from: today, to: today, branch: "current", group: "denomination" });
    expect(Number(d.rows.find((x) => Number(x.denomination) === 50)?.count)).toBeGreaterThanOrEqual(1);
    expect(d.columns.map((c) => c.key)).toContain("amount");
  });
});
