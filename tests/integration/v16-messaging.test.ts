import { createHmac } from "node:crypto";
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
import { drainBackground } from "@/server/background";
import { getSettings } from "@/server/settings";
import { sendDigitalReceipt } from "@/server/services/digital-receipts";
import { getMessage, processDueMessages, retryMessage, saleMessages } from "@/server/services/messages";
import { sendSaleSms, testSms } from "@/server/services/sms-notifications";
import { routeSms, resetOoredooToken } from "@/server/messaging/sms";
import { secretStatus, setSecret, clearSecretCache } from "@/server/messaging/secrets";
import { GET as hookGet, POST as hookPost } from "@/app/api/v1/webhooks/whatsapp/route";
import { smsMessage, smsParts } from "@/lib/digital-bill";
import { resetRateLimits } from "@/server/rate-limit";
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

// ---------------------------------------------------------------- stand-ins for Meta, Text.lk and Ooredoo
type Call = { path: string; headers: http.IncomingHttpHeaders; body: string };
const calls: Call[] = [];
const plan: Record<string, { status: number; body: unknown }[]> = {}; // path suffix -> queued answers
let delayMs = 0;
const srv = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const path = req.url ?? "";
    calls.push({ path, headers: req.headers, body: Buffer.concat(chunks).toString("latin1") });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    res.setHeader("Content-Type", "application/json");
    const key = Object.keys(plan).find((k) => path.includes(k) && plan[k].length);
    if (key) { const a = plan[key].shift()!; res.statusCode = a.status; res.end(JSON.stringify(a.body)); return; }
    if (path.endsWith("/media")) return res.end(JSON.stringify({ id: "media-1" }));
    if (path.endsWith("/messages")) return res.end(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: `wamid.${calls.length}` }] }));
    if (path.includes("message_templates")) return res.end(JSON.stringify({ data: [{ name: "digital_bill", status: "APPROVED", language: "en", category: "UTILITY" }] }));
    if (path.includes("fields=display_phone_number")) return res.end(JSON.stringify({ display_phone_number: "+974 4000 0000", verified_name: "Test Store", quality_rating: "GREEN" }));
    if (path.endsWith("/sms/send")) return res.end(JSON.stringify({ status: "success", message: "Your message was successfully delivered", data: { uid: `tl-${calls.length}`, status: "Delivered" } }));
    if (path.endsWith("/oauth/v4/token")) return res.end(JSON.stringify({ access_token: `oo-token-${calls.length}`, token_type: "Bearer", expires_in: 3600 }));
    if (path.endsWith("/communicationMessage")) { res.statusCode = 201; return res.end(JSON.stringify({ id: `oo-${calls.length}`, state: "inProgress" })); }
    res.statusCode = 404; res.end("{}");
  });
});

let MAIN: number, LKB: number, REG: number, LKREG: number;
let superAdmin: Ctx, admin: Ctx, cashier: Ctx, lkCashier: Ctx, farCashier: Ctx;
let cash: number, tea: number, lkTea: number;
const APP_SECRET = "meta-app-secret-for-tests";
const sale = async (ctx: Ctx = cashier, reg = REG, p = tea) => (await checkout(ctx, cart(reg, [{ product_id: p, qty: 1 }], { payments: [{ method_id: cash, amount: 2.5 }] }))).id;
const sign = (body: string, secret = APP_SECRET) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
const hook = (body: unknown, sig?: string) => {
  const raw = JSON.stringify(body);
  return hookPost(new Request("http://localhost/api/v1/webhooks/whatsapp", { method: "POST", body: raw, headers: { "content-type": "application/json", ...(sig !== undefined ? { "x-hub-signature-256": sig } : { "x-hub-signature-256": sign(raw) }) } }));
};
const statusPayload = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", statuses: [{ id, status, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: "97455123456", ...extra }] } }] }],
});

beforeAll(async () => {
  resetRateLimits();
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  process.env.WHATSAPP_API_BASE = `${base}/v26.0`;
  process.env.TEXTLK_API_BASE = `${base}/api/v3`;
  process.env.OOREDOO_API_BASE = base;
  delete process.env.WHATSAPP_TOKEN;
  MAIN = await mainBranch();
  superAdmin = await ctxFor(await makeUser("v16m.super", "super_admin", [MAIN]), MAIN);
  LKB = Number((await createResource(superAdmin, "branches", { code: "V16LK", name: "Colombo", is_active: true, country: "LK" })).id);
  superAdmin = await ctxFor(superAdmin.user.id, MAIN);
  await sql`update branches set country = 'QA' where id = ${MAIN}`;
  admin = await ctxFor(await makeUser("v16m.admin", "admin", [MAIN]), MAIN);
  cashier = await ctxFor(await makeUser("v16m.cashier", "cashier", [MAIN]), MAIN);
  lkCashier = await ctxFor(await makeUser("v16m.lk", "cashier", [LKB]), LKB);
  farCashier = await ctxFor(await makeUser("v16m.far", "cashier", [LKB]), LKB);
  REG = Number((await createResource(superAdmin, "registers", { branch_id: MAIN, name: "v1.6m till" })).id);
  LKREG = Number((await createResource(superAdmin, "registers", { branch_id: LKB, name: "Colombo till" })).id);
  cash = await method("cash");
  tea = await product(superAdmin, "Tea v16m", 2.5, { stock: 100 });
  await openRegister(cashier, REG, 0);
  await openRegister(lkCashier, LKREG, 0);
  lkTea = await product(await ctxFor(superAdmin.user.id, LKB).catch(() => superAdmin), "Tea Colombo", 2.5, { stock: 50 });
});
afterAll(async () => {
  srv.close();
  for (const k of ["WHATSAPP_API_BASE", "TEXTLK_API_BASE", "OOREDOO_API_BASE"]) delete process.env[k];
  const s = await getSettings();
  await saveSettings(superAdmin, "digital_receipt", { ...s.digital_receipt, whatsapp_mode: "click" });
  await saveSettings(superAdmin, "sms", { ...s.sms, enabled: false });
  await sql`update branches set country = null where id = ${MAIN}`;
  await sql`delete from app_secrets`;
  clearSecretCache();
});

describe("v1.6 phase 3: credentials", () => {
  it("stores provider credentials encrypted, shows only the last 4 characters, Super Admin only", async () => {
    await setSecret(superAdmin, "whatsapp.access_token", "EAAG-test-token-1234");
    const [row] = await sql`select value_enc, hint from app_secrets where key = 'whatsapp.access_token'`;
    expect(row.value_enc).toMatch(/^v1:/);
    expect(row.value_enc).not.toContain("EAAG");
    expect(row.hint).toBe("…1234");
    const st = (await secretStatus()).find((x) => x.key === "whatsapp.access_token")!;
    expect(st).toMatchObject({ set: true, hint: "…1234" });
    expect(JSON.stringify(await secretStatus())).not.toContain("EAAG");
    await expectError(setSecret(admin, "whatsapp.access_token", "x".repeat(10)), 403);
    await expectError(saveSettings(admin, "digital_receipt", { ...(await getSettings()).digital_receipt, whatsapp_mode: "api", api_phone_number_id: "111" }), 403);
    const [a] = await sql`select after from audit_logs where action = 'comms.credential_set' order by id desc limit 1`;
    expect(JSON.stringify(a.after)).not.toContain("EAAG");
    await setSecret(superAdmin, "whatsapp.app_secret", APP_SECRET);
    await setSecret(superAdmin, "whatsapp.verify_token", "verify-me-please");
    await saveSettings(superAdmin, "digital_receipt", { ...(await getSettings()).digital_receipt, enabled: true, whatsapp_mode: "api", api_phone_number_id: "1234567890", waba_id: "555", api_template: "digital_bill", api_language: "en", public_url: "", require_consent: true });
  });
});

describe("v1.6 phase 3: WhatsApp", () => {
  it("asks for the customer's agreement once per number and records it", async () => {
    const id = await sale();
    await expectError(sendDigitalReceipt(cashier, id, { phone: "5598 7654" }), 422, "CONSENT_REQUIRED");
    const r = await sendDigitalReceipt(cashier, id, { phone: "5598 7654", consent: true });
    const [c] = await sql`select phone, channel, given_by, sale_id from contact_consents where phone = '97455987654' and channel = 'whatsapp'`;
    expect(c).toMatchObject({ given_by: cashier.user.id, sale_id: id });
    const id2 = await sale();
    await drainBackground();
    const r2 = await sendDigitalReceipt(cashier, id2, { phone: "+974 5598 7654" }); // agreement on file
    expect(r2.message_id).not.toBe(r.message_id);
    await drainBackground();
  });

  it("sends the saved invoice PDF in the background; the sale and the till never wait", async () => {
    const id = await sale();
    await drainBackground();
    delayMs = 800; calls.length = 0;
    const t0 = Date.now();
    const r = await sendDigitalReceipt(cashier, id, { phone: "55123456", consent: true });
    expect(Date.now() - t0).toBeLessThan(600);
    expect(r).toMatchObject({ method: "api", status: "pending" });
    await drainBackground();
    delayMs = 0;
    expect(calls.map((c) => c.path)).toEqual(["/v26.0/1234567890/media", "/v26.0/1234567890/messages"]);
    expect(calls[0].headers.authorization).toBe("Bearer EAAG-test-token-1234");
    const [doc] = await sql`select pdf from invoice_documents where sale_id = ${id} order by version desc limit 1`;
    expect(calls[0].body).toContain((doc.pdf as Buffer).subarray(0, 40).toString("latin1"));
    const m = await getMessage(cashier, r.message_id);
    expect(m).toMatchObject({ status: "sent", channel: "whatsapp", provider: "meta", consent: true });
    expect(m.events.map((e) => e.status)).toEqual(["queued", "sent"]);
    // the same bill to the same number again: the message already on its way is returned, nothing is sent twice
    calls.length = 0;
    const again = await sendDigitalReceipt(cashier, id, { phone: "55123456", consent: true });
    expect(again).toMatchObject({ duplicate: true, message_id: r.message_id });
    expect(calls).toHaveLength(0);
    await expectError(getMessage(farCashier, r.message_id), 404);
  });

  it("retries temporary errors (1, 5, 15 minutes) and fails permanent ones at once", async () => {
    const id = await sale();
    await drainBackground();
    plan["/messages"] = [{ status: 503, body: { error: { message: "Service temporarily unavailable", code: 2 } } }];
    const r = await sendDigitalReceipt(cashier, id, { phone: "55123456", consent: true });
    await drainBackground();
    let [m] = await sql`select status, attempts, next_attempt_at > now() as later from messages where id = ${r.message_id}`;
    expect(m).toMatchObject({ status: "pending", attempts: 1, later: true });
    await sql`update messages set next_attempt_at = now() where id = ${r.message_id}`;
    await processDueMessages();
    [m] = await sql`select status, attempts from messages where id = ${r.message_id}`;
    expect(m).toMatchObject({ status: "sent", attempts: 2 });
    const ev = (await getMessage(cashier, r.message_id)).events.map((e) => e.status);
    expect(ev).toEqual(["queued", "retry_scheduled", "sent"]);

    const id2 = await sale();
    await drainBackground();
    plan["/messages"] = [{ status: 400, body: { error: { message: "Template name does not exist in the translation", code: 132001 } } }];
    const r2 = await sendDigitalReceipt(cashier, id2, { phone: "55123456", consent: true });
    await drainBackground();
    const [f] = await sql`select status, attempts, error_code from messages where id = ${r2.message_id}`;
    expect(f).toMatchObject({ status: "failed", attempts: 1, error_code: "132001" });
    const [dr] = await sql`select status from digital_receipts where message_id = ${r2.message_id}`;
    expect(dr.status).toBe("failed");
  });

  it("a retry of a failed message is sent once, never twice", async () => {
    const [failed] = await sql`select id from messages where status = 'failed' and provider = 'meta' order by id desc limit 1`;
    calls.length = 0;
    const r1 = await retryMessage(superAdmin, Number(failed.id));
    expect(r1.retry_of).toBe(Number(failed.id));
    await expectError(retryMessage(superAdmin, Number(failed.id)), 409, "ALREADY_SENT");
    await drainBackground();
    expect(calls.filter((c) => c.path.endsWith("/messages"))).toHaveLength(1);
    await expectError(retryMessage(superAdmin, r1.id), 409, "NOT_FAILED");
    await expectError(retryMessage(cashier, Number(failed.id)), 403);
  });

  it("a send interrupted by a server stop is not repeated automatically", async () => {
    const id = await sale();
    await drainBackground();
    const [m] = await sql`insert into messages (channel, provider, sale_id, branch_id, phone, status, attempts, updated_at)
      values ('whatsapp', 'meta', ${id}, ${MAIN}, '97455123456', 'sending', 1, now() - interval '10 minutes') returning id`;
    await processDueMessages();
    const [after] = await sql`select status, error_code from messages where id = ${m.id}`;
    expect(after).toMatchObject({ status: "failed", error_code: "UNKNOWN_OUTCOME" });
  });
});

describe("v1.6 phase 3: webhook", () => {
  it("answers Meta's verification only with the right verify token", async () => {
    const ok = await hookGet(new Request("http://localhost/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me-please&hub.challenge=12345"));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("12345");
    expect((await hookGet(new Request("http://localhost/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1"))).status).toBe(403);
  });

  it("refuses unsigned and wrongly signed updates", async () => {
    expect((await hook(statusPayload("wamid.x", "read"), "")).status).toBe(401);
    expect((await hook(statusPayload("wamid.x", "read"), sign("{}", APP_SECRET))).status).toBe(401);
    expect((await hook(statusPayload("wamid.x", "read"), sign(JSON.stringify(statusPayload("wamid.x", "read")), "other-secret"))).status).toBe(401);
  });

  it("moves a message to delivered and read, in order, and keeps the history", async () => {
    const [m] = await sql`select id, provider_message_id from messages where status = 'sent' and provider = 'meta' and provider_message_id is not null order by id desc limit 1`;
    const pid = String(m.provider_message_id);
    expect((await hook(statusPayload(pid, "delivered"))).status).toBe(200);
    expect((await hook(statusPayload(pid, "read"))).status).toBe(200);
    expect((await hook(statusPayload(pid, "sent"))).status).toBe(200); // late, out of order
    expect((await hook(statusPayload(pid, "failed", { errors: [{ code: 131026, title: "Message undeliverable" }] }))).status).toBe(200);
    const [after] = await sql`select status, delivered_at is not null as d, read_at is not null as r from messages where id = ${m.id}`;
    expect(after).toMatchObject({ status: "read", d: true, r: true });
    const ev = (await sql`select status from message_events where message_id = ${m.id} order by id`).map((e) => e.status);
    expect(ev.slice(-4)).toEqual(["delivered", "read", "sent", "failed"]);
  });

  it("records Meta's failure reason", async () => {
    const id = await sale();
    await drainBackground();
    const r = await sendDigitalReceipt(cashier, id, { phone: "55123456", consent: true });
    await drainBackground();
    const [m] = await sql`select provider_message_id from messages where id = ${r.message_id}`;
    await hook(statusPayload(String(m.provider_message_id), "failed", { errors: [{ code: 131026, title: "Message undeliverable", error_data: { details: "Receiver is not on WhatsApp" } }] }));
    const after = await getMessage(cashier, r.message_id);
    expect(after.status).toBe("failed");
    expect(after.error).toContain("Receiver is not on WhatsApp");
    const hist = await saleMessages(id);
    expect(hist[0].events.at(-1)?.status).toBe("failed");
  });
});

describe("v1.6 phase 4: SMS", () => {
  it("routes by branch country, checks the number's country, and honours the override", () => {
    const s = { routes: { LK: "textlk", QA: "ooredoo" }, override_gateway: "", check_number_country: true } as never;
    expect(routeSms(s, "LK", "94771234567")).toEqual({ gateway: "textlk" });
    expect(routeSms(s, "QA", "97455123456")).toEqual({ gateway: "ooredoo" });
    expect(routeSms(s, "QA", "94771234567")).toMatchObject({ error: expect.stringMatching(/LK.*Ooredoo/) });
    expect(routeSms(s, "SA", "966501234567")).toMatchObject({ error: expect.stringMatching(/No SMS gateway/) });
    expect(routeSms({ ...(s as object), override_gateway: "textlk" } as never, "QA", "94771234567")).toEqual({ gateway: "textlk" });
  });

  it("is off until a Super Admin switches it on and sets up the gateway", async () => {
    const id = await sale();
    await expectError(sendSaleSms(cashier, id, { phone: "55123456", consent: true }), 409, "SMS_OFF");
    await saveSettings(superAdmin, "sms", { ...(await getSettings()).sms, enabled: true, textlk_sender_id: "OryxPOS", ooredoo_sender_name: "OryxPOS" });
    await expectError(sendSaleSms(cashier, id, { phone: "55123456", consent: true }), 409, "SMS_NOT_SET_UP");
    await expectError(saveSettings(admin, "sms", (await getSettings()).sms), 403);
  });

  it("sends through Text.lk for a Sri Lankan branch, as documented", async () => {
    await setSecret(superAdmin, "textlk.api_token", "tl-token-9876");
    const id = await sale(lkCashier, LKREG, lkTea);
    await drainBackground();
    calls.length = 0;
    await expectError(sendSaleSms(lkCashier, id, { phone: "0771234567" }), 422, "CONSENT_REQUIRED");
    const r = await sendSaleSms(lkCashier, id, { phone: "0094 77 123 4567", consent: true });
    expect(r).toMatchObject({ gateway: "textlk", status: "pending" });
    await drainBackground();
    const c = calls.find((x) => x.path.endsWith("/sms/send"))!;
    expect(c.headers.authorization).toBe("Bearer tl-token-9876");
    expect(c.headers.accept).toBe("application/json");
    const body = JSON.parse(c.body);
    expect(body).toMatchObject({ recipient: "94771234567", sender_id: "OryxPOS", type: "plain" });
    expect(body.message).toMatch(/INV-/);
    const m = await getMessage(lkCashier, r.message_id);
    expect(m).toMatchObject({ status: "sent", provider: "textlk", channel: "sms" });
    expect(m.provider_message_id).toMatch(/^tl-/);
    // a Qatari number from the Colombo branch is refused (international SMS)
    await expectError(sendSaleSms(lkCashier, id, { phone: "+97455123456", consent: true }), 422);
  });

  it("retries Text.lk server errors and fails its own refusals", async () => {
    const id = await sale(lkCashier, LKREG, lkTea);
    await drainBackground();
    plan["/sms/send"] = [{ status: 500, body: { status: "error", message: "Server error" } }];
    const r = await sendSaleSms(lkCashier, id, { phone: "0771234567" });
    await drainBackground();
    expect((await getMessage(lkCashier, r.message_id)).status).toBe("pending");
    plan["/sms/send"] = [{ status: 200, body: { status: "error", message: "Sender ID not approved" } }];
    await sql`update messages set next_attempt_at = now() where id = ${r.message_id}`;
    await processDueMessages();
    const m = await getMessage(lkCashier, r.message_id);
    expect(m).toMatchObject({ status: "failed", error: "Sender ID not approved" });
  });

  it("sends through Ooredoo for a Qatari branch, renewing an expired token once", async () => {
    await setSecret(superAdmin, "ooredoo.client_id", "oo-client");
    await setSecret(superAdmin, "ooredoo.client_secret", "oo-secret-xyz");
    clearSecretCache(); resetOoredooToken();
    const id = await sale();
    await drainBackground();
    calls.length = 0;
    plan["/communicationMessage"] = [{ status: 401, body: { code: "401", reason: "Unauthorized" } }];
    const r = await sendSaleSms(cashier, id, { phone: "55123456", consent: true, purpose: "transaction" });
    expect(r.gateway).toBe("ooredoo");
    await drainBackground();
    const tokens = calls.filter((c) => c.path.endsWith("/tmf-api/oauth/v4/token"));
    expect(tokens).toHaveLength(2);
    expect(tokens[0].headers).toMatchObject({ client_id: "oo-client", client_secret: "oo-secret-xyz" });
    expect(tokens[0].body).toBe("grant_type=client_credentials");
    const sends = calls.filter((c) => c.path.endsWith("/tmf-api/communicationManagement/v4/communicationMessage"));
    expect(sends).toHaveLength(2);
    expect(sends[1].headers.countrycode).toBe("QA");
    expect(sends[1].headers.transactionid).toMatch(/^[0-9a-f-]{36}$/);
    expect(sends[1].headers.authorization).toMatch(/^Bearer oo-token-/);
    const body = JSON.parse(sends[1].body);
    expect(body).toMatchObject({ messageType: "sms", receiver: [{ phoneNumber: "+97455123456" }], sender: { name: "OryxPOS" } });
    expect((await getMessage(cashier, r.message_id)).status).toBe("sent");
  });

  it("the settings test sends through the chosen gateway (administrators only)", async () => {
    const r = await testSms(superAdmin, "textlk", "0771234567");
    expect(r.provider_message_id).toMatch(/^tl-/);
    await expectError(testSms(cashier, "textlk", "0771234567"), 403);
  });

  it("fills SMS templates and counts the parts", async () => {
    const d = { business: { name: "Oryx" }, branch: { name: "Doha" }, sale: { invoice_no: "INV-1", created_at: new Date().toISOString(), status: "completed", customer: { is_walk_in: true, name: "" } },
      totals: { total: 12.5, paid: 12.5, balance: 0 }, currency: { code: "QAR", symbol: "QR", decimals: 2, symbol_position: "before", thousand_separator: ",", decimal_separator: "." }, timezone: "Asia/Qatar" } as never;
    expect(smsMessage(d, "{store}: bill {invoice} {total}. {link}", { link: null })).toBe("Oryx: bill INV-1 QR 12.50.");
    expect(smsParts("a".repeat(160)).parts).toBe(1);
    expect(smsParts("a".repeat(161)).parts).toBe(2);
    expect(smsParts("شكرا".repeat(20))).toMatchObject({ unicode: true, parts: 2 });
  });
});

describe("v1.6 phase 5: communication log", () => {
  it("lists messages with customer, number, invoice, channel, provider, branch and status, filtered", async () => {
    const { listMessages } = await import("@/server/services/messages");
    const all = await listMessages(superAdmin, {});
    expect(all.total).toBeGreaterThan(5);
    expect(all.rows[0]).toEqual(expect.objectContaining({ channel: expect.any(String), provider: expect.any(String), status: expect.any(String), branch_name: expect.any(String) }));
    const sms = await listMessages(superAdmin, { channel: "sms" });
    expect(sms.rows.every((m) => m.channel === "sms")).toBe(true);
    const failed = await listMessages(superAdmin, { status: "failed" });
    expect(failed.rows.length).toBeGreaterThan(0);
    expect(failed.rows.every((m) => m.status === "failed")).toBe(true);
    expect(failed.rows.some((m) => m.error)).toBe(true);
    const inv = all.rows.find((m) => m.invoice_no)!;
    expect((await listMessages(superAdmin, { q: inv.invoice_no })).rows.every((m) => m.invoice_no === inv.invoice_no)).toBe(true);
    expect((await listMessages(superAdmin, { q: "5512 3456" })).rows.every((m) => m.phone.includes("55123456"))).toBe(true);
    const lk = await listMessages(superAdmin, { branch: LKB });
    expect(lk.rows.length).toBeGreaterThan(0);
    expect(lk.rows.every((m) => m.branch_name === "Colombo")).toBe(true);
    const today = new Date().toISOString().slice(0, 10);
    expect((await listMessages(superAdmin, { from: "2000-01-01", to: "2000-01-02" })).total).toBe(0);
    expect((await listMessages(superAdmin, { from: today })).total).toBeGreaterThan(0);
    // branch staff only see their own branches; cashiers cannot open the log
    const manager = await ctxFor(await makeUser("v16m.manager", "branch_manager", [MAIN]), MAIN);
    const mine = await listMessages(manager, {});
    expect(mine.total).toBeGreaterThan(0);
    expect(mine.rows.every((m) => m.branch_name !== "Colombo")).toBe(true);
    expect((await listMessages(manager, { branch: LKB })).total).toBe(0);
    await expectError(listMessages(cashier, {}), 403);
  });
});
