-- =====================================================================
-- OryxPOS upgrade 1.6.0 -> 1.7.0  (additive only; keeps all data; safe to run once)
--   Phase B  price levels (Default, Family, Wholesale) with a price per product and level,
--            a level per customer and on each sale; quotations that become sales later.
--   Phase C  cash and bank accounts with a cash book built from every payment already recorded
--            (sales, customer and supplier payments, refunds, expenses) plus vouchers for other
--            income, owner capital and drawings, transfers and adjustments; a cheque register
--            (received and issued, due dates, cleared or bounced); fixed assets with depreciation.
-- Run with:  npm run db:migrate   (or psql "$DATABASE_URL" -f this file)
-- =====================================================================
BEGIN;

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
COMMIT;
