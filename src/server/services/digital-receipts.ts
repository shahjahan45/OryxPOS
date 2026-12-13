import crypto from "node:crypto";
import { sql } from "../db";
import { can, type Ctx } from "../auth";
import { AppError, forbidden, notFound, unprocessable } from "../errors";
import { auditCtx } from "../audit";
import { getSettings, type DigitalReceiptSettings } from "../settings";
import { getSale } from "./sales";
import { getReceiptData, sampleReceiptData } from "./receipts";
import { fileFromUrl } from "./files";
import { invoicePdf } from "../pdf/invoice-pdf";
import { billMessage, displayMobile, isPublicBase, normalizeMobile, whatsappUrl } from "@/lib/digital-bill";
import { formatMoney } from "@/lib/format";
import type { ReceiptData, ReceiptDesign } from "@/lib/receipt/types";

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
const API_BASE = () => (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v21.0").replace(/\/+$/, "");

export function publicBase(s: DigitalReceiptSettings) {
  const base = (s.public_url || "").trim() || (process.env.APP_URL ?? "").trim();
  return base && isPublicBase(base) ? base.replace(/\/+$/, "") : null;
}

export function whatsappApiReady(s: DigitalReceiptSettings) {
  return !!(process.env.WHATSAPP_TOKEN && s.api_phone_number_id && s.api_template);
}

function canSend(ctx: Ctx) {
  return can(ctx.user, "pos.sell") || can(ctx.user, "sales.view") || can(ctx.user, "sales.view_own");
}

/** Prepares (click) or sends (api) the digital bill of a sale to a mobile number. */
export async function sendDigitalReceipt(ctx: Ctx, saleId: number, input: { phone: string; save_to_customer?: boolean }) {
  if (!canSend(ctx)) throw forbidden();
  const settings = await getSettings();
  const s = settings.digital_receipt;
  if (!s.enabled) throw new AppError(409, "DIGITAL_BILLS_OFF", "Digital bills are switched off in Settings > Digital bills.");
  const m = normalizeMobile(input.phone, s.country);
  if (!m.ok) throw unprocessable(m.message, [{ path: "phone", message: m.message }]);
  const { sale } = await getSale(ctx, saleId); // checks branch and own-sales access
  const { data, design } = await getReceiptData(ctx, saleId);
  const recent = await sql`select count(*)::int as n from digital_receipts where sale_id = ${saleId} and created_at > now() - interval '1 hour'`;
  if (recent[0].n >= 10) throw new AppError(429, "RATE_LIMITED", "This bill was sent many times in the last hour. Please wait.");

  const token = crypto.randomBytes(18).toString("base64url");
  const base = publicBase(s);
  const link = base ? `${base}/bill/${token}` : null;
  const message = billMessage(data, s.message, { link, includeItems: s.include_items });
  const method = s.whatsapp_mode === "api" ? "api" : "click";
  if (method === "api" && !whatsappApiReady(s)) {
    throw new AppError(409, "WHATSAPP_NOT_SET_UP", "Automatic WhatsApp sending is not set up yet (phone number id, template and WHATSAPP_TOKEN). Ask an administrator, or switch to click-to-send.");
  }
  const [row] = await sql`insert into digital_receipts (sale_id, branch_id, method, phone, token_hash, status, expires_at, created_by)
    values (${saleId}, ${sale.branch_id}, ${method}, ${m.digits}, ${hash(token)}, 'prepared', now() + make_interval(days => ${s.link_days}), ${ctx.user.id})
    returning id`;

  let status: "prepared" | "sent" | "failed" = "prepared";
  let error: string | null = null;
  if (method === "api") {
    try {
      const pid = await sendTemplate(s, m.digits, data, design);
      status = "sent";
      await sql`update digital_receipts set status = 'sent', provider_message_id = ${pid} where id = ${row.id}`;
    } catch (e) {
      status = "failed";
      error = e instanceof Error ? e.message.slice(0, 500) : "WhatsApp did not accept the message.";
      await sql`update digital_receipts set status = 'failed', error = ${error} where id = ${row.id}`;
    }
  }

  // keep the number on the customer's account when they have none yet (never on the walk-in customer)
  let savedToCustomer = false;
  if (s.save_phone && input.save_to_customer !== false && !sale.is_walk_in && !String(sale.customer_phone ?? "").trim()) {
    await sql`update customers set phone = ${m.display}, updated_at = now() where id = ${sale.customer_id} and coalesce(phone, '') = ''`;
    savedToCustomer = true;
  }
  await auditCtx(ctx, { action: "sale.digital_receipt", entity: "sale", entityId: saleId, after: { phone: m.display, method, status, error } });
  if (status === "failed") throw new AppError(502, "WHATSAPP_FAILED", `WhatsApp did not send the bill: ${error}`);
  return {
    id: Number(row.id), method, status, phone: m.digits, phone_display: m.display, link, message, saved_to_customer: savedToCustomer,
    wa_url: method === "click" ? whatsappUrl(m.digits, message, s.whatsapp_open) : null,
  };
}

/** WhatsApp Business Platform: upload the bill PDF, then send the approved template with it as the header document. */
async function sendTemplate(s: DigitalReceiptSettings, to: string, data: ReceiptData, design: ReceiptDesign) {
  const token = process.env.WHATSAPP_TOKEN!;
  const logo = design.show_logo ? await fileFromUrl(data.business.logo_url).catch(() => null) : null;
  const pdf = await invoicePdf(data, design, "a4", logo);
  const filename = `${data.sale.invoice_no.replace(/[^\w.-]/g, "_")}.pdf`;
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "application/pdf");
  form.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
  const up = await graph(`${API_BASE()}/${s.api_phone_number_id}/media`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  const mediaId = String(up.id ?? "");
  if (!mediaId) throw new Error("WhatsApp did not return a media id for the PDF.");
  const total = formatMoney(data.totals.total, data.currency);
  const sent = await graph(`${API_BASE()}/${s.api_phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
      template: {
        name: s.api_template, language: { code: s.api_language || "en" },
        components: [
          { type: "header", parameters: [{ type: "document", document: { id: mediaId, filename } }] },
          { type: "body", parameters: [{ type: "text", text: data.business.name }, { type: "text", text: data.sale.invoice_no }, { type: "text", text: total }] },
        ],
      },
    }),
  });
  const id = (sent.messages as { id?: string }[] | undefined)?.[0]?.id;
  if (!id) throw new Error("WhatsApp did not return a message id.");
  return id;
}

async function graph(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); } catch { throw new Error("Could not reach WhatsApp. Check the internet connection."); }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = body.error as { message?: string; error_user_msg?: string; code?: number } | undefined;
    throw new Error(err?.error_user_msg || err?.message || `WhatsApp answered ${res.status}.`);
  }
  return body;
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
  if (!whatsappApiReady(s)) throw new AppError(409, "WHATSAPP_NOT_SET_UP", process.env.WHATSAPP_TOKEN ? "Enter the phone number id and template name, and save." : "WHATSAPP_TOKEN is missing in the .env file. Add it and restart OryxPOS.");
  try {
    const id = await sendTemplate(s, m.digits, data, design);
    await auditCtx(ctx, { action: "settings.whatsapp_test", entity: "settings", entityId: "digital_receipt", after: { phone: m.display, ok: true } });
    return { method: "api" as const, message_id: id };
  } catch (e) {
    throw new AppError(502, "WHATSAPP_FAILED", e instanceof Error ? e.message : "WhatsApp did not accept the message.");
  }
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
