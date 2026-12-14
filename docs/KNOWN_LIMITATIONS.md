# Known limitations, assumptions and items to confirm

## Business details still to confirm [TO CONFIRM]

These were not provided, so each is a **setting with a neutral default**, never hard-coded:

| Item | Default shipped | Where to change |
|---|---|---|
| Business type | General retail | Categories/products are free-form |
| Country and tax rules | Tax rates "No tax 0%" and "Standard 10%", prices exclude tax | Settings > Business (tax) and Tax & payments |
| Main currency | USD, `$`, 2 decimals. LKR, QAR, SAR, AED are added switched off with sample rates | Settings > Currencies |
| Time zone | UTC | Settings > Business |
| Number of branches | 1 ("Main Branch") | Settings > Branches & registers |
| Hosting | Docker or any Node 20+ host | docs/DEPLOYMENT.md |
| Database engine | PostgreSQL 16 (recommended, confirmed working) | – |
| Payment providers | Cash, Card, Mobile wallet, Bank transfer, Customer credit, recorded manually | Settings > Tax & payments |
| Email provider | Any SMTP server (none configured by default) | `SMTP_*` in `.env` |
| SMS provider | Not chosen, so SMS is not included | – |
| Receipt printer | Browser print dialog; ESC/POS printers on LAN, USB, serial/Bluetooth or a shared Windows printer can be added | Settings > Printers, Bill designer |
| Languages | English text; any language can be entered in the label editor | Settings > Language |

Loyalty points were not requested and are not included. Dark mode was added in v1.2.

## Bill preview, price levels, cash & bank and statements in v1.7.0

* **RTBMS / BMS comparison.** rtbms.com only shows a sign-in page to the public, so the comparison
  used your photos of BMS and the feature names on its site. Layout and workflow were matched;
  nothing of its branding was copied.
* **Balance sheet.** "Retained profit and opening balances" is the balancing figure: OryxPOS does not
  know your equity, loans or other balances from before you started using it. Tax payable and
  loans are not on the balance sheet. Uncleared cheques are still part of customer and supplier
  balances until they clear.
* **Cash flow statement.** Start and end balances are shown only for the whole business (all
  branches), because shared bank accounts belong to every branch. A single branch shows its money
  in and out and the net change.
* **Accounts are not double-entry books.** Cash & bank, the daybook and the statements are built from
  your sales, payments, expenses and vouchers. There is no chart of accounts or journal entries;
  your accountant can export everything to Excel.
* **Depreciation** is straight-line by whole months (bought in March, it starts in April). Other
  methods are not available.
* **Quotations** are in the main currency only and never reserve stock. When a quotation is billed,
  today's prices are used and the POS shows what changed.
* **Shipping labels** take the address from the customer record. Text corrected on the label screen
  is not saved; fix the customer's address to keep it. There is no courier integration or tracking
  number.
* **Customer follow-ups** have no automatic SMS or WhatsApp reminder to the customer; the call and
  WhatsApp links open your phone or WhatsApp.
* **Payroll and AI bill scanning** from the BMS list are not in this version.

## WhatsApp API, SMS, PDF invoices and currencies in v1.6.0

* **No real provider was available for testing.** WhatsApp Cloud API, Text.lk and Ooredoo were
  built from their official documentation and tested against simulated services that answer the
  same way. The first real messages should be checked with a test number before going live.
* **Ooredoo**: built on the Ooredoo API Platform's documented SMS API (TMF681 v4, OAuth2 client
  credentials, `countryCode` header). Ooredoo Qatar's separate *Messenger* bulk-SMS product has no
  public API documentation and is not supported. Confirm with Ooredoo that your account has API
  access to the SMS product and an approved sender name. [TO CONFIRM]
* **Text.lk**: needs a Text.lk account with credit and an approved sender ID.
* **SMS delivery reports are not read back** (neither gateway's delivery callback is connected):
  an SMS shows *Sent* when the gateway accepts it. The demo data shows a *Delivered* SMS only as an
  example.
* **WhatsApp statuses Delivered and Read need a public https address** for Meta's webhook. On a
  PC in the shop, messages are sent and show *Sent*, then stay there. Meta charges per message;
  bills outside the 24-hour customer window must use the approved template.
* **Credentials need `APP_SECRET`.** If `APP_SECRET` changes, saved credentials cannot be read
  (the page says *Enter again*); type them in again.
* **Automatic exchange rates** come from ExchangeRate-API's free open service (daily rates, not for
  trading), fetched only while the POS is in use and only when switched on. Rates are mid-market;
  set a margin by hand if you want one.
* **Reports are in the main currency.** Sales in other currencies are converted with the rate saved
  on each sale. The main currency can only be changed before the first transaction.
* **Share** of the PDF uses the browser's share sheet, which works on phones and tablets (Chrome,
  Safari). On Windows PCs the PDF is downloaded instead. Not tried on a real phone.
* **SMS notices for payments, orders and transactions** have templates and an API
  (`POST /api/v1/sales/{id}/sms` with `purpose`) but no buttons of their own yet; the till sends the
  bill SMS.

## Digital bills in v1.5.0

* **Click-to-send needs one press of Send in WhatsApp.** WhatsApp only allows fully automatic
  messages through the WhatsApp Business Platform (Cloud API), which needs a Meta business account,
  an approved template and a token. Both ways are built in; automatic sending was tested against a
  simulated WhatsApp API only, not against Meta's real service (no account was available).
* **WhatsApp must be installed or WhatsApp Web signed in** on each till PC for click-to-send.
  Pop-ups for OryxPOS must be allowed when WhatsApp Web is used.
* **No bill links on a local install.** Customers' phones cannot open `http://localhost`. The bill
  is then sent as text (items, totals, payment), and as a PDF with automatic sending.
* **Delivery and read receipts** from WhatsApp are not shown (they need a public webhook address).
  The history shows whether WhatsApp was opened (click-to-send) or the message was accepted (API).
  *(v1.6 reads them through the webhook when OryxPOS has a public https address.)*
* **Offline sales**: the digital bill can be sent after the sale has synced (Sales > the sale).
* **SMS** is still not included. *(Added in v1.6.)*

## Supermarket POS and printing in v1.4.0

* **Not tested on real hardware.** The Supermarket POS was tested with typed and simulated scans
  (a USB/Bluetooth scanner in keyboard mode types the code and presses Enter, which is exactly what
  the tests do), and printing with browser print previews and a simulated network printer. Real
  scanners, scales, thermal, A4 and label printers and the Windows scripts still need a check on
  the shop's own hardware.
* **Silent printing (no print dialog)** works only where the connection really supports it: a
  network (LAN) ESC/POS printer, USB or serial direct printing in Chrome/Edge, or the OryxPOS
  desktop shortcut (`--kiosk-printing`), which prints to the **default Windows printer** only.
  A4/A5 and label printers always go through the browser print dialog with the printer's driver.
* **Label printers** print HTML label sheets through the driver. Printer languages such as ZPL or
  TSPL are not used.
* **Supermarket bills are in the main currency.** Foreign cash is still accepted on the payment
  screen (F9). Bills in another currency are made on the Standard POS.
* **Scale labels** support EAN-13 with a 2-digit prefix (20 to 29), a 4 to 6 digit item code and a
  weight or price. Labels with both weight and price, or GS1 DataBar, are not read.
* **Offline**: the Supermarket POS keeps the last 3,000 scanned or found products on the device.
  A product never scanned on that till cannot be found while it is offline.
* **Removal approval** applies on both tills, but only when *Removing a scanned item or cancelling
  a bill needs a manager* is switched on (off by default, as before).

## Not included in v1.7.0

* **Payment terminal / gateway integration.** Not feasible without a chosen provider: every
  terminal (Stripe Terminal, Adyen, SumUp, Verifone, a local bank's device…) has its own SDK,
  contract and certification. Card and wallet payments are recorded with an optional reference.
  Once a provider is chosen this can be added as a payment method type.
* **Restore from the app.** Restore is a command-line procedure by design (see BACKUP_AND_RESTORE).
* **Printing without any dialog from a normal browser tab.** Browsers always show the print
  dialog for "browser" printers. The OryxPOS desktop shortcuts (v1.3) open the app with
  `--kiosk-printing`, which prints straight to the default Windows printer. In a normal tab, use a
  network (LAN) printer or USB/serial direct printing for dialog-free printing.
* **Printing offline receipts.** A sale saved on a till while it cannot reach the server gets
  its offline number on screen. Its receipt can be printed once the sale has synced (Sales >
  the sale > Print). This only happens on extra tills that lose the shop network; the PC that
  runs the server never goes offline from itself.
* **Signing in while the server is unreachable.** Sign-in needs the OryxPOS server. A till that
  is already signed in keeps selling offline.
* **Customer statements by SMS or WhatsApp.** Statements go by email; bills go by WhatsApp or SMS.
* **Direct scale connection** (reading weight from a scale on a serial port). Weighed items are
  sold with scale labels (v1.4) or a typed weight.

## How the v1.1 features behave (by design)

* **Exchange rates are entered by hand** (Settings > Currencies); there is no live rate feed.
  Offline POS sales paid in a foreign currency are converted at the server's rate when they sync.
* **Foreign cash in the drawer** is counted in the main currency at the rate of each sale, so
  the register's expected cash is a main-currency figure. Count foreign notes and convert them
  when closing, or bank them separately.
* **Translations** cover the POS screen, receipts, sign-in, password reset and customer portal.
  Back-office screens stay in English. Right-to-left sets the page direction, but some layouts
  (icons, padding) are not mirrored yet.
* **Variants** are one level deep (parent > variant). Variant attributes are free text labels
  ("M / Black"), not a size × colour matrix with separate attribute filters.
* **Batch numbers** are per branch; a transfer carries the batch number and expiry across.
  Turning batch tracking on for a product with stock puts its current stock in an "UNBATCHED"
  batch with no expiry date.
* **Commissions** are calculated in reports from sales and returns; they are not posted as
  expenses or payroll.
* **Two-factor** uses authenticator-app codes (TOTP). SMS codes and hardware keys are not
  included. The secret is encrypted with `APP_SECRET`: changing that value disables every
  user's two-factor setup, and they must enable it again.

## How the v1.2 features behave (by design)

* **Bill currency vs. books.** A bill can be issued in any active currency. Prices are converted
  from the main currency at the stored rate when the item is added, and the sale is booked in the
  main currency (all reports, stock values, customer balances and the register's expected cash).
  The bill-currency figures are stored with the sale and used for the receipt, the PDF and the
  "Sales by bill currency" report. Currencies are never added together in a report.
* **The main currency** can only be changed before the first sale, purchase, expense or register
  shift, because recorded amounts are never re-valued.
* **Cash rounding** (for example to 0.05) applies to bills in the main currency only.
* **Customer credit** (on account) is always in the main currency.
* **Direct USB printing (WebUSB) on Windows** needs the printer to use the WinUSB driver
  (installed with the free Zadig tool). With the printer's own Windows driver installed, choose
  "Browser print dialog" or share the printer and use "Shared Windows printer" instead.
* **Bluetooth printers** are used through their serial (COM) port: pair the printer in Windows
  first, then choose "Serial or Bluetooth".
* **Shared Windows printers** work only when the POS server itself runs on Windows.
* **Network printers** must have a private (LAN) address; the server refuses public addresses.
* **Logos** print as black-and-white dots on thermal printers; a simple dark logo prints best.
* **Parallel bills** (up to 4) are kept in the browser of the till until paid or held. Held bills
  are stored on the server as before.
* **Branch deactivation** stops selling and opening registers in that branch; its data, stock and
  reports stay. Admins can still open it to look at its data.
* **Dark mode** covers the whole app; printed bills and PDFs are always black on white.

## How the v1.3 features behave (by design)

* **Cashier accounts and the back office.** Roles without *Back office access* (Cashier and
  Salesperson by default) can only sign in on `/cashier` and are sent to the POS from any
  back-office page. Their POS menu has no link to the back office, and closing the register
  (Z-report) needs a manager. Give the permission to a role in Settings > Roles if needed.
* **PIN sign-in** works only on the cashier page, only for accounts that cannot manage users or
  settings, and only while Settings > POS allows it. Wrong PINs count towards the 5-attempt lock.
* **Live alerts** are worked out each time the bell or the Reminders page loads (every minute
  while a page is open); they cannot be dismissed one by one. They disappear when the cause is
  fixed, for example when stock is received. Reminder pop-ups appear only while OryxPOS is open
  in a browser; there is no email or SMS for reminders.
* **The upgrade switches automatic printing on** and moves shops that used the default Classic
  receipt to the new Elegant one, because these were asked for. Turn either back in Bill
  designer, or per till in Settings > Printers > This computer.
* **The Windows installer** creates the database user `oryxpos` with a random password and stores
  it only in `.env`; keep a copy of `.env` with your backups. It was written and reviewed for
  Windows 10/11 with PowerShell 5.1, but could not be run on a real Windows PC in this
  delivery (see below).

## Technical limits

* No Content-Security-Policy header yet (frame, content-type, referrer and HSTS headers are set).
* Rate limiting (login, approvals, API) is in memory per app instance; behind several instances
  each keeps its own counter.
* Offline mode covers selling on the POS screen only (catalogue cached on the device; sales
  queued and synced in order when the connection returns; invoice numbers are assigned on sync).
  Back-office screens need a connection. Stock checks for offline sales happen at sync; an
  offline sale that would take stock below zero is still accepted and flagged in stock history.
* The offline copy of the POS page is stored by the browser's service worker on that device;
  sign out on shared devices.
* Reports show the first 1,000 rows on screen; Excel/CSV export always contains every row.
* Not verified in this delivery: `install-windows.cmd`, `start-oryxpos.cmd` and
  `upgrade-windows.cmd` on a real Windows PC (no Windows machine was available; the database
  steps they run were tested on Linux), installation through Docker (no Docker engine was available in
  the build environment; the Dockerfile and compose file follow the tested manual steps),
  physical thermal printers, barcode scanners (tested as keyboard input), and iOS/Android
  devices (tested with responsive browser viewports).
