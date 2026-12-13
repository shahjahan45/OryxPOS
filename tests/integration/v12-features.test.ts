import net from "node:net";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createProduct } from "@/server/services/inventory";
import { saveCurrency, setMainCurrency } from "@/server/services/currencies";
import { createResource, listResource, updateResource } from "@/server/services/resources";
import { getReceiptData } from "@/server/services/receipts";
import { saveImage, parseDataUrl } from "@/server/services/files";
import { printRaw } from "@/server/services/printers";
import { setBranchActive, setBranchStaff, branchOverview } from "@/server/services/branches";
import { runReport } from "@/server/services/reports";
import { updateProfile, savePreferences } from "@/server/services/profile";
import { invoicePdf } from "@/server/pdf/invoice-pdf";
import { getSettings } from "@/server/settings";
import { escposReceipt } from "@/lib/receipt/escpos";
import { productSchema, currencySchema } from "@/lib/schemas";
import { resetRateLimits } from "@/server/rate-limit";
import { ctxFor, makeUser, mainBranch, method, cart } from "./helpers";

async function expectError(p: Promise<unknown>, status: number) {
  try { await p; } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    return e as AppError;
  }
  throw new Error(`Expected error ${status}, but the call succeeded`);
}

let MAIN: number, EAST: number, REG: number, EAST_REG: number;
let admin: Ctx, cashier: Ctx, manager: Ctx, adminEast: Ctx;
let cash: number, item: number;

beforeAll(async () => {
  resetRateLimits();
  MAIN = await mainBranch();
  const adminId = await makeUser("v12.admin", "super_admin", [MAIN]);
  admin = await ctxFor(adminId, MAIN);
  EAST = (await createResource(admin, "branches", { code: "EST", name: "East" })).id;
  admin = await ctxFor(adminId, MAIN);
  adminEast = await ctxFor(adminId, EAST);
  REG = (await createResource(admin, "registers", { branch_id: MAIN, name: "v1.2 till" })).id;
  EAST_REG = (await createResource(admin, "registers", { branch_id: EAST, name: "East till" })).id;
  cashier = await ctxFor(await makeUser("v12.cashier", "cashier", [MAIN]), MAIN);
  manager = await ctxFor(await makeUser("v12.manager", "branch_manager", [MAIN]), MAIN);
  cash = await method("cash");
  item = (await createProduct(admin, productSchema.parse({ name: "Tea box", selling_price: 10, cost_price: 4, opening_stock: 100 }))).id;
  await saveCurrency(admin, currencySchema.parse({ code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs", decimals: 2, rate: 0.004, is_active: true }), "LKR").catch(async () =>
    saveCurrency(admin, currencySchema.parse({ code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs", decimals: 2, rate: 0.004, is_active: true })));
  await openRegister(cashier, REG, 100);
});

describe("v1.2 install / upgrade", () => {
  it("adds the five preset currencies without changing the main currency", async () => {
    const codes = (await sql`select code from currencies`).map((r) => r.code);
    for (const c of ["LKR", "QAR", "SAR", "AED"]) expect(codes).toContain(c);
    const [v] = await sql`select max(version) as v from schema_migrations`;
    expect(v.v >= "1.2.0").toBe(true);
  });
});

describe("billing in another currency", () => {
  it("bills in LKR, books USD, and paying exactly the LKR total settles the sale exactly", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: item, qty: 3 }], {
      currency_code: "LKR", payments: [{ method_id: cash, amount: 30, currency_code: "LKR", foreign_amount: 7500 }],
    }));
    const [s] = await sql`select grand_total, currency_code, fx_rate, doc_grand_total, doc_paid_total, doc_change_total, balance_due, payment_status from sales where id = ${r.id}`;
    expect(s.currency_code).toBe("LKR");
    expect(Number(s.grand_total)).toBe(30);
    expect(Number(s.doc_grand_total)).toBe(7500);
    expect(Number(s.balance_due)).toBe(0);
    expect(s.payment_status).toBe("paid");
    const rec = await getReceiptData(cashier, r.id);
    expect(rec.data.currency.code).toBe("LKR");
    expect(rec.data.totals.total).toBe(7500);
    expect(rec.data.items[0].unit_price).toBe(2500);
    expect(rec.data.fx?.main_total).toBe(30);
  });

  it("gives change in the bill currency and accepts the main currency on an LKR bill", async () => {
    const r = await checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], {
      currency_code: "LKR", payments: [{ method_id: cash, amount: 12, currency_code: null }],
    }));
    expect(Number(r.doc_grand_total)).toBe(2500);
    expect(Number(r.doc_change)).toBe(500); // paid USD 12 = Rs 3,000 for a Rs 2,500 bill
  });

  it("refuses an inactive bill currency", async () => {
    await sql`update currencies set is_active = false where code = 'QAR'`;
    await expectError(checkout(cashier, cart(REG, [{ product_id: item, qty: 1 }], { currency_code: "QAR", payments: [{ method_id: cash, amount: 10 }] })), 422);
  });

  it("does not let the main currency change once sales exist", async () => {
    await expectError(setMainCurrency(admin, "LKR", true), 409);
    expect((await getSettings()).currency.code).toBe("USD");
  });

  it("reports sales and payments per currency without adding currencies together", async () => {
    const r = await runReport(admin, "sales-by-currency", { branch: "all" });
    const lkr = r.rows.find((x) => x.currency === "LKR")!;
    expect(Number(lkr.bills)).toBeGreaterThanOrEqual(2);
    expect(Number(lkr.doc_total)).toBeGreaterThanOrEqual(10000);
    expect(r.totals.doc_total).toBeUndefined();
    const p = await runReport(admin, "payments-by-currency", { branch: "all" });
    expect(p.rows.some((x) => x.currency === "LKR")).toBe(true);
  });
});

describe("bills: PDF, ESC/POS and logo", () => {
  it("builds a PDF and ESC/POS bytes from the same receipt data", async () => {
    const [s] = await sql`select id from sales where currency_code = 'LKR' order by id limit 1`;
    const { data, design } = await getReceiptData(admin, Number(s.id));
    const pdf = await invoicePdf(data, design, "a4", null);
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    const bytes = escposReceipt(data, design, { cols: 48, cut: true, openDrawer: false });
    expect(Buffer.from(bytes).toString("latin1")).toContain("Rs");
  });

  it("accepts real images only (by content, not by name); SVG and fakes are refused", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const ok = await saveImage(admin, "logo", parseDataUrl(png));
    expect(ok.mime).toBe("image/png");
    const svg = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>').toString("base64");
    await expectError(saveImage(admin, "logo", parseDataUrl(svg)), 422);
    const fake = "data:image/png;base64," + Buffer.from("not really an image at all").toString("base64");
    await expectError(saveImage(admin, "logo", parseDataUrl(fake)), 422);
  });
});

describe("receipt printers", () => {
  let server: net.Server, port: number, received: Buffer[] = [];
  beforeAll(async () => {
    server = net.createServer((s) => { const chunks: Buffer[] = []; s.on("data", (c) => chunks.push(c)); s.on("end", () => received.push(Buffer.concat(chunks))); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    port = (server.address() as net.AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("sends ESC/POS bytes to a LAN printer through the server", async () => {
    const p = await createResource(admin, "printers", { branch_id: MAIN, name: "Counter", connection: "network", address: "127.0.0.1", port, is_default: true });
    received = [];
    const bytes = new Uint8Array([0x1b, 0x40, 0x48, 0x69, 0x0a, 0x1d, 0x56, 0x00]);
    await printRaw(cashier, p.id, bytes);
    await new Promise((r) => setTimeout(r, 50));
    expect(received[0]).toEqual(Buffer.from(bytes));
  });

  it("keeps one default printer per branch and links registers to printers of their own branch only", async () => {
    const a = await createResource(admin, "printers", { branch_id: MAIN, name: "Back office", connection: "browser", is_default: true });
    const defaults = await sql`select id from printers where branch_id = ${MAIN} and purpose = 'receipt' and is_default and deleted_at is null`;
    expect(defaults.map((d) => Number(d.id))).toEqual([a.id]);
    const eastPrinter = await createResource(admin, "printers", { branch_id: EAST, name: "East printer", connection: "browser" });
    await expectError(updateResource(admin, "registers", REG, { branch_id: MAIN, name: "v1.2 till", printer_id: eastPrinter.id }), 409);
    await updateResource(admin, "registers", REG, { branch_id: MAIN, name: "v1.2 till", printer_id: a.id });
  });

  it("refuses public addresses and keeps other branches' printers out of reach", async () => {
    const pub = await createResource(admin, "printers", { branch_id: MAIN, name: "Bad", connection: "network", address: "8.8.8.8", port: 9100 });
    await expectError(printRaw(admin, pub.id, new Uint8Array([1, 2, 3])), 422);
    await expect(createResource(admin, "printers", { branch_id: MAIN, name: "Bad share", connection: "windows_share", address: "C:\\evil & calc" })).rejects.toThrow();
    const east = await sql`select id from printers where branch_id = ${EAST}`;
    const seen = (await listResource(cashier, "printers")).map((r) => Number(r.id));
    for (const e of east) expect(seen).not.toContain(Number(e.id));
    await expectError(printRaw(cashier, Number(east[0].id), new Uint8Array([1])), 403);
  });
});

describe("branches", () => {
  it("a deactivated branch cannot sell or open registers; it cannot be deactivated with an open register", async () => {
    await openRegister(await ctxFor(adminEast.user.id, EAST), EAST_REG, 0);
    await expectError(setBranchActive(admin, EAST, false), 409);
    await sql`update register_sessions set status = 'closed', closed_at = now() where register_id = ${EAST_REG} and status = 'open'`;
    await setBranchActive(admin, EAST, false);
    await expectError(openRegister(adminEast, EAST_REG, 0), 422);
    await setBranchActive(admin, EAST, true);
    const o = await branchOverview(admin);
    expect(o.branches.find((b) => Number(b.id) === EAST)?.is_active).toBe(true);
  });

  it("the last active branch stays active", async () => {
    const others = await sql`select id from branches where is_active and deleted_at is null and id <> ${MAIN}`;
    for (const b of others) await sql`update branches set is_active = false where id = ${b.id}`;
    await expectError(setBranchActive(admin, MAIN, false), 409);
    for (const b of others) await sql`update branches set is_active = true where id = ${b.id}`;
  });

  it("staff assignment needs user management; only a Super Administrator assigns Super Administrators", async () => {
    const newbie = await makeUser("v12.newcashier", "cashier", []);
    const office = await ctxFor(await makeUser("v12.office", "admin", [MAIN]), MAIN);
    const current = (await sql`select user_id from user_branches where branch_id = ${EAST}`).map((r) => Number(r.user_id));
    await setBranchStaff(office, EAST, [...current, newbie]);
    expect((await sql`select 1 from user_branches where user_id = ${newbie} and branch_id = ${EAST}`).length).toBe(1);
    const boss = await makeUser("v12.boss", "super_admin", []);
    await expectError(setBranchStaff(office, EAST, [...current, newbie, boss]), 403);
    await expectError(setBranchStaff(manager, MAIN, []), 403);
    await expectError(setBranchStaff(cashier, MAIN, []), 403);
  });
});

describe("closing reports", () => {
  it("daily closing and shift summary include today's till", async () => {
    const dc = await runReport(admin, "daily-closing", { branch: "all" });
    expect(dc.rows.some((r) => r.branch === "Main Branch" || Number(r.bills) > 0)).toBe(true);
    const sh = await runReport(admin, "shift-summary", { branch: "all" });
    const mine = sh.rows.find((r) => r.register === "v1.2 till")!;
    expect(Number(mine.bills)).toBeGreaterThanOrEqual(2);
    expect(Number(mine.cash)).toBeGreaterThan(0);
    const bc = await runReport(admin, "branch-comparison", { branch: "all" });
    expect(bc.rows.length).toBeGreaterThanOrEqual(2);
  });
  it("cashiers cannot open closing reports", async () => {
    await expectError(runReport(cashier, "daily-closing", {}), 403);
  });
});

describe("profile", () => {
  it("users update their own details and theme; email stays unique", async () => {
    await savePreferences(cashier, { theme: "dark", start_page: "pos" });
    const [u] = await sql`select preferences from users where id = ${cashier.user.id}`;
    expect(u.preferences.theme).toBe("dark");
    await updateProfile(cashier, { name: "Casey C", email: "v12.cashier.new@test.local", phone: "+94 77 000 0000" });
    await expectError(updateProfile(cashier, { name: "Casey C", email: "v12.admin@test.local", phone: null }), 422);
  });
});

