import { z } from "zod";

const id = z.coerce.number().int().positive();
const optId = z.union([id, z.null(), z.literal("").transform(() => null)]).optional();
const money = z.coerce.number().min(0).max(1e12);
const qty = z.coerce.number().positive().max(1e9);
const discountType = z.enum(["percent", "fixed"]).nullable().optional();
const trimmed = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v));

export const loginSchema = z.object({
  identifier: trimmed(160).min(1, "Enter your username or email"),
  password: z.string().min(1, "Enter your password").max(200),
  mode: z.enum(["backoffice", "pos"]).default("backoffice"),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1, "Enter your current password"),
  new_password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export const approvalSchema = z
  .object({ username: trimmed(160).min(1), secret: z.string().min(1).max(200) })
  .nullable()
  .optional();

export const checkoutSchema = z.object({
  client_uuid: z.uuid(),
  register_id: optId,
  customer_id: optId,
  salesperson_id: optId,
  lines: z
    .array(
      z.object({
        product_id: id,
        qty,
        unit_price: money.optional(),
        discount_type: discountType,
        discount_value: money.optional().default(0),
      }),
    )
    .min(1, "Cart is empty")
    .max(500),
  cart_discount_type: discountType,
  cart_discount_value: money.optional().default(0),
  discount_reason: optText(300),
  payments: z
    .array(z.object({ method_id: id, amount: money, reference: optText(120), currency_code: optText(3), foreign_amount: money.optional() }))
    .max(10)
    .default([]),
  note: optText(500),
  due_date: optText(10),
  approval: approvalSchema,
  source: z.enum(["online", "offline", "backoffice"]).default("online"),
  offline_receipt_no: optText(60),
  offline_created_at: optText(40),
  /** Bill currency. When set (and not the main currency) unit prices, discounts and the totals shown to the customer are in this currency. */
  currency_code: optText(3),
  /** v1.7: price level of the bill (null = the customer's level, else the default prices). */
  price_level_id: optId,
  /** v1.7: the quotation this sale completes (marked converted). */
  quotation_id: optId,
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/** v1.7: a quotation (price offer) from the till's cart or the back office. */
export const quotationSchema = z.object({
  customer_id: optId,
  customer_name: optText(160),
  customer_phone: optText(40),
  price_level_id: optId,
  valid_days: z.coerce.number().int().min(1).max(365).optional(),
  valid_until: optText(10).refine((v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD"),
  note: optText(500),
  lines: z
    .array(z.object({ product_id: id, qty, discount_type: discountType, discount_value: money.optional().default(0) }))
    .min(1, "Add at least one item")
    .max(500),
  cart_discount_type: discountType,
  cart_discount_value: money.optional().default(0),
});
export type QuotationInput = z.infer<typeof quotationSchema>;

// ---------------------------------------------------------------- v1.7 Phase C: cash & bank
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const amount = z.coerce.number().positive("Enter an amount").max(1e12);
export const voucherSchema = z.object({
  kind: z.enum(["other_income", "owner_capital", "owner_drawing", "adjustment"]),
  account_id: id,
  amount,
  entry_date: day,
  direction: z.union([z.enum(["in", "out"]), z.literal("").transform(() => null), z.null()]).optional(),
  income_category_id: optId,
  party_name: optText(160),
  reference: optText(120),
  note: optText(500),
});
export const moneyTransferSchema = z.object({ from_account_id: id, to_account_id: id, amount, entry_date: day, reference: optText(120), note: optText(500) });
export const chequeSchema = z.object({
  direction: z.enum(["received", "issued"]),
  cheque_no: trimmed(40).min(1, "Enter the cheque number"),
  bank_name: optText(120),
  customer_id: optId,
  supplier_id: optId,
  party_name: optText(160),
  amount,
  issue_date: day,
  due_date: day,
  account_id: optId,
  note: optText(500),
});
export const chequeActionSchema = z.object({
  action: z.enum(["deposit", "clear", "bounce", "cancel"]),
  date: optText(10),
  account_id: optId,
  reason: optText(300),
});
export const assetSchema = z.object({
  name: trimmed(160).min(1, "Name is required"),
  category: trimmed(80).min(1, "Choose a category"),
  purchase_date: day,
  cost: z.coerce.number().min(0).max(1e12),
  salvage_value: z.coerce.number().min(0).max(1e12).optional().default(0),
  useful_life_months: z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().int().min(1, "At least 1 month").max(1200)]).optional(),
  serial_no: optText(80),
  note: optText(500),
  paid_from_account_id: optId,
});
export const disposeAssetSchema = z.object({ disposed_on: day, amount: z.coerce.number().min(0).max(1e12), account_id: optId, note: optText(300) });
export const methodAccountsSchema = z.object({
  defaults: z.record(z.string().regex(/^\d+$/), z.union([id, z.null()])),
  overrides: z.array(z.object({ branch_id: id, method_id: id, account_id: z.union([id, z.null()]) })).max(500).optional(),
});

export const returnSchema = z.object({
  idempotency_key: trimmed(80).min(8),
  items: z
    .array(z.object({ sale_item_id: id, qty, restock: z.boolean().default(true) }))
    .min(1, "Select at least one item to return"),
  reason: trimmed(300).min(2, "Enter a reason"),
  refund_method_id: optId,
  approval: approvalSchema,
});
export type ReturnInput = z.infer<typeof returnSchema>;

export const voidSchema = z.object({ reason: trimmed(300).min(2, "Enter a reason") });

export const salePaymentSchema = z.object({
  method_id: id,
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  reference: optText(120),
});

export const customerPaymentSchema = salePaymentSchema.extend({ note: optText(300) });

export const openRegisterSchema = z.object({ register_id: id, opening_float: money.default(0) });
export const cashMovementSchema = z.object({
  type: z.enum(["in", "out"]),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  reason: trimmed(200).min(2, "Enter a reason"),
});
export const closeRegisterSchema = z.object({
  counted_cash: money,
  denominations: z.record(z.string(), z.coerce.number().int().min(0)).optional().nullable(),
  note: optText(500),
});

export const holdSchema = z.object({
  reference: trimmed(80).min(1, "Enter a reference"),
  register_id: optId,
  payload: z.record(z.string(), z.unknown()),
});

/** v1.7: form fields `price_level_<id>` (price at a level; empty = the normal selling price) become `level_prices`. */
const collectLevelPrices = (v: unknown) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  const o = { ...(v as Record<string, unknown>) };
  const lp: Record<string, unknown> = { ...((o.level_prices as Record<string, unknown> | undefined) ?? {}) };
  for (const k of Object.keys(o)) {
    const mm = /^price_level_(\d+)$/.exec(k);
    if (mm) { lp[mm[1]] = o[k]; delete o[k]; }
  }
  if (Object.keys(lp).length) o.level_prices = lp;
  return o;
};
const levelPrice = z.union([z.literal(""), z.null(), z.coerce.number().min(0, "Cannot be negative").max(1e12)]).transform((v) => (v === "" || v === null ? null : v));

export const productSchema = z.preprocess(collectLevelPrices, z.object({
  level_prices: z.record(z.string().regex(/^\d+$/), levelPrice).optional(),
  name: trimmed(200).min(1, "Name is required"),
  sku: trimmed(60).optional().default(""),
  barcode: optText(64),
  category_id: optId,
  brand_id: optId,
  unit_id: optId,
  tax_rate_id: optId,
  cost_price: money.default(0),
  selling_price: money.default(0),
  track_stock: z.coerce.boolean().default(true),
  min_stock: money.default(0),
  description: optText(2000),
  image_url: optText(500),
  is_active: z.coerce.boolean().default(true),
  opening_stock: money.optional().default(0),
  track_batches: z.coerce.boolean().default(false),
  opening_batch_no: optText(60),
  opening_expiry_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"), z.literal(""), z.null()]).optional().transform((v) => v || null),
  /** Creates a parent product whose variants are sold instead of it. */
  has_variants: z.coerce.boolean().optional(),
  parent_id: optId,
  variant_label: optText(120),
}));
export type ProductInput = z.infer<typeof productSchema>;

export const adjustmentSchema = z.object({
  reason: z.enum(["count_correction", "damage", "expired", "theft", "internal_use", "gift", "opening_stock", "other"]),
  note: optText(500),
  items: z
    .array(z.object({
      product_id: id,
      qty_change: z.coerce.number().refine((v) => v !== 0, "Quantity cannot be zero"),
      batch_id: optId,           // take from / add to this batch (batch-tracked products)
      batch_no: optText(60),     // or a new batch for stock added
      expiry_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"), z.literal(""), z.null()]).optional().transform((v) => v || null),
    }))
    .min(1, "Add at least one product"),
});

export const transferSchema = z.object({
  to_branch_id: id,
  note: optText(500),
  items: z.array(z.object({ product_id: id, qty })).min(1, "Add at least one product"),
});

export const purchaseSchema = z.object({
  supplier_id: id,
  supplier_invoice_no: optText(80),
  purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  due_date: optText(10),
  discount: money.default(0),
  shipping: money.default(0),
  note: optText(500),
  update_selling_price: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        product_id: id,
        qty,
        unit_cost: money,
        tax_rate: z.coerce.number().min(0).max(100).default(0),
        selling_price: money.optional(),
        batch_no: optText(60),
        mfg_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"), z.literal(""), z.null()]).optional().transform((v) => v || null),
        expiry_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"), z.literal(""), z.null()]).optional().transform((v) => v || null),
        po_item_id: optId,
      }),
    )
    .min(1, "Add at least one product"),
  payment: z.object({ method_id: id, amount: money }).nullable().optional(),
  purchase_order_id: optId,
});

export const purchaseOrderSchema = z.object({
  supplier_id: id,
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  expected_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"), z.literal(""), z.null()]).optional().transform((v) => v || null),
  note: optText(500),
  status: z.enum(["draft", "ordered"]).default("draft"),
  items: z.array(z.object({ product_id: id, qty, unit_cost: money, tax_rate: z.coerce.number().min(0).max(100).default(0) })).min(1, "Add at least one product"),
});
export type PurchaseOrderInput = z.infer<typeof purchaseOrderSchema>;

export const currencySchema = z.object({
  code: trimmed(3).min(3, "3-letter ISO code").max(3).toUpperCase(),
  name: trimmed(60).min(1, "Name is required"),
  symbol: trimmed(6).min(1, "Symbol is required"),
  decimals: z.coerce.number().int().min(0).max(3).default(2),
  rate: z.coerce.number().positive("Rate must be greater than zero"),
  is_active: z.coerce.boolean().default(true),
  symbol_position: z.enum(["before", "after"]).default("before"),
});
export type PurchaseInput = z.infer<typeof purchaseSchema>;

export const purchasePaymentSchema = z.object({
  method_id: id,
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  reference: optText(120),
  note: optText(300),
});

export const purchaseReturnSchema = z.object({
  reason: trimmed(300).min(2, "Enter a reason"),
  items: z.array(z.object({ purchase_item_id: id, qty })).min(1, "Select at least one item"),
});

export const expenseSchema = z.object({
  category_id: id,
  method_id: id,
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  tax_amount: money.default(0),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  reference: optText(120),
  note: optText(500),
  /** v1.6: the currency the expense was paid in (empty = main currency); amounts are in that currency. */
  currency_code: z.union([z.string().trim().length(3).transform((v) => v.toUpperCase()), z.literal(""), z.null()]).optional().transform((v) => v || null),
});

export const userSchema = z.object({
  name: trimmed(120).min(1, "Name is required"),
  email: z.email("Enter a valid email").max(160),
  username: trimmed(60).min(3, "At least 3 characters").regex(/^[a-zA-Z0-9._-]+$/, "Letters, numbers, dot, dash, underscore only"),
  role_id: id,
  branch_ids: z.array(id).default([]),
  status: z.enum(["active", "inactive"]).default("active"),
  password: z.string().max(200).optional().default(""),
  pin: z.union([z.string().regex(/^\d{4,8}$/, "PIN must be 4–8 digits"), z.literal("")]).optional().default(""),
  discount_limit_pct: z.union([z.coerce.number().min(0).max(100), z.literal("").transform(() => null), z.null()]).optional(),
  commission_pct: z.union([z.coerce.number().min(0).max(100), z.literal("").transform(() => null), z.null()]).optional(),
  customer_id: optId,
});

export const roleSchema = z.object({
  name: trimmed(60).min(2, "Name is required"),
  description: optText(300),
  permissions: z.array(z.string().max(80)).default([]),
});

export const settingsSchemas = {
  business: z.object({
    name: trimmed(120).min(1, "Business name is required"),
    legal_name: trimmed(160).default(""),
    address: trimmed(500).default(""),
    phone: trimmed(40).default(""),
    email: trimmed(160).default(""),
    website: trimmed(200).default(""),
    tax_number: trimmed(60).default(""),
    timezone: trimmed(60).default("UTC"),
    logo_url: trimmed(500).default(""),
  }),
  currency: z.object({
    code: trimmed(3).min(3, "3-letter ISO code").max(3).toUpperCase(),
    symbol: trimmed(6).min(1),
    decimals: z.coerce.number().int().min(0).max(3),
    symbol_position: z.enum(["before", "after"]),
    thousand_separator: z.string().max(1),
    decimal_separator: z.string().min(1).max(1),
  }),
  tax: z.object({ prices_include_tax: z.coerce.boolean(), tax_label: trimmed(30).min(1) }),
  pos: z.object({
    allow_negative_stock: z.coerce.boolean(),
    default_discount_limit_pct: z.coerce.number().min(0).max(100),
    cash_rounding: z.coerce.number().min(0).max(100),
    require_customer_for_credit: z.coerce.boolean(),
    session_idle_minutes: z.coerce.number().int().min(5).max(1440),
    allow_pin_login: z.coerce.boolean().default(true),
    default_mode: z.enum(["standard", "supermarket"]).default("standard"),
    scan_sound: z.coerce.boolean().default(true),
    require_approval_to_remove: z.coerce.boolean().default(false),
    show_product_images: z.coerce.boolean().default(false),
    bill_preview: z.coerce.boolean().default(true),
  }),
  barcode: z.object({
    scale_enabled: z.coerce.boolean().default(false),
    scale_prefixes: trimmed(60).regex(/^\s*\d{1,3}(\s*,\s*\d{1,3})*\s*$/, "Enter prefixes as numbers separated by commas, e.g. 20,21,22").default("20,21,22,23,24,25,26,27,28,29"),
    scale_item_digits: z.coerce.number().int().min(4).max(6).default(5),
    scale_value: z.enum(["weight", "price"]).default("weight"),
    scale_decimals: z.coerce.number().int().min(0).max(3).default(3),
  }),
  digital_receipt: z.object({
    enabled: z.coerce.boolean().default(true),
    ask_after_sale: z.coerce.boolean().default(true),
    default_receipt: z.enum(["paper", "digital", "both"]).default("paper"),
    country: trimmed(2).toUpperCase().regex(/^[A-Z]{2}$/, "Choose a country").default("QA"),
    whatsapp_mode: z.enum(["click", "api"]).default("click"),
    whatsapp_open: z.enum(["auto", "app", "web"]).default("auto"),
    include_items: z.coerce.boolean().default(true),
    link_days: z.coerce.number().int().min(1).max(3650).default(90),
    public_url: trimmed(200).refine((v) => v === "" || /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(v), "Enter the full address, e.g. https://pos.myshop.com").transform((v) => v.replace(/\/+$/, "")).default(""),
    save_phone: z.coerce.boolean().default(true),
    message: z.string().trim().min(1, "Enter the message").max(1500).default(""),
    api_phone_number_id: trimmed(40).regex(/^\d*$/, "Digits only (from WhatsApp Manager > API setup)").default(""),
    api_template: trimmed(100).regex(/^[a-z0-9_]*$/, "Template names use lower-case letters, digits and _").default("digital_bill"),
    api_language: trimmed(10).regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "e.g. en, en_US, ar").default("en"),
    api_version: trimmed(8).regex(/^v\d{2}\.\d$/, "e.g. v26.0").default("v26.0"),
    waba_id: trimmed(40).regex(/^\d*$/, "Digits only (from WhatsApp Manager)").default(""),
    require_consent: z.coerce.boolean().default(true),
  }).superRefine((v, c) => {
    if (v.whatsapp_mode === "api" && !v.api_phone_number_id) c.addIssue({ code: "custom", path: ["api_phone_number_id"], message: "Needed for automatic sending" });
    if (v.whatsapp_mode === "api" && !v.api_template) c.addIssue({ code: "custom", path: ["api_template"], message: "Needed for automatic sending" });
  }),
  sms: z.object({
    enabled: z.coerce.boolean().default(false),
    routes: z.record(z.string().regex(/^[A-Z]{2}$/), z.enum(["textlk", "ooredoo"])).default({ LK: "textlk", QA: "ooredoo" }),
    override_gateway: z.enum(["", "textlk", "ooredoo"]).default(""),
    check_number_country: z.coerce.boolean().default(true),
    textlk_sender_id: trimmed(11).refine((v) => v === "" || /^[A-Za-z0-9 ]{1,11}$/.test(v) || /^\+?\d{6,15}$/.test(v), "Up to 11 letters/digits, or a phone number").default(""),
    ooredoo_sender_name: trimmed(11).refine((v) => v === "" || /^[A-Za-z0-9 ]{1,11}$/.test(v), "Up to 11 letters or digits").default(""),
    ooredoo_country_code: trimmed(2).toUpperCase().regex(/^[A-Z]{2}$/, "e.g. QA").default("QA"),
    max_attempts: z.coerce.number().int().min(1).max(5).default(3),
    templates: z.object({
      invoice: z.string().trim().min(1).max(480), payment: z.string().trim().min(1).max(480),
      order: z.string().trim().min(1).max(480), transaction: z.string().trim().min(1).max(480),
    }),
  }),
  exchange_rates: z.object({
    auto_update: z.coerce.boolean().default(false),
    provider: z.enum(["exchangerate-api-open"]).default("exchangerate-api-open"),
    interval_hours: z.coerce.number().int().min(6, "At least 6 hours (the service updates once a day)").max(168).default(24),
    max_change_percent: z.coerce.number().min(0).max(100).default(15),
  }),
  receipt: z.object({
    paper: z.enum(["58mm", "80mm"]),
    thermal_template: z.enum(["classic", "compact", "modern", "elegant", "market"]).default("elegant"),
    invoice_template: z.enum(["standard", "modern"]).default("standard"),
    pos_format: z.enum(["thermal", "a5", "a4"]).default("thermal"),
    font_size: z.coerce.number().int().min(9).max(16).default(12),
    font_family: z.enum(["mono", "sans"]).default("mono"),
    margin_mm: z.coerce.number().min(0).max(8).default(2),
    header_align: z.enum(["center", "left"]).default("center"),
    line_spacing: z.enum(["compact", "normal", "relaxed"]).default("normal"),
    title: trimmed(40).default(""),
    invoice_title: trimmed(40).default(""),
    header_text: trimmed(300).default(""),
    footer_text: trimmed(300).default(""),
    return_policy: trimmed(400).default(""),
    notes: trimmed(400).default(""),
    payment_info: trimmed(400).default(""),
    show_logo: z.coerce.boolean(), logo_width_pct: z.coerce.number().int().min(20).max(100).default(50),
    show_business_name: z.coerce.boolean().default(true), show_branch: z.coerce.boolean().default(true), show_address: z.coerce.boolean().default(true),
    show_phone: z.coerce.boolean().default(true), show_email: z.coerce.boolean().default(false), show_tax_number: z.coerce.boolean().default(true),
    show_cashier: z.coerce.boolean().default(true), show_customer: z.coerce.boolean().default(true), show_salesperson: z.coerce.boolean().default(true),
    show_register: z.coerce.boolean().default(true), show_sku: z.coerce.boolean().default(false), show_item_discount: z.coerce.boolean().default(true),
    show_tax_breakdown: z.coerce.boolean(), show_barcode: z.coerce.boolean(), show_qr: z.coerce.boolean().default(false), qr_text: trimmed(300).default(""),
    show_amount_in_words: z.coerce.boolean().default(true), show_savings: z.coerce.boolean().default(true), show_item_count: z.coerce.boolean().default(true),
    show_signature: z.coerce.boolean().default(false),
    show_promo: z.coerce.boolean().default(false), promo_title: trimmed(40).default(""), promo_text: trimmed(300).default(""),
    promo_style: z.enum(["coupon", "inverted", "plain"]).default("coupon"), social_text: trimmed(120).default(""),
    auto_print: z.coerce.boolean(),
  }),
  inventory: z.object({
    valuation_method: z.literal("weighted_average"),
    near_expiry_days: z.coerce.number().int().min(1).max(365),
  }),
  commission: z.object({
    enabled: z.coerce.boolean(),
    default_pct: z.coerce.number().min(0).max(100),
    basis: z.enum(["net_sales", "gross_profit"]),
  }),
  security: z.object({ require_2fa_for_admins: z.coerce.boolean() }),
  email: z.object({
    from_name: trimmed(120).default(""),
    from_email: z.union([z.email("Enter a valid email"), z.literal("")]).default(""),
    send_receipts: z.coerce.boolean(),
  }),
  locale: z.object({
    language: z.string().min(2).max(10),
    direction: z.enum(["ltr", "rtl"]).default("ltr"),
    overrides: z.record(z.string().max(80), z.string().max(500)).default({}),
  }),
} as const;

/** v1.7: a logged customer contact (call, visit…) and/or a planned follow-up. */
export const FOLLOWUP_KINDS = ["call", "visit", "whatsapp", "sms", "email", "meeting", "other"] as const;
const optDay = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"), z.null(), z.literal("").transform(() => null)]).optional();
export const followupSchema = z.object({
  kind: z.enum(FOLLOWUP_KINDS).default("call"),
  subject: z.string().trim().min(1, "Write what it is about").max(160),
  note: optText(2000),
  /** "log": it already happened (visit history); "plan": a follow-up to do on due_date. */
  mode: z.enum(["log", "plan"]).default("plan"),
  due_date: optDay,
  assigned_to: optId,
}).superRefine((v, c) => { if (v.mode === "plan" && !v.due_date) c.addIssue({ code: "custom", path: ["due_date"], message: "Choose when to follow up" }); });
export type FollowupInput = z.infer<typeof followupSchema>;
export const followupActionSchema = z.object({
  action: z.enum(["done", "cancel", "reopen"]),
  outcome: optText(2000),
  next_date: optDay,
  next_subject: optText(160),
});
