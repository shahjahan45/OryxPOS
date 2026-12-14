# Testing report: OryxPOS v1.7.0

Date: 2026-12-13 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright), production build.

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint | Pass. 0 errors |
| Unit tests | Vitest | **35 / 35 pass** (28 from 1.6 + 7 new: depreciation, cash denominations) |
| Integration tests | Vitest on a real PostgreSQL database reinstalled from `install.sql` | **172 / 172 pass** (139 from 1.6 + 33 new) |
| Browser smoke test | 8 users × 101 screens plus all flows from 1.1 to 1.7 | **All 76 checks pass** |
| Phase A (browser) | Bill preview after a sale on both tills: layout switcher, Print, Options, Share | Pass (screenshots checked) |
| Phase B (browser) | Save the POS bill as a quotation, list it, open it on the POS with `?quote=`, bill it (marked converted), A4 print; a cashier cannot choose Wholesale prices (403) | Pass |
| Phase C (browser) | As the accountant: move money cash → bank, balances change, cash book adds up, CSV, clear a received cheque; a cashier cannot see the accounts (403) | Pass |
| Phase D (browser) | Balance sheet balances; cash flow from the start ends at today's total of all accounts; daybook shows the transfer; Excel export; a cashier is refused (403) | Pass |
| Phase E (browser) | As the manager: visit history on a customer, plan a follow-up, mark it done with an outcome, it appears in the history; shipping label with a barcode; cash count history by denomination | Pass |
| Upgrade 1.6.0 → 1.7.0 | The 1.6.0 package's full database dump → `db:migrate`; every column of every 1.6 table hashed before and after | Pass: all old rows identical (only new permissions, grants, document sequences, the internal "Cheque (cleared)" method and migration row added); schema the same as a fresh 1.7.0 install |
| Demo and dumps | `database/demo-data.sql` restored into a fresh install; `full-database-dump.sql` from the demo database | Pass |

**New integration tests**

* `v17-features.test.ts` (Phase A and B): price levels, customer levels and permissions, quotations
  (pricing, status rules, conversion on checkout, repricing to today's prices).
* `v17-finance.test.ts` (Phase C): accounts and payment-method links, ledger from sales, refunds,
  supplier payments and expenses, vouchers and voids, transfers, cheques (clearing applies the
  payment, bouncing does not), assets and disposal, permissions.
* `v17-reports.test.ts` (Phase D): income statement with other income and depreciation, daybook
  totals equal the ledger, cash flow excludes transfers and ends at the account balances, balance
  sheet balances and matches the cash book and stock, cashiers refused.
* `v17-followups.test.ts` (Phase E): logging and planning, checks and permissions, done with next
  follow-up, reopen and cancel, visit history order and sales visibility, cash count history.

**Not tested:** real thermal and label printers (shipping labels were checked on screen and as PDF
page size only), the Windows scripts on a real Windows PC, Share on a real phone. rtbms.com itself
could not be opened (sign-in only), so the comparison used your photos of BMS.

---

# Testing report: OryxPOS v1.6.0

Date: 2026-12-13 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright), production build.

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint | Pass. 0 errors |
| Unit tests | Vitest | **28 / 28 pass** |
| Integration tests | Vitest on a real PostgreSQL database reinstalled from `install.sql` | **139 / 139 pass** (110 from 1.5 + 29 new) |
| Browser smoke test | 8 roles × 79 screens plus all flows from 1.1 to 1.6 | **All 44 checks pass** |
| Phase 1 (browser) | Completion screen on both tills: Preview, Download (`INV-….pdf`, a real PDF), Share; PDF saved once and reused, new version after a design change | Pass |
| Phase 2 (browser) | Supermarket sale at a branch whose currency is AED: bill in AED, rate saved, totals in the main currency; cashier without the permission sees the branch currency only; automatic rate update against a simulated rate service, safety limit, run log; expense paid in AED | Pass |
| Phases 3 and 4 (browser, simulated providers) | Credentials saved encrypted and shown only as "ends in …"; Test connection reads the number and the template's approval; consent required; WhatsApp and SMS sent from the completion screen in the background, live status; signed webhook moves a message to Read, a bad signature is refused (401), verification challenge answered | Pass |
| Phase 5 (browser) | Communication log with filters, CSV export, Retry; phone-size screen without sideways scrolling | Pass (screenshots checked) |
| Upgrade 1.5.0 → 1.6.0 | The 1.5.0 package's full database dump (3,326 sales) → `db:migrate`; every column of every 1.5 table hashed before and after | Pass: all old rows identical (only new permissions, grants and settings added); schema identical to a fresh 1.6.0 install |
| Demo and dumps | `database/demo-data.sql` and `full-database-dump.sql` restored into empty databases | Pass |

**New integration tests**

* `v16-features.test.ts` (Phase 1 and 2): PDF saved in the background after checkout and reused,
  new version when the invoice changes, separate A5 copy, other branches refused; currency
  permission granted to selling roles on upgrade; branch currency enforced without
  `pos.change_currency`; automatic rates (applied with history, suspicious jumps held back, failure
  changes nothing, runs only when on and due); expenses in another currency.
* `v16-messaging.test.ts` (Phase 3 to 5): credentials encrypted, never returned, Super Admin only,
  audited; consent; a failing provider never fails the sale; retries with back-off; retry never
  duplicates; interrupted sends marked; webhook verification and signature (HMAC-SHA256 of the raw
  body); status order (a late "sent" never overrides "read"); SMS routing by branch country and
  override, number-country check; Text.lk request format; Ooredoo token, refresh after 401;
  test SMS; templates; communication log filters and branch limits.

**Not tested:** Meta's real WhatsApp Cloud API, Text.lk and Ooredoo accounts (none available; tested
against simulated services built from their documentation), Share on a real phone, the Windows
scripts on a real Windows PC.

---

# Testing report: OryxPOS v1.5.0

Date: 2026-12-13 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright), production build.

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint | Pass. 0 errors; 73 stylistic warnings |
| Unit tests | Vitest, incl. new mobile-number, WhatsApp message and link tests | **28 / 28 pass** |
| Integration tests | Vitest on a real PostgreSQL database reinstalled from `install.sql` | **110 / 110 pass** (98 from 1.4 + 12 new) |
| Browser smoke test | 8 roles × 76 screens plus all flows from 1.1 to 1.5 | **All 37 checks pass** |
| v1.5 flows (browser) | Standard POS: WhatsApp-only bill chosen on the payment screen, no paper printed, Enter opens WhatsApp with the customer's number and the bill. Supermarket POS: F10 sale, Alt+W, number typed, WhatsApp opened, focus back on the scan field. Sale page WhatsApp button and digital bills card; Sales > Digital bills with paper-saved figures; Settings > Digital bills; customer bill page on a phone-size screen, PDF download, unknown link page | **Pass** (screenshots checked) |
| Upgrade 1.4.0 → 1.5.0 | The 1.4.0 package's full database dump (3,484 sales) → `db:migrate` | Pass: all data kept; schema identical to a fresh 1.5.0 install |
| Fresh install | Empty DB → `db:migrate` → `db:demo` | Pass; schema version 1.5.0 |

**New integration tests (tests/integration/v15-features.test.ts):** upgrade and defaults; only the
hash of the link secret is stored; click-to-send message and WhatsApp link for a local number;
bill link with a public address: opens the bill, counts views, refuses unknown and expired links;
bad numbers, other branches' sales and switched-off digital bills refused; number saved on a
named customer but never overwritten and never on the walk-in customer; automatic sending against
a simulated WhatsApp Business API: PDF uploaded, template with the document and invoice sent, token
in the header, message id stored; WhatsApp's own error shown and the failure logged; settings
test for administrators only; history with paper-saved figures, managers only; the till receives
the settings without API ids; settings validation.

**Not tested:** Meta's real WhatsApp Business API (no account), WhatsApp desktop app on Windows,
real customers' phones opening a public link.

---

# Testing report: OryxPOS v1.4.0

Date: 2026-12-12 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright),
production build (`next build` + `next start`).

## Summary

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint | Pass. 0 errors; 72 stylistic warnings |
| Unit tests | Vitest: cart/tax/payment engine, ESC/POS encoder, LAN-address filter, **barcode and scale-label parser** | **25 / 25 pass** |
| Integration tests | Vitest against a real PostgreSQL database reinstalled from `install.sql` on every run | **98 / 98 pass** (81 from 1.3 + 17 new) |
| Large catalogue | 20,000 extra products inserted, then 50 barcode scans and a name search through the real services | Scan **1.1 ms** each, search **29 ms** (returns 20 of 2,857 matches); the query plan uses the barcode index |
| Production build | `next build` | Pass |
| Browser smoke test | `tests/e2e/smoke.mjs`: 8 roles × 74 screens, plus the 1.1 to 1.4 flows | **All 34 checks pass**: no server errors, no error screens, no console errors; screens outside a role were refused |
| v1.4 flows (browser) | Cashier lands on the POS home, live clock; Supermarket POS: open register, 3 scans incl. `2*code` give 2 lines, unknown barcode reported with the cart unchanged, scale label 1.250 kg, F2 search, F9 payment, F10 cash exact, auto-print notice, cart cleared; dark mode; printers page, preview dialog, POS and barcode settings, registers with till and printers; Supermarket receipt at 58 and 80 mm | **Pass** (screenshots checked) |
| Existing POS | Standard POS online and offline sale with sync, parallel bills, LKR bill, PDF, barcode field, auto-print (smoke test, unchanged) | **Pass** |
| Fresh install | Empty DB → `db:migrate` → `db:demo` | Pass; schema version 1.4.0 |
| Upgrade 1.3.0 → 1.4.0 | The 1.3.0 package's full database dump (3,427 sales, 100 products) → `db:migrate` from this package | Pass: all sales and products kept; schema identical to a fresh 1.4.0 install (`pg_dump --schema-only` compared) |
| SQL deliverables | `install.sql` + `demo-data.sql`, and `full-database-dump.sql`, into empty DBs | Restore without errors |

Commands: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e` (server running with demo data).

## New integration tests (tests/integration/v14-features.test.ts)

* **Upgrade:** version 1.4.0 recorded; `pos.void_line` given to management roles only; new POS and
  barcode settings present; trigram and sales indexes exist.
* **Scanning:** by barcode and by SKU (any case); unknown code → 404 `UNKNOWN_BARCODE`; scale
  labels give the weight (and, when set to price, the quantity from the price). Check digits and
  label formats are covered by the unit tests (tests/unit/barcode.test.ts).
* **Duplicate codes:** creating or editing a product with another product's barcode, or a barcode
  equal to another product's SKU (or the other way round), is refused; saving a product with its own
  codes works.
* **Search:** by name, part of a barcode, exact code first, pages, `%` and `_` treated as letters.
* **Context** for the Supermarket POS is sent without the product list.
* **Removal approval:** with approval required, a cashier needs a manager's PIN; without it, the
  removal is allowed; both are written to the audit log.
* **Selling:** a retried checkout with the same key records one sale; card payment for the exact
  amount; selling more than the stock is refused.
* **POS home:** user, role, register, till, shift, today's figures, sales by hour, recent sales.
* **Receipts:** lines carry the barcode; the Supermarket ESC/POS layout prints the codes.
* **Printers:** purpose, paper, copies and label size are validated; network connections only for
  receipt printers; one default per branch and purpose; registers only use printers of their own
  branch; cashiers see only their branch's printers and cannot change printers or settings.
* **Large catalogue:** see the summary.

## Not tested / open items (v1.4)

* Real barcode scanners, weighing scales, thermal, A4 and label printers (simulated in tests).
* Windows `.cmd` scripts on a real Windows PC (unchanged from 1.3 apart from the version text).
* Silent printing through `--kiosk-printing` (needs a real Windows printer).

---

# Testing report: OryxPOS v1.3.0

Date: 2026-12-07 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright),
production build (`next build` + `next start`).

## Summary

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint | Pass. 0 errors; 76 stylistic warnings (state reset in effects) |
| Unit tests | Vitest: cart/tax/payment engine, ESC/POS encoder, LAN-address filter | **20 / 20 pass** |
| Integration tests | Vitest against a real PostgreSQL database reinstalled from `install.sql` on every run | **81 / 81 pass** (66 from 1.2 + 15 new) |
| Production build | `next build` | Pass |
| Browser smoke test | `tests/e2e/smoke.mjs`: 8 roles × 70 screens, plus the v1.3 flows | **Pass**: no server errors, no error screens, no console errors; screens outside a role were refused |
| v1.3 flows (browser) | Cashier sign-in at `/cashier` with PIN; cashier sent away from the back office; sale with an empty discount reason; auto-print without pressing Print; Enter closes the done dialog after auto-print; payment dialog quick cash and split; Ctrl+K palette search; reminders create / snooze / done; numbered pagination with rows per page; submenus open and close | **Pass** |
| Fresh install | Empty DB → `db:migrate` → `db:demo` | Pass; schema version 1.3.0 |
| Upgrade 1.2.0 → 1.3.0 | Copy of the 1.2.0 demo database (3,435 sales) → `db:migrate` from this package | Pass: all sales kept; receipts switch to the Elegant template with auto-print on; schema identical to a fresh 1.3.0 install (`pg_dump --schema-only` compared) |
| SQL deliverables | `install.sql` + `demo-data.sql` into an empty DB | Restores without errors |

Commands: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e` (server running with demo data).

## New integration tests (tests/integration/v13-features.test.ts)

* **Upgrade:** schema 1.3.0 is recorded and `backoffice.access` is given to management roles only.
* **Discounts:** a discount without a reason is accepted.
* **Two sign-in doors:** cashier accounts are sent to the cashier sign-in; the PIN works on the
  cashier screen only, never for admin-level accounts, and only while Settings > POS allows it;
  managers keep back-office access; accounts that cannot sell are refused on the cashier screen.
* **Reminders:** create, list, snooze, complete and delete; a repeating reminder moves to its next
  future date; a reminder assigned to someone else stays private; live stock alerts only reach
  users who may see stock.
* **Search:** products are found by SKU and results respect permissions.
* **Bill design:** the new promotion fields validate and default correctly; ESC/POS output
  contains the promotion and the social line.

## Not tested / open items

* **`install-windows.cmd`, `start-oryxpos.cmd` and `upgrade-windows.cmd` were not run on a real
  Windows PC** (no Windows machine in the build environment). Each step they run (database
  creation, migrate, admin creation, build, start) was tested on Linux. If any step fails, the
  window stays open with the message; send a photo of it.
* Silent printing through the desktop shortcut (`--kiosk-printing`) depends on the Windows default
  printer and was not tested with a real printer.
* Real thermal printers, cash drawers and barcode scanners (as in 1.2).
* No Content-Security-Policy header for the app pages yet.

---

# Earlier report: v1.2.0

Date: 2026-12-07 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright),
production build (`next build` + `next start`).

## Summary

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint | Pass. 0 errors; 54 stylistic warnings (state reset in effects), as in 1.1 |
| Unit tests | Vitest: cart/tax/payment engine, ESC/POS encoder, LAN-address filter | **20 / 20 pass** |
| Integration tests | Vitest against a real PostgreSQL database reinstalled from `install.sql` on every run | **66 / 66 pass** (49 from 1.1 + 17 new) |
| Production build | `next build` | Pass |
| Browser smoke test | `tests/e2e/smoke.mjs`: 8 roles × 68 screens (12 new) = 544 page loads | **Pass**: no server errors, no error screens, no console errors; screens outside a role were refused |
| POS end to end (browser) | Online sale, offline sale + sync, dark mode, LKR bill with a second parallel bill open, PDF download | **Pass** |
| Fresh install | Empty DB → `install.sql` → `db:demo` | Pass; schema version 1.2.0, 4 preset currencies |
| Upgrade 1.1.0 → 1.2.0 | v1.1.0 `install.sql` + v1.1.0 demo data (3,380 sales) → `db:migrate` from this package | Pass: all sales, totals, products, customers and users unchanged; schema identical to a fresh 1.2.0 install (`pg_dump --schema-only` compared) |
| Backup script | `npm run db:backup` | Pass: 3.9 MB plain SQL file in `backups/` |
| SQL deliverables | `install.sql` + `demo-data.sql` into an empty DB | Restores without errors |

Commands: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e` (server running with demo data).

## New integration tests (tests/integration/v12-features.test.ts)

* **Bill currency:** an LKR bill books USD and paying exactly the LKR total settles it exactly;
  change is given in the bill currency when paid in the main currency; inactive bill currencies
  are refused; the main currency cannot change once sales exist; currency reports never add
  currencies together.
* **Bills:** PDF and ESC/POS bytes are built from the same receipt data; logo upload accepts real
  images only (SVG and renamed files refused).
* **Printers:** ESC/POS bytes reach a LAN printer (a local TCP listener) unchanged; one default
  printer per branch; a register can only use a printer of its own branch; public addresses are
  refused; other branches' printers are invisible and unusable for a cashier.
* **Branches:** a deactivated branch cannot open registers; a branch with an open register cannot
  be deactivated; the last active branch stays active; staff assignment needs user management and
  only a Super Administrator can assign Super Administrators.
* **Reports:** daily closing, shift summary and branch comparison include today's till; cashiers
  are refused.
* **Profile:** own details and theme are saved; emails stay unique.

## Security spot checks

* 1.1 checks repeated: unauthenticated API → 401; foreign `Origin` → 403; restricted endpoints → 403.
* Uploaded files are sniffed by content and served with `Content-Security-Policy: sandbox` and
  `X-Content-Type-Options: nosniff`.
* The print relay only connects to private/LAN addresses and only to printers configured by an
  administrator for the user's own branches; shared Windows printer names are validated and run
  without a shell.

## Not tested / open items

* **Real thermal printers, cash drawers, USB/Bluetooth printers and barcode scanners.** The
  ESC/POS output follows the Epson ESC/POS command set and was checked byte by byte and sent to a
  test TCP listener, but not printed on paper. Please do a test print on your printer
  (Settings > Printers > Test) and report anything that looks wrong.
* `upgrade-windows.cmd` and Windows shared-printer printing were not run on Windows (no Windows
  machine in the build environment); the steps they run were each tested on Linux.
* Sending through a real SMTP server, authenticator apps on a real phone, Docker image build,
  real iOS/Android devices (as in 1.1).
* No Content-Security-Policy header for the app pages yet.

---

# Earlier report: v1.1.0

Date: 2026-12-06 · Environment: Linux, Node.js 22, PostgreSQL 16, Chromium (Playwright),
production build (`next build` + `next start`).

## Summary

| Area | How | Result |
|---|---|---|
| Static checks | `tsc --noEmit` (strict), ESLint (Next.js + React Compiler rules) | Pass. 0 errors; 38 warnings, all stylistic (state reset in effects, see below) |
| Unit tests | Vitest, cart/tax/discount/rounding/payment/costing engine | **15 / 15 pass** |
| Integration tests | Vitest against a real PostgreSQL database reinstalled from `install.sql` on every run | **49 / 49 pass** (25 from 1.0 + 24 new) |
| Production build | `next build` | Pass (all pages and 75 API endpoints compile) |
| Browser smoke test | `tests/e2e/smoke.mjs`: 8 roles × 56 screens (17 new) = 448 page loads | **Pass**: no server errors, no error screens, no console errors; screens outside a role were refused |
| POS end to end (browser) | Open register → add item → pay cash → receipt; go offline → sell → reconnect → sync | **Pass** (online INV-002164, offline sale synced) |
| Fresh install | Empty DB → `install.sql` → `db:demo` (3,380 sales, 100 products, 4 purchase orders) | Pass (≈25 s) |
| Install from the ZIP | Unzip into a clean folder → `npm ci` → `db:migrate` → `db:admin` → `next build` → `next start` | Pass (43 s); health check reports schema 1.1.0; new admin is forced to change password |
| Upgrade from 1.0.0 | v1.0.0 `install.sql` + v1.0.0 demo data → `db:migrate` from the 1.1.0 package | Pass: upgrade script applied once, 3,342 sales kept, stock = ledger everywhere. Schema after upgrade is identical to a fresh 1.1.0 install (compared with `pg_dump --schema-only`) |
| SQL deliverables | `install.sql` + `demo-data.sql` into an empty DB; `full-database-dump.sql` into an empty DB | Both restore without errors; row counts identical to the source |
| Reports | All 24 reports as JSON, CSV and XLSX, all branches, 90 days | **72 / 72** return 200 |
| Data integrity on demo data | Stock = ledger; batch quantities = stock for batch-tracked products; received quantities on purchase orders = linked purchase lines; no sale lines on parent products | 0 mismatches in every check |

Commands: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e` (server running with demo data).

## New integration tests (tests/integration/v11-features.test.ts)

**Batches and expiry:** opening stock goes into a named batch; purchases record batch and
expiry and sales take the earliest expiry first (FEFO); expired stock cannot be sold and the
till is told why; expired batches are written off with an adjustment and lead the expiry
report; a void puts stock back into the same batches; transfers carry batch number and expiry
to the other branch and cancelling restores the source batches; supplier returns leave from the
batch they arrived in; turning tracking on moves existing stock into an UNBATCHED batch.

**Variants:** a parent is not sellable, generated variants are; renaming the parent renames
its variants; a parent with variants cannot be deleted; a product with sales cannot become a parent.

**Purchase orders:** draft → ordered → partly received → received; lines must belong to the
order and the supplier must match; cashiers cannot create orders.

**Currencies:** conversion at the server's rate, main-currency booking with the foreign amount
kept; rate history; inactive or unknown currencies refused.

**Commissions:** category rate, then personal rate, then default; returns reduce commission.

**Two-factor:** RFC 6238 test vectors and replay refusal; set-up, sign-in with a code, one-time
recovery code, admin reset; administrators forced to set it up when required.

**Email and password reset:** clear error without SMTP; receipt sent and logged; reset answers
the same for unknown addresses, token is single use, and the reset signs out every session.

**Language:** overrides replace built-in texts and fill placeholders.

The 1.0 tests (authentication, selling, idempotent checkout, approvals, returns/voids, register
close, purchasing/stock, access control, audit) all still pass unchanged.

## Security spot checks

* 1.0 checks repeated: unauthenticated API → 401; foreign `Origin` → 403; cashier calling
  restricted endpoints → 403; invalid input → 422; portal users see only their own documents.
* Two-factor secrets are stored encrypted (AES-256-GCM with a key derived from `APP_SECRET`);
  recovery codes and reset tokens are stored as hashes only; a half-signed-in session (password
  correct, code missing) cannot call any API; 5 wrong codes end the attempt.
* Password reset never reveals whether an account exists.

## Not tested / open items

* Sending through a real SMTP server: email was tested with the logging transport, which
  builds the full message (recipient, subject, HTML body) but does not deliver it.
  Use Settings > Security & email > *Send test email* after configuring `SMTP_*`.
* Authenticator apps on a real phone (codes were checked against the RFC 6238 vectors and
  generated in the tests with the same algorithm the apps use).
* Right-to-left layout beyond the page direction (see KNOWN_LIMITATIONS).
* Physical label printers (label sheets checked as print previews).
* Docker image build and `docker compose` start (no Docker engine in the build environment).
* Real thermal printers, cash drawers, USB barcode scanners and real iOS/Android devices.
* ESLint warnings left as warnings: `set-state-in-effect` and `purity`, as in 1.0.
* No Content-Security-Policy header is set yet (other security headers are).
