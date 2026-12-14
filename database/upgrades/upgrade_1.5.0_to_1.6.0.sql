-- =====================================================================
-- OryxPOS upgrade 1.5.0 -> 1.6.0  (additive only; keeps all data; safe to run once)
--   Phase 1  invoice_documents: the PDF invoice of every sale, stored once with its SHA-256
--            fingerprint; a new version is added only when the sale itself changes
--            (payment, return, void). Old versions are never changed.
-- Run with:  npm run db:migrate   (or psql "$DATABASE_URL" -f this file)
-- =====================================================================
BEGIN;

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
COMMIT;
