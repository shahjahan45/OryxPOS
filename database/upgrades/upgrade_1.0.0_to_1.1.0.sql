-- =====================================================================
-- POS upgrade 1.0.0 -> 1.1.0
-- Purchase orders, batch/expiry tracking (FEFO), product variants,
-- multi-currency payments, commission rules, two-factor sign-in,
-- email (outbox + password reset), language setting.
-- Safe on a 1.0.0 database with data. Run via `npm run db:migrate`.
-- =====================================================================
BEGIN;

-- ---------------------------------------------------------------- variants
ALTER TABLE products ADD COLUMN IF NOT EXISTS parent_id bigint REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS has_variants boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_label varchar(120);
ALTER TABLE products ADD COLUMN IF NOT EXISTS track_batches boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD CONSTRAINT products_variant_ck CHECK (NOT (has_variants AND parent_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS products_parent_idx ON products(parent_id);

-- ---------------------------------------------------------------- batches / expiry
CREATE TABLE product_batches (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id   bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  branch_id    bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  batch_no     varchar(60) NOT NULL,
  mfg_date     date,
  expiry_date  date,
  quantity     numeric(18,4) NOT NULL DEFAULT 0,
  unit_cost    numeric(18,4) NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, branch_id, batch_no)
);
CREATE INDEX product_batches_fefo_idx ON product_batches(product_id, branch_id, expiry_date);
CREATE INDEX product_batches_expiry_idx ON product_batches(expiry_date) WHERE quantity > 0;

ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS batch_id bigint REFERENCES product_batches(id);
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_type_check CHECK (type IN
  ('opening','sale','sale_return','sale_void','purchase','purchase_return','adjustment','transfer_out','transfer_in','damage','expired'));

ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS batch_no varchar(60);
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS mfg_date date;
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS expiry_date date;
ALTER TABLE stock_adjustment_items ADD COLUMN IF NOT EXISTS batch_id bigint REFERENCES product_batches(id);

-- which batches a sale line / transfer line took stock from (for returns, voids, receipts)
CREATE TABLE stock_allocations (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_type     varchar(30) NOT NULL CHECK (ref_type IN ('sale_item','transfer_item','purchase_return_item','adjustment_item')),
  ref_id       bigint NOT NULL,
  batch_id     bigint NOT NULL REFERENCES product_batches(id),
  qty          numeric(18,4) NOT NULL
);
CREATE INDEX stock_allocations_ref_idx ON stock_allocations(ref_type, ref_id);

-- ---------------------------------------------------------------- purchase orders
CREATE TABLE purchase_orders (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no         varchar(40) NOT NULL UNIQUE,
  supplier_id    bigint NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  branch_id      bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  status         varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ordered','partial','received','cancelled')),
  order_date     date NOT NULL DEFAULT current_date,
  expected_date  date,
  subtotal       numeric(18,4) NOT NULL DEFAULT 0,
  tax_total      numeric(18,4) NOT NULL DEFAULT 0,
  grand_total    numeric(18,4) NOT NULL DEFAULT 0,
  note           text,
  created_by     bigint REFERENCES users(id),
  ordered_at     timestamptz,
  closed_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_orders_supplier_idx ON purchase_orders(supplier_id);
CREATE INDEX purchase_orders_branch_status_idx ON purchase_orders(branch_id, status);
CREATE TRIGGER purchase_orders_updated_at BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE purchase_order_items (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  po_id         bigint NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id    bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty           numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_cost     numeric(18,4) NOT NULL CHECK (unit_cost >= 0),
  tax_rate      numeric(9,4) NOT NULL DEFAULT 0,
  received_qty  numeric(18,4) NOT NULL DEFAULT 0 CHECK (received_qty >= 0)
);
CREATE INDEX purchase_order_items_po_idx ON purchase_order_items(po_id);
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS purchase_order_id bigint REFERENCES purchase_orders(id);
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS po_item_id bigint REFERENCES purchase_order_items(id);

INSERT INTO document_sequences (branch_id, doc_type, prefix)
SELECT id, 'purchase_order', 'PO-' FROM branches ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- multi-currency
CREATE TABLE currencies (
  code            varchar(3) PRIMARY KEY,
  name            varchar(60) NOT NULL,
  symbol          varchar(6) NOT NULL,
  decimals        int NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 3),
  rate            numeric(18,8) NOT NULL CHECK (rate > 0),  -- 1 unit of this currency = rate units of the main currency
  is_active       boolean NOT NULL DEFAULT true,
  updated_by      bigint REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE currency_rate_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        varchar(3) NOT NULL REFERENCES currencies(code) ON DELETE CASCADE,
  rate        numeric(18,8) NOT NULL,
  changed_by  bigint REFERENCES users(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS currency_code varchar(3);
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS foreign_amount numeric(18,4);

-- ---------------------------------------------------------------- commissions
ALTER TABLE users ADD COLUMN IF NOT EXISTS commission_pct numeric(6,3) CHECK (commission_pct IS NULL OR commission_pct BETWEEN 0 AND 100);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS commission_pct numeric(6,3) CHECK (commission_pct IS NULL OR commission_pct BETWEEN 0 AND 100);

-- ---------------------------------------------------------------- two-factor sign-in
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret text;            -- encrypted (AES-256-GCM)
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery jsonb;         -- sha256 hashes of one-time recovery codes
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step bigint;       -- replay protection
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS mfa_pending boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------- email
CREATE TABLE email_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  to_address  varchar(200) NOT NULL,
  subject     varchar(300) NOT NULL,
  kind        varchar(40) NOT NULL,
  ref_id      bigint,
  status      varchar(20) NOT NULL CHECK (status IN ('sent','failed')),
  error       text,
  user_id     bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_log_date_idx ON email_log(created_at DESC);

CREATE TABLE password_resets (
  token_hash  text PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- settings defaults
INSERT INTO settings (key, value) VALUES
  ('commission', '{"enabled": false, "default_pct": 0, "basis": "net_sales"}'),
  ('security', '{"require_2fa_for_admins": false}'),
  ('email', '{"from_name": "", "from_email": "", "send_receipts": true}'),
  ('locale', '{"language": "en", "direction": "ltr", "overrides": {}}')
ON CONFLICT (key) DO NOTHING;

INSERT INTO schema_migrations (version) VALUES ('1.1.0');
COMMIT;
