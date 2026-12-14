export interface CatProduct {
  id: number; name: string; sku: string; barcode: string | null; price: number; tax_rate: number; category_id: number | null;
  image_url: string | null; track_stock: boolean; stock: number; unit: string; allow_decimal: boolean; brand: string | null;
  /** v1.7: prices at other price levels { levelId: price }. */
  level_prices?: Record<string, number> | null;
}
export interface CatCustomer { id: number; code: string; name: string; phone: string | null; balance: number; credit_limit: number; is_walk_in: boolean; price_level_id?: number | null }
export interface CatPriceLevel { id: number; name: string; is_default: boolean }
export interface CatMethod { id: number; code: string; name: string; type: string }
export interface CatRegister {
  id: number; name: string; session_id: number | null; session_user_id: number | null; session_user: string | null; printer_id?: number | null;
  invoice_printer_id?: number | null; label_printer_id?: number | null; pos_mode?: "standard" | "supermarket";
}
export interface CatPrinter {
  id: number; name: string; connection: "browser" | "network" | "windows_share" | "usb" | "serial"; address: string | null; port: number | null;
  paper: "58mm" | "80mm" | "a4" | "a5" | "label"; chars_per_line: number; cut: boolean; open_drawer: boolean; print_logo: boolean; baud_rate: number | null; is_default: boolean;
  purpose?: "receipt" | "invoice" | "label"; copies?: number; auto_print?: boolean | null; template?: string | null; label_width_mm?: number | null; label_height_mm?: number | null;
}
export interface Catalog {
  products: CatProduct[];
  categories: { id: number; name: string; parent_id: number | null }[];
  methods: CatMethod[];
  customers: CatCustomer[];
  registers: CatRegister[];
  salespeople: { id: number; name: string }[];
  currencies?: import("./pos-dialogs").CatCurrency[];
  printers?: CatPrinter[];
  price_levels?: CatPriceLevel[];
  branch: { id: number; name: string; code: string; address: string | null; phone: string | null; default_currency?: string | null };
  settings: {
    currency: import("@/lib/format").CurrencyFmt;
    tax: { prices_include_tax: boolean; tax_label: string };
    pos: {
      allow_negative_stock: boolean; default_discount_limit_pct: number; cash_rounding: number;
      default_mode?: "standard" | "supermarket"; scan_sound?: boolean; require_approval_to_remove?: boolean; show_product_images?: boolean; bill_preview?: boolean;
    };
    barcode?: { scale_enabled: boolean };
    receipt: { auto_print: boolean; paper: "58mm" | "80mm"; footer_text: string; header_text: string; pos_format?: "thermal" | "a5" | "a4"; thermal_template?: string };
    business: { name: string; address: string; phone: string; tax_number: string };
    email_receipts?: boolean;
    digital_receipt?: DigitalReceiptCfg;
  };
  generated_at: string;
  messages?: Record<string, string>;
}
export interface CartLine {
  product_id: number; name: string; sku: string; barcode?: string | null; price: number; tax_rate: number; qty: number; unit: string; allow_decimal: boolean;
  discount_type: "percent" | "fixed" | null; discount_value: number; track_stock: boolean; stock: number;
  /** v1.7: the product's normal price and its prices at other levels; `price` is the one in use. */
  base_price?: number; level_prices?: Record<string, number> | null;
}
export interface Cart {
  lines: CartLine[];
  customer_id: number | null;
  salesperson_id: number | null;
  cart_discount_type: "percent" | "fixed" | null;
  cart_discount_value: number;
  discount_reason: string;
  note: string;
  /** Bill currency (null = main currency). */
  currency_code?: string | null;
  /** v1.7: price level of the bill (null = default prices). */
  price_level_id?: number | null;
  /** v1.7: the quotation this bill completes. */
  quotation_id?: number | null; quotation_no?: string | null;
}
export const emptyCart = (currency_code?: string | null): Cart => ({ lines: [], customer_id: null, salesperson_id: null, cart_discount_type: null, cart_discount_value: 0, discount_reason: "", note: "", currency_code });

export interface QueuedSale {
  client_uuid: string;
  payload: Record<string, unknown>;
  offline_receipt_no: string;
  created_at: string;
  total: number;
  attempts: number;
  last_error?: string;
  failed?: boolean;
}

/** v1.5: digital bill settings sent to the till. */
export interface DigitalReceiptCfg {
  enabled: boolean; ask_after_sale: boolean; default_receipt: "paper" | "digital" | "both"; country: string;
  whatsapp_mode: "click" | "api"; whatsapp_open: "auto" | "app" | "web";
  /** v1.6: the cashier confirms the customer agreed before the first message to a number. */
  require_consent?: boolean;
  /** v1.6: SMS through the branch's gateway (Text.lk or Ooredoo). */
  sms?: { enabled: boolean; ready: boolean; gateway: string | null } | null;
}
/** v1.5: the receipt the customer chose on the payment screen. */
export interface ReceiptChoice { mode: "paper" | "digital" | "both"; phone: string }

/** v1.7: a line's price at a price level (its own price there, else the normal price). */
export function priceAt(l: { base_price?: number; price: number; level_prices?: Record<string, number> | null }, levelId: number | null | undefined) {
  const base = l.base_price ?? l.price;
  if (!levelId) return base;
  const v = l.level_prices?.[String(levelId)];
  return v === undefined || v === null ? base : Number(v);
}
/** v1.7: reprices every line of a cart for a price level (lines keep their own discounts). */
export function repriceCart(c: Cart, levelId: number | null, toShown: (v: number) => number = (v) => v): Cart {
  return { ...c, price_level_id: levelId, lines: c.lines.map((l) => (l.base_price === undefined ? l : { ...l, price: toShown(priceAt(l, levelId)) })) };
}
