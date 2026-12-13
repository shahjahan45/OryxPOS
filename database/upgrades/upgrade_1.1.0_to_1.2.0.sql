-- ---------------------------------------------------------------------------
-- POS upgrade 1.1.0 -> 1.2.0
-- Bill currency on sales, currency formats and presets (LKR, QAR, SAR, AED, USD),
-- receipt printers, uploaded files (logo), branch details, user profile fields.
-- Safe on a 1.1.0 database with data: only adds columns, tables and rows.
-- ---------------------------------------------------------------------------
BEGIN;

-- ---------------------------------------------------------------- currencies
ALTER TABLE currencies ADD COLUMN IF NOT EXISTS symbol_position varchar(6) NOT NULL DEFAULT 'before'
  CHECK (symbol_position IN ('before','after'));
ALTER TABLE currencies ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0;

-- Preset currencies requested for the business. Rates are expressed in the CURRENT main
-- currency (1 unit = rate x main currency), derived from approximate USD cross rates when the
-- main currency is one of these five; otherwise they are added inactive with rate 1 and must be
-- set by an administrator before use. Existing rows are never changed.
WITH per_usd(code, name, symbol, per_usd, sort_order) AS (VALUES
    ('LKR', 'Sri Lankan Rupee', 'Rs', 300.00::numeric, 1),
    ('QAR', 'Qatari Riyal',     'QR', 3.64::numeric,   2),
    ('SAR', 'Saudi Riyal',      'SR', 3.75::numeric,   3),
    ('AED', 'UAE Dirham',       'AED', 3.6725::numeric, 4),
    ('USD', 'US Dollar',        '$',  1.00::numeric,   5)),
  main AS (SELECT upper(coalesce((SELECT value->>'code' FROM settings WHERE key = 'currency'), 'USD')) AS code),
  main_rate AS (SELECT p.per_usd FROM per_usd p, main m WHERE p.code = m.code)
INSERT INTO currencies (code, name, symbol, decimals, rate, is_active, sort_order, symbol_position)
SELECT p.code, p.name, p.symbol, 2,
       CASE WHEN (SELECT per_usd FROM main_rate) IS NULL THEN 1 ELSE round((SELECT per_usd FROM main_rate) / p.per_usd, 8) END,
       false, p.sort_order, 'before'
FROM per_usd p
WHERE p.code <> (SELECT code FROM main)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------- bill (document) currency on sales
-- All existing amount columns stay in the main currency (the books). A sale billed in another
-- currency also keeps the customer-facing figures in that currency.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS currency_code varchar(3);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_subtotal numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_discount_total numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_tax_total numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_rounding numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_grand_total numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_paid_total numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_change_total numeric(18,4);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS doc_balance_due numeric(18,4);
CREATE INDEX IF NOT EXISTS sales_currency_idx ON sales(currency_code) WHERE currency_code IS NOT NULL;

ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS doc_unit_price numeric(18,4);
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS doc_discount_amount numeric(18,4);
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS doc_tax_amount numeric(18,4);
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS doc_line_total numeric(18,4);

-- ---------------------------------------------------------------- branches
ALTER TABLE branches ADD COLUMN IF NOT EXISTS tax_number varchar(60);
ALTER TABLE branches ADD COLUMN IF NOT EXISTS manager_name varchar(120);
ALTER TABLE branches ADD COLUMN IF NOT EXISTS receipt_header text;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS receipt_footer text;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS default_currency varchar(3);

-- ---------------------------------------------------------------- users (profile)
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone varchar(40);
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------- uploaded files (logo)
CREATE TABLE IF NOT EXISTS app_files (
  id          bigserial PRIMARY KEY,
  kind        varchar(30) NOT NULL,
  mime        varchar(60) NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp','image/gif')),
  size_bytes  int NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1048576),
  data        bytea NOT NULL,
  uploaded_by bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- receipt printers
CREATE TABLE IF NOT EXISTS printers (
  id              bigserial PRIMARY KEY,
  branch_id       bigint NOT NULL REFERENCES branches(id),
  name            varchar(80) NOT NULL,
  connection      varchar(20) NOT NULL CHECK (connection IN ('browser','network','windows_share','usb','serial')),
  address         varchar(200),            -- IP/host for network, \\host\share for windows_share
  port            int CHECK (port IS NULL OR port BETWEEN 1 AND 65535),
  paper           varchar(6) NOT NULL DEFAULT '80mm' CHECK (paper IN ('58mm','80mm')),
  chars_per_line  int NOT NULL DEFAULT 48 CHECK (chars_per_line BETWEEN 24 AND 64),
  cut             boolean NOT NULL DEFAULT true,
  open_drawer     boolean NOT NULL DEFAULT false,
  print_logo      boolean NOT NULL DEFAULT true,
  baud_rate       int,
  is_default      boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE INDEX IF NOT EXISTS printers_branch_idx ON printers(branch_id) WHERE deleted_at IS NULL;
ALTER TABLE registers ADD COLUMN IF NOT EXISTS printer_id bigint REFERENCES printers(id);

-- ---------------------------------------------------------------- receipt prints: A5 and direct (ESC/POS) printing
ALTER TABLE receipt_prints DROP CONSTRAINT IF EXISTS receipt_prints_format_check;
ALTER TABLE receipt_prints ADD CONSTRAINT receipt_prints_format_check CHECK (format IN ('thermal','a4','a5','escpos','pdf'));

-- ---------------------------------------------------------------- settings defaults
-- Receipt design keys are merged into the existing "receipt" group (existing values win).
UPDATE settings SET value = '{
  "thermal_template": "classic", "invoice_template": "standard", "pos_format": "thermal",
  "font_size": 12, "font_family": "mono", "margin_mm": 2, "header_align": "center", "line_spacing": "normal",
  "title": "", "invoice_title": "", "return_policy": "", "notes": "", "payment_info": "",
  "show_business_name": true, "show_branch": true, "show_address": true, "show_phone": true, "show_email": false,
  "show_tax_number": true, "show_cashier": true, "show_customer": true, "show_salesperson": true, "show_register": true,
  "show_sku": false, "show_item_discount": true, "show_qr": false, "qr_text": "", "show_amount_in_words": true,
  "show_savings": true, "show_item_count": true, "show_signature": false, "logo_width_pct": 50
}'::jsonb || value WHERE key = 'receipt';

INSERT INTO schema_migrations (version) VALUES ('1.2.0');
COMMIT;
