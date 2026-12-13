import { sql } from "../db";
import { can, type Ctx } from "../auth";
import { forbidden, notFound } from "../errors";
import { auditCtx } from "../audit";
import { getSettings, getT } from "../settings";
import { emailLayout, emailTable, esc, sendMail } from "../email";
import { getSale } from "./sales";
import { getPurchaseOrder } from "./purchase-orders";
import { customerLedger, supplierLedger, statement } from "./statements";
import { formatDate, formatDateTime, formatMoney, formatQty } from "@/lib/format";

/** Emails a sale receipt (invoice) to the customer or any address. */
export async function emailReceipt(ctx: Ctx, saleId: number, to: string) {
  if (!can(ctx.user, "sales.view") && !can(ctx.user, "sales.view_own") && !can(ctx.user, "pos.sell")) throw forbidden();
  const { sale, items, payments } = await getSale(ctx, saleId);
  const s = await getSettings();
  const f = (n: unknown) => formatMoney(Number(n), s.currency);
  const tz = s.business.timezone || "UTC";
  const t = await getT(s);
  const rows = items.map((i) => [i.name, formatQty(i.qty), f(i.unit_price), f(i.line_total)]);
  const pay = payments.map((p) => [p.method_name + (p.currency_code ? ` (${p.currency_code} ${Number(p.foreign_amount)})` : ""), f(p.amount)]);
  const body = `
<p>${esc(t("receipt.invoice"))} <b>${esc(sale.invoice_no)}</b> · ${esc(formatDateTime(sale.created_at, tz))}<br>${esc(sale.branch_name)}${sale.is_walk_in ? "" : ` · ${esc(t("receipt.customer"))}: ${esc(sale.customer_name)}`}</p>
${sale.status === "voided" ? `<p style="color:#b91c1c;font-weight:bold">${esc(t("receipt.voided"))}</p>` : ""}
${emailTable([t("receipt.item"), t("receipt.qty"), t("receipt.unit_price"), t("receipt.amount")], rows, [1, 2, 3])}
<table role="presentation" width="100%" style="margin-top:12px;font-size:13px">
<tr><td>${esc(t("receipt.subtotal"))}</td><td align="right">${esc(f(sale.subtotal))}</td></tr>
${Number(sale.discount_total) > 0 ? `<tr><td>${esc(t("receipt.discount"))}</td><td align="right">−${esc(f(sale.discount_total))}</td></tr>` : ""}
<tr><td>${esc(s.tax.tax_label)}</td><td align="right">${esc(f(sale.tax_total))}</td></tr>
<tr><td style="font-weight:bold;font-size:15px">${esc(t("receipt.total"))}</td><td align="right" style="font-weight:bold;font-size:15px">${esc(f(sale.grand_total))}</td></tr>
${pay.map(([m, a]) => `<tr><td style="color:#475569">${esc(t("receipt.paid"))} · ${esc(m)}</td><td align="right" style="color:#475569">${esc(a)}</td></tr>`).join("")}
${Number(sale.balance_due) > 0 ? `<tr><td style="color:#b45309;font-weight:bold">${esc(t("receipt.balance_due"))}</td><td align="right" style="color:#b45309;font-weight:bold">${esc(f(sale.balance_due))}</td></tr>` : ""}
</table>
${s.receipt.footer_text ? `<p style="margin-top:16px;color:#475569">${esc(s.receipt.footer_text)}</p>` : ""}`;
  const text = [`Invoice ${sale.invoice_no}`, ...items.map((i) => `${i.name} x${formatQty(i.qty)}  ${f(i.line_total)}`), `Total ${f(sale.grand_total)}`].join("\n");
  await sendMail({ to, subject: `${t("pos.receipt")} ${sale.invoice_no} · ${s.business.name}`, html: emailLayout(s.business.name, `${t("pos.receipt")} ${sale.invoice_no}`, body), text, kind: "receipt", refId: saleId, userId: ctx.user.id });
  await auditCtx(ctx, { action: "sale.email", entity: "sale", entityId: saleId, after: { to } });
  return { sent: true };
}

/** Emails a customer or supplier account statement for a period. */
export async function emailStatement(ctx: Ctx, kind: "customer" | "supplier", id: number, to: string, from: string | null, until: string | null) {
  if (!can(ctx.user, kind === "customer" ? "customers.view" : "suppliers.view")) throw forbidden();
  const [party] = kind === "customer" ? await sql`select * from customers where id = ${id}` : await sql`select * from suppliers where id = ${id}`;
  if (!party) throw notFound();
  const s = await getSettings();
  const f = (n: number) => formatMoney(n, s.currency);
  const tz = s.business.timezone || "UTC";
  const fromD = from ?? "2000-01-01", toD = until ?? new Date().toISOString().slice(0, 10);
  const st = statement(kind === "customer" ? await customerLedger(id) : await supplierLedger(id), fromD, toD, kind === "customer" ? 1 : -1);
  const rows = [["", "Opening balance", "", "", f(st.opening)], ...st.lines.map((l) => [formatDate(l.date, tz), `${l.type} ${l.ref}`, l.debit ? f(l.debit) : "", l.credit ? f(l.credit) : "", f(l.balance ?? 0)])];
  const body = `<p>${esc(party.name)} (${esc(party.code)})<br>Period ${esc(formatDate(fromD))} – ${esc(formatDate(toD))}</p>
${emailTable(["Date", "Details", "Debit", "Credit", "Balance"], rows, [2, 3, 4])}
<p style="margin-top:12px;font-size:15px"><b>Closing balance: ${esc(f(st.closing))}</b></p>`;
  const text = `Statement for ${party.name}\nOpening ${f(st.opening)}\nClosing ${f(st.closing)}`;
  await sendMail({ to, subject: `Account statement from ${s.business.name}`, html: emailLayout(s.business.name, "Account statement", body), text, kind: `${kind}_statement`, refId: id, userId: ctx.user.id });
  await auditCtx(ctx, { action: `${kind}.statement_email`, entity: kind, entityId: id, after: { to, from: fromD, to_date: toD } });
  return { sent: true };
}

/** Emails a purchase order to the supplier. */
export async function emailPurchaseOrder(ctx: Ctx, id: number, to: string) {
  const po = await getPurchaseOrder(ctx, id);
  const s = await getSettings();
  const f = (n: unknown) => formatMoney(Number(n), s.currency);
  const rows = po.items.map((i) => [i.name, i.sku, `${formatQty(i.qty)} ${i.unit}`, f(i.unit_cost), f(Number(i.qty) * Number(i.unit_cost) * (1 + Number(i.tax_rate) / 100))]);
  const body = `<p>Purchase order <b>${esc(po.ref_no)}</b> · ${esc(formatDate(po.order_day))}${po.expected_day ? `<br>Please deliver by <b>${esc(formatDate(po.expected_day))}</b>` : ""}<br>
Deliver to: ${esc(po.branch_name)}${po.branch_address ? `, ${esc(po.branch_address)}` : ""}</p>
${emailTable(["Item", "SKU", "Qty", "Unit cost", "Amount"], rows, [2, 3, 4])}
<p style="margin-top:12px">Subtotal ${esc(f(po.subtotal))} · Tax ${esc(f(po.tax_total))}<br><b style="font-size:15px">Total ${esc(f(po.grand_total))}</b></p>
${po.note ? `<p style="color:#475569;white-space:pre-line">${esc(po.note)}</p>` : ""}`;
  const text = [`Purchase order ${po.ref_no}`, ...po.items.map((i) => `${i.name} (${i.sku}) x${formatQty(i.qty)}`), `Total ${f(po.grand_total)}`].join("\n");
  await sendMail({ to, subject: `Purchase order ${po.ref_no} from ${s.business.name}`, html: emailLayout(s.business.name, `Purchase order ${po.ref_no}`, body), text, kind: "purchase_order", refId: id, userId: ctx.user.id });
  await auditCtx(ctx, { action: "purchase_order.email", entity: "purchase_order", entityId: id, after: { to } });
  return { sent: true };
}
