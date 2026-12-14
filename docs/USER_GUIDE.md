# User guide

Screens adapt to the role of the person signed in: menu items and buttons you are not allowed
to use are hidden, and the server refuses them anyway. Screenshots use the demo store.

* [Signing in](#signing-in) · [Cashier: selling on the POS](#cashier-selling-on-the-pos) ·
  [Returns and voids](#returns-and-voids) · [Register shift](#register-shift-open-cash-in-out-close)
* [Branch manager](#branch-manager) · [Inventory manager](#inventory-manager) ·
  [Accountant](#accountant) · [Salesperson](#salesperson) · [Administrator](#administrator) ·
  [Customer portal](#customer-portal)

## Signing in

OryxPOS has two sign-in pages:

* **Back office** (`/login`, the *OryxPOS* desktop shortcut) for owners, managers, accountants
  and stock staff.
* **Cashier** (`/cashier`, the *OryxPOS Cashier* shortcut): a full-screen till sign-in with a large
  keypad. Type your username and your **PIN** (or password) and press *Start selling*. You go
  to the **POS home**. The till remembers the last username. Cashier and salesperson accounts
  can only use this page and the POS. The POS menu (⋮) > *Switch cashier* signs you out for the
  next person.

Enter your username (or email) and password. First-time users must set a new password.
After 5 wrong attempts the account locks for 15 minutes (an administrator can unlock it).
You are signed out after the idle time set by the administrator. If you work in several
branches, pick the branch in the switcher at the top left; everything you see and record
belongs to that branch.

**Two-factor sign-in.** Turn it on from your name (top right) > *Two-factor sign-in*: scan the QR
code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…),
type the 6-digit code, and keep the 10 recovery codes somewhere safe. From then on you enter a
code from the app after your password; a recovery code works once if the phone is lost. An
administrator can reset it from Settings > Users.

**Forgot your password?** Use the link on the sign-in page. A reset link valid for 30 minutes is
emailed to the address on your account (only when the shop has set up email).

![Dashboard](screenshots/dashboard.png)

## POS home

After signing in, cashiers see the **POS home** (`/pos/home`; managers open it from the menu
POS > POS home):

* the greeting, your name and role, branch, register and whether it is open, and a live clock;
* **Start selling** (or Enter) opens the till chosen for your register; *Open a register* when
  none is open yet;
* quick actions, also on the number keys 1 to 8: Supermarket POS, Standard POS, open register
  or cash in/out, held bills, return, reprint the last receipt, switch cashier, back office;
* your sales, transactions and items today, open bills on this till, the current shift by
  payment method, and your sales by hour with the most recent sales.

![POS home](screenshots/pos-home.png)

## Cashier: the Supermarket POS (barcode first)

The Supermarket POS (`/pos/market`) is made for scanners and large catalogues. The scan field
always has the focus, the cart is a table, and the checkout panel is always on the right.

1. **Scan** each item. It is added at once with a short beep; scan the next one straight away.
   Scanning the same item again adds 1 to its line. Type `3*` before a code (or `3x`) to add 3.
2. **Unknown barcode?** A red message and a low beep; nothing is added. Press **F2** to find the
   product by name, or ask a manager to add the barcode to the product.
3. **Items sold by weight**: a weighing-scale label (barcodes starting 20 to 29) adds the weight
   from the label. Scanned without a label, the till asks for the weight.
4. **Pay**: **F10** cash exact, **F11** card for the exact amount, or **F9** Checkout for cash
   with change, split payments, other methods and currencies. The last sale stays on the right
   with its change and *Print again* / *A4 invoice*.

| Key | Action |
|---|---|
| F2 | Find a product (name, code or part of a barcode; PgUp/PgDn for more) |
| ↑ / ↓ | Choose a cart line |
| + / − | Change the chosen line's quantity |
| Q | Type the quantity of the chosen line |
| Del | Remove the chosen line |
| Ctrl+Del | Cancel the whole bill |
| F3 / F4 | Customer / discount |
| F6 / F7 | Hold the bill / open held bills |
| Alt+1 to 4, Alt+N | Switch between bills, new bill |
| F9 / F10 / F11 | Checkout / cash exact / card exact |
| Ctrl+P | Print the last receipt again |
| F1 | Help |

**Removing items.** When the administrator has switched on *Removing a scanned item or cancelling a
bill needs a manager* (Settings > POS), a cashier without the *Remove items / cancel bills*
permission needs a manager's PIN to remove a line, lower a quantity or cancel a bill. Every
removal is written to the audit log.

The Standard POS (product tiles, below) is still there: open it from the POS home, the menu, or
set it as a register's till.

![Supermarket POS](screenshots/pos-market.png)

## Bill preview after a sale (v1.7)

When a sale is complete, the bill opens on screen as it will print. Use the arrows (or the arrow
keys) to switch layout (Classic, Compact, Modern, Elegant, Supermarket), **Print**, **Share**, or
**Options** for an A5/A4 invoice or the PDF. Enter (or Ctrl+P) prints. **Close**, or simply
scanning the next item, starts the next customer. Turn it off in Settings > POS, or on one till
under Options in the preview.

![Bill preview](screenshots/v17-bill-preview-standard.png)

## Digital bills on WhatsApp (paperless)

Customers can get their bill on WhatsApp instead of (or as well as) paper.

**On the payment screen (F9)** choose *Paper*, *WhatsApp* or *Both* under **Bill**, and type the
customer's mobile number (it is filled in when a customer with a number is selected). Local numbers
can be typed without the country code. With *WhatsApp* no paper receipt is printed.

**After the sale** the box *Digital bill on WhatsApp* shows the number:

* Standard POS: press **Enter** (or the green WhatsApp button) in the sale-completed window.
* Supermarket POS: press **Alt+W** (type the number first if it is empty, then Enter). The scan
  field keeps working, so you can carry on with the next customer.

WhatsApp opens on the till PC with the customer's number and the bill typed in. **Press Send in
WhatsApp.** (With automatic sending set up, the bill goes out by itself as a PDF and the box says
*Sent*.) A bill can be sent again later from **Sales > the sale > WhatsApp**.

**Set-up (administrator), Settings > Digital bills:**

1. Install **WhatsApp** or **WhatsApp Business** on each till PC and sign in with the shop's
   number (or keep <https://web.whatsapp.com> signed in). Choose under *Click-to-send opens* which
   one OryxPOS should use.
2. Check the **country** for local numbers (Qatar by default) and the **message** text.
3. Optional: allow pop-ups for OryxPOS in the browser if WhatsApp does not open.
4. Use **Send a test** with your own number.

**Automatic sending (optional, WhatsApp Business Platform).** In Meta Business Suite / WhatsApp
Manager: add the shop's number, create a *Utility* message template named `digital_bill` with a
**Document** header and the body *"Thank you for shopping at {{1}}. Your bill {{2}} for {{3}} is
attached."*, and wait for approval. Create a permanent access token (system user with
`whatsapp_business_messaging`). Put the token in `.env` as `WHATSAPP_TOKEN=…`, restart OryxPOS,
then choose *Automatic* in Settings > Digital bills and enter the phone number ID, template name and
language. Meta charges per conversation; the shop's PC needs internet.

**Bill links.** If OryxPOS runs on a public https address, enter it under *Public address* and each
message includes a private link where the customer can view, print or download the bill. On a PC
in the shop (`http://localhost`) leave it empty.

**Sales > Digital bills** lists every bill sent, with the number of paper receipts saved.

## PDF invoices (v1.6)

Every sale's invoice is saved as a PDF automatically, a moment after the sale. On the completion
screen and on **Sales > the sale** you can:

* **Preview**: open the PDF in a new tab (print it from there if you like).
* **Print**: the receipt or A4/A5 invoice on this till's printer, as before.
* **Download**: save `INV-….pdf`.
* **Share**: on a phone or tablet, the share sheet opens (WhatsApp, email, files…). On a PC the
  PDF is downloaded instead.

If the bill design changes later, the next download makes a new version; older versions are kept.

## WhatsApp and SMS from the completion screen (v1.6)

After a sale the completion screen shows the invoice number, total, currency and payment method,
and the box **Digital bill: WhatsApp or SMS**:

1. Type the customer's mobile number (local numbers without the country code are fine).
2. Tick **The customer agrees to get bills and notices on this number** (asked once per number;
   it can be switched off in Settings > Communications).
3. Press **WhatsApp** or **SMS**. Then press **New sale** straight away: the message goes out in the
   background and never holds up the till.

The status under the box updates by itself: *Queued*, *Sent*, *Delivered*, *Read* or *Failed*
(with the reason). With click-to-send WhatsApp (no API set up) WhatsApp opens and you press Send
there, as in v1.5. A bill can be sent again from **Sales > the sale**; its *Messages* card shows
the history of every message.

## Communication log (managers)

**Sales > Communication log** lists every WhatsApp message and SMS: customer, mobile number,
invoice, channel and provider, branch, date and time, status and the failure reason. Search by
customer, number or invoice, filter by date, branch, channel, provider or status, and **Export CSV**.
A failed message has a **Retry** button: it sends a new attempt once (pressing it again does not
send a second message). Branch managers see their own branches.

## Cashier: selling on the POS

Open **POS** from the menu (it opens full-screen; installed as an app it starts here).

1. **Open the register**: choose the till and type the cash float in the drawer.
2. **Add items**: scan into the **Scan barcode** box (it has the cursor when the POS is idle; F12
   puts it back), search by name, SKU or brand in the search box (`/` or F2), or tap a product
   card. Each card shows the stock, an *Out* badge when nothing is left and how many are already
   in the cart. Filter with the category chips (the number is how many products each holds). Tap a cart line to change quantity or give a line discount.
3. **Customer** (F3): walk-in by default. Search or quick-add a customer to sell on account
   or to put their name on the invoice.
4. **Discount** (F4): percent or amount; the reason (for example "Loyal customer") is optional. Above your limit a manager enters their
   password or PIN on your screen to approve.
5. **Checkout** (F9): choose the method on the left (Cash, Card, Wallet/QR, Bank). For cash, type
   the amount received in the big box or press a quick amount (*Exact*, or the next notes up);
   the **Change** box shows what to give back. *Split payment* adds a second method or currency.
   For a named customer you can tick *Charge the remaining … to the account*. Complete with Enter
   or F10.
   **Foreign currency:** pick the currency next to the payment method and type the amount received
   in that currency (for example €35); the converted value and the change in the main currency
   are shown before you complete.
6. The sale-completed window shows the **change** in large type and a preview of the receipt.
   Print the receipt (Ctrl+P), an A5 or A4 invoice, download a PDF, or email it. Press Enter
   for the next sale. **Automatic printing is on by default**: the receipt prints by itself and the
   window says "Receipt sent to … automatically". Opened from the OryxPOS shortcut, the receipt goes
   straight to the default Windows printer, with no print dialog.

**Bill in another currency:** choose the currency (for example LKR) at the top right of the
cart. Prices and totals switch to that currency and the receipt is printed in it; under the
total you see the value in the main currency and the rate. Payments default to the bill
currency; you can also take the main currency or another one. The books stay in the main
currency. The currency stays selected for the next bill on this till.

**Several customers at once:** up to four bills can be open (tabs *Bill 1 … Bill 4* above the
cart). Press **Alt+N** (or +) for a new bill and **Alt+1 … Alt+4** to switch. Each bill keeps its
own items, customer and currency until it is paid.

**Products with sizes or colours** appear as separate tiles (for example "Cotton T-shirt - M /
Black"); scan the variant's own barcode. **Batch-tracked items** are taken from the batch that
expires first. Expired stock cannot be sold: the POS says so and the item must be written off.

![POS](screenshots/pos.png)

**Hold a bill** (F6) to serve another customer; **Held bills** (F7) to resume it.
**No internet?** The badge turns amber and sales are saved on the device with an offline
receipt number. They upload automatically, in order, when the connection returns
(you can check or force it with the sync icon). Invoice numbers are assigned on upload.

Keyboard shortcuts: F1 help, F2 or / search, F12 scan box, F3 customer, F4 discount, F6 hold, F7 held bills,
F8 return, F9 checkout, F10 complete, +/− quantity, Del remove line, Ctrl+P reprint last receipt,
Alt+1…4 switch bill, Alt+N new bill.

**Which printer?** The POS menu (⋮) lists the branch's receipt printers: tick the one next to
this till. "Browser print dialog" uses the normal print window.

![Receipt](screenshots/receipt.png)

## Returns and voids

* **Return** (F8 on the POS, or *Return / refund* on a sale): scan or type the invoice number,
  choose items and quantities, whether they go back on the shelf, and how to refund
  (cash from your drawer, another method, or credit to the customer's account). Cashiers need
  a manager's approval; the approver is recorded.
* **Void** cancels a whole sale with a reason (manager permission). Stock goes back
  automatically. A sale with returns cannot be voided.

## Register shift: open, cash in/out, close

From the POS menu (⋮): *Cash in / out* for float top-ups or paid-outs, and *Close register*
at the end. The register session page (Registers menu) shows the running totals and prints an
**X report** mid-shift. To close, count the drawer by denomination; the system shows expected
cash and the difference. A difference needs a note. The **Z report** then prints.

![Close register](screenshots/register.png)

## Daily closing and shift summary

* **Reports > Daily closing**: one line per day and branch with bills, sales, discounts, tax,
  returns, cash, card, other payments, sales on account, cash in/out and expenses. Print it or
  export CSV at the end of the day.
* **Reports > Shift summary**: every register shift with the cashier, opening float, takings by
  payment type, expected and counted cash and the over/short amount.
* The register session page still prints the X report (mid-shift) and Z report (at closing).

## Branch manager

* Watch the **Dashboard** (choose the period and branch at the top).
* Approve discounts and returns at the till with your PIN.
* **Sales**: search invoices, reprint, take payments on unpaid invoices, void.
* **Registers**: see every session, expected vs counted cash, reprint Z reports.
* **Reports**: sales, cashier performance, register sessions, stock.

## Inventory manager

* **Products**: add/edit products with SKU, barcode, category, brand, unit, tax rate, cost and
  selling price, minimum stock and opening stock. Catalogue tab: categories, brands, units.
  Product page: stock by branch, full movement history and price history.
* **Variants**: create the parent product (for example "Cotton T-shirt") with *This product comes in
  variants* ticked, then on its page use **Add variants** and enter one label per line ("S / Black",
  "M / Black"…). Each variant gets its own SKU, can get its own barcode and price, and is
  stocked and sold on its own. The products list shows the parent with the total of its variants.
* **Batches and expiry**: tick *Track batches and expiry dates* on a product. Every purchase line then asks for a
  batch number (defaults to the purchase number) and expiry date. The product page lists batches
  per branch. The dashboard warns about expired and soon-expiring batches (days set in Settings > POS);
  write expired stock off with a Stock adjustment of type *Expired* and pick the batch.
* **Purchase orders**: *Purchase orders > New* — supplier, items, expected date. Save as draft or
  mark as ordered, then print it or email it to the supplier. When goods arrive press
  **Receive goods**: the purchase form opens pre-filled with what is still outstanding; receive
  everything or part of it (the order shows *Partial* until complete). **Close short** ends an
  order when the rest will not come.
* **Purchases > New purchase**: pick the supplier, add items with cost (scan or search),
  optionally update selling prices, record payment. Stock and weighted-average cost update
  immediately. Supplier returns are made from the purchase page.
* **Labels**: *Print labels* on a product or purchase page prints barcode labels with name and
  price on A4 label sheets (40 or 24 per page) or a label roll.
* **Stock**: levels per branch with low/out-of-stock filters; **Adjustments** with a reason
  (count correction, damage, expiry, theft, internal use…); **Transfers** between branches
  (the receiving branch confirms receipt).

![Purchase](screenshots/purchase.png)

![Purchase order](screenshots/purchase-order-detail.png)

![Variants](screenshots/product-variants.png)

## Accountant

* **Customers**: balances, statements (print/PDF/email), receive payments (applied to the oldest
  invoices first).
* **Suppliers**: balances, statements, payments.
* **Expenses**: record and void expenses by category.
* **Reports**: profit and loss, tax summary, payment methods, receivables, payables,
  inventory valuation, staff commissions, foreign-currency payments, expiry; export any report
  to Excel or CSV.

![Reports](screenshots/reports.png)

## Cash & bank (accountant, v1.7)

* **Accounts**: your cash drawer/safe, bank accounts and wallets, each with an opening balance and
  date. Under *Payment methods and accounts* choose which account each payment method pays into
  (per branch if branches bank separately). Sales, customer payments, refunds, supplier payments
  and expenses then appear in that account by themselves.
* **Move money** records a bank deposit or withdrawal between two of your accounts.
* **Cash book**: pick an account and dates; it shows the opening balance, each movement with a
  running balance and the closing balance. Export to CSV.
* **Cheques**: record a cheque from a customer or to a supplier with its date. When it clears, mark
  it *Cleared* (the customer's or supplier's balance changes then). *Bounced* moves no money.
* **Other income** (rent, commission, scrap…), **Owner capital** and **drawings**, and **Fixed
  assets** (cost, life in months, scrap value; monthly depreciation is worked out for you; *Dispose*
  when you sell one).

![Cash & bank](screenshots/v17-cash-bank-accounts.png)

## Financial statements (v1.7)

In **Reports > Financial**: **Income statement** (sales, cost, expenses, depreciation, other income
and net profit), **Daybook** (every money movement), **Cash flow statement** and **Balance sheet**
(today, whole business). Print them or export to Excel/CSV.

![Balance sheet](screenshots/v17-balance-sheet.png)

## Price levels and quotations (v1.7)

* **Settings > Price levels**: set Family or Wholesale prices per product, or fill a level in bulk
  (for example 8 % below the normal price). Give a customer a level on their record; the POS uses
  it when you pick that customer. Changing the level on the POS needs permission.
* **Quotation** button on the POS saves the bill as a quotation. **Sales > Quotations** lists them;
  print on A4, mark accepted, or *Bill on POS* to turn it into a sale at today's prices.

## Customer follow-ups and visit history (v1.7)

On a customer's page: **Log contact** records a call or visit that already happened; **Follow-up**
plans one for a date and a person. **Customers > Follow-ups** shows what is overdue, due today and
coming up, with call and WhatsApp links. *Done* asks what happened and can plan the next one. The
customer's **Visit history** shows purchases, calls and visits together.

![Customer follow-ups](screenshots/v17-customer-follow-ups.png)

## Shipping labels and cash counts (v1.7)

* On a sale, **Shipping label** prints a delivery label (100 × 150 mm, 100 × 100 mm or A6) with the
  customer's address, the bill barcode and the cash-on-delivery amount. Click any text to correct
  it before printing.
* When closing a register, count by note and coin (your currency's notes are listed).
  **Reports > Cash count history** shows every count, or totals per note and coin.

![Shipping label](screenshots/v17-shipping-label.png)

## Salesperson

Sell on the POS, manage customers, and see your own sales and performance. Sales can be
attributed to you by the cashier (salesperson selector on the POS). When commissions are on,
the *Staff commissions* report shows what each person earned for the chosen dates.

## Administrator

**Settings** tabs:

| Tab | What you set |
|---|---|
| Business | Name, address, tax number, time zone, logo, currency format, tax label, prices incl./excl. tax |
| POS | Discount limit, cash rounding, negative stock, idle sign-out, inventory |
| Bill designer | Logo, templates, fields, labels and printing of bills (live preview) |
| Printers | Receipt printers per branch, test print, this computer's printer |
| Tax & payments | Tax rates; payment methods and their type |
| Branches & registers | Branches and tills |
| Numbering | Prefix and next number per document type and branch |
| Users | Accounts, role, branches, discount limit, approval PIN, unlock, sign out everywhere |
| Roles & permissions | Edit built-in roles or create new ones from 46 permissions |
| Currencies | Foreign currencies accepted at the POS and their exchange rates (entered by hand) |
| Commissions | Turn on, basis (net sales or gross profit), default rate, rate per category; rate per user is on the user |
| Language | Interface language code, text direction (LTR/RTL), and your own wording for every POS, receipt, sign-in and portal label |
| Security & email | Require two-factor sign-in for administrators; email status and a test email |
| System & backup | Version, database status and size, backup download |

The **Audit log** lists every sensitive action with before/after values, user, branch and IP.

![Users](screenshots/users.png)

## Branches (administrator)

**Branches** in the menu shows every branch with today's and this month's sales, expenses,
staff, open registers, printers, low stock and a 14-day sales line, plus a comparison bar for
this month. From a branch card you can open it, edit its details (manager, phone, tax number,
default bill currency, bill header and footer), choose its **staff**, and **deactivate** it
(nobody can sell or open a register there until it is activated again; the data stays).

## Bill designer and receipt printers (administrator)

**Settings > Bill designer** changes how every bill looks, with a live preview of 80 mm, 58 mm,
A5 and A4 paper:

* *Template*: receipt style (Elegant, Classic, Compact, Modern), invoice style (Standard, Modern), what the
  POS prints after a sale, paper width, font, size, margins, alignment and line spacing.
* *Logo & header*: upload the logo (PNG or JPG up to 1 MB), its width, titles and header text.
* *Promotion*: a promotion printed **under the barcode** on every receipt. It has a headline (for
  example "10% OFF YOUR NEXT VISIT") and details, styled as a coupon, a black banner or plain
  text. Ready-made ideas fill it in with one click. The same tab has a social media / website
  line printed at the very bottom of every bill.
* *Fields*: show or hide each item (business name, branch, address, phone, email, tax number,
  cashier, till, salesperson, customer, item code, discounts, tax breakdown, amount in words,
  barcode, QR code and its content, signature lines).
* *Text & labels*: footer, return policy, notes, payment information, and the wording of every
  label ("Invoice no.", "TOTAL", "Change" …).
* *Printing*: automatic printing after payment and a test receipt.

Press **Save design**. Reprints of old sales use the new design too.

**Settings > Printers** lists the printers of each branch. Each printer has a **Used for**:

* *Receipts*: 58 mm or 80 mm thermal paper. Any connection below.
* *A4 / A5 invoices*: an office printer, through the browser print dialog.
* *Labels*: a label printer with its label width and height in mm; it then appears as a label
  size on the label printing page (Products > Print labels).

Each printer also has **Copies** (1 to 5), **Print automatically** (as in the bill design, always,
never) and its own **receipt layout** (for example *Supermarket*, with a code column, item counts,
tax summary and change box). **Preview** shows a sample receipt at the printer's width. Mark one
printer of each kind as the branch **default**. Under **Settings > Branches & registers**, each
register (terminal) can have its own till (Standard or Supermarket) and its own receipt, A4 and
label printer; without one, the branch default of that kind is used.

Add a printer and choose how it is connected:

| Connection | Use it when | What to enter |
|---|---|---|
| Browser print dialog | The printer has a Windows driver (simplest) | Paper width only |
| Network / LAN | The printer has an Ethernet or Wi-Fi port | Its IP address (printed on its self-test page), port 9100 |
| USB, direct | Chrome or Edge, printer on the WinUSB driver (see below) | Nothing; the browser asks to pick the printer the first time |
| Serial or Bluetooth | Bluetooth printers paired in Windows, or COM-port printers | Baud rate (usually 9600) |
| Shared Windows printer | The POS server runs on Windows and the printer is shared | `\\COMPUTER\ShareName` |

Paper 80 mm = 48 characters per line (some printers 42); 58 mm = 32. Tick *Cut paper* and *Open
the cash drawer* if the printer has a cutter and a drawer cable. Press **Test** to print a sample
receipt, and **Use here** to make it this computer's printer. *This computer* also lets each till
switch automatic printing on or off.

*USB receipt printers on Windows:* with the maker's driver installed, Windows keeps the printer
for itself; use *Browser print dialog* (or share it and use *Shared Windows printer*). For direct
USB printing, replace the driver with WinUSB using the free tool Zadig (Options > List all
devices > choose the printer > WinUSB > Replace driver).

## Communications: WhatsApp API and SMS (Super Admin)

**Settings > Communications** (Super Admin only) holds everything for automatic messages.
Credentials are stored encrypted and are never shown again after saving (only "ends in …").
Every change is written to the audit log. The server needs `APP_SECRET` in `.env` (the Windows
installer and `upgrade-windows.cmd` add one).

### WhatsApp Business Platform (automatic sending)

1. In Meta Business Suite / WhatsApp Manager add the shop's number and create a *Utility* template
   named `digital_bill` with a **Document** header and the body *"Thank you for shopping at {{1}}.
   Your bill {{2}} for {{3}} is attached."* Wait until it is approved.
2. Create a permanent token (system user with `whatsapp_business_messaging`). Copy the **phone
   number ID** and the **WhatsApp Business Account ID**, and the **App secret** (App settings > Basic).
3. In OryxPOS, Settings > Communications: enter the access token, app secret and verify token
   (*Generate* makes a random one). Under *How bills are sent* choose *Automatic: WhatsApp Business
   Platform* and enter the phone number ID, WhatsApp Business Account ID, template name and
   language. Press **Test connection**: it shows the number and whether the template is approved.
4. **Delivery statuses**: in the Meta app (WhatsApp > Configuration > Webhook) enter the callback
   URL `https://<your public address>/api/v1/webhooks/whatsapp` and the same verify token, and
   subscribe to `messages`. This needs OryxPOS on a public **https** address. Without it, messages
   still go out and show *Sent*, but not *Delivered* or *Read*.

### SMS (Text.lk for Sri Lanka, Ooredoo for Qatar)

1. Set each branch's **Country** (Settings > Branches): SMS for a Qatar branch go through Ooredoo,
   for a Sri Lanka branch through Text.lk. The *Gateway* override (*Always Text.lk* or *Always
   Ooredoo*) sends every SMS through one gateway.
2. **Text.lk**: create an API token at app.text.lk (Developers) and an approved **sender ID**.
   Enter both.
3. **Ooredoo**: register an application on the Ooredoo API Platform with the SMS (communication
   message) product; enter its client ID and client secret, and the sender name Ooredoo approved
   for you.
4. Edit the message **templates** if you like (`{store}`, `{invoice}`, `{total}`, `{date}`,
   `{amount}`, `{link}`), switch on *Offer SMS*, save, and use **Send test SMS** with your own number.

Failed messages are retried automatically (up to 3 attempts by default) when the error is
temporary, for example no internet.

## Currencies (administrator)

**Settings > Currencies** shows the main currency and every other currency with its rate
("1 LKR = 0.00333 USD" and "per 1 USD"). Switch on the currencies you accept, check the rates
and keep them up to date. The quick converter helps to check a rate. The main currency can be
changed only before the first sale; you can then convert product prices at the same time.

**v1.6:**

* **Branch currency.** Each branch sells in its *default bill currency* (Settings > Branches).
  Cashiers can switch to another currency on the POS only with the permission *Change the bill
  currency on the POS* (Settings > Roles). The rate used is saved on every sale and payment.
* **Automatic rates** (optional): switch on *Update rates automatically* under Settings >
  Currencies. OryxPOS then fetches the rates once a day while the POS is in use (needs internet). A change bigger than the
  safety limit (15 %) is not applied: it is shown in *Rate updates* for you to check and set by hand.
  *Update rates now* fetches at once. You can always type a rate yourself.
* **Expenses in another currency**: choose the currency on the expense form; the amount is
  converted to the main currency at the current rate and both amounts are kept.
* Reports and totals are always in the main currency, so different currencies are never added up.

## Your profile

Click your name at the top right > **Profile & account** to change your name, email and phone,
the colour theme (light, dark or follow the computer), the page that opens after sign-in (Home,
Dashboard or POS), your password and two-factor sign-in, and to sign out other devices.

## Finding anything: Ctrl+K

Press **Ctrl+K** (or click the search box at the top) anywhere in the back office. Type a page
name ("closing", "printers"), a product, an invoice number, a customer name or phone, a supplier
or a purchase reference. Tabs at the top filter by kind and show how many results each has. Use
↑ ↓ to move, Enter to open, Tab to switch tab and Esc to close.

## Reminders and the bell

The **bell** (top right, and in the POS header) shows a red number when something needs
attention. Open it to see the reminders that are due and the live alerts:

* out of stock and low stock,
* expired and expiring batches,
* overdue credit bills and supplier bills due,
* registers left open for more than 14 hours,
* transfers to receive and late purchase orders.

Click an alert to open the matching report.

**Reminders** (menu > Overview) lists your to-dos in three tabs: *Due now*, *Upcoming* and
*Done*. Press **New reminder** and fill in:

* what to do,
* when (quick buttons: in 1 hour, today 6 PM, tomorrow 9 AM, next week),
* repeat: daily, weekly or monthly,
* who it is for: everyone in the branch, or one person.

Tick the circle when it is done; a repeating reminder moves on to its next date. The alarm-clock
button snoozes it for an hour. When a reminder falls due, a pop-up appears on screen.

## The menu

Menu sections with several pages (Sales, Products, Stock, Purchases, Reports, Settings) open a
submenu. The switch at the bottom, **Keep sidebar open**, keeps the full menu on screen. When
it is off, the menu shrinks to icons and slides open while the mouse is over it (Ctrl+B toggles
it). Long lists have page numbers at the bottom and a *Rows* picker for 10, 25, 50 or 100 rows
per page.

## Customer portal

Customers with a portal account sign in at the same address and see their balance, credit
limit, purchase history (each receipt viewable/printable) and a printable statement.

![Portal](screenshots/portal.png)
