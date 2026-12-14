# Changelog

## 1.7.0 (2026-12-13): bill preview, price levels, quotations, cash & bank, financial statements, follow-ups

Upgrade a 1.6.0 (or older) database with `npm run db:migrate` after a backup, or on Windows
double-click `upgrade-windows.cmd`. The upgrade only **adds** tables, columns, a view, permissions and
settings, in one transaction. No existing row is changed except for linking the existing payment
methods to the two new starting accounts ("Cash in hand" and "Bank account").

### Phase A: bill preview after a sale
* After every sale (Standard and Supermarket POS) a **bill preview** opens with the real bill, a
  **layout switcher** (Classic, Compact, Modern, Elegant, Supermarket; arrow keys work), and Close,
  Options (A5 or A4 invoice, download PDF), Print and Share. It can be
  switched off in Settings > POS (`pos.bill_preview`).
* The return-policy text on the bill now has its own heading.

### Phase B: price levels and quotations
* **Price levels**: Default, Family and Wholesale (add more). Set a price per product and level, or
  fill a level in bulk ("8 % below the normal price, rounded to 0.05"). A customer can have a level;
  their bills use it automatically. Picking another level on the POS needs the new permission
  `pos.price_level`.
* **Quotations** (`quotations.manage`): save the POS bill as a quotation (QUO-… numbers), print it
  on A4 with your logo, accept or cancel it, and open it later on either POS to bill it at today's
  prices (the POS tells you what changed). The bill keeps a link to the quotation.

### Phase C: cash & bank
* New **Cash & bank** section: cash, bank and wallet **accounts** with opening balances; each
  payment method (per branch if needed) is linked to an account, so sales, payments, refunds,
  supplier payments and expenses land in the right account automatically.
* **Cash book** per account with running balance, filters and CSV.
* **Move money** between accounts, **other income** by category, **owner capital and drawings**,
  vouchers (VOU-…) that can be voided with a reason.
* **Cheque register**: received and issued cheques with due dates; deposit, clear, bounce or cancel.
  A customer's cheque lowers what they owe only when it clears.
* **Fixed assets** with straight-line monthly depreciation, book value and disposal (gain or loss).
* Bell alerts for cheques due within 3 days and cheques bounced in the last week.
* New permissions `accounts.view`, `accounts.manage`, `cheques.manage`, `assets.manage`.

### Phase D: financial statements
* **Income statement** (the Profit and loss report, same address) now includes depreciation, other
  income by category and gains or losses on assets sold.
* **Daybook**: every money movement in time order with account, party, money in and out.
* **Cash flow statement** (direct method): operating, investing and financing; transfers between your
  own accounts are left out; start and end balances for the whole business.
* **Balance sheet** for the whole business today: accounts, receivables, stock at cost, fixed assets
  at book value, payables, customer advances, owner capital and drawings. Retained profit is the
  balancing figure (OryxPOS has no record of your equity before you started using it).
* All of them print and export to Excel and CSV.

### Phase E: customer follow-ups, shipping labels, cash counts
* **Customer follow-ups** (`customers.followup`): log a call or visit, or plan a follow-up with a date
  and a person. **Customers > Follow-ups** lists overdue, today, next 7 days, mine and done, with
  call and WhatsApp links. Mark done with what happened and plan the next one in the same step.
  Due follow-ups show in the bell.
* **Visit history** on the customer page: purchases, calls and visits together, newest first.
* **Shipping labels** for a bill (sale page > Shipping label): from/to addresses, phone, bill number
  and barcode, pieces and cash-on-delivery amount; 100 × 150 mm, 100 × 100 mm or A6. Any text on the
  label can be corrected on screen before printing. Several bills: `/print/shipping?ids=1,2,3`.
* **Cash count history** report: the notes and coins counted at every register closing, or totals
  per note and coin. The closing screen now lists the notes and coins of your currency (QAR 500/200,
  LKR 5000/2000/1000, SAR, AED, USD and more) instead of one fixed list, and the session page shows
  the count.

## 1.6.0 (2026-12-13): PDF invoices, multi-currency, WhatsApp API and SMS

Upgrade a 1.5.0 (or older) database with `npm run db:migrate` after a backup, or on Windows
double-click `upgrade-windows.cmd`. The upgrade only **adds** tables, columns, permissions and
settings, in one transaction. Checked on the 1.5.0 package's full database dump (3,326 sales):
every row of every existing table kept unchanged, schema identical to a fresh 1.6.0 install.

### Phase 1: PDF invoices
* Every sale's invoice is saved as a **PDF in the database** (`invoice_documents`), made in the
  background right after the sale, so the till never waits. If the bill design or the sale changes,
  a new version is saved; old versions are kept, each with its SHA-256 fingerprint.
* The completion screen (both tills) and the sale page offer **Preview, Print, Download and
  Share** (Share uses the phone's or tablet's share sheet where the browser supports it, otherwise
  it downloads). Older sales get their PDF the first time someone opens it.

### Phase 2: currencies
* **Branch currency**: each branch sells in its own default bill currency (Supermarket POS too).
* New permission **Change the bill currency on the POS** (`pos.change_currency`). Without it the
  cashier sees the branch currency only. Existing roles that can sell keep the switch.
* **Automatic exchange rates** (optional, off by default): Settings > Currencies > *Automatic
  rates* fetches rates from ExchangeRate-API's free open service ("Rates By Exchange Rate API")
  once a day, with a safety limit (a jump bigger than 15 % is reported, not applied), a run log
  and *Update rates now*. Manual rates work as before. Every rate change is in the history with its source
  (manual, automatic or main-currency change).
* The rate is stored on every sale, payment and (new) **expense paid in another currency**.
  Totals and reports add up amounts in the main currency only; different currencies are never added
  together.

### Phase 3: WhatsApp Business Platform (Cloud API)
* Credentials (access token, app secret, verify token) are entered by the Super Admin in
  **Settings > Communications**, stored **encrypted** (AES-256-GCM with `APP_SECRET`), never sent to
  the browser (only "set, ends in …"), and every change is in the audit log.
* **Test connection** reads the phone number and checks that the `digital_bill` template is approved.
* Messages are sent **from the server, in the background** through a message queue: a failed or
  slow message never cancels or delays a sale. Temporary errors are retried after 1, 5 and 15
  minutes; a message is never sent twice (idempotency keys, safe retry).
* **Delivery statuses** (Pending, Sent, Delivered, Read, Failed) come from Meta's webhook at
  `/api/v1/webhooks/whatsapp`; every call's `X-Hub-Signature-256` is checked with the app secret.
* **Consent**: the cashier ticks that the customer agreed (can be switched off); consents are saved.
* Click-to-send (v1.5) still works without any set-up.

### Phase 4: SMS
* One SMS interface with two gateways: **Text.lk** (Sri Lanka, API v3) and **Ooredoo** (Qatar,
  Ooredoo API Platform, TMF681 Communication Message v4 with OAuth2 client credentials).
* **Routing by branch country** (new *Country* field on branches): LK → Text.lk, QA → Ooredoo, with
  a Super Admin override that sends everything through one gateway. Numbers are stored in
  international format (+974…, +94…); a number from another country is refused unless the check is
  switched off.
* Sender ID / sender name per gateway, editable templates (bill, payment, order, transaction) with
  placeholders, at most 5 texts per sale per hour, logs and the same background queue and retries.
* **Send SMS** on the completion screen and on the sale page, next to WhatsApp.

### Phase 5: communication log and completion screen
* **Sales > Communication log**: customer, mobile, invoice, channel, provider, branch, date and
  time, status and failure reason; search, date, branch, channel, provider and status filters;
  **CSV export**; **Retry** for failed messages (never creates a duplicate). Managers see their
  branches only.
* Completion screen: invoice number, total, currency and payment method, Preview, Print, Download,
  Share, Send via WhatsApp, Send SMS and New sale, with the **live status** of each message.
* The sale page has a *Messages* card with the full delivery history.
* Top bar fits phone screens (no sideways scrolling).

### New API
* `GET /api/v1/sales/{id}/pdf` (`?inline=1`, `format=a4|a5`), `POST /api/v1/sales/{id}/sms`,
  `GET /api/v1/messages` (`?format=csv`), `GET /api/v1/messages/{id}`,
  `POST /api/v1/messages/{id}/retry`, `GET|POST /api/v1/currencies/rates`,
  `GET|PUT /api/v1/settings/credentials`, `POST /api/v1/settings/whatsapp-check`,
  `POST /api/v1/settings/sms-test`, `GET|POST /api/v1/webhooks/whatsapp` (Meta only, signed).

## 1.5.0 (2026-12-13): Digital bills on WhatsApp

Upgrade a 1.4.0 (or older) database with `npm run db:migrate` after a backup, or on Windows
double-click `upgrade-windows.cmd`. The upgrade only adds one table and one settings group, in one
transaction. Checked on a copy of the 1.4.0 demo database: all data kept, schema identical to a
fresh 1.5.0 install.

### Paperless bills
* **Bill choice on the payment screen (F9)**: *Paper*, *WhatsApp* (no paper) or *Both*, with the
  customer's mobile number (filled in from the selected customer). The default is set in
  Settings > Digital bills. A WhatsApp-only sale prints nothing.
* **After every sale** the till offers *Digital bill on WhatsApp* (can be switched off):
  * Standard POS: in the sale-completed window; when WhatsApp was chosen, Enter sends.
  * Supermarket POS: in the last-sale panel, **Alt+W**, without taking the focus from the scan
    field, so scanning the next customer is never interrupted.
* Mobile numbers are checked and read in the shop's country: `5512 3456`, `+974 5512 3456`,
  `00974…` and Sri Lankan `077…` (with country LK) all work. Landlines are refused.
* **Two ways to send** (Settings > Digital bills):
  * **Click-to-send** (default, no set-up, free): OryxPOS opens WhatsApp (desktop app or WhatsApp
    Web) with the customer's number and the bill typed in: items, totals, payment and change. The
    cashier presses Send. WhatsApp does not allow sending without that press from a normal account.
  * **Automatic** (WhatsApp Business Platform / Cloud API): the bill PDF is uploaded and sent with
    an approved template, no click needed. Needs a Meta business account, the phone number id, an
    approved template and `WHATSAPP_TOKEN` in `.env`. Meta charges per message.
* **Bill link** (optional): when OryxPOS has a public https address, every message carries a
  private link (`/bill/<secret>`) where the customer views, prints or downloads the PDF bill. Links
  expire (90 days by default); only a hash of the secret is stored; pages are not indexed. On a
  local install no link is added (customers' phones cannot reach it).
* The number is saved on the customer's account when it has none (never on the walk-in customer).
* Every digital bill is logged: **Sales > Digital bills** lists them with the paper receipts saved,
  link views and failures; each sale page has a **WhatsApp** button and a *Digital bills* card.
* Settings > Digital bills: on/off, ask after every sale, default bill, country, sending method,
  app or WhatsApp Web, message text with placeholders, items in the message, public address, link
  lifetime, API details, and a **Send a test** box.

### New API
* `POST /api/v1/sales/{id}/digital-receipt`, `GET /api/v1/sales/{id}/digital-receipt`,
  `GET /api/v1/digital-receipts`, `POST /api/v1/settings/whatsapp-test`. Public (no sign-in, secret
  token): `GET /bill/{token}`, `GET /bill/{token}/pdf`.

## 1.4.0 (2026-12-12): Supermarket & grocery POS

An enhancement of 1.3: the same database, sign-ins, roles, sales, stock and reports. Upgrade a
1.3.0 database with `npm run db:migrate` after a backup (`npm run db:backup`), or on Windows
double-click `upgrade-windows.cmd`. The upgrade only adds indexes, columns with defaults, one
permission and new settings, in one transaction. No data is changed or deleted. Checked on a copy
of the 1.3.0 demo database: every sale and product kept, and the upgraded schema is identical to a
fresh 1.4.0 install.

### Supermarket POS (new, `/pos/market`)
* A second, **barcode-first till** next to the Standard POS (product tiles). Each register chooses
  its till under Settings > Branches & registers (*Till*). Both tills share sales, held bills,
  returns, offline sync, printing and permissions.
* The scan field always has the focus. A scan finds the product **on the server** and adds it to the
  cart at once; the next scan can follow straight away (scans are queued, never lost or doubled).
  * `3*code` (or `3x code`) adds 3; scanning the same code again adds to its line.
  * **Unknown barcode**: red banner, low beep, cart unchanged.
  * **Weighing-scale labels** (EAN-13 with prefix 20 to 29): the weight (or price) is read from the
    label. Settings > POS > *Barcodes and scale labels*. Products sold by weight that are scanned
    without a label ask for the weight.
* **Cart table**, always visible: #, product and barcode, quantity stepper, unit price, discount,
  subtotal, with smooth row animations. Up to 4 parallel bills (Alt+1 to 4, Alt+N).
* **Checkout panel**, always visible: items, subtotal, discount, tax, a large total, **Cash exact
  (F10)**, **Card exact (F11)**, **Checkout (F9)** for change, split and other methods, and the last
  sale with change and Print again / A4 invoice.
* **Find products (F2)** searches name, SKU and barcode on the server, 20 at a time with pages
  (PgUp/PgDn) and category chips. The browser never loads the whole catalogue.
* Keyboard first: ↑/↓ choose a line, + / − change quantity, Del removes, Q sets the quantity,
  F3 customer, F4 discount, F6 hold, F7 held bills, Ctrl+Del cancel bill, Ctrl+P reprint, F1 help.
* **Removing items and cancelling bills follow permissions.** New permission *Remove items /
  cancel bills* (`pos.void_line`). With Settings > POS > *Removing a scanned item or cancelling a
  bill needs a manager* switched on, cashiers without it need a manager's PIN. Every removal and
  cancelled bill is written to the audit log.
* **No duplicate sales**: each bill is sent with its own key, so a double press or a retry after a
  network error records one sale only.
* Works offline like the Standard POS: recently scanned products are kept on the device and sales
  are queued and synced.

### POS home (new, `/pos/home`)
* Cashiers land here after signing in. A dark header with greeting, name and role, branch, register
  and its status, and a live clock with date.
* **Start selling** (Enter) opens the till of your register; **Open a register** when none is open.
* Eight quick actions on keys 1 to 8: Supermarket POS, Standard POS, open register or cash in/out,
  held bills, return, reprint last receipt, switch cashier, back office or reminders.
* Today's own figures (sales, transactions, items, open bills), the current shift by payment method
  and sales by hour, with recent sales. Refreshes every minute.

### Printers per branch and terminal
* Printers now have a **purpose**: *Receipts* (58 or 80 mm thermal), *A4 / A5 invoices* or
  *Labels* (with label width and height), plus **copies** (1 to 5), **auto-print** (follow the bill
  design, always, never) and a **receipt layout**.
* One default printer per branch **and** purpose. Each register (terminal) can have its own
  receipt, invoice and label printer; a register may only use printers of its own branch.
* **Preview** shows the receipt with sample data at the printer's width; **Test** prints it.
* New receipt layout **Supermarket**: code column, quantity × price, item and line counts, a tax
  summary, paid amount and boxed change, thank-you line. Adapts to 58 mm, 80 mm and A4.
* Label printers appear as roll sizes on the label printing page, preselected.

### Admin
* Settings > POS: default till, removal approval, scan beep, product pictures in search, and the
  new *Barcodes and scale labels* section.
* Product barcodes must be unique, and cannot equal another product's SKU (and the other way
  round), so a scan always finds one product.

### Smooth interface
* Dialogs and menus animate in **and out**; tab underlines slide; cart rows slide in and out; scan
  feedback flashes; page loads show a skeleton. All animations are short (150 to 250 ms) and
  respect "reduce motion". The sidebar keeps its scroll position between pages.
* Uses the `motion` library (Framer Motion) for the cart, tabs and scan banner.

### Speed
* New indexes: trigram indexes on SKU and barcode for partial matches, an active-products-by-name
  index and a sales-by-session index. Measured on 20,000 products: barcode scan 1.1 ms, name search
  29 ms (server side, see TESTING_REPORT).
* API rate limit default raised to 3,000 requests per minute (`API_RATE_LIMIT`), because all tills
  of a local install share one address.

### New API
* `GET /api/v1/pos/context`, `GET /api/v1/pos/scan?code=`, `GET /api/v1/pos/products`,
  `GET /api/v1/pos/home`, `POST /api/v1/pos/authorize`. See API.md.

## 1.3.0 (2026-12-07): OryxPOS

Upgrade a 1.2.0 database with `npm run db:migrate` after a backup (`npm run db:backup`). On
Windows, double-click `upgrade-windows.cmd` (docs/UPGRADE_WINDOWS.md). The upgrade only adds a
permission, a `reminders` table and new receipt settings, inside one transaction; no data is
changed or deleted. New PCs can use the new one-click `install-windows.cmd`.

### Brand
* The product is now **OryxPOS**: new logo mark (an "O" crowned by oryx horns), app icon,
  sign-in pages, sidebar, window titles, installable app name and a warm orange accent colour.
  Your own shop name still prints on bills.

### Sign-in
* **Separate cashier and back-office sign-in.**
  * `/cashier` is a full-screen cashier terminal sign-in with a large clock and a touch keypad.
    Cashiers may use their **PIN** instead of the password (Settings > POS > *Cashiers may sign
    in with their PIN*). Admin-level accounts always need their password.
  * `/login` is the back-office (admin) sign-in, redesigned.
  * New permission **Back office access** (`backoffice.access`). The upgrade gives it to Super
    Administrator, Administrator, Branch Manager, Accountant, Inventory Manager and any custom
    role that manages stock, purchases, reports, users or settings. Cashiers and salespeople
    sign in on the cashier screen and stay on the POS. Give the permission to a role in
    Settings > Roles if it should also open the back office.
  * The POS menu has **Switch cashier (sign out)**, which returns to the cashier sign-in.

### POS
* Professional dark-ready layout:
  * category chips with product counts,
  * product cards with picture (or coloured initials), stock badge, "Out" badge and in-cart count,
  * a separate **Scan barcode** field (F12), with `/` or F2 for search,
  * an orange **Checkout** button (F9) showing items and total,
  * the bell and theme switch in the POS header.
* New **payment screen**:
  * methods listed on the left (Cash "with change", Card, Wallet/QR, Bank),
  * a large amount field and quick cash amounts (Exact and rounded notes),
  * clear Remaining and Change boxes,
  * **Split payment** for several methods or currencies.
* **Automatic receipt printing is on by default.** The receipt prints as soon as the sale
  completes and the "Sale completed" window says so. With the OryxPOS desktop shortcut,
  receipts print without the print dialog (`--kiosk-printing`). Network, USB and serial
  printers never show a dialog.
* After auto-printing, Enter starts the next sale. Before, the print frame kept the keyboard
  focus.
* **Discount reason is optional.**

### Receipts and bill designer
* New **Elegant** small-bill template, now the default:
  * large logo and shop name,
  * tidy invoice/date/cashier grid,
  * items with qty × price underneath,
  * rounded black total band,
  * "You saved" pill and a bold thank-you line.
  Shops on the old default (Classic) are moved to Elegant by the upgrade. Any other template
  you chose is kept.
* **Promotion under the barcode**:
  * a headline and details, styled as a coupon (dashed box with scissors), a black banner or
    plain text,
  * ready-made ideas,
  * printed on the thermal (screen and ESC/POS), A5 and A4 bills.
* **Social / website line** at the bottom of every bill.
* The logo is uploaded in Bill designer > Logo & header.

### Navigation and look
* **Ctrl+K command palette** from anywhere in the back office:
  * pages, products, sales, customers, suppliers and purchases,
  * tabs with counts,
  * keyboard navigation (↑ ↓ Enter, Tab to switch tab, Esc).
* **Sidebar submenus** (Sales, Products, Stock, Purchases, Reports, Settings):
  * smooth open and close animation,
  * only one item highlighted,
  * **Keep sidebar open** switch: when it is off, the sidebar is a thin icon rail that slides
    open while the mouse is over it.
* **Pagination** with page numbers, first/last, "Showing 1–25 of 1,234" and a rows-per-page
  picker (10/25/50/100).

### Reminders
* New **Reminders** page and a **notification bell** in the header and the POS.
* Your own reminders:
  * a due date,
  * a repeat of daily, weekly or monthly,
  * for everyone in the branch or for one person,
  * snooze, done and edit.
* Live alerts, worked out from your data with nothing to set up:
  * out of stock and low stock,
  * expired and expiring batches,
  * overdue customer credit bills and supplier bills due,
  * registers open for more than 14 hours,
  * stock transfers to receive and late purchase orders.
* When a reminder becomes due, a pop-up appears on the screen.

### Install on a PC
* **`install-windows.cmd`**: one double-click sets up a new PC.
  * It checks Node.js and PostgreSQL and offers to install them with winget.
  * It creates the database and its own database user with a random password, writes `.env`,
    and creates the administrator (the password is not left in the file).
  * It builds the app and creates the **OryxPOS** and **OryxPOS Cashier** desktop shortcuts.
  * It can start the server automatically when Windows starts.
* `start-oryxpos.cmd` starts the server if needed and opens OryxPOS in its own app window
  (Edge or Chrome). `start-server.cmd` runs only the server.

### Fixes
* The Reports list showed "Branch comparison" twice; the older duplicate was removed.

## 1.2.0 (2026-12-07)

Upgrade a 1.1.0 database with `npm run db:migrate` after a backup (`npm run db:backup`). On
Windows, double-click `upgrade-windows.cmd` (docs/UPGRADE_WINDOWS.md). Nothing is deleted or
re-valued: the upgrade only adds tables, columns and settings, inside one transaction. New
installs use `database/install.sql`, which already contains everything below.

### Look and feel
* New design: refreshed colours, cards with soft shadows, gradient quick-access tiles, smooth page,
  tab, menu, dialog and sidebar transitions, skeleton loaders while pages load, press and hover
  feedback. Animations are short and are switched off for people who ask their system for
  reduced motion.
* **Dark mode** (light, dark or follow the system) from the header, the user menu or the profile.
* **Home page** with a greeting, live clock, today's figures and quick-access tiles for every task,
  plus "Frequently used" tiles that learn from what each user opens.
* **Collapsible sidebar** (Ctrl+B) with collapsible groups, remembered per computer.
* **Profile & account page**: name, email, phone, theme, start page (Home, Dashboard or POS),
  password, two-factor, sign out other devices.
* Tables: click a column title to sort, filter box, CSV export (settings lists).
* Live dashboard: refreshes every minute while it is open.

### Currencies
* Preset currencies **LKR, QAR, SAR, AED** (and USD when it is not the main currency), with
  correct symbols and symbol position. They are added switched off; switch on the ones you take.
* **Main currency** can be chosen on Settings > Currencies (before the first transaction), with
  optional conversion of product prices.
* **Bill currency** on the POS: issue the bill in any active currency. Prices, totals, receipts,
  PDFs and change are shown in that currency; the books stay in the main currency and the rate is
  stored with the sale. Paying exactly the bill total always settles it exactly.
* Branch default bill currency.
* Reports: **Sales by bill currency** and **Payments by currency**.

### Bills and printing
* **Bill designer** (Settings > Bill designer) with live preview of 80 mm, 58 mm, A5 and A4: logo
  upload, templates (receipt classic / compact / modern, invoice standard / modern), font, size,
  margins, alignment, spacing, header and footer text, return policy, notes, payment information,
  show or hide every field (business, branch, tax number, cashier, till, salesperson, customer,
  SKU, discounts, tax breakdown, amount in words, barcode, QR code, signature lines), and the
  wording of every label.
* A5 invoices next to A4 and thermal receipts. **PDF download** of A4/A5 invoices.
* Supermarket-style receipts: items with quantity × price, discounts, subtotal, tax, a large
  total, payments, amount received and change, "you saved", barcode and optional QR code.
* **Receipt printers** per branch (Settings > Printers): browser print dialog, network/LAN
  ESC/POS (port 9100), USB direct (WebUSB), serial/Bluetooth (Web Serial) and shared Windows
  printers; paper 58/80 mm, characters per line, cutter, cash drawer, logo. Test print. Each till
  chooses its own printer; registers can have a fixed printer.
* **Auto-print after payment** (bill design setting, overridable per till).
* Branch bill header/footer and branch tax number on bills.

### POS
* **Up to 4 parallel bills** (Alt+1…4, Alt+N): serve the next customer while one is still
  looking for their wallet. Retrieving a held bill opens it in a new bill.
* Bill currency switch, rate hint, smarter quick-cash buttons for any currency size.
* After payment: big change display, receipt preview, print receipt / A5 / A4, PDF, email.
* Reprint (Ctrl+P) goes to the till's printer. Printer choice in the POS menu. Live clock.

### Branches and closing
* **Branches page**: every branch with today's and this month's sales, expenses, staff, open
  registers, printers, low-stock count and a 14-day sales line; branch comparison; activate or
  deactivate; edit details (manager, tax number, bill header/footer, default currency); assign
  staff.
* A deactivated branch cannot sell or open registers; at least one branch stays active.
* Reports: **Daily closing** (per day and branch: bills, sales, discounts, tax, returns, cash,
  card, other, on account, cash in/out, expenses), **Shift summary** (every register shift with
  expected and counted cash and over/short) and **Branch comparison**.

### Security
* Uploaded logos are checked by their content (PNG, JPG, WebP, GIF; SVG refused) and served with a
  sandboxing header. Network printing only reaches private addresses. Printers and registers are
  limited to the user's branches.

### Tools
* `npm run db:backup` (finds pg_dump, also in `C:\Program Files\PostgreSQL\<version>\bin`).
* `upgrade-windows.cmd`: install, backup, upgrade and build in one double-click.

## 1.1.0 (2026-12-06)

Upgrade an existing 1.0.0 database with `npm run db:migrate` (back up first). New installs use
`database/install.sql`, which already contains everything below. Set `APP_SECRET` before
upgrading a production server (see INSTALLATION).

### Inventory and purchasing
* **Batch / lot and expiry tracking (FEFO).** Turn on "Track batches" per product. Purchases
  capture batch number, manufacture and expiry dates; sales, transfers and supplier returns take
  stock from the batch that expires first. Expired batches cannot be sold; write them off with an
  adjustment of type "Expired". Product page shows batches per branch. Dashboard alert and an
  "Expiry (batches)" report use the near-expiry days setting.
* **Product variants.** A parent product (for example "Cotton T-shirt") with variants such as
  "M / Black". Each variant has its own SKU, barcode, price, stock and history; the parent is a
  grouping and is not sold. Variant generator builds variants from a list of labels.
* **Purchase orders.** Draft, order, print or email to the supplier, receive in one or more
  deliveries (each delivery is a normal purchase linked to the order), close short or cancel.
  "Open purchase orders" report.
* **Barcode labels.** Print shelf/product labels on A4 sheets (40 or 24 per page) or label rolls,
  for chosen products or for every item of a purchase.

### Selling and finance
* **Multiple currencies.** Add currencies with exchange rates; the POS accepts cash or card in a
  foreign currency, converts at the stored rate, records the rate and foreign amount on the
  payment and gives change in the main currency. "Foreign-currency payments" report.
* **Sales commissions.** Optional. Rate per category, per user or default, on net sales or gross
  profit, paid to the salesperson (or the cashier when none is chosen); returns reduce it.
  "Staff commissions" report.
* **Email.** Receipts from the POS and sale page, customer and supplier statements and purchase
  orders can be emailed through your SMTP server. Every attempt is logged. Settings > Security & email
  shows the email status and sends a test email.

### Security and accounts
* **Two-factor sign-in (TOTP)** with any authenticator app, 10 single-use recovery codes, admin
  reset per user, and an optional rule that forces administrators to enable it.
* **Forgot password** by email (link valid 30 minutes, single use), when email is configured.

### Languages
* Interface language and text direction (left-to-right or right-to-left) setting, with an editor
  to translate or rename every label of the POS screen, receipts, sign-in page and customer portal.

### Fixes and changes
* Sidebar highlights the right item for nested pages.
* POS reloads its catalogue automatically when a sale fails because stock ran out or expired.
* Tests: 64 automated tests (24 new) and the browser smoke test now opens 56 screens per role.

## 1.0.0 (2026-12-06), first release

### Selling
* Full-screen POS for touch, keyboard and barcode scanners: product grid with categories,
  search by name/SKU/barcode, quantity controls, line and cart discounts with
  reasons, customer selection and quick-add, salesperson attribution, held bills.
* Split payments, quick cash buttons, change calculation, credit (on account) sales with credit
  limits; manager approval by password or PIN for discounts above limit, credit over limit and
  returns.
* Receipts on 58/80 mm thermal paper and A4 invoices, with tax breakdown, barcode, amount in
  words and COPY marking on reprints.
* Returns (full/partial, restock or not, cash refund or account credit) and voids, both audited.
* Offline selling with queued sync and idempotent checkout (no duplicate sales).
* Cash registers: open with float, cash in/out, X report, close with denomination count,
  over/short with mandatory note, Z report.

### Inventory and purchasing
* Products with categories, brands, units, tax rates, cost/selling price, minimum stock,
  barcodes (SKU generated automatically when left blank), soft delete/restore, price history.
* Per-branch stock with an append-only movement ledger; adjustments with reasons; transfers
  between branches (send/receive/cancel).
* Purchases with weighted-average costing, optional selling-price update, payments, supplier
  returns and supplier statements.

### Customers, finance and reporting
* Customers and suppliers with balances, FIFO payment allocation and printable statements.
* Expenses with categories and voiding.
* Dashboard: sales, transactions, average sale, gross and net profit with change versus the
  previous period, daily trend, payment mix, top products/categories/staff/customers, open
  registers, stock alerts, receivables and payables.
* 20 reports with date and branch filters, print layout, Excel and CSV export.

### Administration
* Eight built-in roles plus custom roles with a permission editor (46 permissions), branch
  scoping per user, discount limits, approval PINs.
* Settings for business, currency, tax mode, POS rules, receipt layout (live preview),
  tax rates, payment methods, branches, registers and document numbering.
* Audit log viewer, global search, system health and backup download.
* Customer self-service portal (purchases, balance, statement).
* Installable PWA, responsive from phone to desktop.

### Security
* Hashed passwords and PINs (bcrypt), opaque server-side sessions in HttpOnly cookies, idle
  timeout, lockout after failed sign-ins, forced password change, CSRF origin check, input
  validation on every endpoint, parameterised SQL, security headers, rate limiting.
