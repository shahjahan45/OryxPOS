# Upgrade scripts

`npm run db:migrate` applies every `upgrade_<from>_to_<to>.sql` in this folder, in file-name
order, that is not yet recorded in `schema_migrations`. Each script must:

1. run inside `BEGIN; … COMMIT;`,
2. be safe on a database at version `<from>` with real data (no destructive changes without a
   data migration), and
3. end with `INSERT INTO schema_migrations (version) VALUES ('<to>');`.

| Script | What it adds |
|---|---|
| `upgrade_1.1.0_to_1.2.0.sql` | Bill currency on sales (doc_* columns), currency symbol position and presets LKR/QAR/SAR/AED/USD (inactive), receipt printers, uploaded files (logo), branch details and bill texts, user phone and preferences, bill-design settings. Existing data is kept; nothing is re-valued. |
| `upgrade_1.0.0_to_1.1.0.sql` | Product variants and batches, stock allocations, purchase orders, currencies and FX on payments, commission rates, two-factor and password-reset tables, email log and new settings. Existing data is kept. |

`database/install.sql` already includes every upgrade, so a new installation needs no upgrade
script. Always back up before upgrading (docs/BACKUP_AND_RESTORE.md).

## upgrade_1.2.0_to_1.3.0.sql

Adds the `backoffice.access` permission (given to management roles; cashiers and salespeople use
the cashier sign-in), the `reminders` table, the new receipt keys (`show_promo`, `promo_title`,
`promo_text`, `promo_style`, `social_text`), switches automatic receipt printing on, moves shops
on the default Classic thermal template to Elegant, and adds `pos.allow_pin_login` (on).

## upgrade_1.3.0_to_1.4.0.sql

Supermarket POS. Adds the `pg_trgm` extension with trigram indexes on product SKU and barcode
(partial-code search), an index on active products by name and on sales by register session;
`registers.pos_mode` (standard or supermarket) and per-register invoice and label printers;
printer purpose (receipt, invoice, label), paper (58mm, 80mm, a4, a5, label), copies, auto-print,
layout and label size; the `pos.void_line` permission (given to Super Administrator,
Administrator, Branch Manager and any role that may override discounts); new POS settings
(`default_mode`, `scan_sound`, `require_approval_to_remove`, `show_product_images`) and the
`barcode` settings group for weighing-scale labels (off). Existing rows get defaults; nothing is
deleted. `pg_trgm` ships with PostgreSQL; the database user needs the right to create extensions
(the owner of the database has it on PostgreSQL 13 and later).

## upgrade_1.6.0_to_1.7.0.sql

Bill preview, price levels, quotations, cash & bank, follow-ups. Adds the tables `price_levels`
(Default, Family, Wholesale), `product_prices`, `quotations`, `quotation_items`, `money_accounts`
(seeded with "Cash in hand" and "Bank account"), `branch_method_accounts`, `income_categories`
(seeded), `fixed_assets`, `cheques`, `account_entries` and `customer_followups`; the columns
`customers.price_level_id`, `sales.price_level_id`, `sales.quotation_id` and
`payment_methods.account_id` (existing cash methods are linked to "Cash in hand", card, bank and
wallet methods to "Bank account"); an inactive internal payment method `cheque_register` used when
a cheque clears; the read-only view `account_ledger` (every money movement, built from the existing
payments, refunds, supplier payments and expenses, so old data shows up in the cash book at once);
document numbers QUO- and VOU-; and the permissions
`pos.price_level`, `quotations.manage`, `accounts.view`, `accounts.manage`, `cheques.manage`,
`assets.manage` and `customers.followup`. Nothing is deleted.

## upgrade_1.5.0_to_1.6.0.sql

PDF invoices, currencies, WhatsApp API and SMS. Adds the tables `invoice_documents` (saved PDF
versions with SHA-256), `fx_update_runs`, `app_secrets` (encrypted provider credentials),
`messages` (queue and log of WhatsApp and SMS), `message_events` and `contact_consents`; the
columns `currency_rate_history.source`, `expenses.currency_code/fx_rate/foreign_amount/foreign_tax`,
`digital_receipts.message_id` and `branches.country` (left empty on existing branches, which
means the digital-bill country, QA by default); the permissions `pos.change_currency` (given to every role that can sell,
so nothing changes for existing tills), `comms.view` and `comms.credentials`; and the settings
groups `exchange_rates` and `sms` (both off). Nothing is changed or deleted.

## upgrade_1.4.0_to_1.5.0.sql

Digital (paperless) bills. Adds the `digital_receipts` table (one row per bill sent on WhatsApp:
sale, mobile number in international digits, click or API, status, expiry, view count; the
secret link token is stored only as a SHA-256 hash) and the `digital_receipt` settings group
(switched on, click-to-send, paper as the default bill, country QA). Nothing else changes.
