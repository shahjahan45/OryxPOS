import crypto from "node:crypto";
import { sql } from "../db";
import { can, type Ctx } from "../auth";
import { AppError, forbidden, notFound, unprocessable } from "../errors";
import { auditCtx } from "../audit";
import { getSettings, type DigitalReceiptSettings } from "../settings";
import { getSale } from "./sales";
import { getReceiptData, sampleReceiptData } from "./receipts";
import { invoiceFileName } from "./invoice-documents";
import { enqueueMessage, hasConsent, processMessage, recordConsent } from "./messages";
import { whatsappReady } from "../messaging/whatsapp-cloud";
import { numberCountry } from "../messaging/sms";
import { invoicePdf } from "../pdf/invoice-pdf";
import { fileFromUrl } from "./files";
import { billMessage, displayMobile, isPublicBase, normalizeMobile, whatsappUrl } from "@/lib/digital-bill";
import { formatMoney } from "@/lib/format";

/**
 * v1.5 digital (paperless) bills on WhatsApp.
 *
 * Two ways to send, chosen in Settings > Digital bills:
 *  - "click": the till opens WhatsApp (app or web) with the customer's number and the bill typed in;
 *    the cashier presses Send. Works with any WhatsApp or WhatsApp Business account, no contract.
 *  - "api": sent automatically through the WhatsApp Business Platform (Cloud API) as an approved
 *    template with the bill as a PDF document. Needs a Meta business account, a phone number id,
 *    an approved template and WHATSAPP_TOKEN in .env.
 *
 * Every bill gets its own secret link token; only its SHA-256 hash is stored.
 */

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export function publicBase(s: DigitalReceiptSettings) {
  const base = (s.public_url || "").trim() || (process.env.APP_URL ?? "").trim();
  return base && isPublicBase(base) ? base.replace(/\/+$/, "") : null;
}

/** Ready for automatic sending: access token (encrypted store or .env), phone number id and template. */
export async function whatsappApiReady(s: DigitalReceiptSettings) {
  return whatsappReady(s);
}

function canSend(ctx: Ctx) {
  return can(ctx.user, "pos.sell") || can(ctx.user, "sales.view") || can(ctx.user, "sales.view_own");
}

/**
 * Prepares (click) or queues (api) the digital bill of a sale for a mobile number.
 * v1.6: automatic sending happens in the background (the till never waits); the answer carries the
 * message id so the screen can show its live status. The customer's consent is recorded.
 */
export async function sendDigitalReceipt(ctx: Ctx, saleId: number, input: { phone: string; save_to_customer?: boolean; consent?: boolean; resend?: boolean }) {
  if (!canSend(ctx)) throw forbidden();
  const settings = await getSettings();
  const s = settings.digital_receipt;
  if (!s.enabled) throw new AppError(409, "DIGITAL_BILLS_OFF", "Digital bills are switched off in Settings > Digital bills.");
  const { sale } = await getSale(ctx, saleId); // checks branch and own-sales access
  // v1.6: local numbers are read as numbers of the branch's country (Settings > Branches), else the default country
  const [bc] = await sql<{ country: string | null }[]>`select country from branches where id = ${sale.branch_id}`;
  const m = normalizeMobile(input.phone, bc?.country || s.country);
  if (!m.ok) throw unprocessable(m.message, [{ path: "phone", message: m.message }]);
  if (s.require_consent && !input.consent && !(await hasConsent(m.digits, "whatsapp"))) {
    throw new AppError(422, "CONSENT_REQUIRED", "Ask the customer if they agree to get their bill on WhatsApp, then tick the box.", [{ path: "consent", message: "Customer's agreement needed" }]);
  }
  const method = s.whatsapp_mode === "api" ? "api" : "click";
  if (method === "api" && !(await whatsappReady(s))) {
    throw new AppError(409, "WHATSAPP_NOT_SET_UP", "Automatic WhatsApp sending is not set up yet (access token, phone number ID and template in Settings > Communications). Ask an administrator, or switch to click-to-send.");
  }
  if (input.consent) await recordConsent(ctx, m.digits, "whatsapp", { sale_id: saleId, customer_id: sale.is_walk_in ? null : sale.customer_id });
  // the same bill already on its way to this number: show that one instead of sending it twice
  if (method === "api" && !input.resend) {
    const [dup] = await sql<{ id: number; status: string; digital_receipt_id: number | null }[]>`select id, status, digital_receipt_id from messages
      where sale_id = ${saleId} and channel = 'whatsapp' and phone = ${m.digits} and purpose = 'invoice' and status in ('pending','sending','sent','delivered','read')
      order by id desc limit 1`;
    if (dup) return { id: Number(dup.digital_receipt_id ?? 0), method, status: dup.status, message_id: Number(dup.id), duplicate: true, phone: m.digits, phone_display: m.display, link: null, message: null, saved_to_customer: false, wa_url: null };
  }
  const recent = await sql`select count(*)::int as n from digital_receipts where sale_id = ${saleId} and created_at > now() - interval '1 hour'`;
  if (recent[0].n >= 10) throw new AppError(429, "RATE_LIMITED", "This bill was sent many times in the last hour. Please wait.");

  const { data } = await getReceiptData(ctx, saleId);
  const token = crypto.randomBytes(18).toString("base64url");
  const base = publicBase(s);
  const link = base ? `${base}/bill/${token}` : null;
  const message = billMessage(data, s.message, { link, includeItems: s.include_items });
  const [row] = await sql`insert into digital_receipts (sale_id, branch_id, method, phone, token_hash, status, expires_at, created_by)
    values (${saleId}, ${sale.branch_id}, ${method}, ${m.digits}, ${hash(token)}, 'prepared', now() + make_interval(days => ${s.link_days}), ${ctx.user.id})
    returning id`;
  const msg = await enqueueMessage({
    channel: "whatsapp", provider: method === "api" ? "meta" : "click", purpose: "invoice", sale_id: saleId,
    customer_id: sale.is_walk_in ? null : sale.customer_id, branch_id: sale.branch_id, digital_receipt_id: Number(row.id), phone: m.digits, country: numberCountry(m.digits),
    template: method === "api" ? s.api_template : null, body: message,
    payload: method === "api" ? { params: [data.business.name, data.sale.invoice_no, formatMoney(data.totals.total, data.currency)] } : {},
    consent: !!input.consent || (await hasConsent(m.digits, "whatsapp")), created_by: ctx.user.id, status: method === "api" ? "pending" : "handed_off",
  });
  await sql`update digital_receipts set message_id = ${msg.id} where id = ${row.id}`;

  // keep the number on the customer's account when they have none yet (never on the walk-in customer)
  let savedToCustomer = false;
  if (s.save_phone && input.save_to_customer !== false && !sale.is_walk_in && !String(sale.customer_phone ?? "").trim()) {
    await sql`update customers set phone = ${m.display}, updated_at = now() where id = ${sale.customer_id} and coalesce(phone, '') = ''`;
    savedToCustomer = true;
  }
  await auditCtx(ctx, { action: "sale.digital_receipt", entity: "sale", entityId: saleId, after: { phone: m.display, method, message_id: msg.id } });
  return {
    id: Number(row.id), method, status: method === "api" ? "pending" : "prepared", message_id: Number(msg.id), duplicate: false,
    phone: m.digits, phone_display: m.display, link, message, saved_to_customer: savedToCustomer,
    wa_url: method === "click" ? whatsappUrl(m.digits, message, s.whatsapp_open) : null,
  };
}

/** Sends the configured template with a sample bill to check the WhatsApp Business set-up. */
export async function testWhatsapp(ctx: Ctx, phone: string) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const s = (await getSettings()).digital_receipt;
  const m = normalizeMobile(phone, s.country);
  if (!m.ok) throw unprocessable(m.message, [{ path: "phone", message: m.message }]);
  const { data, design } = await sampleReceiptData(ctx.branchId, ctx.user.name);
  if (s.whatsapp_mode !== "api") {
    const base = publicBase(s);
    const text = billMessage(data, s.message, { link: base ? `${base}/bill/sample` : null, includeItems: s.include_items });
    return { method: "click" as const, wa_url: whatsappUrl(m.digits, text, s.whatsapp_open), message: text };
  }
  if (!(await whatsappReady(s))) throw new AppError(409, "WHATSAPP_NOT_SET_UP", "Enter the access token (Settings > Communications), the phone number ID and the template name, and save.");
  const pdf = await invoicePdf(data, design, "a4", design.show_logo ? await fileFromUrl(data.business.logo_url).catch(() => null) : null);
  const queued = await enqueueMessage({
    channel: "whatsapp", provider: "meta", purpose: "test", branch_id: ctx.branchId, phone: m.digits, country: numberCountry(m.digits), template: s.api_template,
    payload: { params: [data.business.name, data.sale.invoice_no, formatMoney(data.totals.total, data.currency)], sample_pdf: pdf.toString("base64"), filename: invoiceFileName(data.sale.invoice_no) },
    consent: true, created_by: ctx.user.id, max_attempts: 1,
  }, { send: false });
  const r = await processMessage(Number(queued.id));
  await auditCtx(ctx, { action: "settings.whatsapp_test", entity: "settings", entityId: "digital_receipt", after: { phone: m.display, ok: r?.status === "sent" } });
  if (!r || r.status !== "sent") throw new AppError(502, "WHATSAPP_FAILED", r?.error ?? "WhatsApp did not accept the message.");
  return { method: "api" as const, message_id: r.provider_message_id, id: Number(r.id) };
}

/** Digital bills of one sale (newest first). */
export async function saleDigitalReceipts(ctx: Ctx, saleId: number) {
  await getSale(ctx, saleId);
  const rows = await sql`select d.id, d.method, d.phone, d.status, d.error, d.expires_at, d.view_count, d.first_viewed_at, d.created_at, u.name as sent_by
    from digital_receipts d left join users u on u.id = d.created_by where d.sale_id = ${saleId} order by d.id desc`;
  return rows.map((r) => ({ ...r, phone_display: displayMobile(r.phone) }));
}

export interface DigitalBillRow {
  id: number; sale_id: number; invoice_no: string; grand_total: number; method: "click" | "api"; phone: string; status: "prepared" | "sent" | "failed";
  error: string | null; view_count: number; created_at: string; sent_by: string | null; branch_name: string | null;
}

/** History of digital bills for the active branch (or all branches), with paper-saving figures. */
export async function listDigitalReceipts(ctx: Ctx, q: { from?: string | null; to?: string | null; status?: string | null; search?: string | null; page?: number; per?: number }) {
  if (!can(ctx.user, "sales.view")) throw forbidden();
  const per = Math.min(100, Math.max(1, q.per ?? 25));
  const page = Math.max(1, q.page ?? 1);
  const branch: number | null = ctx.branchId;
  const from = q.from || null, to = q.to || null;
  const status = q.status && ["prepared", "sent", "failed"].includes(q.status) ? q.status : null;
  const search = (q.search ?? "").replace(/\D/g, "") || null;
  const inv = (q.search ?? "").trim() || null;
  const where = sql`(${branch}::bigint is null or d.branch_id = ${branch})
    and (${from}::date is null or d.created_at >= ${from}::date) and (${to}::date is null or d.created_at < ${to}::date + 1)
    and (${status}::text is null or d.status = ${status})
    and (${inv}::text is null or s.invoice_no ilike ${"%" + (inv ?? "") + "%"} or (${search}::text is not null and d.phone like ${"%" + (search ?? "") + "%"}))`;
  const rows = await sql<(DigitalBillRow & { total_count: string })[]>`select d.id, d.sale_id, s.invoice_no, s.grand_total, d.method, d.phone, d.status, d.error, d.view_count, d.created_at, u.name as sent_by, b.name as branch_name,
      count(*) over() as total_count
    from digital_receipts d join sales s on s.id = d.sale_id left join users u on u.id = d.created_by left join branches b on b.id = d.branch_id
    where ${where} order by d.id desc limit ${per} offset ${(page - 1) * per}`;
  const [sum] = await sql<{ bills: number; sales: number; paperless: number; failed: number; views: number }[]>`select count(*)::int as bills, count(distinct d.sale_id)::int as sales,
      count(distinct d.sale_id) filter (where not exists (select 1 from receipt_prints p where p.sale_id = d.sale_id))::int as paperless,
      count(*) filter (where d.status = 'failed')::int as failed, coalesce(sum(d.view_count), 0)::int as views
    from digital_receipts d join sales s on s.id = d.sale_id where ${where}`;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return {
    rows: rows.map(({ total_count: _t, ...r }) => { void _t; return { ...r, id: Number(r.id), sale_id: Number(r.sale_id), grand_total: Number(r.grand_total), phone_display: displayMobile(r.phone) }; }),
    total, page, per, pages: Math.max(1, Math.ceil(total / per)), summary: sum,
  };
}

/** A customer opening their bill link: no sign-in, the secret token is the key. */
export async function billByToken(token: string, opts: { count?: boolean } = {}) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound();
  const [row] = await sql`select id, sale_id, expires_at from digital_receipts where token_hash = ${hash(token)}`;
  if (!row) throw notFound();
  if (new Date(row.expires_at).getTime() < Date.now()) throw new AppError(410, "LINK_EXPIRED", "This bill link has expired. Please ask the shop for a copy.");
  if (opts.count !== false) await sql`update digital_receipts set view_count = view_count + 1, first_viewed_at = coalesce(first_viewed_at, now()), last_viewed_at = now() where id = ${row.id}`;
  const r = await getReceiptData(null, Number(row.sale_id));
  // the customer's own copy of the bill, not a shop reprint
  return { ...r, data: { ...r.data, is_copy: false } };
}
