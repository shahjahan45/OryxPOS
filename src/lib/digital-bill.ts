import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import type { ReceiptData } from "@/lib/receipt/types";
import { formatDateTime, formatMoney, formatQty } from "@/lib/format";

/**
 * v1.5 digital (paperless) bills: shared helpers for the till, the server and the tests.
 * Phone numbers are stored as international digits without "+" (e.g. 97455123456), which is
 * the form WhatsApp links and the WhatsApp Business API both expect.
 */
export function normalizeMobile(raw: string, country: string): { ok: true; digits: string; display: string } | { ok: false; message: string } {
  const s = (raw ?? "").trim();
  if (!s) return { ok: false, message: "Enter the customer's mobile number." };
  if (/[^\d\s()+.\-/]/.test(s)) return { ok: false, message: "Use digits only, e.g. 5512 3456 or +974 5512 3456." };
  // "00" is the international prefix in Qatar, Sri Lanka and most of the region
  const input = s.replace(/^\s*00/, "+");
  const n = parsePhoneNumberFromString(input, (country || "QA").toUpperCase() as CountryCode);
  if (!n || !n.isValid()) return { ok: false, message: "This is not a valid mobile number. Add the country code (+94 …) for a number from another country." };
  const type = n.getType();
  if (type && type !== "MOBILE" && type !== "FIXED_LINE_OR_MOBILE") return { ok: false, message: "This looks like a landline. WhatsApp needs a mobile number." };
  return { ok: true, digits: n.number.slice(1), display: n.formatInternational() };
}

/** Pretty form of stored digits, for lists. */
export function displayMobile(digits: string) {
  const n = parsePhoneNumberFromString("+" + digits);
  return n ? n.formatInternational() : "+" + digits;
}

const MAX_ITEMS = 40;

/** The bill as WhatsApp text (WhatsApp shows *bold*). Placeholders: {store} {branch} {invoice} {date} {items} {total} {payments} {link} {customer}. */
export function billMessage(d: ReceiptData, template: string, opts: { link: string | null; includeItems: boolean }) {
  const f = (n: number) => formatMoney(n, d.currency);
  const lines: string[] = [];
  if (opts.includeItems) {
    // like the printed receipt: quantity x price = amount, discount on its own; tax is shown once in the totals
    for (const it of d.items.slice(0, MAX_ITEMS)) lines.push(`${it.name}\n   ${formatQty(it.qty)} x ${f(it.unit_price)} = ${f(it.amount)}${it.discount > 0 ? `  (discount -${f(it.discount)})` : ""}`);
    if (d.items.length > MAX_ITEMS) lines.push(`… and ${d.items.length - MAX_ITEMS} more items${opts.link ? " (see the link)" : ""}`);
    lines.push("");
    lines.push(`Subtotal: ${f(d.totals.subtotal)}`);
    if (d.totals.discount > 0) lines.push(`Discount: -${f(d.totals.discount)}`);
    if (d.totals.tax > 0) lines.push(`${d.tax_label}: ${f(d.totals.tax)}`);
  } else {
    lines.push(`${d.totals.item_count} items`);
  }
  const pays = d.payments.map((p) => `${p.method}: ${f(p.amount)}`);
  if (d.totals.change > 0) pays.push(`Change: ${f(d.totals.change)}`);
  if (d.totals.balance > 0) pays.push(`Balance due: ${f(d.totals.balance)}`);
  const vars: Record<string, string> = {
    store: d.business.name, branch: d.branch.name, invoice: d.sale.invoice_no,
    date: formatDateTime(d.sale.created_at, d.timezone), items: lines.join("\n").trim(), total: f(d.totals.total),
    payments: pays.join("\n"), link: opts.link ? `View or download your bill: ${opts.link}` : "",
    customer: d.sale.customer.is_walk_in ? "" : d.sale.customer.name,
  };
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, v);
  if (d.sale.status === "voided") out = "*VOIDED*\n" + out;
  // drop the blank lines left by empty placeholders, keep single blank lines between blocks
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Link that opens WhatsApp with the message typed in, addressed to the customer. */
export function whatsappUrl(digits: string, text: string, open: "auto" | "app" | "web" = "auto") {
  const t = encodeURIComponent(text);
  if (open === "app") return `whatsapp://send?phone=${digits}&text=${t}`;
  if (open === "web") return `https://web.whatsapp.com/send?phone=${digits}&text=${t}`;
  return `https://wa.me/${digits}?text=${t}`;
}

/** True when customers' phones on the internet could open this address (not localhost or a private network). */
export function isPublicBase(url: string) {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".lan") || h === "::1" || h === "[::1]") return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    return u.protocol === "https:" || u.protocol === "http:";
  } catch { return false; }
}

/** v1.6: short SMS text from a template. {link} is the bare address (SMS has no room for a label). */
export function smsMessage(d: ReceiptData, template: string, opts: { link: string | null; amount?: number | null }) {
  const f = (n: number) => formatMoney(n, d.currency);
  const vars: Record<string, string> = {
    store: d.business.name, branch: d.branch.name, invoice: d.sale.invoice_no, date: formatDateTime(d.sale.created_at, d.timezone),
    total: f(d.totals.total), amount: f(opts.amount ?? d.totals.paid), balance: f(d.totals.balance), link: opts.link ?? "",
    customer: d.sale.customer.is_walk_in ? "" : d.sale.customer.name,
  };
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, v);
  if (d.sale.status === "voided") out = "VOIDED: " + out;
  return out.replace(/[ \t]+/g, " ").replace(/\s+([.,])/g, "$1").replace(/\n{2,}/g, "\n").trim();
}

/** Number of SMS parts the text needs (GSM-7: 160/153 chars; Unicode such as Arabic or Sinhala: 70/67). */
export function smsParts(text: string) {
  // eslint-disable-next-line no-control-regex
  const gsm = /^[\u0000-\u007f£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà€\n\r]*$/.test(text);
  const len = [...text].length;
  const [one, many] = gsm ? [160, 153] : [70, 67];
  return { unicode: !gsm, length: len, parts: len <= one ? 1 : Math.ceil(len / many) };
}
