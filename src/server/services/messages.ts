import { sql } from "../db";
import { can, type Ctx } from "../auth";
import { AppError, forbidden, notFound } from "../errors";
import { auditCtx } from "../audit";
import { runInBackground } from "../background";
import { getSettings } from "../settings";
import { ProviderError, sendDocumentTemplate } from "../messaging/whatsapp-cloud";
import { sendSmsMessage } from "../messaging/sms";
import { ensureInvoicePdf, invoiceFileName } from "./invoice-documents";

/**
 * v1.6: outgoing customer messages (WhatsApp and SMS). Every message is saved first and then sent
 * from the server in the background, so a sale never waits for, or fails because of, a message.
 * Temporary provider errors are retried (1, 5, then 15 minutes later) up to max_attempts; permanent
 * errors fail at once. Delivery updates from the providers are kept as events (delivery history).
 */
export type MessageStatus = "pending" | "sending" | "sent" | "delivered" | "read" | "failed" | "handed_off" | "cancelled";
export type Channel = "whatsapp" | "sms";
export interface MessageRow {
  id: number; channel: Channel; provider: string; purpose: string; sale_id: number | null; customer_id: number | null; branch_id: number | null;
  digital_receipt_id: number | null; phone: string; country: string | null; sender: string | null; template: string | null; body: string | null;
  payload: Record<string, unknown>; status: MessageStatus; attempts: number; max_attempts: number; provider_message_id: string | null;
  error_code: string | null; error: string | null; idempotency_key: string | null; retry_of: number | null; consent: boolean;
  created_by: number | null; created_at: string; updated_at: string; sent_at: string | null; delivered_at: string | null; read_at: string | null; failed_at: string | null;
}

const RANK: Record<string, number> = { pending: 0, sending: 1, handed_off: 1, sent: 2, delivered: 3, read: 4 };
const BACKOFF_MIN = [1, 5, 15];

export async function addEvent(messageId: number, status: string, detail: string | null = null, payload: unknown = null) {
  await sql`insert into message_events (message_id, status, detail, payload) values (${messageId}, ${status}, ${detail}, ${payload === null ? null : sql.json(payload as never)})`;
}

export interface EnqueueInput {
  channel: Channel; provider: string; purpose?: "invoice" | "payment" | "order" | "transaction" | "test";
  sale_id?: number | null; customer_id?: number | null; branch_id?: number | null; digital_receipt_id?: number | null;
  phone: string; country?: string | null; sender?: string | null; template?: string | null; body?: string | null;
  payload?: Record<string, unknown>; consent?: boolean; created_by?: number | null; idempotency_key?: string | null; retry_of?: number | null;
  max_attempts?: number; status?: MessageStatus;
}

/** Saves a message. Pending messages are sent in the background right away. Same idempotency key = same message. */
export async function enqueueMessage(m: EnqueueInput, opts: { send?: boolean } = {}): Promise<MessageRow> {
  const status = m.status ?? "pending";
  const [row] = await sql<MessageRow[]>`
    insert into messages (channel, provider, purpose, sale_id, customer_id, branch_id, digital_receipt_id, phone, country, sender, template, body, payload,
      status, max_attempts, idempotency_key, retry_of, consent, created_by, sent_at)
    values (${m.channel}, ${m.provider}, ${m.purpose ?? "invoice"}, ${m.sale_id ?? null}, ${m.customer_id ?? null}, ${m.branch_id ?? null}, ${m.digital_receipt_id ?? null},
      ${m.phone}, ${m.country ?? null}, ${m.sender ?? null}, ${m.template ?? null}, ${m.body ?? null}, ${sql.json((m.payload ?? {}) as never)},
      ${status}, ${m.max_attempts ?? 3}, ${m.idempotency_key ?? null}, ${m.retry_of ?? null}, ${!!m.consent}, ${m.created_by ?? null},
      ${status === "handed_off" ? sql`now()` : null})
    on conflict (idempotency_key) do nothing
    returning *`;
  if (!row) {
    const [existing] = await sql<MessageRow[]>`select * from messages where idempotency_key = ${m.idempotency_key!}`;
    return existing;
  }
  await addEvent(row.id, status === "handed_off" ? "handed_off" : "queued", status === "handed_off" ? "Opened in WhatsApp for the cashier to send" : null);
  if (status === "pending" && opts.send !== false) {
    runInBackground("message", async () => {
      // a row briefly locked by another statement is skipped: try again once, then the worker picks it up
      if (!(await processMessage(row.id))) { await new Promise((r) => setTimeout(r, 500)); await processMessage(row.id); }
    });
  }
  return row;
}

/** Claims one due message (or the given one) and sends it. Returns the message after the attempt. */
export async function processMessage(id?: number): Promise<MessageRow | null> {
  const [msg] = await sql<MessageRow[]>`
    update messages set status = 'sending', attempts = attempts + 1, updated_at = now()
    where id = (
      select id from messages where status = 'pending' and next_attempt_at <= now() ${id ? sql`and id = ${id}` : sql``}
      order by next_attempt_at, id limit 1 for no key update skip locked)
    returning *`;
  if (!msg) return null;
  try {
    const providerId = await deliver(msg);
    const [done] = await sql<MessageRow[]>`
      update messages set status = case when status in ('delivered','read') then status else 'sent' end,
        provider_message_id = ${providerId}, sent_at = coalesce(sent_at, now()), error = null, error_code = null, updated_at = now()
      where id = ${msg.id} returning *`;
    await addEvent(msg.id, "sent", `Accepted by ${providerLabel(msg.provider)}`, { provider_message_id: providerId, attempt: msg.attempts });
    if (msg.digital_receipt_id) await sql`update digital_receipts set status = 'sent', provider_message_id = ${providerId}, error = null where id = ${msg.digital_receipt_id}`;
    return done;
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError(e instanceof Error ? e.message : String(e), "ERROR", false);
    const again = pe.transient && msg.attempts < msg.max_attempts;
    const wait = BACKOFF_MIN[Math.min(msg.attempts - 1, BACKOFF_MIN.length - 1)];
    const [after] = await sql<MessageRow[]>`
      update messages set status = ${again ? "pending" : "failed"}, error = ${pe.message.slice(0, 1000)}, error_code = ${pe.code.slice(0, 40)},
        next_attempt_at = ${again ? sql`now() + make_interval(mins => ${wait})` : sql`next_attempt_at`},
        failed_at = ${again ? null : sql`now()`}, updated_at = now()
      where id = ${msg.id} returning *`;
    await addEvent(msg.id, again ? "retry_scheduled" : "failed", again ? `${pe.message} Trying again in ${wait} min (attempt ${msg.attempts} of ${msg.max_attempts}).` : pe.message, { code: pe.code, attempt: msg.attempts });
    if (!again && msg.digital_receipt_id) await sql`update digital_receipts set status = 'failed', error = ${pe.message.slice(0, 500)} where id = ${msg.digital_receipt_id}`;
    return after;
  }
}

function providerLabel(p: string) {
  return ({ meta: "WhatsApp", textlk: "Text.lk", ooredoo: "Ooredoo" } as Record<string, string>)[p] ?? p;
}

async function deliver(msg: MessageRow): Promise<string> {
  if (msg.channel === "whatsapp") {
    const s = (await getSettings()).digital_receipt;
    const p = msg.payload as { params?: string[]; filename?: string; sample_pdf?: string };
    let pdf: Buffer, filename: string;
    if (p.sample_pdf) {
      pdf = Buffer.from(p.sample_pdf, "base64"); filename = p.filename ?? "sample.pdf";
    } else {
      if (!msg.sale_id) throw new ProviderError("The sale of this message no longer exists.", "NO_SALE", false);
      const doc = await ensureInvoicePdf(null, msg.sale_id, "a4", "sale");
      pdf = doc.pdf; filename = invoiceFileName(doc.invoice_no);
    }
    return sendDocumentTemplate({ ...s, api_template: msg.template || s.api_template }, msg.phone, pdf, filename, p.params ?? []);
  }
  return sendSmsMessage(msg);
}

/** Sends every due message, and closes messages left "sending" by a stopped server. */
export async function processDueMessages(limit = 20) {
  // a send that was interrupted may or may not have reached the provider: never send it twice automatically
  const stuck = await sql<{ id: number; digital_receipt_id: number | null }[]>`
    update messages set status = 'failed', error_code = 'UNKNOWN_OUTCOME', failed_at = now(), updated_at = now(),
      error = 'The server stopped while sending. Check with the customer before sending again.'
    where status = 'sending' and updated_at < now() - interval '5 minutes' returning id, digital_receipt_id`;
  for (const s of stuck) {
    await addEvent(s.id, "failed", "The server stopped while sending; not retried automatically to avoid a duplicate.");
    if (s.digital_receipt_id) await sql`update digital_receipts set status = 'failed', error = 'Sending was interrupted.' where id = ${s.digital_receipt_id}`;
  }
  let n = 0;
  while (n < limit && (await processMessage())) n++;
  return { sent: n, interrupted: stuck.length };
}

declare global { var __posMessageWorker: NodeJS.Timeout | undefined }
/** Runs processDueMessages every 30 seconds inside the OryxPOS server (started from instrumentation.ts). */
export function startMessageWorker() {
  if (globalThis.__posMessageWorker) return;
  globalThis.__posMessageWorker = setInterval(() => {
    processDueMessages().catch((e) => console.error("[messages]", e instanceof Error ? e.message : e));
  }, 30_000);
  globalThis.__posMessageWorker.unref?.();
}

// ---------------------------------------------------------------- delivery updates
export async function applyProviderStatus(provider: string, providerMessageId: string, status: string, at: Date | null, detail: string | null, payload: unknown) {
  const map: Record<string, MessageStatus> = { sent: "sent", delivered: "delivered", read: "read", played: "read", failed: "failed", undelivered: "failed", rejected: "failed" };
  const next = map[status.toLowerCase()];
  const [msg] = await sql<MessageRow[]>`select * from messages where provider = ${provider} and provider_message_id = ${providerMessageId} order by id desc limit 1`;
  if (!msg) return false;
  await addEvent(msg.id, status.toLowerCase(), detail, payload);
  if (!next) return true;
  const when = at ?? new Date();
  if (next === "failed") {
    if ((RANK[msg.status] ?? 0) >= RANK.delivered) return true; // a late failure never hides a delivered message
    await sql`update messages set status = 'failed', failed_at = ${when}, error = ${detail ?? "The provider could not deliver the message."}, error_code = 'UNDELIVERED', updated_at = now() where id = ${msg.id}`;
    if (msg.digital_receipt_id) await sql`update digital_receipts set status = 'failed', error = ${detail} where id = ${msg.digital_receipt_id}`;
    return true;
  }
  if (msg.status !== "failed" && (RANK[next] ?? 0) <= (RANK[msg.status] ?? 0)) return true; // statuses can arrive out of order
  await sql`update messages set status = ${next}, updated_at = now(),
      sent_at = coalesce(sent_at, ${when}),
      delivered_at = ${next === "delivered" || next === "read" ? sql`coalesce(delivered_at, ${when})` : sql`delivered_at`},
      read_at = ${next === "read" ? sql`coalesce(read_at, ${when})` : sql`read_at`},
      failed_at = null, error = null, error_code = null
    where id = ${msg.id}`;
  return true;
}

// ---------------------------------------------------------------- consent
export async function hasConsent(phone: string, channel: Channel) {
  const [c] = await sql`select 1 from contact_consents where phone = ${phone} and channel = ${channel} and withdrawn_at is null`;
  return !!c;
}

export async function recordConsent(ctx: Ctx, phone: string, channel: Channel, ref: { sale_id?: number | null; customer_id?: number | null; source?: "pos" | "backoffice" }) {
  await sql`insert into contact_consents (phone, channel, customer_id, sale_id, source, given_by)
    values (${phone}, ${channel}, ${ref.customer_id ?? null}, ${ref.sale_id ?? null}, ${ref.source ?? "pos"}, ${ctx.user.id})
    on conflict (phone, channel) do update set withdrawn_at = null, given_at = case when contact_consents.withdrawn_at is null then contact_consents.given_at else now() end,
      given_by = case when contact_consents.withdrawn_at is null then contact_consents.given_by else excluded.given_by end`;
}

// ---------------------------------------------------------------- reading and retrying
function canSee(ctx: Ctx, m: Pick<MessageRow, "branch_id" | "created_by">) {
  if (m.created_by === ctx.user.id) return true;
  return can(ctx.user, "comms.view") && (m.branch_id === null || ctx.user.branchIds.includes(Number(m.branch_id)));
}

/** One message with its delivery history (for the live status on the sale-completed screen). */
export async function getMessage(ctx: Ctx, id: number) {
  const [m] = await sql<MessageRow[]>`select * from messages where id = ${id}`;
  if (!m || !canSee(ctx, m)) throw notFound("Message not found.");
  const events = await sql`select status, detail, created_at from message_events where message_id = ${id} order by id`;
  const { payload: _p, ...rest } = m; void _p;
  return { ...rest, events };
}

/** Sends a failed message again, once: a second retry of the same message returns the first retry. */
export async function retryMessage(ctx: Ctx, id: number) {
  if (!can(ctx.user, "comms.view")) throw forbidden();
  const [m] = await sql<MessageRow[]>`select * from messages where id = ${id}`;
  if (!m || !canSee(ctx, m)) throw notFound("Message not found.");
  if (m.status !== "failed") throw new AppError(409, "NOT_FAILED", "Only failed messages can be sent again.");
  if (m.provider === "click") throw new AppError(409, "NOT_RETRYABLE", "Click-to-send messages are sent by the cashier; open the sale to send it again.");
  const [ok] = await sql`select id from messages where id <> ${id} and channel = ${m.channel} and phone = ${m.phone}
    and sale_id is not distinct from ${m.sale_id} and purpose = ${m.purpose} and created_at > ${m.created_at}
    and status in ('pending','sending','sent','delivered','read') limit 1`;
  if (ok) throw new AppError(409, "ALREADY_SENT", "A newer message to this number for the same sale is already on its way.");
  const row = await enqueueMessage({
    channel: m.channel, provider: m.provider, purpose: m.purpose as EnqueueInput["purpose"], sale_id: m.sale_id, customer_id: m.customer_id, branch_id: m.branch_id,
    digital_receipt_id: m.digital_receipt_id, phone: m.phone, country: m.country, sender: m.sender, template: m.template, body: m.body, payload: m.payload,
    consent: m.consent, created_by: ctx.user.id, idempotency_key: `retry:${m.id}`, retry_of: m.id, max_attempts: m.max_attempts,
  });
  if (row.retry_of === m.id && row.created_by === ctx.user.id) await addEvent(m.id, "retried", `Sent again as message #${row.id}`);
  await auditCtx(ctx, { action: "message.retry", entity: "message", entityId: m.id, after: { new_id: row.id } });
  return row;
}

/** Messages of one sale, newest first, with their events. */
export async function saleMessages(saleId: number) {
  const rows = await sql<{ id: number; channel: Channel; provider: string; purpose: string; phone: string; status: MessageStatus; error: string | null; attempts: number;
    created_at: string; sent_at: string | null; delivered_at: string | null; read_at: string | null; failed_at: string | null; sent_by: string | null }[]>`select m.id, m.channel, m.provider, m.purpose, m.phone, m.status, m.error, m.attempts, m.created_at, m.sent_at, m.delivered_at, m.read_at, m.failed_at,
      u.name as sent_by from messages m left join users u on u.id = m.created_by where m.sale_id = ${saleId} order by m.id desc`;
  const events = rows.length ? await sql<{ message_id: number; status: string; detail: string | null; created_at: string }[]>`select message_id, status, detail, created_at from message_events where message_id in ${sql(rows.map((r) => r.id))} order by id` : [];
  return rows.map((r) => ({ ...r, events: events.filter((e) => e.message_id === r.id) }));
}

// ---------------------------------------------------------------- communication log
export interface MessageLogQuery {
  q?: string | null; from?: string | null; to?: string | null; branch?: number | null; channel?: string | null; status?: string | null;
  provider?: string | null; page?: number; per?: number;
}
export interface MessageLogRow {
  id: number; created_at: string; channel: Channel; provider: string; purpose: string; status: MessageStatus; phone: string;
  error: string | null; error_code: string | null; attempts: number; retry_of: number | null; sale_id: number | null; invoice_no: string | null;
  customer_name: string | null; branch_name: string | null; sent_by: string | null; sent_at: string | null; delivered_at: string | null; read_at: string | null; failed_at: string | null;
  retried: boolean;
}

/** v1.6: every customer message, filtered; branches limited to the user's own. */
export async function listMessages(ctx: Ctx, q: MessageLogQuery) {
  if (!can(ctx.user, "comms.view")) throw forbidden();
  const per = Math.min(5000, Math.max(1, q.per ?? 25));
  const page = Math.max(1, q.page ?? 1);
  const branches = q.branch ? (ctx.user.branchIds.includes(q.branch) ? [q.branch] : [-1]) : ctx.user.branchIds;
  const text = (q.q ?? "").trim();
  const digits = text.replace(/\D/g, "");
  const like = `%${text}%`;
  const date = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const from = date(q.from), to = date(q.to);
  const channel = q.channel === "whatsapp" || q.channel === "sms" ? q.channel : null;
  const status = q.status && Object.keys(RANK).concat(["failed", "cancelled"]).includes(q.status) ? q.status : null;
  const provider = q.provider && /^[a-z]{2,20}$/.test(q.provider) ? q.provider : null;
  const where = sql`(m.branch_id in ${sql(branches.length ? branches : [-1])} or (m.branch_id is null and ${can(ctx.user, "comms.credentials")}))
    and (${from}::date is null or m.created_at >= ${from}::date) and (${to}::date is null or m.created_at < ${to}::date + 1)
    and (${channel}::text is null or m.channel = ${channel}) and (${status}::text is null or m.status = ${status})
    and (${provider}::text is null or m.provider = ${provider})
    and (${text || null}::text is null or s.invoice_no ilike ${like} or c.name ilike ${like} or (${digits.length >= 3} and m.phone like ${"%" + digits + "%"}))`;
  const rows = await sql<(MessageLogRow & { total_count: number })[]>`
    select m.id, m.created_at, m.channel, m.provider, m.purpose, m.status, m.phone, m.error, m.error_code, m.attempts, m.retry_of, m.sale_id,
      s.invoice_no, c.name as customer_name, b.name as branch_name, u.name as sent_by, m.sent_at, m.delivered_at, m.read_at, m.failed_at,
      exists (select 1 from messages r where r.retry_of = m.id) as retried, count(*) over() as total_count
    from messages m left join sales s on s.id = m.sale_id left join customers c on c.id = coalesce(m.customer_id, s.customer_id)
      left join branches b on b.id = m.branch_id left join users u on u.id = m.created_by
    where ${where} order by m.created_at desc, m.id desc limit ${per} offset ${(page - 1) * per}`;
  const sums = await sql<{ status: string; n: number }[]>`select m.status, count(*)::int as n from messages m left join sales s on s.id = m.sale_id
    left join customers c on c.id = coalesce(m.customer_id, s.customer_id) where ${where} group by m.status`;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return {
    rows: rows.map(({ total_count: _t, ...r }) => { void _t; return r; }),
    total, page, per, pages: Math.max(1, Math.ceil(total / per)),
    summary: Object.fromEntries(sums.map((x) => [x.status, x.n])) as Record<string, number>,
  };
}
