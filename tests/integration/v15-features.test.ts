import http from "node:http";
import type { AddressInfo } from "node:net";
import { ZodError } from "zod";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "@/server/db";
import type { Ctx } from "@/server/auth";
import { AppError } from "@/server/errors";
import { checkout } from "@/server/services/sales";
import { openRegister } from "@/server/services/registers";
import { createResource } from "@/server/services/resources";
import { saveSettings } from "@/server/services/admin";
import { posCatalog } from "@/server/services/pos";
import { billByToken, listDigitalReceipts, saleDigitalReceipts, sendDigitalReceipt, testWhatsapp } from "@/server/services/digital-receipts";
import { getSettings } from "@/server/settings";
import { settingsSchemas } from "@/lib/schemas";
import { resetRateLimits } from "@/server/rate-limit";
import { drainBackground } from "@/server/background";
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
let cash: number, tea: number, saleId: number, customerSale: number, customerId: number;
const base = async () => (await getSettings()).digital_receipt;

// a stand-in for the WhatsApp Business (Cloud) API
const calls: { path: string; auth: string | undefined; body: string; type: string | undefined }[] = [];
let fail = false;
const graph = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    calls.push({ path: req.url ?? "", auth: req.headers.authorization, body: Buffer.concat(chunks).toString("latin1"), type: req.headers["content-type"] });
    res.setHeader("Content-Type", "application/json");
    if (fail && req.url?.endsWith("/messages")) { res.statusCode = 400; res.end(JSON.stringify({ error: { message: "Template name does not exist in the translation" } })); return; }
    if (req.url?.endsWith("/media")) { res.end(JSON.stringify({ id: "media-123" })); return; }
    res.end(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: "wamid.TEST1" }] }));
  });
});

beforeAll(async () => {
  resetRateLimits();
  await sql`delete from app_secrets`; // v1.6 credentials of other test files
  await new Promise<void>((r) => graph.listen(0, "127.0.0.1", () => r()));
  MAIN = await mainBranch();
  admin = await ctxFor(await makeUser("v15.admin", "super_admin", [MAIN]), MAIN);
  OTHER = Number((await createResource(admin, "branches", { code: "V15B", name: "v1.5 branch", is_active: true })).id);
  admin = await ctxFor(admin.user.id, MAIN);
  cashier = await ctxFor(await makeUser("v15.cashier", "cashier", [MAIN]), MAIN);
  farCashier = await ctxFor(await makeUser("v15.far", "cashier", [OTHER]), OTHER);
  REG = Number((await createResource(admin, "registers", { branch_id: MAIN, name: "v1.5 till" })).id);
  cash = await method("cash");
  tea = await product(admin, "Karak tea v15", 2.5, { stock: 100 });
  await openRegister(cashier, REG, 50);
  saleId = (await checkout(cashier, cart(REG, [{ product_id: tea, qty: 2 }], { payments: [{ method_id: cash, amount: 10 }] }))).id;
  customerId = Number((await createResource(admin, "customers", { name: "Green Customer v15" })).id);
  customerSale = (await checkout(cashier, cart(REG, [{ product_id: tea, qty: 1 }], { customer_id: customerId, payments: [{ method_id: cash, amount: 2.5 }] }))).id;
});
afterAll(async () => {
  graph.close();
  delete process.env.WHATSAPP_TOKEN; delete process.env.WHATSAPP_API_BASE;
  await saveSettings(admin, "digital_receipt", { ...(await base()), whatsapp_mode: "click", public_url: "" });
});

describe("v1.5 upgrade", () => {
  it("records 1.5.0, creates the digital bill log and switches click-to-send on with paper as the default", async () => {
    const [v] = await sql`select max(version) as v from schema_migrations`;
    expect(v.v >= "1.5.0").toBe(true);
    const cols = (await sql`select column_name from information_schema.columns where table_name = 'digital_receipts'`).map((r) => r.column_name);
    expect(cols).toEqual(expect.arrayContaining(["sale_id", "phone", "token_hash", "status", "expires_at", "view_count"]));
    expect(cols).not.toContain("token"); // only the hash of the secret link is stored
    const s = await base();
    expect(s).toMatchObject({ enabled: true, ask_after_sale: true, default_receipt: "paper", whatsapp_mode: "click", country: "QA" });
  });
});

describe("click-to-send", () => {
  it("prepares the WhatsApp message for a local number, without a link on a local install", async () => {
    const r = await sendDigitalReceipt(cashier, saleId, { phone: "5512 3456", consent: true });
    expect(r.method).toBe("click");
    expect(r.phone).toBe("97455123456");
    expect(r.link).toBeNull();
    expect(r.wa_url).toMatch(/^https:\/\/wa\.me\/97455123456\?text=/);
    const text = decodeURIComponent(r.wa_url!.split("text=")[1]);
    expect(text).toContain("Karak tea v15");
    expect(text).toMatch(/INV-/);
    const [row] = await sql`select * from digital_receipts where id = ${r.id}`;
    expect(row).toMatchObject({ sale_id: saleId, phone: "97455123456", status: "prepared", method: "click" });
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    const [a] = await sql`select action from audit_logs where action = 'sale.digital_receipt' and entity_id = ${String(saleId)}`;
    expect(a).toBeTruthy();
  });

  it("adds a private bill link when a public address is set; the link opens the bill, counts views and expires", async () => {
    await saveSettings(admin, "digital_receipt", { ...(await base()), public_url: "https://pos.example.com/" });
    expect((await base()).public_url).toBe("https://pos.example.com");
    const r = await sendDigitalReceipt(cashier, saleId, { phone: "+974 5512 3456", consent: true });
    expect(r.link).toMatch(/^https:\/\/pos\.example\.com\/bill\/[A-Za-z0-9_-]{24}$/);
    expect(r.message).toContain(r.link!);
    const token = r.link!.split("/bill/")[1];
    const bill = await billByToken(token);
    expect(bill.data.sale.id).toBe(saleId);
    await billByToken(token);
    const [row] = await sql`select view_count, first_viewed_at from digital_receipts where id = ${r.id}`;
    expect(row.view_count).toBe(2);
    expect(row.first_viewed_at).toBeTruthy();
    await expectError(billByToken("x".repeat(24)), 404);
    await expectError(billByToken("../../etc"), 404);
    await sql`update digital_receipts set expires_at = now() - interval '1 minute' where id = ${r.id}`;
    await expectError(billByToken(token), 410, "LINK_EXPIRED");
  });

  it("refuses bad numbers, other branches' sales and switched-off digital bills", async () => {
    await expectError(sendDigitalReceipt(cashier, saleId, { phone: "123", consent: true }), 422);
    await expectError(sendDigitalReceipt(cashier, saleId, { phone: "call me", consent: true }), 422);
    await expectError(sendDigitalReceipt(farCashier, saleId, { phone: "55123456", consent: true }), 403);
    await saveSettings(admin, "digital_receipt", { ...(await base()), enabled: false });
    await expectError(sendDigitalReceipt(cashier, saleId, { phone: "55123456", consent: true }), 409, "DIGITAL_BILLS_OFF");
    await saveSettings(admin, "digital_receipt", { ...(await base()), enabled: true });
  });

  it("saves the number on a named customer that has none, never on the walk-in customer", async () => {
    const r = await sendDigitalReceipt(cashier, customerSale, { phone: "3312 3456", consent: true });
    expect(r.saved_to_customer).toBe(true);
    const [c] = await sql`select phone from customers where id = ${customerId}`;
    expect(c.phone).toBe("+974 3312 3456");
    const r2 = await sendDigitalReceipt(cashier, customerSale, { phone: "5512 0000", consent: true });
    expect(r2.saved_to_customer).toBe(false); // an existing number is never overwritten
    const [walkIn] = await sql`select phone from customers where is_walk_in limit 1`;
    expect(walkIn.phone ?? "").toBe("");
  });
});

describe("automatic sending (WhatsApp Business API)", () => {
  it("needs a phone number id in the settings, and the token in .env", async () => {
    expect(() => settingsSchemas.digital_receipt.parse({ ...SETTINGS_INPUT, whatsapp_mode: "api", api_phone_number_id: "" })).toThrow();
    await saveSettings(admin, "digital_receipt", { ...(await base()), whatsapp_mode: "api", api_phone_number_id: "1234567890", api_template: "digital_bill", api_language: "en" });
    delete process.env.WHATSAPP_TOKEN;
    await expectError(sendDigitalReceipt(cashier, saleId, { phone: "55123456", consent: true }), 409, "WHATSAPP_NOT_SET_UP");
  });

  it("uploads the bill PDF and sends the approved template with it", async () => {
    process.env.WHATSAPP_TOKEN = "test-token";
    process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${(graph.address() as AddressInfo).port}/v21.0`;
    calls.length = 0;
    const r = await sendDigitalReceipt(cashier, saleId, { phone: "55123456", consent: true });
    // v1.6: queued and sent in the background; the till gets the message id for the live status
    expect(r).toMatchObject({ method: "api", status: "pending", wa_url: null });
    expect(r.message_id).toBeGreaterThan(0);
    await drainBackground();
    expect(calls.map((c) => c.path)).toEqual(["/v21.0/1234567890/media", "/v21.0/1234567890/messages"]);
    expect(calls.every((c) => c.auth === "Bearer test-token")).toBe(true);
    expect(calls[0].type).toMatch(/^multipart\/form-data/);
    expect(calls[0].body).toContain("%PDF-");
    const msg = JSON.parse(calls[1].body);
    expect(msg).toMatchObject({ messaging_product: "whatsapp", to: "97455123456", type: "template", template: { name: "digital_bill", language: { code: "en" } } });
    expect(msg.template.components[0].parameters[0].document.id).toBe("media-123");
    expect(msg.template.components[1].parameters.map((p: { text: string }) => p.text)[1]).toMatch(/^INV-/);
    const [row] = await sql`select status, provider_message_id from digital_receipts where id = ${r.id}`;
    expect(row).toMatchObject({ status: "sent", provider_message_id: "wamid.TEST1" });
  });

  it("reports WhatsApp's own error and keeps the failed attempt", async () => {
    fail = true;
    // v1.6: the sale screen is never blocked; the failure is recorded on the message and the digital bill
    const r = await sendDigitalReceipt(cashier, saleId, { phone: "55123456", consent: true, resend: true });
    expect(r.status).toBe("pending");
    await drainBackground();
    fail = false;
    const [m] = await sql`select status, error from messages where id = ${r.message_id}`;
    expect(m.status).toBe("failed");
    expect(m.error).toContain("Template name does not exist");
    const [row] = await sql`select status, error from digital_receipts where sale_id = ${saleId} order by id desc limit 1`;
    expect(row.status).toBe("failed");
    expect(row.error).toContain("Template name");
  });

  it("the settings test sends the template with a sample bill (administrators only)", async () => {
    calls.length = 0;
    const r = await testWhatsapp(admin, "55123456");
    expect(r.method).toBe("api");
    expect(calls).toHaveLength(2);
    await expectError(testWhatsapp(cashier, "55123456"), 403);
  });
});

describe("history and the till", () => {
  it("lists digital bills with paper-saving figures for managers only", async () => {
    const list = await listDigitalReceipts(admin, {});
    expect(list.total).toBeGreaterThanOrEqual(6);
    expect(list.summary.failed).toBeGreaterThanOrEqual(1);
    expect(list.summary.paperless).toBeGreaterThanOrEqual(1); // test sales were never printed
    expect(list.rows[0].phone_display).toMatch(/^\+974/);
    const byInvoice = await listDigitalReceipts(admin, { search: list.rows[0].invoice_no });
    expect(byInvoice.rows.every((r) => r.invoice_no === list.rows[0].invoice_no)).toBe(true);
    await expectError(listDigitalReceipts(cashier, {}), 403);
    const forSale = await saleDigitalReceipts(cashier, saleId);
    expect(forSale.length).toBeGreaterThanOrEqual(4);
  });

  it("gives the till the digital bill settings without API ids", async () => {
    const c = await posCatalog(cashier, { products: false });
    expect(c.settings.digital_receipt).toMatchObject({ enabled: true, whatsapp_mode: "api", country: "QA" });
    expect(JSON.stringify(c.settings)).not.toContain("1234567890");
  });

  it("validates the public address and the message", () => {
    expect(() => settingsSchemas.digital_receipt.parse({ ...SETTINGS_INPUT, public_url: "pos.example.com" })).toThrow();
    expect(() => settingsSchemas.digital_receipt.parse({ ...SETTINGS_INPUT, message: "" })).toThrow();
    expect(settingsSchemas.digital_receipt.parse({ ...SETTINGS_INPUT, country: "lk" }).country).toBe("LK");
  });
});

const SETTINGS_INPUT = {
  enabled: true, ask_after_sale: true, default_receipt: "paper", country: "QA", whatsapp_mode: "click", whatsapp_open: "auto", include_items: true,
  link_days: 90, public_url: "", save_phone: true, message: "{store} {invoice} {total}", api_phone_number_id: "", api_template: "digital_bill", api_language: "en",
};
