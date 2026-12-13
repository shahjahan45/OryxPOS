import nodemailer, { type Transporter } from "nodemailer";
import { sql } from "./db";
import { AppError } from "./errors";
import { getSettings } from "./settings";

/**
 * Outgoing email over SMTP (configured with SMTP_* environment variables).
 * SMTP_HOST=log keeps messages in the email log without sending (demo / tests).
 * Every attempt is written to email_log (Settings > Email shows it).
 */
let transporter: Transporter | null = null;
let lastHost = "";

export function emailConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

function transport(): Transporter {
  const host = process.env.SMTP_HOST ?? "";
  if (!host) throw new AppError(503, "EMAIL_NOT_CONFIGURED", "Email is not set up. Add the SMTP settings to the server's .env file (see docs/INSTALLATION.md).");
  if (transporter && lastHost === host) return transporter;
  lastHost = host;
  transporter = host === "log"
    ? nodemailer.createTransport({ jsonTransport: true })
    : nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
      });
  return transporter;
}

export interface MailInput { to: string; subject: string; html: string; text: string; kind: string; refId?: number | null; userId?: number | null }

export async function sendMail(m: MailInput) {
  const to = m.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new AppError(422, "VALIDATION_ERROR", "Enter a valid email address.", [{ path: "to", message: "Invalid email" }]);
  const s = await getSettings();
  const fromEmail = s.email.from_email || process.env.SMTP_FROM || s.business.email;
  if (!fromEmail) throw new AppError(503, "EMAIL_NOT_CONFIGURED", "Set a sender address in Settings > Email.");
  const t = transport();
  try {
    await t.sendMail({ from: { name: s.email.from_name || s.business.name, address: fromEmail }, to, subject: m.subject, html: m.html, text: m.text });
    await sql`insert into email_log (to_address, subject, kind, ref_id, status, user_id) values (${to}, ${m.subject}, ${m.kind}, ${m.refId ?? null}, 'sent', ${m.userId ?? null})`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`insert into email_log (to_address, subject, kind, ref_id, status, error, user_id) values (${to}, ${m.subject}, ${m.kind}, ${m.refId ?? null}, 'failed', ${msg.slice(0, 500)}, ${m.userId ?? null})`;
    throw new AppError(502, "EMAIL_FAILED", `The email could not be sent: ${msg}`);
  }
}

// ------------------------------------------------------------------ simple, client-safe HTML
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailLayout(business: string, title: string, body: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:8px;border:1px solid #e2e8f0">
<tr><td style="padding:20px 24px;border-bottom:1px solid #e2e8f0"><div style="font-size:16px;font-weight:bold">${esc(business)}</div><div style="font-size:20px;font-weight:bold;margin-top:6px">${esc(title)}</div></td></tr>
<tr><td style="padding:20px 24px;font-size:14px;line-height:1.5">${body}</td></tr>
</table></td></tr></table></body></html>`;
}

export function emailTable(head: string[], rows: (string | number)[][], alignRight: number[] = []) {
  const td = (v: string | number, i: number, th = false) =>
    `<${th ? "th" : "td"} style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:${alignRight.includes(i) ? "right" : "left"};${th ? "font-size:12px;color:#475569" : ""}">${esc(v)}</${th ? "th" : "td"}>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
<tr>${head.map((h, i) => td(h, i, true)).join("")}</tr>${rows.map((r) => `<tr>${r.map((v, i) => td(v, i)).join("")}</tr>`).join("")}</table>`;
}
