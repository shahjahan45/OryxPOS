-- =====================================================================
-- OryxPOS upgrade 1.2.0 -> 1.3.0  (keeps all data; safe to run once)
--   * separate cashier sign-in: new permission backoffice.access
--   * reminders (to-dos with due dates, optional repeat)
--   * receipt: "elegant" thermal template, promotion text under the barcode, social line,
--     automatic printing after each sale switched on
--   * discount reason is optional (no schema change)
-- Run with:  npm run db:migrate   (or psql "$DATABASE_URL" -f this file)
-- =====================================================================
BEGIN;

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
COMMIT;
