import PDFDocument from "pdfkit";
import { formatDateTime, formatMoney, formatQty, type CurrencyFmt } from "@/lib/format";
import { label, rateVars, type ReceiptData, type ReceiptDesign } from "@/lib/receipt/types";

/** Helvetica (built into every PDF reader) covers Latin-1 only; anything else is replaced. */
const safe = (s: string | null | undefined) => (s ?? "").replace(/[−]/g, "-").replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, "?");
const fmtSafe = (c: CurrencyFmt): CurrencyFmt => (/^[\x20-\x7e\xa0-\xff]+$/.test(c.symbol) ? c : { ...c, symbol: c.code + " " });

/** Builds a real (text, searchable) A4 or A5 PDF of an invoice. */
export function invoicePdf(d: ReceiptData, s: ReceiptDesign, size: "a4" | "a5", logo?: Buffer | null): Promise<Buffer> {
  const a5 = size === "a5";
  const doc = new PDFDocument({ size: a5 ? "A5" : "A4", margin: a5 ? 28 : 42, info: { Title: `${d.sale.invoice_no}`, Author: safe(d.business.name) } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const c = fmtSafe(d.currency);
  const money = (n: number) => safe(formatMoney(n, c));
  const L = (k: string, v?: Record<string, string | number>) => safe(label(d, k, v));
  const base = a5 ? 8 : 9.5;
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const modern = s.invoice_template === "modern";
  const accent = "#1d4ed8";
  const gray = "#475569";

  if (modern) doc.rect(0, 0, doc.page.width, 6).fill(accent);
  let y = doc.page.margins.top;
  // header left
  if (s.show_logo && logo) {
    try { doc.image(logo, left, y, { fit: [a5 ? 90 : 130, a5 ? 36 : 52] }); y += a5 ? 40 : 58; } catch { /* unsupported image */ }
  }
  const headerTop = doc.page.margins.top;
  doc.fillColor(modern ? accent : "#0f172a").font("Helvetica-Bold").fontSize(base + 6).text(safe(d.business.legal_name || d.business.name), left, y, { width: width * 0.55 });
  doc.fillColor("#0f172a").font("Helvetica").fontSize(base);
  const addr = d.branch.address || d.business.address;
  const lines = [
    s.show_branch ? d.branch.name : "", s.show_address ? addr : "",
    [s.show_phone ? d.branch.phone || d.business.phone : "", s.show_email ? d.branch.email || d.business.email : "", d.business.website].filter(Boolean).join(" · "),
    s.show_tax_number && (d.branch.tax_number || d.business.tax_number) ? `${label(d, "receipt.tax_reg_no")}: ${d.branch.tax_number || d.business.tax_number}` : "",
  ].filter(Boolean);
  doc.fillColor(gray).text(safe(lines.join("\n")), { width: width * 0.55 });
  const leftBottom = doc.y;
  // header right
  doc.fillColor(modern ? accent : "#0f172a").font("Helvetica-Bold").fontSize(base + 8).text(safe(s.invoice_title) || L("receipt.tax_invoice"), left, headerTop, { width, align: "right" });
  doc.font("Helvetica").fontSize(base).fillColor("#0f172a");
  const meta: [string, string][] = [[L("receipt.invoice_no"), d.sale.invoice_no], [L("receipt.date"), formatDateTime(d.sale.created_at, d.timezone)]];
  if (d.sale.due_date) meta.push([L("receipt.due_date"), d.sale.due_date]);
  if (s.show_cashier) meta.push([L("receipt.cashier"), d.sale.cashier]);
  meta.push([L("receipt.currency"), d.currency.code]);
  if (d.is_copy) meta.push(["", L("receipt.copy")]);
  if (d.sale.status === "voided") meta.push(["", L("receipt.voided")]);
  for (const [k, v] of meta) doc.text(`${k}${k ? ":  " : ""}${safe(v)}`, left, doc.y + 1, { width, align: "right" });
  y = Math.max(leftBottom, doc.y) + 10;
  if (!modern) doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.5).strokeColor("#0f172a").stroke();
  y += 10;
  // bill to
  if (s.show_customer) {
    doc.fillColor(gray).font("Helvetica-Bold").fontSize(base - 1).text(L("receipt.bill_to").toUpperCase(), left, y);
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(base).text(safe(d.sale.customer.name));
    doc.font("Helvetica").fillColor(gray).text(safe([d.sale.customer.address, d.sale.customer.phone, d.sale.customer.tax_id ? `${label(d, "receipt.tax_id")}: ${d.sale.customer.tax_id}` : ""].filter(Boolean).join("\n")));
  }
  doc.fillColor(gray).font("Helvetica-Bold").fontSize(base - 1).text(L("receipt.payment_status").toUpperCase(), left, y, { width, align: "right" });
  doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(base).text(safe(d.sale.payment_status_label), { width, align: "right" });
  y = doc.y + 14;

  // items table
  const cols = [
    { k: "#", w: 0.05, a: "left" as const }, { k: L("receipt.item"), w: s.show_item_discount ? 0.37 : 0.49, a: "left" as const },
    { k: L("receipt.qty"), w: 0.08, a: "right" as const }, { k: L("receipt.unit_price"), w: 0.14, a: "right" as const },
    ...(s.show_item_discount ? [{ k: L("receipt.discount"), w: 0.12, a: "right" as const }] : []),
    { k: safe(d.tax_label), w: 0.08, a: "right" as const }, { k: L("receipt.amount"), w: 0.16, a: "right" as const },
  ];
  const drawRow = (vals: string[], bold: boolean, fill?: string, color = "#0f172a") => {
    const h = Math.max(...vals.map((v, i) => doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(base).heightOfString(v, { width: cols[i].w * width - 8 }))) + 8;
    if (y + h > doc.page.height - doc.page.margins.bottom - 20) { doc.addPage(); y = doc.page.margins.top; }
    if (fill) doc.rect(left, y, width, h).fill(fill);
    let x = left;
    vals.forEach((v, i) => {
      doc.fillColor(color).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(base).text(v, x + 4, y + 4, { width: cols[i].w * width - 8, align: cols[i].a });
      x += cols[i].w * width;
    });
    y += h;
    if (!fill || fill === "#f8fafc") doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor("#e2e8f0").stroke();
  };
  drawRow(cols.map((c) => c.k), true, modern ? accent : "#e2e8f0", modern ? "#ffffff" : "#0f172a");
  d.items.forEach((it, i) => drawRow([
    String(i + 1), safe(it.name + (s.show_sku && it.sku ? `\n${it.sku}` : "")), formatQty(it.qty), money(it.unit_price),
    ...(s.show_item_discount ? [it.discount > 0 ? money(it.discount) : "-"] : []), `${it.tax_rate}%`, money(it.amount),
  ], false, modern && i % 2 ? "#f8fafc" : undefined));

  // totals
  y += 10;
  const tw = a5 ? 170 : 220;
  const tx = left + width - tw;
  const totalRow = (k: string, v: string, bold = false, fill?: string) => {
    if (y > doc.page.height - doc.page.margins.bottom - 30) { doc.addPage(); y = doc.page.margins.top; }
    if (fill) doc.rect(tx - 4, y - 3, tw + 4, base + 10).fill(fill);
    doc.fillColor(fill ? "#ffffff" : bold ? "#0f172a" : gray).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? base + 2 : base).text(k, tx, y, { width: tw / 2 });
    doc.text(v, tx + tw / 2, y, { width: tw / 2 - 2, align: "right" });
    y += bold ? base + 9 : base + 5;
  };
  const totalsTop = y;
  totalRow(L("receipt.subtotal"), money(d.totals.subtotal));
  if (d.totals.discount > 0) totalRow(L("receipt.discount"), "-" + money(d.totals.discount));
  totalRow(safe(d.tax_label), money(d.totals.tax));
  if (d.totals.rounding !== 0) totalRow(L("receipt.rounding"), money(d.totals.rounding));
  totalRow(L("receipt.total"), money(d.totals.total), true, modern ? accent : undefined);
  for (const p of d.payments) totalRow(`${L("receipt.paid")} · ${safe(p.method)}`, money(p.amount));
  if (d.totals.returned > 0) totalRow(L("receipt.returned"), "-" + money(d.totals.returned));
  totalRow(L("receipt.balance_due"), money(d.totals.balance), true);
  // left side under the table
  let ly = totalsTop;
  doc.fontSize(base).font("Helvetica").fillColor(gray);
  const note = (text: string) => { doc.text(safe(text), left, ly, { width: width - tw - 24 }); ly = doc.y + 4; };
  if (s.show_tax_breakdown) for (const t of d.taxes) note(`${d.tax_label} ${t.rate}%: ${L("receipt.taxable")} ${money(t.taxable)} · ${d.tax_label} ${money(t.tax)}`);
  if (s.show_amount_in_words) note(`${label(d, "receipt.amount_in_words")}: ${d.amount_in_words}`);
  if (d.fx) note(`${label(d, "receipt.exchange_rate", rateVars(d.fx))} · ${label(d, "receipt.main_total", { code: d.fx.main.code })}: ${formatMoney(d.fx.main_total, fmtSafe(d.fx.main))}`);
  if (s.payment_info) { doc.font("Helvetica-Bold").fillColor("#0f172a").text(L("receipt.payment_info"), left, ly); ly = doc.y; doc.font("Helvetica").fillColor(gray); note(s.payment_info); }
  y = Math.max(y, ly) + 16;
  if (d.sale.note || s.notes) { doc.fillColor(gray).text(`${L("receipt.note")}: ${safe([d.sale.note, s.notes].filter(Boolean).join(" · "))}`, left, y, { width }); y = doc.y + 10; }
  if (s.show_signature) {
    y += 30;
    const half = (width - 40) / 2;
    [L("receipt.customer_signature"), L("receipt.signature")].forEach((t, i) => {
      const x = left + i * (half + 40);
      doc.moveTo(x, y).lineTo(x + half, y).lineWidth(0.8).strokeColor("#0f172a").stroke();
      doc.fillColor(gray).fontSize(base - 1).text(t, x, y + 3, { width: half, align: "center" });
    });
    y += 24;
  }
  const footer = [s.return_policy, d.branch.footer, s.footer_text].filter(Boolean).join("\n");
  if (footer) {
    y += 10;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor("#e2e8f0").stroke();
    doc.fillColor(gray).fontSize(base).text(safe(footer), left, y + 8, { width, align: "center" });
  }
  doc.end();
  return done;
}
