-- =====================================================================
-- OryxPOS upgrade 1.4.0 -> 1.5.0  (keeps all data; safe to run once)
--   * Digital (paperless) bills: after a sale the cashier can send the bill to the
--     customer's mobile number on WhatsApp
--       - table digital_receipts: every digital bill sent, with a secure link token
--         (only its SHA-256 hash is stored), status, expiry and view count
--       - settings group "digital_receipt" (on, WhatsApp click-to-send, paper by default)
-- Run with:  npm run db:migrate   (or psql "$DATABASE_URL" -f this file)
-- =====================================================================
BEGIN;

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
COMMIT;
