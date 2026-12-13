import { sql, type Tx } from "./db";
import { DESIGN_DEFAULTS, type ReceiptDesign } from "@/lib/receipt/types";

export interface BusinessSettings {
  name: string; legal_name: string; address: string; phone: string; email: string;
  website: string; tax_number: string; timezone: string; logo_url: string;
}
export interface CurrencySettings {
  code: string; symbol: string; decimals: number; symbol_position: "before" | "after";
  thousand_separator: string; decimal_separator: string;
}
export interface TaxSettings { prices_include_tax: boolean; tax_label: string }
export interface PosSettings {
  allow_negative_stock: boolean; default_discount_limit_pct: number; cash_rounding: number;
  require_customer_for_credit: boolean; session_idle_minutes: number; allow_pin_login: boolean;
  /** v1.4: which till a register opens when it has no own choice. */
  default_mode: "standard" | "supermarket";
  /** v1.4: short beep on every scan (and a low tone for an unknown barcode). */
  scan_sound: boolean;
  /** v1.4: removing a scanned item or cancelling a bill needs pos.void_line or a manager's approval. */
  require_approval_to_remove: boolean;
  /** v1.4: show product pictures in the supermarket search results. */
  show_product_images: boolean;
}
/** v1.4: barcodes printed by weighing scales (EAN-13 starting with 2): prefix + item code + weight or price + check digit. */
export interface BarcodeSettings {
  scale_enabled: boolean; scale_prefixes: string; scale_item_digits: number; scale_value: "weight" | "price"; scale_decimals: number;
}
/** v1.5: digital (paperless) bills sent to the customer's mobile on WhatsApp. */
export interface DigitalReceiptSettings {
  enabled: boolean;
  /** Show the "Send digital bill" box after every completed sale. */
  ask_after_sale: boolean;
  /** Receipt choice preselected on the payment screen. */
  default_receipt: "paper" | "digital" | "both";
  /** ISO country for mobile numbers typed without a country code (QA, LK, SA, AE …). */
  country: string;
  /** click: the till opens WhatsApp with the bill typed in, the cashier presses Send. api: sent automatically through the WhatsApp Business (Cloud) API. */
  whatsapp_mode: "click" | "api";
  /** Click-to-send opens wa.me (auto), the WhatsApp desktop app, or WhatsApp Web. */
  whatsapp_open: "auto" | "app" | "web";
  include_items: boolean;
  /** Days the customer's bill link keeps working. */
  link_days: number;
  /** Address of this OryxPOS that customers' phones can reach (https://…). Empty: no link, the bill is sent as text. */
  public_url: string;
  /** Save the number on the selected customer when they have none. */
  save_phone: boolean;
  message: string;
  api_phone_number_id: string; api_template: string; api_language: string;
}
export type ReceiptSettings = ReceiptDesign;
export interface InventorySettings { valuation_method: "weighted_average"; near_expiry_days: number }
export interface CommissionSettings { enabled: boolean; default_pct: number; basis: "net_sales" | "gross_profit" }
export interface SecuritySettings { require_2fa_for_admins: boolean }
export interface EmailSettings { from_name: string; from_email: string; send_receipts: boolean }
export interface LocaleSettings { language: string; direction: "ltr" | "rtl"; overrides: Record<string, string> }

export interface AllSettings {
  business: BusinessSettings; currency: CurrencySettings; tax: TaxSettings; pos: PosSettings;
  receipt: ReceiptSettings; inventory: InventorySettings; barcode: BarcodeSettings; digital_receipt: DigitalReceiptSettings;
  commission: CommissionSettings; security: SecuritySettings; email: EmailSettings; locale: LocaleSettings;
}

export const SETTING_DEFAULTS: AllSettings = {
  business: { name: "My Store", legal_name: "", address: "", phone: "", email: "", website: "", tax_number: "", timezone: "UTC", logo_url: "" },
  currency: { code: "USD", symbol: "$", decimals: 2, symbol_position: "before", thousand_separator: ",", decimal_separator: "." },
  tax: { prices_include_tax: false, tax_label: "Tax" },
  pos: { allow_negative_stock: false, default_discount_limit_pct: 10, cash_rounding: 0, require_customer_for_credit: true, session_idle_minutes: 480, allow_pin_login: true,
    default_mode: "standard", scan_sound: true, require_approval_to_remove: false, show_product_images: false },
  receipt: { ...DESIGN_DEFAULTS },
  inventory: { valuation_method: "weighted_average", near_expiry_days: 30 },
  barcode: { scale_enabled: false, scale_prefixes: "20,21,22,23,24,25,26,27,28,29", scale_item_digits: 5, scale_value: "weight", scale_decimals: 3 },
  digital_receipt: {
    enabled: true, ask_after_sale: true, default_receipt: "paper", country: "QA", whatsapp_mode: "click", whatsapp_open: "auto",
    include_items: true, link_days: 90, public_url: "", save_phone: true,
    message: "Thank you for shopping at {store}!\nBill {invoice} · {date}\n\n{items}\n\n*Total {total}*\n{payments}\n{link}\nYour digital bill saves paper. Thank you for going green!",
    api_phone_number_id: "", api_template: "digital_bill", api_language: "en",
  },
  commission: { enabled: false, default_pct: 0, basis: "net_sales" },
  security: { require_2fa_for_admins: false },
  email: { from_name: "", from_email: "", send_receipts: true },
  locale: { language: "en", direction: "ltr", overrides: {} },
};

export async function getSettings(tx: Tx = sql): Promise<AllSettings> {
  const rows = await tx<{ key: string; value: Record<string, unknown> }[]>`select key, value from settings`;
  const out = structuredClone(SETTING_DEFAULTS) as unknown as Record<string, Record<string, unknown>>;
  for (const r of rows) {
    if (r.key in out) out[r.key] = { ...out[r.key], ...r.value };
  }
  return out as unknown as AllSettings;
}

/** Today's date (YYYY-MM-DD) in the business time zone. */
export function businessToday(s: AllSettings) {
  return new Date().toLocaleDateString("en-CA", { timeZone: s.business.timezone || "UTC" });
}

/** Translator for customer-facing texts: built-in English plus the overrides from Settings > Language. */
export async function getT(s?: AllSettings) {
  const { makeT } = await import("@/lib/i18n/messages");
  const settings = s ?? (await getSettings());
  return makeT(settings.locale.overrides ?? {});
}
