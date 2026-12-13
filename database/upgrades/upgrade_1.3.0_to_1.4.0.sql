-- =====================================================================
-- OryxPOS upgrade 1.3.0 -> 1.4.0  (keeps all data; safe to run once)
--   * Supermarket POS: barcode-first till for 10,000+ products
--       - faster partial search on SKU and barcode (trigram indexes)
--       - each register (terminal) chooses Standard or Supermarket POS
--       - scale / weighed-item barcodes (settings group "barcode")
--       - new permission pos.void_line: remove scanned items and cancel bills
--         without a manager when "approval to remove items" is switched on
--   * Printer setup per branch and terminal: purpose (receipt / A4-A5 invoice / label),
--     58 mm, 80 mm, A4, A5 and label paper, copies, auto-print and layout per printer
--   * "Supermarket" thermal receipt layout
-- Run with:  npm run db:migrate   (or psql "$DATABASE_URL" -f this file)
-- =====================================================================
BEGIN;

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
COMMIT;
