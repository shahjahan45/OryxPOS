-- =====================================================================
-- OryxPOS — fresh installation schema (PostgreSQL 14+; tested on 16)
-- Version 1.7.0
-- Run once on an empty database:  psql "$DATABASE_URL" -f database/install.sql
-- Then create the first Super Administrator with:  npm run db:admin
-- (base data such as permissions, roles, currency, walk-in customer is
--  inserted at the end of this file; the admin user comes from env vars)
-- =====================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------------
-- Schema version bookkeeping
-- ---------------------------------------------------------------------
CREATE TABLE schema_migrations (
  version     text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Generic updated_at trigger
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- Organization
-- ---------------------------------------------------------------------
CREATE TABLE branches (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        varchar(20)  NOT NULL UNIQUE,
  name        varchar(120) NOT NULL,
  address     text,
  phone       varchar(40),
  email       varchar(160),
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

CREATE TABLE registers (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id   bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  name        varchar(80) NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  UNIQUE (branch_id, name)
);
CREATE INDEX registers_branch_idx ON registers(branch_id);

CREATE TABLE settings (
  key         varchar(60) PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  bigint,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE document_sequences (
  branch_id    bigint NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  doc_type     varchar(30) NOT NULL,
  prefix       varchar(20) NOT NULL,
  next_number  bigint NOT NULL DEFAULT 1 CHECK (next_number > 0),
  padding      int NOT NULL DEFAULT 6 CHECK (padding BETWEEN 1 AND 12),
  PRIMARY KEY (branch_id, doc_type)
);

-- ---------------------------------------------------------------------
-- Identity & access
-- ---------------------------------------------------------------------
CREATE TABLE roles (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         varchar(60) NOT NULL UNIQUE,
  slug         varchar(60) NOT NULL UNIQUE,
  description  text,
  is_system    boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE permissions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key         varchar(80) NOT NULL UNIQUE,
  module      varchar(40) NOT NULL,
  description text NOT NULL
);

CREATE TABLE role_permissions (
  role_id        bigint NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id  bigint NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE customers (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code             varchar(30) NOT NULL UNIQUE,
  name             varchar(160) NOT NULL,
  type             varchar(20) NOT NULL DEFAULT 'individual' CHECK (type IN ('individual','business')),
  phone            varchar(40),
  email            varchar(160),
  address          text,
  tax_id           varchar(60),
  credit_limit     numeric(18,4) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  opening_balance  numeric(18,4) NOT NULL DEFAULT 0,
  balance          numeric(18,4) NOT NULL DEFAULT 0,
  notes            text,
  is_walk_in       boolean NOT NULL DEFAULT false,
  is_active        boolean NOT NULL DEFAULT true,
  created_by       bigint,
  updated_by       bigint,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  deleted_by       bigint
);
CREATE INDEX customers_phone_idx ON customers(phone);
CREATE INDEX customers_email_idx ON customers(lower(email));
CREATE INDEX customers_name_trgm ON customers USING gin (name gin_trgm_ops);

CREATE TABLE users (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                  varchar(120) NOT NULL,
  email                 varchar(160) NOT NULL,
  username              varchar(60)  NOT NULL,
  password_hash         text NOT NULL,
  pin_hash              text,
  role_id               bigint NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  customer_id           bigint REFERENCES customers(id) ON DELETE RESTRICT,
  status                varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  must_change_password  boolean NOT NULL DEFAULT true,
  failed_attempts       int NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  last_login_at         timestamptz,
  discount_limit_pct    numeric(5,2) CHECK (discount_limit_pct IS NULL OR discount_limit_pct BETWEEN 0 AND 100),
  created_by            bigint,
  updated_by            bigint,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  deleted_at            timestamptz,
  deleted_by            bigint
);
CREATE UNIQUE INDEX users_email_uq ON users(lower(email)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_username_uq ON users(lower(username)) WHERE deleted_at IS NULL;

CREATE TABLE user_branches (
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id  bigint NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, branch_id)
);

CREATE TABLE sessions (
  id            varchar(128) PRIMARY KEY,           -- SHA-256 of the cookie token
  user_id       bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id     bigint REFERENCES branches(id) ON DELETE SET NULL,
  ip            varchar(64),
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

-- ---------------------------------------------------------------------
-- Tax & payment methods
-- ---------------------------------------------------------------------
CREATE TABLE tax_rates (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        varchar(60) NOT NULL UNIQUE,
  rate        numeric(9,4) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_methods (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        varchar(30) NOT NULL UNIQUE,
  name        varchar(60) NOT NULL,
  type        varchar(20) NOT NULL CHECK (type IN ('cash','card','wallet','bank','credit','other')),
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------
CREATE TABLE categories (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id   bigint REFERENCES categories(id) ON DELETE RESTRICT,
  name        varchar(100) NOT NULL,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX categories_parent_idx ON categories(parent_id);

CREATE TABLE brands (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        varchar(100) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

CREATE TABLE units (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           varchar(40) NOT NULL UNIQUE,
  short_name     varchar(12) NOT NULL,
  allow_decimal  boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           varchar(200) NOT NULL,
  sku            varchar(60) NOT NULL,
  barcode        varchar(64),
  category_id    bigint REFERENCES categories(id) ON DELETE RESTRICT,
  brand_id       bigint REFERENCES brands(id) ON DELETE RESTRICT,
  unit_id        bigint REFERENCES units(id) ON DELETE RESTRICT,
  tax_rate_id    bigint REFERENCES tax_rates(id) ON DELETE RESTRICT,
  cost_price     numeric(18,4) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  selling_price  numeric(18,4) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  track_stock    boolean NOT NULL DEFAULT true,
  min_stock      numeric(18,4) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  description    text,
  image_url      text,
  is_active      boolean NOT NULL DEFAULT true,
  created_by     bigint,
  updated_by     bigint,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz,
  deleted_by     bigint
);
CREATE UNIQUE INDEX products_sku_uq ON products(lower(sku)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX products_barcode_uq ON products(barcode) WHERE deleted_at IS NULL AND barcode IS NOT NULL;
CREATE INDEX products_category_idx ON products(category_id);
CREATE INDEX products_brand_idx ON products(brand_id);
CREATE INDEX products_name_trgm ON products USING gin (name gin_trgm_ops);

CREATE TABLE price_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id  bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  old_cost    numeric(18,4),
  new_cost    numeric(18,4),
  old_price   numeric(18,4),
  new_price   numeric(18,4),
  source      varchar(30) NOT NULL,           -- manual | purchase
  reference_id bigint,
  changed_by  bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_history_product_idx ON price_history(product_id, created_at DESC);

-- ---------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------
CREATE TABLE stock_levels (
  product_id    bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  branch_id     bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  quantity      numeric(18,4) NOT NULL DEFAULT 0,
  min_quantity  numeric(18,4),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, branch_id)
);
CREATE INDEX stock_levels_branch_idx ON stock_levels(branch_id);

CREATE TABLE stock_movements (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id      bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  branch_id       bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  type            varchar(30) NOT NULL CHECK (type IN ('opening','sale','sale_return','sale_void','purchase','purchase_return','adjustment','transfer_out','transfer_in','damage')),
  qty_change      numeric(18,4) NOT NULL,
  qty_before      numeric(18,4) NOT NULL,
  qty_after       numeric(18,4) NOT NULL,
  unit_cost       numeric(18,4) NOT NULL DEFAULT 0,
  reference_type  varchar(30),
  reference_id    bigint,
  note            text,
  user_id         bigint REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_pb_idx ON stock_movements(product_id, branch_id, created_at);
CREATE INDEX stock_movements_branch_date_idx ON stock_movements(branch_id, created_at);
CREATE INDEX stock_movements_ref_idx ON stock_movements(reference_type, reference_id);

CREATE TABLE stock_adjustments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no      varchar(40) NOT NULL UNIQUE,
  branch_id   bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  reason      varchar(40) NOT NULL CHECK (reason IN ('count_correction','damage','expired','theft','internal_use','gift','opening_stock','other')),
  note        text,
  total_value numeric(18,4) NOT NULL DEFAULT 0,
  created_by  bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE stock_adjustment_items (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  adjustment_id  bigint NOT NULL REFERENCES stock_adjustments(id) ON DELETE RESTRICT,
  product_id     bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_change     numeric(18,4) NOT NULL CHECK (qty_change <> 0),
  unit_cost      numeric(18,4) NOT NULL DEFAULT 0
);
CREATE INDEX stock_adjustment_items_adj_idx ON stock_adjustment_items(adjustment_id);

CREATE TABLE stock_transfers (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no          varchar(40) NOT NULL UNIQUE,
  from_branch_id  bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  to_branch_id    bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  status          varchar(20) NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','received','cancelled')),
  note            text,
  created_by      bigint REFERENCES users(id),
  received_by     bigint REFERENCES users(id),
  sent_at         timestamptz NOT NULL DEFAULT now(),
  received_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);
CREATE TABLE stock_transfer_items (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id   bigint NOT NULL REFERENCES stock_transfers(id) ON DELETE RESTRICT,
  product_id    bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty           numeric(18,4) NOT NULL CHECK (qty > 0),
  qty_received  numeric(18,4) NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
  unit_cost     numeric(18,4) NOT NULL DEFAULT 0
);
CREATE INDEX stock_transfer_items_tr_idx ON stock_transfer_items(transfer_id);

-- ---------------------------------------------------------------------
-- Registers / POS
-- ---------------------------------------------------------------------
CREATE TABLE register_sessions (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  register_id     bigint NOT NULL REFERENCES registers(id) ON DELETE RESTRICT,
  branch_id       bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  user_id         bigint NOT NULL REFERENCES users(id),
  status          varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_float   numeric(18,4) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  expected_cash   numeric(18,4),
  counted_cash    numeric(18,4),
  difference      numeric(18,4),
  denominations   jsonb,
  totals          jsonb,
  close_note      text,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz,
  closed_by       bigint REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX register_sessions_one_open ON register_sessions(register_id) WHERE status = 'open';
CREATE INDEX register_sessions_branch_idx ON register_sessions(branch_id, opened_at);

CREATE TABLE cash_movements (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  bigint NOT NULL REFERENCES register_sessions(id) ON DELETE RESTRICT,
  type        varchar(4) NOT NULL CHECK (type IN ('in','out')),
  amount      numeric(18,4) NOT NULL CHECK (amount > 0),
  reason      text NOT NULL,
  user_id     bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cash_movements_session_idx ON cash_movements(session_id);

CREATE TABLE held_carts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id    bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  register_id  bigint REFERENCES registers(id) ON DELETE SET NULL,
  user_id      bigint NOT NULL REFERENCES users(id),
  reference    varchar(80) NOT NULL,
  payload      jsonb NOT NULL,
  status       varchar(20) NOT NULL DEFAULT 'held' CHECK (status IN ('held','retrieved','cancelled')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX held_carts_branch_idx ON held_carts(branch_id, status);

-- ---------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------
CREATE TABLE sales (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_no           varchar(40) NOT NULL,
  branch_id            bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  register_id          bigint REFERENCES registers(id) ON DELETE RESTRICT,
  session_id           bigint REFERENCES register_sessions(id) ON DELETE RESTRICT,
  customer_id          bigint NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  cashier_id           bigint NOT NULL REFERENCES users(id),
  salesperson_id       bigint REFERENCES users(id),
  tax_inclusive        boolean NOT NULL DEFAULT false,
  subtotal             numeric(18,4) NOT NULL DEFAULT 0,
  discount_total       numeric(18,4) NOT NULL DEFAULT 0,
  cart_discount_type   varchar(10) CHECK (cart_discount_type IN ('percent','fixed')),
  cart_discount_value  numeric(18,4) NOT NULL DEFAULT 0,
  discount_reason      text,
  discount_approved_by bigint REFERENCES users(id),
  tax_total            numeric(18,4) NOT NULL DEFAULT 0,
  rounding             numeric(18,4) NOT NULL DEFAULT 0,
  grand_total          numeric(18,4) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  paid_total           numeric(18,4) NOT NULL DEFAULT 0,
  change_total         numeric(18,4) NOT NULL DEFAULT 0,
  balance_due          numeric(18,4) NOT NULL DEFAULT 0,
  returned_total       numeric(18,4) NOT NULL DEFAULT 0,
  cost_total           numeric(18,4) NOT NULL DEFAULT 0,
  payment_status       varchar(20) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid','partial','unpaid','refunded','partially_refunded','voided')),
  status               varchar(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','voided')),
  due_date             date,
  note                 text,
  source               varchar(10) NOT NULL DEFAULT 'online' CHECK (source IN ('online','offline','backoffice')),
  client_uuid          uuid UNIQUE,
  idempotency_key      varchar(80) UNIQUE,
  offline_receipt_no   varchar(60),
  synced_at            timestamptz,
  void_reason          text,
  voided_by            bigint REFERENCES users(id),
  voided_at            timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, invoice_no)
);
CREATE INDEX sales_branch_date_idx ON sales(branch_id, created_at);
CREATE INDEX sales_customer_idx ON sales(customer_id);
CREATE INDEX sales_cashier_idx ON sales(cashier_id);
CREATE INDEX sales_session_idx ON sales(session_id);
CREATE INDEX sales_invoice_idx ON sales(invoice_no);

CREATE TABLE sale_items (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id              bigint NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  product_id           bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  name                 varchar(200) NOT NULL,
  sku                  varchar(60) NOT NULL,
  qty                  numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_price           numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  cost_price           numeric(18,4) NOT NULL DEFAULT 0,
  discount_type        varchar(10) CHECK (discount_type IN ('percent','fixed')),
  discount_value       numeric(18,4) NOT NULL DEFAULT 0,
  discount_amount      numeric(18,4) NOT NULL DEFAULT 0,
  cart_discount_share  numeric(18,4) NOT NULL DEFAULT 0,
  tax_rate             numeric(9,4) NOT NULL DEFAULT 0,
  tax_amount           numeric(18,4) NOT NULL DEFAULT 0,
  net_amount           numeric(18,4) NOT NULL DEFAULT 0,   -- after discounts, excl. tax
  line_total           numeric(18,4) NOT NULL DEFAULT 0,   -- amount the customer pays for the line
  returned_qty         numeric(18,4) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0)
);
CREATE INDEX sale_items_sale_idx ON sale_items(sale_id);
CREATE INDEX sale_items_product_idx ON sale_items(product_id);

CREATE TABLE sale_payments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id     bigint NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  method_id   bigint NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
  session_id  bigint REFERENCES register_sessions(id) ON DELETE RESTRICT,
  amount      numeric(18,4) NOT NULL CHECK (amount > 0),
  tendered    numeric(18,4),
  reference   varchar(120),
  user_id     bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sale_payments_sale_idx ON sale_payments(sale_id);
CREATE INDEX sale_payments_session_idx ON sale_payments(session_id);
CREATE INDEX sale_payments_date_idx ON sale_payments(created_at);

CREATE TABLE sale_returns (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_no         varchar(40) NOT NULL,
  sale_id           bigint NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  branch_id         bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  customer_id       bigint NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  session_id        bigint REFERENCES register_sessions(id) ON DELETE RESTRICT,
  reason            text NOT NULL,
  net_total         numeric(18,4) NOT NULL DEFAULT 0,
  tax_total         numeric(18,4) NOT NULL DEFAULT 0,
  total             numeric(18,4) NOT NULL DEFAULT 0,
  cost_total        numeric(18,4) NOT NULL DEFAULT 0,
  refund_method_id  bigint REFERENCES payment_methods(id),
  refund_amount     numeric(18,4) NOT NULL DEFAULT 0,
  credit_amount     numeric(18,4) NOT NULL DEFAULT 0,  -- reduces customer balance instead of cash out
  idempotency_key   varchar(80) UNIQUE,
  user_id           bigint REFERENCES users(id),
  approved_by       bigint REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, return_no)
);
CREATE INDEX sale_returns_sale_idx ON sale_returns(sale_id);
CREATE INDEX sale_returns_date_idx ON sale_returns(branch_id, created_at);

CREATE TABLE sale_return_items (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_id     bigint NOT NULL REFERENCES sale_returns(id) ON DELETE RESTRICT,
  sale_item_id  bigint NOT NULL REFERENCES sale_items(id) ON DELETE RESTRICT,
  product_id    bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty           numeric(18,4) NOT NULL CHECK (qty > 0),
  net_amount    numeric(18,4) NOT NULL DEFAULT 0,
  tax_amount    numeric(18,4) NOT NULL DEFAULT 0,
  total         numeric(18,4) NOT NULL DEFAULT 0,
  unit_cost     numeric(18,4) NOT NULL DEFAULT 0,
  restock       boolean NOT NULL DEFAULT true
);
CREATE INDEX sale_return_items_ret_idx ON sale_return_items(return_id);

CREATE TABLE receipt_prints (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id     bigint NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  user_id     bigint REFERENCES users(id),
  is_reprint  boolean NOT NULL DEFAULT false,
  format      varchar(10) NOT NULL CHECK (format IN ('thermal','a4')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX receipt_prints_sale_idx ON receipt_prints(sale_id);

CREATE TABLE customer_payments (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  bigint NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  branch_id    bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  sale_id      bigint REFERENCES sales(id) ON DELETE RESTRICT,
  method_id    bigint NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
  amount       numeric(18,4) NOT NULL CHECK (amount > 0),
  reference    varchar(120),
  note         text,
  user_id      bigint REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_payments_customer_idx ON customer_payments(customer_id, created_at);

-- ---------------------------------------------------------------------
-- Suppliers & purchases
-- ---------------------------------------------------------------------
CREATE TABLE suppliers (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code             varchar(30) NOT NULL UNIQUE,
  name             varchar(160) NOT NULL,
  contact_person   varchar(120),
  phone            varchar(40),
  email            varchar(160),
  address          text,
  tax_id           varchar(60),
  payment_terms    varchar(60),
  opening_balance  numeric(18,4) NOT NULL DEFAULT 0,
  balance          numeric(18,4) NOT NULL DEFAULT 0,
  notes            text,
  is_active        boolean NOT NULL DEFAULT true,
  created_by       bigint,
  updated_by       bigint,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  deleted_by       bigint
);
CREATE INDEX suppliers_name_trgm ON suppliers USING gin (name gin_trgm_ops);

CREATE TABLE purchases (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no               varchar(40) NOT NULL UNIQUE,
  supplier_invoice_no  varchar(80),
  supplier_id          bigint NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  branch_id            bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  purchase_date        date NOT NULL DEFAULT current_date,
  due_date             date,
  status               varchar(20) NOT NULL DEFAULT 'received' CHECK (status IN ('received','cancelled')),
  subtotal             numeric(18,4) NOT NULL DEFAULT 0,
  discount             numeric(18,4) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  tax_total            numeric(18,4) NOT NULL DEFAULT 0,
  shipping             numeric(18,4) NOT NULL DEFAULT 0 CHECK (shipping >= 0),
  grand_total          numeric(18,4) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  paid_total           numeric(18,4) NOT NULL DEFAULT 0,
  returned_total       numeric(18,4) NOT NULL DEFAULT 0,
  balance_due          numeric(18,4) NOT NULL DEFAULT 0,
  payment_status       varchar(20) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid','partial','unpaid')),
  note                 text,
  created_by           bigint REFERENCES users(id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchases_supplier_idx ON purchases(supplier_id);
CREATE INDEX purchases_branch_date_idx ON purchases(branch_id, purchase_date);

CREATE TABLE purchase_items (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_id  bigint NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
  product_id   bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty          numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_cost    numeric(18,4) NOT NULL CHECK (unit_cost >= 0),
  tax_rate     numeric(9,4) NOT NULL DEFAULT 0,
  tax_amount   numeric(18,4) NOT NULL DEFAULT 0,
  line_total   numeric(18,4) NOT NULL DEFAULT 0,
  returned_qty numeric(18,4) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0)
);
CREATE INDEX purchase_items_purchase_idx ON purchase_items(purchase_id);
CREATE INDEX purchase_items_product_idx ON purchase_items(product_id);

CREATE TABLE purchase_payments (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_id  bigint REFERENCES purchases(id) ON DELETE RESTRICT,
  supplier_id  bigint NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  method_id    bigint NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
  amount       numeric(18,4) NOT NULL CHECK (amount > 0),
  reference    varchar(120),
  note         text,
  paid_at      date NOT NULL DEFAULT current_date,
  user_id      bigint REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_payments_supplier_idx ON purchase_payments(supplier_id, created_at);

CREATE TABLE purchase_returns (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no       varchar(40) NOT NULL UNIQUE,
  purchase_id  bigint NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
  supplier_id  bigint NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  branch_id    bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  reason       text NOT NULL,
  total        numeric(18,4) NOT NULL DEFAULT 0,
  user_id      bigint REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE purchase_return_items (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_id         bigint NOT NULL REFERENCES purchase_returns(id) ON DELETE RESTRICT,
  purchase_item_id  bigint NOT NULL REFERENCES purchase_items(id) ON DELETE RESTRICT,
  product_id        bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty               numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_cost         numeric(18,4) NOT NULL,
  total             numeric(18,4) NOT NULL
);

-- ---------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------
CREATE TABLE expense_categories (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        varchar(100) NOT NULL,
  parent_id   bigint REFERENCES expense_categories(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

CREATE TABLE expenses (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no        varchar(40) NOT NULL UNIQUE,
  branch_id     bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  category_id   bigint NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  method_id     bigint NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
  amount        numeric(18,4) NOT NULL CHECK (amount > 0),
  tax_amount    numeric(18,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  expense_date  date NOT NULL DEFAULT current_date,
  reference     varchar(120),
  note          text,
  status        varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','voided')),
  created_by    bigint REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_branch_date_idx ON expenses(branch_id, expense_date);

-- ---------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------
CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint REFERENCES users(id) ON DELETE SET NULL,
  user_name   varchar(120),
  role_name   varchar(60),
  branch_id   bigint,
  action      varchar(60) NOT NULL,
  entity      varchar(60),
  entity_id   varchar(60),
  before      jsonb,
  after       jsonb,
  ip          varchar(64),
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_date_idx ON audit_logs(created_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity, entity_id);
CREATE INDEX audit_logs_user_idx ON audit_logs(user_id);

CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();

-- Stock ledger is append-only too
CREATE TRIGGER stock_movements_no_update BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();

-- updated_at triggers
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['branches','registers','roles','customers','users','tax_rates','payment_methods',
    'categories','brands','units','products','stock_adjustments','stock_transfers','register_sessions','held_carts',
    'sales','suppliers','purchases','expense_categories','expenses']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;

-- =====================================================================
-- Required base data
-- =====================================================================
INSERT INTO permissions (key, module, description) VALUES
 ('dashboard.view','Dashboard','View the dashboard'),
 ('dashboard.financial','Dashboard','See profit, expense and payable figures on the dashboard'),
 ('pos.sell','POS','Use the POS screen and complete sales'),
 ('pos.discount','POS','Apply discounts within own limit'),
 ('pos.discount_override','POS','Approve discounts above limit (manager approval)'),
 ('pos.hold','POS','Hold and retrieve bills'),
 ('pos.reprint','POS','Reprint receipts'),
 ('pos.register','POS','Open and close own register, cash in/out'),
 ('sales.view','Sales','View all sales in assigned branches'),
 ('sales.view_own','Sales','View own sales only'),
 ('sales.payment','Sales','Record payments against sales'),
 ('sales.return','Sales','Process returns and refunds'),
 ('sales.void','Sales','Void sales'),
 ('products.view','Products','View products, categories, brands, units'),
 ('products.manage','Products','Create, edit and delete products and catalogue data'),
 ('products.view_cost','Products','See cost prices and margins'),
 ('inventory.view','Inventory','View stock levels and stock history'),
 ('inventory.adjust','Inventory','Create stock adjustments'),
 ('inventory.transfer','Inventory','Send and receive stock transfers'),
 ('purchases.view','Purchases','View purchases'),
 ('purchases.create','Purchases','Create purchases and receive stock'),
 ('purchases.payment','Purchases','Record supplier payments'),
 ('purchases.return','Purchases','Return goods to supplier'),
 ('suppliers.view','Suppliers','View suppliers and statements'),
 ('suppliers.manage','Suppliers','Create, edit and delete suppliers'),
 ('customers.view','Customers','View customers and statements'),
 ('customers.create','Customers','Create customers (quick add)'),
 ('customers.manage','Customers','Edit and delete customers'),
 ('customers.payment','Customers','Record customer payments'),
 ('expenses.view','Expenses','View expenses'),
 ('expenses.manage','Expenses','Record and void expenses, manage expense categories'),
 ('registers.view','Registers','View register sessions and Z-reports of the branch'),
 ('reports.sales','Reports','Sales reports'),
 ('reports.financial','Reports','Profit, tax and financial reports'),
 ('reports.inventory','Reports','Inventory reports'),
 ('reports.export','Reports','Export reports'),
 ('users.view','Administration','View users'),
 ('users.manage','Administration','Create and edit users'),
 ('roles.manage','Administration','Create and edit roles and permissions'),
 ('branches.manage','Administration','Manage branches and registers'),
 ('branches.all','Administration','Access all branches (consolidated)'),
 ('settings.view','Administration','View settings'),
 ('settings.manage','Administration','Change business, tax, currency, POS and receipt settings'),
 ('audit.view','Administration','View the audit log'),
 ('system.manage','Administration','System health, backups and configuration'),
 ('portal.access','Customer portal','Customer self-service portal');

INSERT INTO roles (name, slug, description, is_system) VALUES
 ('Super Administrator','super_admin','Unrestricted access to the whole system',true),
 ('Administrator','admin','Full business operations across branches',true),
 ('Branch Manager','branch_manager','Manages own branch, approves overrides',true),
 ('Cashier','cashier','Operates the POS on own register',true),
 ('Inventory Manager','inventory_manager','Products, stock, transfers, purchases receiving',true),
 ('Accountant','accountant','Payments, expenses, financial reports',true),
 ('Salesperson','salesperson','Sells and manages customers; sees own sales',true),
 ('Customer','customer','Self-service portal only',true);

-- Super admin: everything
INSERT INTO role_permissions SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
 WHERE r.slug = 'super_admin' AND p.key <> 'portal.access';

-- Administrator: everything except system.manage and portal
INSERT INTO role_permissions SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
 WHERE r.slug = 'admin' AND p.key NOT IN ('system.manage','portal.access');

INSERT INTO role_permissions SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = ANY(ARRAY[
 'dashboard.view','dashboard.financial','pos.sell','pos.discount','pos.discount_override','pos.hold','pos.reprint','pos.register',
 'sales.view','sales.payment','sales.return','sales.void','products.view','products.view_cost','inventory.view','inventory.adjust',
 'inventory.transfer','purchases.view','purchases.create','purchases.payment','purchases.return','suppliers.view','suppliers.manage',
 'customers.view','customers.create','customers.manage','customers.payment','expenses.view','expenses.manage','registers.view',
 'reports.sales','reports.financial','reports.inventory','reports.export','users.view','settings.view','audit.view'])
 WHERE r.slug = 'branch_manager';

INSERT INTO role_permissions SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = ANY(ARRAY[
 'dashboard.view','pos.sell','pos.discount','pos.hold','pos.reprint','pos.register','sales.view_own','sales.payment',
 'products.view','customers.view','customers.create','customers.payment'])
 WHERE r.slug = 'cashier';

INSERT INTO role_permissions SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = ANY(ARRAY[
 'dashboard.view','products.view','products.manage','products.view_cost','inventory.view','inventory.adjust','inventory.transfer',
 'purchases.view','purchases.create','purchases.return','suppliers.view','suppliers.manage','reports.inventory','reports.export'])
 WHERE r.slug = 'inventory_manager';

INSERT INTO role_permissions SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = ANY(ARRAY[
 'dashboard.view','dashboard.financial','sales.view','sales.payment','products.view','products.view_cost','inventory.view',
 'purchases.view','purchases.payment','suppliers.view','suppliers.manage','customers.view','customers.manage','customers.payment',
 'expenses.view','expenses.manage','registers.view','reports.sales','reports.financial','reports.inventory','reports.export',
 'settings.view','audit.view','branches.all'])
 WHERE r.slug = 'accountant';

INSERT INTO role_permissions SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = ANY(ARRAY[
 'dashboard.view','pos.sell','pos.discount','pos.hold','pos.reprint','sales.view_own','products.view',
 'customers.view','customers.create','customers.manage'])
 WHERE r.slug = 'salesperson';

INSERT INTO role_permissions SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key = 'portal.access'
 WHERE r.slug = 'customer';

INSERT INTO branches (code, name, address) VALUES ('MAIN', 'Main Branch', NULL);
INSERT INTO registers (branch_id, name) SELECT id, 'Register 1' FROM branches WHERE code = 'MAIN';

INSERT INTO document_sequences (branch_id, doc_type, prefix)
SELECT b.id, d.t, d.p FROM branches b CROSS JOIN (VALUES
  ('sale','INV-'),('return','RET-'),('purchase','PUR-'),('purchase_return','PRT-'),
  ('adjustment','ADJ-'),('transfer','TRF-'),('expense','EXP-')) AS d(t,p)
WHERE b.code = 'MAIN';

INSERT INTO tax_rates (name, rate) VALUES ('No tax', 0), ('Standard', 10);

INSERT INTO payment_methods (code, name, type, sort_order) VALUES
 ('cash','Cash','cash',1),
 ('card','Card','card',2),
 ('wallet','Mobile wallet','wallet',3),
 ('bank','Bank transfer','bank',4),
 ('credit','Customer credit (on account)','credit',5);

INSERT INTO units (name, short_name, allow_decimal) VALUES
 ('Piece','pcs',false),('Kilogram','kg',true),('Litre','L',true),('Box','box',false),('Metre','m',true);

INSERT INTO expense_categories (name) VALUES
 ('Rent'),('Utilities'),('Salaries'),('Transport'),('Maintenance'),('Marketing'),('Office supplies'),('Other');

INSERT INTO customers (code, name, is_walk_in) VALUES ('WALKIN', 'Walk-in Customer', true);

INSERT INTO settings (key, value) VALUES
 ('business', '{"name":"My Store","legal_name":"","address":"","phone":"","email":"","website":"","tax_number":"","timezone":"UTC","logo_url":""}'),
 ('currency', '{"code":"USD","symbol":"$","decimals":2,"symbol_position":"before","thousand_separator":",","decimal_separator":"."}'),
 ('tax', '{"prices_include_tax":false,"tax_label":"Tax"}'),
 ('pos', '{"allow_negative_stock":false,"default_discount_limit_pct":10,"cash_rounding":0,"require_customer_for_credit":true,"session_idle_minutes":480}'),
 ('receipt', '{"paper":"80mm","show_logo":true,"show_tax_breakdown":true,"show_barcode":true,"header_text":"","footer_text":"Thank you for shopping with us!","auto_print":false}'),
 ('inventory', '{"valuation_method":"weighted_average","near_expiry_days":30}');

INSERT INTO schema_migrations (version) VALUES ('1.0.0');

-- =====================================================================
-- Version 1.1.0 additions (identical to database/upgrades/upgrade_1.0.0_to_1.1.0.sql,
-- which upgrades an existing 1.0.0 database).
-- =====================================================================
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

-- ---------------------------------------------------------------------
-- Version 1.2.0 additions (identical to database/upgrades/upgrade_1.1.0_to_1.2.0.sql,
-- which upgrades an existing 1.1.0 database).
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- Version 1.3.0 additions (identical to database/upgrades/upgrade_1.2.0_to_1.3.0.sql,
-- which upgrades an existing 1.2.0 database).
-- ---------------------------------------------------------------------
-- ---------------------------------------------------------------- cashier / back-office separation
INSERT INTO permissions (key, module, description) VALUES
 ('backoffice.access','Back office','Sign in to the back office (admin screens). Without it the user signs in on the cashier screen only.')
ON CONFLICT (key) DO NOTHING;
-- Every role that manages something outside the till keeps back-office access; cashiers and salespeople move to the cashier sign-in.
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, (SELECT id FROM permissions WHERE key = 'backoffice.access')
FROM roles r
WHERE r.slug IN ('super_admin','admin','branch_manager','accountant','inventory_manager')
   OR EXISTS (
     SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role_id = r.id AND p.key IN ('settings.view','users.view','products.manage','inventory.view','purchases.view',
       'reports.sales','reports.financial','reports.inventory','expenses.view','audit.view','sales.view','registers.view'))
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- reminders
CREATE TABLE IF NOT EXISTS reminders (
  id            bigserial PRIMARY KEY,
  branch_id     bigint REFERENCES branches(id),
  title         varchar(160) NOT NULL,
  note          text,
  due_at        timestamptz NOT NULL,
  repeat        varchar(10) NOT NULL DEFAULT 'none' CHECK (repeat IN ('none','daily','weekly','monthly')),
  assigned_to   bigint REFERENCES users(id),
  created_by    bigint REFERENCES users(id),
  done_at       timestamptz,
  done_by       bigint REFERENCES users(id),
  last_done_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX IF NOT EXISTS reminders_open_idx ON reminders(due_at) WHERE deleted_at IS NULL AND done_at IS NULL;

-- ---------------------------------------------------------------- settings
-- New receipt keys (existing values win), then the two changes asked for in 1.3:
-- print automatically after each sale, and the new "elegant" small bill for shops still on the default template.
UPDATE settings SET value = '{"show_promo": false, "promo_title": "", "promo_text": "", "promo_style": "coupon", "social_text": ""}'::jsonb || value
WHERE key = 'receipt';
UPDATE settings SET value = value || '{"auto_print": true}'::jsonb WHERE key = 'receipt';
UPDATE settings SET value = value || '{"thermal_template": "elegant"}'::jsonb
WHERE key = 'receipt' AND coalesce(value->>'thermal_template', 'classic') = 'classic';
UPDATE settings SET value = '{"allow_pin_login": true}'::jsonb || value WHERE key = 'pos';

INSERT INTO schema_migrations (version) VALUES ('1.3.0');


-- ===================================================================== 1.4.0
-- ---------------------------------------------------------------- products: fast lookups
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS products_sku_trgm ON products USING gin (sku gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS products_barcode_trgm ON products USING gin (barcode gin_trgm_ops) WHERE deleted_at IS NULL AND barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_active_name_idx ON products (lower(name)) WHERE deleted_at IS NULL AND is_active;
CREATE INDEX IF NOT EXISTS sales_session_date_idx ON sales (session_id, created_at);

-- ---------------------------------------------------------------- registers (terminals)
ALTER TABLE registers ADD COLUMN IF NOT EXISTS pos_mode varchar(12) NOT NULL DEFAULT 'standard';
ALTER TABLE registers DROP CONSTRAINT IF EXISTS registers_pos_mode_check;
ALTER TABLE registers ADD CONSTRAINT registers_pos_mode_check CHECK (pos_mode IN ('standard','supermarket'));

-- ---------------------------------------------------------------- printers
ALTER TABLE printers ALTER COLUMN paper TYPE varchar(10);
ALTER TABLE printers DROP CONSTRAINT IF EXISTS printers_paper_check;
ALTER TABLE printers ADD CONSTRAINT printers_paper_check CHECK (paper IN ('58mm','80mm','a4','a5','label'));
ALTER TABLE printers ADD COLUMN IF NOT EXISTS purpose varchar(10) NOT NULL DEFAULT 'receipt';
ALTER TABLE printers DROP CONSTRAINT IF EXISTS printers_purpose_check;
ALTER TABLE printers ADD CONSTRAINT printers_purpose_check CHECK (purpose IN ('receipt','invoice','label'));
ALTER TABLE printers ADD COLUMN IF NOT EXISTS copies int NOT NULL DEFAULT 1;
ALTER TABLE printers DROP CONSTRAINT IF EXISTS printers_copies_check;
ALTER TABLE printers ADD CONSTRAINT printers_copies_check CHECK (copies BETWEEN 1 AND 5);
ALTER TABLE printers ADD COLUMN IF NOT EXISTS auto_print boolean;            -- null = as in the bill design
ALTER TABLE printers ADD COLUMN IF NOT EXISTS template varchar(20);          -- null = as in the bill design
ALTER TABLE printers ADD COLUMN IF NOT EXISTS label_width_mm int;
ALTER TABLE printers ADD COLUMN IF NOT EXISTS label_height_mm int;
ALTER TABLE printers DROP CONSTRAINT IF EXISTS printers_label_size_check;
ALTER TABLE printers ADD CONSTRAINT printers_label_size_check CHECK (
  (label_width_mm IS NULL OR label_width_mm BETWEEN 15 AND 120) AND (label_height_mm IS NULL OR label_height_mm BETWEEN 10 AND 120));
ALTER TABLE registers ADD COLUMN IF NOT EXISTS invoice_printer_id bigint REFERENCES printers(id);
ALTER TABLE registers ADD COLUMN IF NOT EXISTS label_printer_id bigint REFERENCES printers(id);

-- ---------------------------------------------------------------- permissions
INSERT INTO permissions (key, module, description) VALUES
 ('pos.void_line','POS','Remove scanned items and cancel a bill without manager approval (when approval is switched on in Settings > POS)')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, (SELECT id FROM permissions WHERE key = 'pos.void_line')
FROM roles r
WHERE r.slug IN ('super_admin','admin','branch_manager')
   OR EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
              WHERE rp.role_id = r.id AND p.key = 'pos.discount_override')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- settings
UPDATE settings SET value = '{"default_mode": "standard", "scan_sound": true, "require_approval_to_remove": false, "show_product_images": false}'::jsonb || value
WHERE key = 'pos';
INSERT INTO settings (key, value) VALUES ('barcode',
  '{"scale_enabled": false, "scale_prefixes": "20,21,22,23,24,25,26,27,28,29", "scale_item_digits": 5, "scale_value": "weight", "scale_decimals": 3}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO schema_migrations (version) VALUES ('1.4.0');

-- ---------------------------------------------------------------- v1.5.0: digital (WhatsApp) bills

CREATE TABLE IF NOT EXISTS digital_receipts (
  id bigserial PRIMARY KEY,
  sale_id bigint NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  branch_id bigint REFERENCES branches(id),
  channel varchar(20) NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp')),
  method varchar(10) NOT NULL CHECK (method IN ('click','api')),
  phone varchar(20) NOT NULL CHECK (phone ~ '^[0-9]{7,15}$'),
  token_hash char(64) NOT NULL UNIQUE,
  status varchar(12) NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared','sent','failed')),
  provider_message_id text,
  error text,
  expires_at timestamptz NOT NULL,
  view_count int NOT NULL DEFAULT 0,
  first_viewed_at timestamptz,
  last_viewed_at timestamptz,
  created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS digital_receipts_sale_idx ON digital_receipts (sale_id);
CREATE INDEX IF NOT EXISTS digital_receipts_created_idx ON digital_receipts (created_at DESC);
CREATE INDEX IF NOT EXISTS digital_receipts_branch_idx ON digital_receipts (branch_id, created_at DESC);

INSERT INTO settings (key, value) VALUES ('digital_receipt', '{
  "enabled": true, "ask_after_sale": true, "default_receipt": "paper", "country": "QA",
  "whatsapp_mode": "click", "whatsapp_open": "auto", "include_items": true, "link_days": 90,
  "public_url": "", "save_phone": true,
  "message": "Thank you for shopping at {store}!\nBill {invoice} · {date}\n\n{items}\n\n*Total {total}*\n{payments}\n{link}\nYour digital bill saves paper. Thank you for going green!",
  "api_phone_number_id": "", "api_template": "digital_bill", "api_language": "en"
}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO schema_migrations (version) VALUES ('1.5.0');

-- >>> v1.6.0 upgrade

CREATE TABLE IF NOT EXISTS invoice_documents (
  id bigserial PRIMARY KEY,
  sale_id bigint NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  version int NOT NULL,
  format varchar(4) NOT NULL DEFAULT 'a4' CHECK (format IN ('a4','a5')),
  data_hash char(64) NOT NULL,
  sha256 char(64) NOT NULL,
  size_bytes int NOT NULL,
  pdf bytea NOT NULL,
  reason varchar(20) NOT NULL DEFAULT 'sale' CHECK (reason IN ('sale','updated','backfill')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sale_id, format, version)
);
CREATE INDEX IF NOT EXISTS invoice_documents_sale_idx ON invoice_documents (sale_id, format, version DESC);

-- =====================================================================
-- Phase 2: currencies
-- =====================================================================
-- Who may bill in a currency other than the branch currency. Given to every role that can sell
-- today, so nothing changes after the upgrade; remove it from a role in Settings > Roles to lock
-- that role's tills to the branch currency.
INSERT INTO permissions (key, module, description) VALUES
 ('pos.change_currency','POS','Bill in a currency other than the branch currency at the till')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, (SELECT id FROM permissions WHERE key = 'pos.change_currency')
FROM roles r
WHERE r.slug IN ('super_admin','admin','branch_manager')
   OR EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
              WHERE rp.role_id = r.id AND p.key = 'pos.sell')
ON CONFLICT DO NOTHING;

-- where each rate came from
ALTER TABLE currency_rate_history ADD COLUMN IF NOT EXISTS source varchar(12) NOT NULL DEFAULT 'manual';
DO $$ BEGIN
  ALTER TABLE currency_rate_history ADD CONSTRAINT currency_rate_history_source_chk CHECK (source IN ('manual','auto','main_change'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS currency_rate_history_code_idx ON currency_rate_history (code, changed_at DESC);

-- automatic rate updates (log of every run)
CREATE TABLE IF NOT EXISTS fx_update_runs (
  id          bigserial PRIMARY KEY,
  provider    varchar(40) NOT NULL,
  base_code   varchar(3) NOT NULL,
  status      varchar(10) NOT NULL CHECK (status IN ('running','success','partial','failed')),
  updated     jsonb NOT NULL DEFAULT '[]'::jsonb,
  skipped     jsonb NOT NULL DEFAULT '[]'::jsonb,
  error       text,
  provider_time timestamptz,
  started_by  bigint REFERENCES users(id),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS fx_update_runs_started_idx ON fx_update_runs (started_at DESC);

INSERT INTO settings (key, value) VALUES
('exchange_rates', '{"auto_update": false, "provider": "exchangerate-api-open", "interval_hours": 24, "max_change_percent": 15}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- expenses paid in another currency: amount and tax_amount stay in the main currency (the books);
-- the amount as paid and the rate used are kept and never recalculated
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS currency_code varchar(3);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS foreign_amount numeric(18,4);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS foreign_tax numeric(18,4);

-- =====================================================================
-- Phase 3: messaging core (WhatsApp now, SMS in phase 4)
-- =====================================================================
-- Provider credentials, encrypted with AES-256-GCM (key from APP_SECRET). Never sent to browsers.
CREATE TABLE IF NOT EXISTS app_secrets (
  key         varchar(60) PRIMARY KEY,
  value_enc   text NOT NULL,
  hint        varchar(16),
  updated_by  bigint REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Every message sent to a customer (one row per attempt series), sent from the server in the background
CREATE TABLE IF NOT EXISTS messages (
  id                  bigserial PRIMARY KEY,
  channel             varchar(10) NOT NULL CHECK (channel IN ('whatsapp','sms')),
  provider            varchar(20) NOT NULL,
  purpose             varchar(20) NOT NULL DEFAULT 'invoice' CHECK (purpose IN ('invoice','payment','order','transaction','test')),
  sale_id             bigint REFERENCES sales(id) ON DELETE SET NULL,
  customer_id         bigint REFERENCES customers(id) ON DELETE SET NULL,
  branch_id           bigint REFERENCES branches(id),
  digital_receipt_id  bigint REFERENCES digital_receipts(id) ON DELETE SET NULL,
  phone               varchar(16) NOT NULL CHECK (phone ~ '^[0-9]{7,15}$'),
  country             varchar(2),
  sender              varchar(20),
  template            varchar(100),
  body                text,
  payload             jsonb NOT NULL DEFAULT '{}'::jsonb,
  status              varchar(12) NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','sending','sent','delivered','read','failed','handed_off','cancelled')),
  attempts            int NOT NULL DEFAULT 0,
  max_attempts        int NOT NULL DEFAULT 3,
  next_attempt_at     timestamptz NOT NULL DEFAULT now(),
  provider_message_id varchar(200),
  error_code          varchar(40),
  error               text,
  idempotency_key     varchar(120) UNIQUE,
  retry_of            bigint REFERENCES messages(id) ON DELETE SET NULL,
  consent             boolean NOT NULL DEFAULT false,
  created_by          bigint REFERENCES users(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  sent_at             timestamptz,
  delivered_at        timestamptz,
  read_at             timestamptz,
  failed_at           timestamptz
);
CREATE INDEX IF NOT EXISTS messages_due_idx ON messages (next_attempt_at) WHERE status IN ('pending','sending');
CREATE INDEX IF NOT EXISTS messages_provider_id_idx ON messages (provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_sale_idx ON messages (sale_id);
CREATE INDEX IF NOT EXISTS messages_branch_created_idx ON messages (branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_created_idx ON messages (created_at DESC);

-- delivery history of each message (queued, sent, delivered, read, failed, retries)
CREATE TABLE IF NOT EXISTS message_events (
  id          bigserial PRIMARY KEY,
  message_id  bigint NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  status      varchar(20) NOT NULL,
  detail      text,
  payload     jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_events_message_idx ON message_events (message_id, id);

-- customers' permission to receive bills and notices on a number
CREATE TABLE IF NOT EXISTS contact_consents (
  id            bigserial PRIMARY KEY,
  phone         varchar(16) NOT NULL CHECK (phone ~ '^[0-9]{7,15}$'),
  channel       varchar(10) NOT NULL CHECK (channel IN ('whatsapp','sms')),
  customer_id   bigint REFERENCES customers(id) ON DELETE SET NULL,
  sale_id       bigint REFERENCES sales(id) ON DELETE SET NULL,
  source        varchar(20) NOT NULL DEFAULT 'pos' CHECK (source IN ('pos','backoffice','import')),
  given_by      bigint REFERENCES users(id),
  given_at      timestamptz NOT NULL DEFAULT now(),
  withdrawn_at  timestamptz,
  UNIQUE (phone, channel)
);

-- deferrable: messages.digital_receipt_id points back, so a data-only restore loads both tables in one transaction
ALTER TABLE digital_receipts ADD COLUMN IF NOT EXISTS message_id bigint REFERENCES messages(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

INSERT INTO permissions (key, module, description) VALUES
 ('comms.credentials','Administration','Manage WhatsApp and SMS provider credentials (Super Admin)'),
 ('comms.view','Administration','See the communication log and retry failed messages')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, (SELECT id FROM permissions WHERE key = 'comms.credentials') FROM roles r WHERE r.slug = 'super_admin'
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, (SELECT id FROM permissions WHERE key = 'comms.view') FROM roles r WHERE r.slug IN ('super_admin','admin','branch_manager')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- Phase 4: SMS gateways
-- =====================================================================
-- country of each branch (ISO 3166 alpha-2): picks the SMS gateway; empty = the digital bill country
ALTER TABLE branches ADD COLUMN IF NOT EXISTS country varchar(2);
DO $$ BEGIN
  ALTER TABLE branches ADD CONSTRAINT branches_country_chk CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

INSERT INTO settings (key, value) VALUES
('sms', '{"enabled": false, "routes": {"LK": "textlk", "QA": "ooredoo"}, "override_gateway": "", "check_number_country": true,
  "textlk_sender_id": "", "ooredoo_sender_name": "", "ooredoo_country_code": "QA", "max_attempts": 3,
  "templates": {
    "invoice": "Thank you for shopping at {store}. Bill {invoice}: {total}. {link}",
    "payment": "{store}: payment of {amount} received for {invoice}. Thank you.",
    "order": "{store}: your order {invoice} is confirmed. Total {total}.",
    "transaction": "{store}: {invoice} on {date}, total {total}."
  }}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- digital bills can now also go out by SMS (a text with the bill link)
ALTER TABLE digital_receipts DROP CONSTRAINT IF EXISTS digital_receipts_channel_check;
ALTER TABLE digital_receipts ADD CONSTRAINT digital_receipts_channel_check CHECK (channel IN ('whatsapp','sms'));

INSERT INTO schema_migrations (version) VALUES ('1.6.0') ON CONFLICT DO NOTHING;
-- <<< v1.6.0 upgrade
-- >>> v1.7.0 upgrade

-- ---------------------------------------------------------------- price levels
CREATE TABLE IF NOT EXISTS price_levels (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        varchar(30) NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]+$'),
  name        varchar(60) NOT NULL,
  is_default  boolean NOT NULL DEFAULT false,
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- exactly one default level: the product's normal selling price
CREATE UNIQUE INDEX IF NOT EXISTS price_levels_one_default ON price_levels ((true)) WHERE is_default;
INSERT INTO price_levels (code, name, is_default, sort_order) VALUES
 ('default', 'Default', true, 0), ('family', 'Family', false, 1), ('wholesale', 'Wholesale', false, 2)
ON CONFLICT (code) DO NOTHING;

-- a product's price at a level (no row = the normal selling price)
CREATE TABLE IF NOT EXISTS product_prices (
  product_id      bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price_level_id  bigint NOT NULL REFERENCES price_levels(id) ON DELETE CASCADE,
  price           numeric(18,4) NOT NULL CHECK (price >= 0),
  updated_by      bigint,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, price_level_id)
);
CREATE INDEX IF NOT EXISTS product_prices_level_idx ON product_prices (price_level_id);

ALTER TABLE customers ADD COLUMN IF NOT EXISTS price_level_id bigint REFERENCES price_levels(id) ON DELETE SET NULL;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS price_level_id bigint REFERENCES price_levels(id) ON DELETE SET NULL;

INSERT INTO permissions (key, module, description) VALUES
 ('pos.price_level','POS','Sell at another price level (Family, Wholesale) than the customer''s'),
 ('quotations.manage','Sales','Create, print and convert quotations')
ON CONFLICT (key) DO NOTHING;
-- the till keeps working as before: managers choose levels; everyone who sells can make quotations
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, (SELECT id FROM permissions WHERE key = 'pos.price_level')
FROM roles r WHERE r.slug IN ('super_admin','admin','branch_manager')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, (SELECT id FROM permissions WHERE key = 'quotations.manage')
FROM roles r
WHERE r.slug IN ('super_admin','admin','branch_manager')
   OR EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
              WHERE rp.role_id = r.id AND p.key = 'pos.sell')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- quotations
CREATE TABLE IF NOT EXISTS quotations (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_no          varchar(40) NOT NULL UNIQUE,
  branch_id         bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  customer_id       bigint REFERENCES customers(id) ON DELETE SET NULL,
  customer_name     varchar(160),
  customer_phone    varchar(40),
  price_level_id    bigint REFERENCES price_levels(id) ON DELETE SET NULL,
  status            varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','converted','cancelled')),
  valid_until       date,
  note              text,
  subtotal          numeric(18,4) NOT NULL DEFAULT 0,
  discount_total    numeric(18,4) NOT NULL DEFAULT 0,
  tax_total         numeric(18,4) NOT NULL DEFAULT 0,
  grand_total       numeric(18,4) NOT NULL DEFAULT 0,
  cart_discount_type  varchar(10) CHECK (cart_discount_type IN ('percent','fixed')),
  cart_discount_value numeric(18,4) NOT NULL DEFAULT 0,
  converted_sale_id bigint REFERENCES sales(id) ON DELETE SET NULL,
  created_by        bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quotations_branch_idx ON quotations (branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quotations_customer_idx ON quotations (customer_id);

CREATE TABLE IF NOT EXISTS quotation_items (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quotation_id    bigint NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id      bigint NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  name            varchar(200) NOT NULL,
  sku             varchar(60),
  qty             numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_price      numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  discount_type   varchar(10) CHECK (discount_type IN ('percent','fixed')),
  discount_value  numeric(18,4) NOT NULL DEFAULT 0,
  tax_rate        numeric(9,4) NOT NULL DEFAULT 0,
  line_total      numeric(18,4) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS quotation_items_q_idx ON quotation_items (quotation_id);

ALTER TABLE sales ADD COLUMN IF NOT EXISTS quotation_id bigint REFERENCES quotations(id) ON DELETE SET NULL;

INSERT INTO document_sequences (branch_id, doc_type, prefix)
SELECT id, 'quotation', 'QUO-' FROM branches ON CONFLICT DO NOTHING;

-- ================================================================ Phase C: cash & bank
CREATE TABLE IF NOT EXISTS money_accounts (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             varchar(100) NOT NULL,
  type             varchar(10) NOT NULL CHECK (type IN ('cash','bank','wallet')),
  branch_id        bigint REFERENCES branches(id) ON DELETE RESTRICT,   -- NULL = shared by all branches
  bank_name        varchar(120),
  account_no       varchar(60),
  opening_balance  numeric(18,4) NOT NULL DEFAULT 0,
  opening_date     date,                                               -- NULL = from the first record
  is_active        boolean NOT NULL DEFAULT true,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
-- where the money of each payment method goes (a branch can override it)
ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS account_id bigint REFERENCES money_accounts(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS branch_method_accounts (
  branch_id   bigint NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  method_id   bigint NOT NULL REFERENCES payment_methods(id) ON DELETE CASCADE,
  account_id  bigint NOT NULL REFERENCES money_accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (branch_id, method_id)
);

CREATE TABLE IF NOT EXISTS income_categories (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        varchar(100) NOT NULL UNIQUE,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO income_categories (name) VALUES ('Commission received'), ('Rent received'), ('Discount received'), ('Interest received'), ('Scrap sales'), ('Other income')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS fixed_assets (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 varchar(160) NOT NULL,
  category             varchar(80) NOT NULL DEFAULT 'Equipment',
  branch_id            bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  purchase_date        date NOT NULL,
  cost                 numeric(18,4) NOT NULL CHECK (cost >= 0),
  salvage_value        numeric(18,4) NOT NULL DEFAULT 0 CHECK (salvage_value >= 0),
  useful_life_months   int CHECK (useful_life_months IS NULL OR useful_life_months > 0),  -- NULL = not depreciated (e.g. land)
  serial_no            varchar(80),
  note                 text,
  status               varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','disposed')),
  disposed_on          date,
  disposal_amount      numeric(18,4),
  created_by           bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cheques (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id      bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  direction      varchar(10) NOT NULL CHECK (direction IN ('received','issued')),
  cheque_no      varchar(40) NOT NULL,
  bank_name      varchar(120),
  customer_id    bigint REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id    bigint REFERENCES suppliers(id) ON DELETE SET NULL,
  party_name     varchar(160),
  amount         numeric(18,4) NOT NULL CHECK (amount > 0),
  issue_date     date NOT NULL,           -- received from the customer / handed to the supplier
  due_date       date NOT NULL,           -- the date written on the cheque
  account_id     bigint REFERENCES money_accounts(id) ON DELETE SET NULL,  -- deposited into / drawn on
  status         varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','deposited','cleared','bounced','cancelled')),
  deposited_on   date,
  cleared_on     date,
  bounced_on     date,
  bounce_reason  text,
  note           text,
  created_by     bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cheques_due_idx ON cheques (status, due_date);
CREATE INDEX IF NOT EXISTS cheques_party_idx ON cheques (customer_id, supplier_id);

-- vouchers: money in or out that is not a sale, purchase or expense
CREATE TABLE IF NOT EXISTS account_entries (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  voucher_no          varchar(40) NOT NULL UNIQUE,
  branch_id           bigint NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  account_id          bigint NOT NULL REFERENCES money_accounts(id) ON DELETE RESTRICT,
  entry_date          date NOT NULL,
  direction           varchar(3) NOT NULL CHECK (direction IN ('in','out')),
  amount              numeric(18,4) NOT NULL CHECK (amount > 0),
  kind                varchar(20) NOT NULL CHECK (kind IN ('other_income','owner_capital','owner_drawing','transfer','cheque','asset_purchase','asset_sale','adjustment')),
  income_category_id  bigint REFERENCES income_categories(id) ON DELETE RESTRICT,
  party_name          varchar(160),
  cheque_id           bigint REFERENCES cheques(id) ON DELETE RESTRICT,
  asset_id            bigint REFERENCES fixed_assets(id) ON DELETE RESTRICT,
  transfer_group      uuid,
  reference           varchar(120),
  note                text,
  created_by          bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  voided_at           timestamptz,
  voided_by           bigint REFERENCES users(id) ON DELETE SET NULL,
  void_reason         text
);
CREATE INDEX IF NOT EXISTS account_entries_account_idx ON account_entries (account_id, entry_date);
CREATE INDEX IF NOT EXISTS account_entries_kind_idx ON account_entries (kind, entry_date);

-- the cheque register clears cheques through this method; it never goes to an account by itself
INSERT INTO payment_methods (code, name, type, is_active, sort_order) VALUES ('cheque_register', 'Cheque (cleared)', 'other', false, 90)
ON CONFLICT (code) DO NOTHING;

-- a cash account and a bank account to start with; cash goes to the cash account, card, transfer and wallet to the bank
INSERT INTO money_accounts (name, type) SELECT 'Cash in hand', 'cash' WHERE NOT EXISTS (SELECT 1 FROM money_accounts);
INSERT INTO money_accounts (name, type) SELECT 'Bank account', 'bank' WHERE NOT EXISTS (SELECT 1 FROM money_accounts WHERE type = 'bank');
UPDATE payment_methods SET account_id = (SELECT id FROM money_accounts WHERE type = 'cash' ORDER BY id LIMIT 1)
 WHERE type = 'cash' AND account_id IS NULL;
UPDATE payment_methods SET account_id = (SELECT id FROM money_accounts WHERE type = 'bank' ORDER BY id LIMIT 1)
 WHERE type IN ('card','bank','wallet') AND account_id IS NULL;

-- every movement of money, by account (unlinked methods and customer credit are left out)
CREATE OR REPLACE VIEW account_ledger AS
WITH tz AS (SELECT coalesce((SELECT nullif(value->>'timezone','') FROM settings WHERE key = 'business'), 'UTC') AS name),
raw AS (
  SELECT coalesce(bma.account_id, pm.account_id) AS account_id, (sp.created_at AT TIME ZONE (SELECT name FROM tz))::date AS entry_date, sp.created_at AS ts,
         s.branch_id, 'in'::text AS direction, sp.amount, 'sale'::text AS kind, s.invoice_no::text AS reference, ('Sale · ' || pm.name)::text AS description,
         'sale'::text AS source, s.id AS source_id, c.name::text AS party
    FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id JOIN payment_methods pm ON pm.id = sp.method_id
    LEFT JOIN branch_method_accounts bma ON bma.branch_id = s.branch_id AND bma.method_id = sp.method_id
    LEFT JOIN customers c ON c.id = s.customer_id AND NOT c.is_walk_in
   WHERE s.status = 'completed' AND pm.type <> 'credit' AND pm.code <> 'cheque_register'
  UNION ALL
  -- payments on account not tied to a completed sale (advances, opening balances, payments kept after a void)
  SELECT coalesce(bma.account_id, pm.account_id), (cp.created_at AT TIME ZONE (SELECT name FROM tz))::date, cp.created_at,
         cp.branch_id, 'in', cp.amount, 'customer_payment', coalesce(cp.reference, ''), 'Customer payment · ' || pm.name,
         'customer', cp.customer_id, c.name
    FROM customer_payments cp JOIN payment_methods pm ON pm.id = cp.method_id JOIN customers c ON c.id = cp.customer_id
    LEFT JOIN sales s ON s.id = cp.sale_id
    LEFT JOIN branch_method_accounts bma ON bma.branch_id = cp.branch_id AND bma.method_id = cp.method_id
   WHERE (cp.sale_id IS NULL OR s.status <> 'completed') AND pm.type <> 'credit' AND pm.code <> 'cheque_register'
  UNION ALL
  SELECT coalesce(bma.account_id, pm.account_id), (r.created_at AT TIME ZONE (SELECT name FROM tz))::date, r.created_at,
         r.branch_id, 'out', r.refund_amount, 'refund', r.return_no, 'Refund · ' || pm.name, 'return', r.sale_id, c.name
    FROM sale_returns r JOIN payment_methods pm ON pm.id = r.refund_method_id
    LEFT JOIN customers c ON c.id = r.customer_id AND NOT c.is_walk_in
    LEFT JOIN branch_method_accounts bma ON bma.branch_id = r.branch_id AND bma.method_id = r.refund_method_id
   WHERE r.refund_amount > 0 AND pm.type <> 'credit' AND pm.code <> 'cheque_register'
  UNION ALL
  SELECT coalesce(bma.account_id, pm.account_id), pp.paid_at, pp.created_at,
         p.branch_id, 'out', pp.amount, 'supplier_payment', coalesce(p.ref_no, pp.reference, ''), 'Supplier payment · ' || pm.name,
         'supplier', pp.supplier_id, su.name
    FROM purchase_payments pp JOIN payment_methods pm ON pm.id = pp.method_id JOIN suppliers su ON su.id = pp.supplier_id
    LEFT JOIN purchases p ON p.id = pp.purchase_id
    LEFT JOIN branch_method_accounts bma ON bma.branch_id = p.branch_id AND bma.method_id = pp.method_id
   WHERE pm.type <> 'credit' AND pm.code <> 'cheque_register'
  UNION ALL
  SELECT coalesce(bma.account_id, pm.account_id), e.expense_date, e.created_at,
         e.branch_id, 'out', e.amount, 'expense', e.ref_no, 'Expense · ' || ec.name, 'expense', e.id, e.reference
    FROM expenses e JOIN payment_methods pm ON pm.id = e.method_id JOIN expense_categories ec ON ec.id = e.category_id
    LEFT JOIN branch_method_accounts bma ON bma.branch_id = e.branch_id AND bma.method_id = e.method_id
   WHERE e.status = 'active' AND pm.type <> 'credit' AND pm.code <> 'cheque_register'
  UNION ALL
  SELECT ae.account_id, ae.entry_date, ae.created_at, ae.branch_id, ae.direction, ae.amount, ae.kind, ae.voucher_no,
         CASE ae.kind WHEN 'other_income' THEN 'Other income · ' || coalesce(ic.name, '')
                      WHEN 'owner_capital' THEN 'Owner capital' WHEN 'owner_drawing' THEN 'Owner drawings'
                      WHEN 'transfer' THEN CASE ae.direction WHEN 'in' THEN 'Transfer in' ELSE 'Transfer out' END
                      WHEN 'cheque' THEN 'Cheque ' || coalesce(ch.cheque_no, '') || CASE ae.direction WHEN 'in' THEN ' cleared (received)' ELSE ' cleared (issued)' END
                      WHEN 'asset_purchase' THEN 'Asset bought · ' || coalesce(fa.name, '') WHEN 'asset_sale' THEN 'Asset sold · ' || coalesce(fa.name, '')
                      ELSE 'Adjustment' END,
         'voucher', ae.id, ae.party_name
    FROM account_entries ae LEFT JOIN income_categories ic ON ic.id = ae.income_category_id
    LEFT JOIN cheques ch ON ch.id = ae.cheque_id LEFT JOIN fixed_assets fa ON fa.id = ae.asset_id
   WHERE ae.voided_at IS NULL
)
SELECT r.account_id, r.entry_date, r.ts, r.branch_id, r.direction, r.amount, r.kind, r.reference, r.description, r.source, r.source_id, r.party
  FROM raw r JOIN money_accounts a ON a.id = r.account_id
 WHERE a.opening_date IS NULL OR r.entry_date >= a.opening_date;

INSERT INTO permissions (key, module, description) VALUES
 ('accounts.view','Finance','See cash and bank accounts, the cash book, other income and owner capital'),
 ('accounts.manage','Finance','Add accounts, vouchers, transfers, other income and owner capital or drawings'),
 ('cheques.manage','Finance','Record received and issued cheques and mark them cleared or bounced'),
 ('assets.manage','Finance','Add and dispose of fixed assets')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE (r.slug IN ('super_admin','admin','accountant') AND p.key IN ('accounts.view','accounts.manage','cheques.manage','assets.manage'))
    OR (r.slug = 'branch_manager' AND p.key = 'cheques.manage')
ON CONFLICT DO NOTHING;

INSERT INTO document_sequences (branch_id, doc_type, prefix)
SELECT id, 'voucher', 'VOU-' FROM branches ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- v1.7 phase E: customer follow-ups and visit history
CREATE TABLE IF NOT EXISTS customer_followups (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id   bigint NOT NULL REFERENCES customers(id),
  branch_id     bigint REFERENCES branches(id),
  kind          varchar(12) NOT NULL DEFAULT 'call' CHECK (kind IN ('call','visit','whatsapp','sms','email','meeting','other')),
  subject       varchar(160) NOT NULL,
  note          text,
  due_date      date,
  status        varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  outcome       text,
  assigned_to   bigint REFERENCES users(id),
  created_by    bigint REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  done_at       timestamptz,
  done_by       bigint REFERENCES users(id),
  CHECK (status <> 'open' OR due_date IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS customer_followups_customer_idx ON customer_followups (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS customer_followups_open_idx ON customer_followups (due_date) WHERE status = 'open';

INSERT INTO permissions (key, module, description) VALUES
 ('customers.followup','Customers','Log customer calls and visits and plan follow-ups')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.slug IN ('super_admin','admin','branch_manager','accountant','salesperson') AND p.key = 'customers.followup'
ON CONFLICT DO NOTHING;

INSERT INTO schema_migrations (version) VALUES ('1.7.0') ON CONFLICT DO NOTHING;
-- <<< v1.7.0 upgrade
COMMIT;
