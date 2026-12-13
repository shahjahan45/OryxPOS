import { sql } from "../db";
import type { Ctx } from "../auth";
import { getSettings, type AllSettings } from "../settings";
import { getSale } from "./sales";
import { EN, makeT } from "@/lib/i18n/messages";
import { amountInWords, titleCase, type CurrencyFmt } from "@/lib/format";
import type { ReceiptData, ReceiptDesign } from "@/lib/receipt/types";

/** Line amount as printed: quantity × unit price (before discounts; tax as in the shelf price). Lines add up to the subtotal. */
function withAmount(_inclusive: boolean, l: Omit<ReceiptData["items"][number], "amount">) {
  return { ...l, amount: Number((l.qty * l.unit_price).toFixed(4)) };
}

/** All receipt.* and status.* labels with the shop's own wording applied (Settings > Language / Bill designer). */
export function receiptLabels(s: AllSettings) {
  const t = makeT(s.locale.overrides ?? {});
  const out: Record<string, string> = {};
  for (const k of Object.keys(EN)) if (k.startsWith("receipt.") || k.startsWith("status.")) out[k] = t(k as never);
  return out;
}

/**
 * The customer-facing view of a sale: in the bill currency when the sale was billed in another
 * currency, otherwise in the main currency. Used by the print pages, the POS preview and ESC/POS printing.
 */
export async function getReceiptData(ctx: Ctx | null, saleId: number): Promise<{ data: ReceiptData; design: ReceiptDesign }> {
  const { sale, items, payments, returns, printCount } = await getSale(ctx, saleId);
  const s = await getSettings();
  const [branch] = await sql`select name, address, phone, email, tax_number, receipt_header, receipt_footer from branches where id = ${sale.branch_id}`;
  const main = s.currency;
  let currency: CurrencyFmt = main;
  let fx: ReceiptData["fx"] = null;
  const billed = !!sale.currency_code && sale.doc_grand_total != null;
  if (billed) {
    const [c] = await sql`select code, symbol, decimals, symbol_position from currencies where code = ${sale.currency_code}`;
    currency = { ...main, code: sale.currency_code, symbol: c?.symbol ?? sale.currency_code, decimals: Number(c?.decimals ?? 2), symbol_position: c?.symbol_position ?? "before" };
    fx = { code: sale.currency_code, rate: Number(sale.fx_rate), main, main_total: Number(sale.grand_total) };
  }
  const n = (v: unknown) => Number(v ?? 0);
  const ids = [...new Set(items.map((it) => Number(it.product_id)).filter((x) => x > 0))];
  const codes = new Map((ids.length ? await sql`select id, barcode from products where id in ${sql(ids)}` : []).map((p) => [Number(p.id), (p.barcode as string | null) ?? null]));
  const lines = items.map((it) => withAmount(!!sale.tax_inclusive, {
    name: it.name, sku: it.sku, barcode: codes.get(Number(it.product_id)) ?? null, qty: n(it.qty),
    unit_price: billed ? n(it.doc_unit_price) : n(it.unit_price),
    discount: billed ? n(it.doc_discount_amount) : n(it.discount_amount) + n(it.cart_discount_share),
    tax_rate: n(it.tax_rate),
    tax: billed ? n(it.doc_tax_amount) : n(it.tax_amount),
    total: billed ? n(it.doc_line_total) : n(it.line_total),
  }));
  const taxMap = new Map<number, { taxable: number; tax: number }>();
  for (const l of lines) {
    const cur = taxMap.get(l.tax_rate) ?? { taxable: 0, tax: 0 };
    cur.tax += l.tax;
    cur.taxable += l.total - l.tax; // line totals include tax in both tax modes
    taxMap.set(l.tax_rate, cur);
  }
  // amounts that only exist in the main currency are shown converted at this bill's own ratio
  const ratio = billed && n(sale.grand_total) > 0 ? n(sale.doc_grand_total) / n(sale.grand_total) : 1;
  const conv = (v: unknown) => (billed ? Number((n(v) * ratio).toFixed(currency.decimals)) : n(v));
  const total = billed ? n(sale.doc_grand_total) : n(sale.grand_total);
  const labels = receiptLabels(s);
  const data: ReceiptData = {
    business: {
      name: s.business.name, legal_name: s.business.legal_name, address: s.business.address, phone: s.business.phone, email: s.business.email,
      website: s.business.website, tax_number: s.business.tax_number, logo_url: s.business.logo_url,
    },
    branch: {
      name: branch?.name ?? "", address: branch?.address ?? "", phone: branch?.phone ?? "", email: branch?.email ?? "", tax_number: branch?.tax_number ?? "",
      header: branch?.receipt_header ?? "", footer: branch?.receipt_footer ?? "",
    },
    sale: {
      id: Number(sale.id), invoice_no: sale.invoice_no, created_at: new Date(sale.created_at).toISOString(), status: sale.status,
      payment_status: sale.payment_status, payment_status_label: labels[`status.${sale.payment_status}`] ?? titleCase(sale.payment_status),
      cashier: sale.cashier_name, salesperson: sale.salesperson_name ?? null, register: sale.register_name ?? null,
      offline_receipt_no: sale.offline_receipt_no ?? null, due_date: sale.due_date ? String(sale.due_date).slice(0, 10) : null, note: sale.note ?? null,
      tax_inclusive: !!sale.tax_inclusive,
      customer: { name: sale.customer_name, phone: sale.customer_phone ?? null, address: sale.customer_address ?? null, tax_id: sale.customer_tax_id ?? null, is_walk_in: !!sale.is_walk_in },
    },
    currency, fx,
    items: lines,
    taxes: [...taxMap.entries()].sort((a, b) => a[0] - b[0]).map(([rate, v]) => ({ rate, taxable: Number(v.taxable.toFixed(currency.decimals)), tax: Number(v.tax.toFixed(currency.decimals)) })),
    totals: {
      subtotal: billed ? n(sale.doc_subtotal) : n(sale.subtotal),
      discount: billed ? n(sale.doc_discount_total) : n(sale.discount_total),
      tax: billed ? n(sale.doc_tax_total) : n(sale.tax_total),
      rounding: billed ? n(sale.doc_rounding) : n(sale.rounding),
      total,
      paid: billed ? n(sale.doc_paid_total) : n(sale.paid_total),
      change: billed ? n(sale.doc_change_total) : n(sale.change_total),
      balance: billed ? conv(sale.balance_due) : n(sale.balance_due),
      returned: conv(sale.returned_total),
      item_count: lines.reduce((a, l) => a + l.qty, 0),
    },
    payments: payments.map((p) => ({
      method: p.method_name,
      amount: conv(p.amount),
      tendered: p.currency_code && billed && p.currency_code === sale.currency_code ? n(p.foreign_amount) : conv(p.tendered ?? p.amount),
      currency_code: p.currency_code && p.currency_code !== sale.currency_code ? p.currency_code : null,
      foreign_amount: p.currency_code && p.currency_code !== sale.currency_code ? n(p.foreign_amount) : null,
    })),
    tax_label: s.tax.tax_label,
    timezone: s.business.timezone || "UTC",
    is_copy: printCount > 0,
    amount_in_words: `${amountInWords(total, currency.decimals)} ${currency.code}`,
    labels,
  };
  void returns;
  return { data, design: s.receipt };
}

/** A realistic example bill for the bill designer preview and printer test pages (nothing is saved). */
export async function sampleReceiptData(branchId: number, cashier: string): Promise<{ data: ReceiptData; design: ReceiptDesign }> {
  const s = await getSettings();
  const [branch] = await sql`select name, address, phone, email, tax_number, receipt_header, receipt_footer from branches where id = ${branchId}`;
  const [tr] = await sql`select rate from tax_rates where is_active and rate > 0 order by id limit 1`;
  const rate = Number(tr?.rate ?? 10);
  const inclusive = !!s.tax.prices_include_tax;
  const raw = [
    { name: "Fresh milk 1L", sku: "MLK-001", barcode: "4791234500017", qty: 2, unit_price: 1.25, discount: 0 },
    { name: "Basmati rice 5kg", sku: "RCE-005", barcode: "4791234500024", qty: 1, unit_price: 12.9, discount: 1 },
    { name: "Dish soap 750ml", sku: "SOP-750", barcode: "4791234500031", qty: 3, unit_price: 2.4, discount: 0 },
  ];
  const lines = raw.map((l) => {
    const net = l.qty * l.unit_price - l.discount;
    const tax = inclusive ? net - net / (1 + rate / 100) : net * (rate / 100);
    const total = inclusive ? net : net + tax;
    return { ...l, tax_rate: rate, tax: Number(tax.toFixed(2)), total: Number(total.toFixed(2)), amount: Number((l.qty * l.unit_price).toFixed(2)) };
  });
  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  const discount = lines.reduce((a, l) => a + l.discount, 0);
  const tax = lines.reduce((a, l) => a + l.tax, 0);
  const total = Number(lines.reduce((a, l) => a + l.total, 0).toFixed(2));
  const paid = Math.ceil(total / 5) * 5;
  const labels = receiptLabels(s);
  return {
    design: s.receipt,
    data: {
      business: { name: s.business.name, legal_name: s.business.legal_name, address: s.business.address, phone: s.business.phone, email: s.business.email, website: s.business.website, tax_number: s.business.tax_number, logo_url: s.business.logo_url },
      branch: { name: branch?.name ?? "", address: branch?.address ?? "", phone: branch?.phone ?? "", email: branch?.email ?? "", tax_number: branch?.tax_number ?? "", header: branch?.receipt_header ?? "", footer: branch?.receipt_footer ?? "" },
      sale: {
        id: 0, invoice_no: "INV-000123", created_at: new Date().toISOString(), status: "completed", payment_status: "paid", payment_status_label: labels["status.paid"] ?? "Paid",
        cashier, salesperson: "Sam", register: "Register 1", offline_receipt_no: null, due_date: null, note: null, tax_inclusive: inclusive,
        customer: { name: "Walk-in customer", phone: null, address: null, tax_id: null, is_walk_in: true },
      },
      currency: s.currency, fx: null, items: lines,
      taxes: rate ? [{ rate, taxable: Number((total - tax).toFixed(2)), tax: Number(tax.toFixed(2)) }] : [],
      totals: { subtotal, discount, tax: Number(tax.toFixed(2)), rounding: 0, total, paid, change: Number((paid - total).toFixed(2)), balance: 0, returned: 0, item_count: lines.reduce((a, l) => a + l.qty, 0) },
      payments: [{ method: "Cash", amount: total, tendered: paid, currency_code: null, foreign_amount: null }],
      tax_label: s.tax.tax_label, timezone: s.business.timezone || "UTC", is_copy: false,
      amount_in_words: `${amountInWords(total, s.currency.decimals)} ${s.currency.code}`, labels,
    },
  };
}
