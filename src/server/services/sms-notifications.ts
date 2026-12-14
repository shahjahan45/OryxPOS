import crypto from "node:crypto";
import { sql } from "../db";
import { can, type Ctx } from "../auth";
import { AppError, forbidden, unprocessable } from "../errors";
import { auditCtx } from "../audit";
import { getSettings, type SmsGateway } from "../settings";
import { getSale } from "./sales";
import { getReceiptData } from "./receipts";
import { publicBase } from "./digital-receipts";
import { enqueueMessage, hasConsent, processMessage, recordConsent } from "./messages";
import { routeSms, SMS_ADAPTERS, numberCountry } from "../messaging/sms";
import { normalizeMobile, smsMessage, smsParts } from "@/lib/digital-bill";

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
export type SmsPurpose = "invoice" | "payment" | "order" | "transaction";

/** Country of a branch: its own setting, else the country of local mobile numbers. */
export async function branchCountry(branchId: number) {
  const [b] = await sql<{ country: string | null }[]>`select country from branches where id = ${branchId}`;
  return (b?.country || (await getSettings()).digital_receipt.country || "QA").toUpperCase();
}

/** What the SMS button will do for this branch (shown on the sale-completed screen). */
export async function smsAvailability(branchId: number) {
  const s = (await getSettings()).sms;
  if (!s.enabled) return { enabled: false as const };
  const country = await branchCountry(branchId);
  const gw = s.override_gateway || s.routes[country];
  return { enabled: true as const, country, gateway: gw ?? null, ready: gw ? await SMS_ADAPTERS[gw].ready(s) : false };
}

/**
 * Queues an SMS about a sale (bill, payment, order or transaction notice). It goes out in the background
 * through the gateway of the branch's country; the answer carries the message id for the live status.
 */
export async function sendSaleSms(ctx: Ctx, saleId: number, input: { phone: string; purpose?: SmsPurpose; consent?: boolean; resend?: boolean }) {
  if (!(can(ctx.user, "pos.sell") || can(ctx.user, "sales.view") || can(ctx.user, "sales.view_own"))) throw forbidden();
  const settings = await getSettings();
  const s = settings.sms;
  if (!s.enabled) throw new AppError(409, "SMS_OFF", "SMS is switched off in Settings > Communications.");
  const purpose = input.purpose ?? "invoice";
  const { sale } = await getSale(ctx, saleId);
  const country = await branchCountry(Number(sale.branch_id));
  // local numbers are read as numbers of the branch's country
  const m = normalizeMobile(input.phone, country);
  if (!m.ok) throw unprocessable(m.message, [{ path: "phone", message: m.message }]);
  const route = routeSms(s, country, m.digits);
  if ("error" in route) throw unprocessable(route.error, [{ path: "phone", message: route.error }]);
  const adapter = SMS_ADAPTERS[route.gateway];
  if (!(await adapter.ready(s))) throw new AppError(409, "SMS_NOT_SET_UP", `${adapter.label} is not set up yet (credentials and sender in Settings > Communications).`);
  if (settings.digital_receipt.require_consent && !input.consent && !(await hasConsent(m.digits, "sms"))) {
    throw new AppError(422, "CONSENT_REQUIRED", "Ask the customer if they agree to get text messages, then tick the box.", [{ path: "consent", message: "Customer's agreement needed" }]);
  }
  if (input.consent) await recordConsent(ctx, m.digits, "sms", { sale_id: saleId, customer_id: sale.is_walk_in ? null : sale.customer_id });
  if (!input.resend) {
    const [dup] = await sql<{ id: number; status: string }[]>`select id, status from messages where sale_id = ${saleId} and channel = 'sms' and phone = ${m.digits}
      and purpose = ${purpose} and status in ('pending','sending','sent','delivered','read') order by id desc limit 1`;
    if (dup) return { message_id: Number(dup.id), status: dup.status, duplicate: true, gateway: route.gateway, phone_display: m.display };
  }
  const [recent] = await sql`select count(*)::int as n from messages where sale_id = ${saleId} and channel = 'sms' and created_at > now() - interval '1 hour'`;
  if (recent.n >= 5) throw new AppError(429, "RATE_LIMITED", "Several texts were sent for this sale in the last hour. Please wait.");

  const { data } = await getReceiptData(ctx, saleId);
  // a bill link when OryxPOS has a public address (same secure link as digital bills)
  let link: string | null = null, receiptId: number | null = null;
  const base = publicBase(settings.digital_receipt);
  if (base && purpose === "invoice") {
    const token = crypto.randomBytes(18).toString("base64url");
    const [r] = await sql`insert into digital_receipts (sale_id, branch_id, channel, method, phone, token_hash, status, expires_at, created_by)
      values (${saleId}, ${sale.branch_id}, 'sms', 'api', ${m.digits}, ${hash(token)}, 'prepared', now() + make_interval(days => ${settings.digital_receipt.link_days}), ${ctx.user.id}) returning id`;
    link = `${base}/bill/${token}`; receiptId = Number(r.id);
  }
  const body = smsMessage(data, s.templates[purpose], { link });
  const msg = await enqueueMessage({
    channel: "sms", provider: route.gateway, purpose, sale_id: saleId, customer_id: sale.is_walk_in ? null : sale.customer_id, branch_id: sale.branch_id,
    digital_receipt_id: receiptId, phone: m.digits, country: numberCountry(m.digits), sender: route.gateway === "textlk" ? s.textlk_sender_id : s.ooredoo_sender_name,
    body, payload: { parts: smsParts(body).parts }, consent: true, created_by: ctx.user.id, max_attempts: s.max_attempts,
  });
  if (receiptId) await sql`update digital_receipts set message_id = ${msg.id} where id = ${receiptId}`;
  await auditCtx(ctx, { action: "sale.sms", entity: "sale", entityId: saleId, after: { phone: m.display, purpose, gateway: route.gateway, message_id: msg.id } });
  return { message_id: Number(msg.id), status: msg.status, duplicate: false, gateway: route.gateway, phone_display: m.display, text: body };
}

/** Settings > Communications: sends a test text through one gateway and waits for the answer. */
export async function testSms(ctx: Ctx, gateway: SmsGateway, phone: string) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const settings = await getSettings();
  const m = normalizeMobile(phone, SMS_ADAPTERS[gateway].countries[0] ?? settings.digital_receipt.country);
  if (!m.ok) throw unprocessable(m.message, [{ path: "phone", message: m.message }]);
  const ad = SMS_ADAPTERS[gateway];
  if (!(await ad.ready(settings.sms))) throw new AppError(409, "SMS_NOT_SET_UP", `${ad.label} is not set up yet: save its credentials and sender first.`);
  const q = await enqueueMessage({
    channel: "sms", provider: gateway, purpose: "test", branch_id: ctx.branchId, phone: m.digits, country: numberCountry(m.digits),
    sender: gateway === "textlk" ? settings.sms.textlk_sender_id : settings.sms.ooredoo_sender_name,
    body: `${settings.business.name}: test message from OryxPOS through ${ad.label}.`, consent: true, created_by: ctx.user.id, max_attempts: 1,
  }, { send: false });
  const r = await processMessage(Number(q.id));
  await auditCtx(ctx, { action: "settings.sms_test", entity: "settings", entityId: "sms", after: { gateway, phone: m.display, ok: r?.status === "sent" } });
  if (!r || r.status !== "sent") throw new AppError(502, "SMS_FAILED", r?.error ?? `${ad.label} did not accept the message.`);
  return { id: Number(r.id), provider_message_id: r.provider_message_id };
}
