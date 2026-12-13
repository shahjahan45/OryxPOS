import type { CurrencyFmt } from "@/lib/format";

/** Everything the bill designer controls. Stored in settings group "receipt". */
export interface ReceiptDesign {
  paper: "58mm" | "80mm";
  thermal_template: "classic" | "compact" | "modern" | "elegant" | "market";
  invoice_template: "standard" | "modern";
  /** What the POS prints after a sale. */
  pos_format: "thermal" | "a5" | "a4";
  font_size: number;            // thermal base size in px (10–15)
  font_family: "mono" | "sans";
  margin_mm: number;            // thermal side margins (0–8)
  header_align: "center" | "left";
  line_spacing: "compact" | "normal" | "relaxed";
  title: string;                // thermal title, e.g. "SALES RECEIPT" (empty = none)
  invoice_title: string;        // A4/A5 title, empty = "TAX INVOICE"
  header_text: string;
  footer_text: string;
  return_policy: string;
  notes: string;
  payment_info: string;         // bank details etc. (A4/A5)
  show_logo: boolean; logo_width_pct: number;
  show_business_name: boolean; show_branch: boolean; show_address: boolean; show_phone: boolean; show_email: boolean; show_tax_number: boolean;
  show_cashier: boolean; show_customer: boolean; show_salesperson: boolean; show_register: boolean;
  show_sku: boolean; show_item_discount: boolean; show_tax_breakdown: boolean;
  show_barcode: boolean; show_qr: boolean; qr_text: string;
  show_amount_in_words: boolean; show_savings: boolean; show_item_count: boolean; show_signature: boolean;
  /** Promotion printed under the barcode / QR code (offer, coupon, event). */
  show_promo: boolean; promo_title: string; promo_text: string; promo_style: "coupon" | "inverted" | "plain";
  /** One line such as "@mystore · www.mystore.lk", printed at the very bottom. */
  social_text: string;
  auto_print: boolean;
}

export const DESIGN_DEFAULTS: ReceiptDesign = {
  paper: "80mm", thermal_template: "elegant", invoice_template: "standard", pos_format: "thermal",
  font_size: 12, font_family: "mono", margin_mm: 2, header_align: "center", line_spacing: "normal",
  title: "", invoice_title: "", header_text: "", footer_text: "Thank you for shopping with us!", return_policy: "", notes: "", payment_info: "",
  show_logo: true, logo_width_pct: 50,
  show_business_name: true, show_branch: true, show_address: true, show_phone: true, show_email: false, show_tax_number: true,
  show_cashier: true, show_customer: true, show_salesperson: true, show_register: true,
  show_sku: false, show_item_discount: true, show_tax_breakdown: true,
  show_barcode: true, show_qr: false, qr_text: "",
  show_amount_in_words: true, show_savings: true, show_item_count: true, show_signature: false,
  show_promo: false, promo_title: "", promo_text: "", promo_style: "coupon", social_text: "",
  auto_print: true,
};

/** amount = qty × unit price as printed (lines add up to the subtotal; discounts and tax follow in the totals). */
export interface ReceiptLine { name: string; sku: string; barcode?: string | null; qty: number; unit_price: number; discount: number; tax_rate: number; tax: number; total: number; amount: number }
export interface ReceiptPayment { method: string; amount: number; tendered: number; currency_code: string | null; foreign_amount: number | null }

/** A sale, already converted to the bill currency and with all labels resolved. */
export interface ReceiptData {
  business: { name: string; legal_name: string; address: string; phone: string; email: string; website: string; tax_number: string; logo_url: string };
  branch: { name: string; address: string; phone: string; email: string; tax_number: string; header: string; footer: string };
  sale: {
    id: number; invoice_no: string; created_at: string; status: string; payment_status: string; payment_status_label: string;
    cashier: string; salesperson: string | null; register: string | null; offline_receipt_no: string | null; due_date: string | null; note: string | null;
    tax_inclusive: boolean;
    customer: { name: string; phone: string | null; address: string | null; tax_id: string | null; is_walk_in: boolean };
  };
  currency: CurrencyFmt;
  /** Set when the bill is in another currency than the books. */
  fx: { code: string; rate: number; main: CurrencyFmt; main_total: number } | null;
  items: ReceiptLine[];
  taxes: { rate: number; taxable: number; tax: number }[];
  totals: { subtotal: number; discount: number; tax: number; rounding: number; total: number; paid: number; change: number; balance: number; returned: number; item_count: number };
  payments: ReceiptPayment[];
  tax_label: string;
  timezone: string;
  is_copy: boolean;
  amount_in_words: string;
  labels: Record<string, string>;
}

/** Translate a receipt label with {placeholders}. */
export function label(d: ReceiptData, key: string, vars?: Record<string, string | number>) {
  let s = d.labels[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Rate wording for the bill: "1 USD = 300 LKR" rather than "1 LKR = 0.00333333 USD". */
export function rateVars(fx: NonNullable<ReceiptData["fx"]>) {
  const r = (v: number) => Number(v.toFixed(v >= 100 ? 2 : v >= 1 ? 4 : 6));
  return fx.rate >= 1
    ? { code: fx.code, rate: r(fx.rate), main: fx.main.code }
    : { code: fx.main.code, rate: r(1 / fx.rate), main: fx.code };
}
