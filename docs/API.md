# REST API v1

Base path `/api/v1`. All endpoints use the signed-in session cookie (`pos_session`) except `system/health`.
Writes must come from the same origin (the `Origin` header is checked). Every response uses one envelope:

```json
{ "success": true, "data": { } }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [{ "path": "name", "message": "…" }], "request_id": "…" } }
```

| Status | Code | Meaning |
|---|---|---|
| 401 | UNAUTHENTICATED | Not signed in or session expired |
| 403 | FORBIDDEN / APPROVAL_REQUIRED | Missing permission / manager approval needed (send `approval: {username, secret}`) |
| 404 | NOT_FOUND | |
| 409 | CONFLICT / INSUFFICIENT_STOCK / REGISTER_CLOSED | Business rule prevents the action |
| 422 | VALIDATION_ERROR | Input invalid; `details` lists fields |
| 429 | RATE_LIMITED | Too many requests |

Request bodies are validated with the zod schemas in `src/lib/schemas.ts` (named below). Money is sent as decimal numbers in the configured currency; the server recalculates every total.

## Endpoints

| Method | Path | Permission | Body schema | Notes |
|---|---|---|---|---|
| PUT | `/api/v1/account/preferences` | signed-in (checked in service) | preferencesSchema | `{ theme: light\|dark\|system, start_page: home\|dashboard\|pos, sidebar_collapsed }` |
| GET | `/api/v1/account/profile` | signed-in (checked in service) | – | Own name, email, phone, role, branches and preferences |
| PUT | `/api/v1/account/profile` | signed-in (checked in service) | profileSchema | `{ name, email, phone }` (email must be unique) |
| DELETE | `/api/v1/account/sessions` | signed-in (checked in service) | – | Sign out every other device |
| POST | `/api/v1/account/two-factor` | signed-in (checked in service) | inline | `action`: `start` (returns QR/secret), `confirm` `{code}`, `disable` `{password}`, `recovery_codes` `{password}` |
| POST | `/api/v1/auth/branch` | signed-in (checked in service) | inline | Switch active branch |
| POST | `/api/v1/auth/change-password` | signed-in (checked in service) | changePasswordSchema | Change own password |
| POST | `/api/v1/auth/forgot-password` | public | inline | `{ identifier }`; always answers 200; sends a reset link when email is configured |
| POST | `/api/v1/auth/login` | public | loginSchema | Sign in (sets HttpOnly session cookie). `mode`: `backoffice` (default) or `pos` (cashier screen; a PIN is accepted here only, for non-admin accounts, when Settings > POS allows it). Errors `USE_CASHIER_LOGIN`, `NOT_A_CASHIER`, `NO_BACKOFFICE`. Returns `mfa_required: true` when the user has two-factor on |
| POST | `/api/v1/auth/logout` | signed-in (checked in service) | – | Sign out |
| GET | `/api/v1/auth/me` | signed-in (checked in service) | – | Current user, permissions, branches |
| POST | `/api/v1/auth/mfa` | public | inline | Second sign-in step: `{ code }` (6-digit app code or a recovery code) |
| POST | `/api/v1/auth/reset-password` | public | inline | `{ token, password }`; token valid 30 minutes, single use |
| GET | `/api/v1/branches/{id}/staff` | [branches.manage, users.view] | – | Users with whether they are assigned to the branch |
| PUT | `/api/v1/branches/{id}/staff` | users.manage | inline | `{ user_ids: [] }` the branch's staff (only a Super Administrator assigns Super Administrators) |
| POST | `/api/v1/branches/{id}/status` | branches.manage | inline | `{ active }` activate/deactivate (not the last active branch, not with open registers) |
| POST | `/api/v1/branding/logo` | settings.manage | inline | `{ data_url }` PNG/JPG/WebP/GIF up to 1 MB (content is checked; SVG refused); sets the business logo |
| DELETE | `/api/v1/branding/logo` | settings.manage | – | Remove the business logo |
| PUT | `/api/v1/commissions/categories` | settings.manage | inline | `{ rates: [{ category_id, commission_pct }] }` |
| GET | `/api/v1/currencies` | [settings.view, pos.sell] | – | Active currencies and rates |
| POST | `/api/v1/currencies` | settings.manage | currencySchema | Add a currency `{ code, name, symbol, decimals, rate, is_active }` |
| GET | `/api/v1/currencies/rates` | settings.view | – | v1.6: recent automatic rate updates (runs) |
| POST | `/api/v1/currencies/rates` | settings.manage | – | v1.6: fetch rates from the rate service now (safety limit applies) |
| PUT | `/api/v1/currencies/{code}` | settings.manage | currencySchema | Update rate/name |
| DELETE | `/api/v1/currencies/{code}` | settings.manage | – | Remove (deactivates when used by payments) |
| POST | `/api/v1/currencies/{code}/main` | settings.manage | inline | Make this the main currency `{ convert_prices }`; only before the first transaction (409 otherwise) |
| GET | `/api/v1/customers/search` | [customers.view, pos.sell] | – |  |
| GET | `/api/v1/customers/{id}/followups` | customers.view | – | v1.7: `{ open, history }`: open follow-ups and the visit history (purchases and contacts) |
| POST | `/api/v1/customers/{id}/followups` | customers.followup | followupSchema | v1.7: `{ mode: log\|plan, kind, subject, note?, due_date?, assigned_to? }` logs a call/visit or plans a follow-up |
| POST | `/api/v1/customers/{id}/payments` | customers.payment | customerPaymentSchema |  |
| GET | `/api/v1/digital-receipts` | sales.view | – | v1.5: history for the active branch `?from&to&status&q&page&per`, with `summary` (bills, sales, paperless, failed, views) |
| POST | `/api/v1/expenses` | expenses.manage | expenseSchema |  |
| POST | `/api/v1/expenses/{id}/void` | expenses.manage | – |  |
| GET | `/api/v1/finance/accounts` | [accounts.view, cheques.manage, assets.manage] | – | v1.7: cash, bank and wallet accounts with balances |
| GET | `/api/v1/finance/accounts/methods` | accounts.view | – | v1.7: which account each payment method pays into (default and per branch) |
| PUT | `/api/v1/finance/accounts/methods` | accounts.manage | methodAccountsSchema | v1.7: `{ defaults, overrides[] }` links payment methods to accounts |
| GET | `/api/v1/finance/assets` | [assets.manage, accounts.view] | – | v1.7: fixed assets with depreciation and book value `?as_of` |
| POST | `/api/v1/finance/assets` | assets.manage | assetSchema | v1.7: add a fixed asset (optionally paid from an account) |
| POST | `/api/v1/finance/assets/{id}/dispose` | assets.manage | disposeAssetSchema | v1.7: `{ disposed_on, amount, account_id? }` sell or write off; gain or loss reported |
| GET | `/api/v1/finance/cash-book` | accounts.view | – | v1.7: `?account_id&from&to&kind&page&per` opening, movements with running balance, closing; `?format=csv` |
| GET | `/api/v1/finance/cheques` | [cheques.manage, accounts.view] | – | v1.7: cheque register `?direction&status&due&q&page&per` with summary |
| POST | `/api/v1/finance/cheques` | cheques.manage | chequeSchema | v1.7: record a received or issued cheque |
| POST | `/api/v1/finance/cheques/{id}/action` | cheques.manage | chequeActionSchema | v1.7: `{ action: deposit\|clear\|bounce\|cancel, date?, account_id?, reason? }`. Clearing posts the payment to the customer or supplier |
| POST | `/api/v1/finance/transfers` | accounts.manage | moneyTransferSchema | v1.7: `{ from_account_id, to_account_id, amount, entry_date, reference? }` moves money between your accounts |
| GET | `/api/v1/finance/vouchers` | accounts.view | – | v1.7: vouchers `?kind&from&to&q&page&per` |
| POST | `/api/v1/finance/vouchers` | accounts.manage | voucherSchema | v1.7: other income, owner capital or drawing, adjustment (VOU-… number) |
| POST | `/api/v1/finance/vouchers/{id}/void` | accounts.manage | voidSchema | v1.7: `{ reason }` voids a voucher (both halves of a transfer). Cheque and asset vouchers are refused |
| GET | `/api/v1/followups` | customers.followup | – | v1.7: follow-ups across customers `?status=open\|done\|all&scope=overdue\|today\|week\|mine` |
| POST | `/api/v1/followups/{id}/action` | customers.followup | followupActionSchema | v1.7: `{ action: done\|cancel\|reopen, outcome?, next_date?, next_subject? }` |
| POST | `/api/v1/inventory/adjustments` | inventory.adjust | adjustmentSchema |  |
| POST | `/api/v1/inventory/transfers` | inventory.transfer | transferSchema |  |
| POST | `/api/v1/inventory/transfers/{id}/cancel` | inventory.transfer | – |  |
| POST | `/api/v1/inventory/transfers/{id}/receive` | inventory.transfer | – |  |
| GET | `/api/v1/messages` | comms.view | – | v1.6: communication log `?q&from&to&branch&channel&status&provider&page&per`, with `summary` by status; `?format=csv` exports. Limited to the user's branches |
| GET | `/api/v1/messages/{id}` | signed-in (checked in service) | – | v1.6: one message with its status events (for live status on the till). Its creator, or `comms.view` in its branch |
| POST | `/api/v1/messages/{id}/retry` | comms.view | – | v1.6: new attempt of a failed message, once (409 `NOT_FAILED`, `NOT_RETRYABLE` for click-to-send, `ALREADY_SENT` if a newer one is under way). Audited |
| POST | `/api/v1/pos/authorize` | pos.sell | inline | `{ action: remove_line \| cancel_bill, product?, qty?, amount?, approval? }` checks the right to remove items or cancel a bill (manager PIN `approval` when required) and writes the audit log |
| GET | `/api/v1/pos/catalog` | pos.sell | – | POS catalogue (products, stock, settings, registers) for offline cache |
| POST | `/api/v1/pos/checkout` | [pos.sell, sales.payment] | checkoutSchema | Sell. Optional `currency_code` bills in another active currency; payments in that currency carry `currency_code` + `foreign_amount`. Response adds `currency_code`, `doc_grand_total`, `doc_change` |
| GET | `/api/v1/pos/context` | pos.sell | – | Supermarket POS start-up data without the product list: branch, registers (with `pos_mode` and receipt/invoice/label printers), printers, payment methods, currencies, settings (`pos`, `barcode`, receipt design), open session |
| GET | `/api/v1/pos/held-carts` | pos.hold | – |  |
| POST | `/api/v1/pos/held-carts` | pos.hold | holdSchema |  |
| POST | `/api/v1/pos/held-carts/{id}` | pos.hold | inline |  |
| GET | `/api/v1/pos/home` | pos.sell | – | POS home: user and role, branch, registers, own open shift with totals by method, today's own sales, count, items, sales by hour, recent sales, held bills, default till |
| GET | `/api/v1/pos/products` | pos.sell | – | Server-side product search for the till: `?q=` (name, SKU or part of a barcode; exact code first), `category`, `page`, `per` (max 50). Returns `{ rows, total, page, per, pages }` |
| GET | `/api/v1/pos/scan` | pos.sell | – | `?code=` barcode, SKU or weighing-scale label. Returns `{ product, qty, scale }`. Errors 404 `UNKNOWN_BARCODE`, 422 `CHOOSE_VARIANT`, 422 `SCALE_LABEL_INVALID` |
| POST | `/api/v1/price-levels/bulk` | products.manage | inline | v1.7: `{ level_id, percent_off, category_id?, round_to? }` fills a price level from the normal prices. Per-product level prices are sent as `level_prices: { "<level id>": price }` with the product create/update |
| POST | `/api/v1/printers/{id}/raw` | [pos.sell, sales.view, branches.manage, settings.manage] | inline | `{ data: base64 ESC/POS, sale_id?, test? }` sends bytes to a network (LAN, private addresses only) or shared Windows printer |
| POST | `/api/v1/products` | products.manage | productSchema |  |
| GET | `/api/v1/products/lookup` | [products.view, pos.sell] | – |  |
| GET | `/api/v1/products/search` | [products.view, pos.sell, purchases.create, inventory.adjust, inventory.transfer] | – |  |
| PUT | `/api/v1/products/{id}` | products.manage | productSchema |  |
| DELETE | `/api/v1/products/{id}` | products.manage | – |  |
| GET | `/api/v1/products/{id}/batches` | [products.view, inventory.adjust, inventory.view] | – | Batches with quantity and expiry for the active branch |
| POST | `/api/v1/products/{id}/restore` | products.manage | – |  |
| POST | `/api/v1/products/{id}/variants` | products.manage | inline | `{ labels: ["M / Black", …], selling_price?, cost_price? }` creates variants of a parent |
| GET | `/api/v1/purchase-orders` | purchases.view | – | List; filters `status`, `supplier_id` |
| POST | `/api/v1/purchase-orders` | purchases.create | purchaseOrderSchema | Create (status `draft` or `ordered`) |
| GET | `/api/v1/purchase-orders/{id}` | purchases.view | – | Order with items, received quantities and deliveries |
| PUT | `/api/v1/purchase-orders/{id}` | purchases.create | purchaseOrderSchema | Edit a draft |
| POST | `/api/v1/purchase-orders/{id}/email` | purchases.view | inline | Email the order to the supplier `{ to? }` |
| POST | `/api/v1/purchase-orders/{id}/status` | purchases.create | inline | `{ action: order \| cancel \| close }` (close = close short) |
| POST | `/api/v1/purchases` | purchases.create | purchaseSchema | Record goods received; items may carry `batch_no`, `mfg_date`, `expiry_date`, `po_item_id`; body may carry `purchase_order_id` |
| POST | `/api/v1/purchases/{id}/payments` | purchases.payment | purchasePaymentSchema |  |
| POST | `/api/v1/purchases/{id}/returns` | purchases.return | purchaseReturnSchema |  |
| GET | `/api/v1/quotations` | [quotations.manage, sales.view] | – | v1.7: quotations `?q&status&page&per` |
| POST | `/api/v1/quotations` | quotations.manage | quotationSchema | v1.7: save a quotation (customer or name/phone, price level, valid days, lines with discounts, cart discount). Priced like a sale; never moves stock or money |
| GET | `/api/v1/quotations/{id}` | [quotations.manage, sales.view] | – | v1.7: one quotation with items and today's level prices |
| POST | `/api/v1/quotations/{id}/status` | quotations.manage | inline | v1.7: `{ action: accept\|reopen\|cancel }`. 409 once billed |
| POST | `/api/v1/register-sessions/open` | pos.register | openRegisterSchema |  |
| POST | `/api/v1/register-sessions/{id}/cash-movements` | pos.register | cashMovementSchema |  |
| POST | `/api/v1/register-sessions/{id}/close` | [pos.register, registers.view] | closeRegisterSchema |  |
| GET | `/api/v1/register-sessions/{id}/summary` | [pos.register, registers.view] | – |  |
| GET | `/api/v1/reminders` | signed-in (checked in service) | – | Own and branch reminders (`?done=1` for finished ones) plus live system alerts (low stock, expiry, unpaid bills) the user may see |
| POST | `/api/v1/reminders` | signed-in (checked in service) | reminderSchema | `{ title, note?, due_at, repeat: none/daily/weekly/monthly, assigned_to?, all_branches? }` |
| GET | `/api/v1/reminders/summary` | [dashboard.view, pos.sell] | – | Count and latest due reminders and alerts for the bell |
| PUT | `/api/v1/reminders/{id}` | signed-in (checked in service) | reminderSchema | Edit a reminder |
| DELETE | `/api/v1/reminders/{id}` | signed-in (checked in service) | – | Delete a reminder |
| POST | `/api/v1/reminders/{id}/done` | [dashboard.view, pos.sell] | – | Mark done; a repeating reminder moves to its next future date |
| POST | `/api/v1/reminders/{id}/snooze` | [dashboard.view, pos.sell] | inline | `{ minutes }` push the due time forward |
| GET | `/api/v1/reports/{key}` | signed-in (checked in service) | – | Run a report: ?from&to&branch=current\|all\|id&group&format=json\|csv\|xlsx. v1.7 keys: `daybook`, `cash-flow`, `balance-sheet` (whole business, no dates), `cash-counts` (`group=session\|denomination`); `profit-loss` is now the full income statement |
| GET | `/api/v1/resources/{name}` | signed-in (checked in service) | – | Generic CRUD: categories, brands, units, tax_rates, payment_methods, branches, registers, printers, expense_categories, customers, suppliers |
| POST | `/api/v1/resources/{name}` | signed-in (checked in service) | – | Generic CRUD: categories, brands, units, tax_rates, payment_methods, branches, registers, printers, expense_categories, customers, suppliers |
| PUT | `/api/v1/resources/{name}/{id}` | signed-in (checked in service) | – |  |
| DELETE | `/api/v1/resources/{name}/{id}` | signed-in (checked in service) | – |  |
| POST | `/api/v1/roles` | roles.manage | roleSchema |  |
| PUT | `/api/v1/roles/{id}` | roles.manage | roleSchema |  |
| DELETE | `/api/v1/roles/{id}` | roles.manage | – |  |
| GET | `/api/v1/sales/lookup` | [sales.view, sales.view_own, pos.sell] | – |  |
| GET | `/api/v1/sales/{id}/digital-receipt` | [pos.sell, sales.view, sales.view_own] | – | v1.5: digital bills already sent for the sale |
| POST | `/api/v1/sales/{id}/digital-receipt` | [pos.sell, sales.view, sales.view_own] | inline | v1.5: `{ phone, save_to_customer? }` sends the digital bill on WhatsApp. Click-to-send returns `wa_url` (open it; the cashier presses Send); automatic mode sends the PDF through the WhatsApp Business API and returns `status: sent`. Errors 422 bad number, 409 `DIGITAL_BILLS_OFF` / `WHATSAPP_NOT_SET_UP`, 502 `WHATSAPP_FAILED` |
| POST | `/api/v1/sales/{id}/email` | [sales.view, sales.view_own, pos.sell] | inline | Email the receipt `{ to }` |
| POST | `/api/v1/sales/{id}/payments` | sales.payment | salePaymentSchema |  |
| GET | `/api/v1/sales/{id}/pdf` | [sales.view, sales.view_own, pos.sell, portal.access] | – | Invoice PDF download, `?format=a4\|a5` |
| POST | `/api/v1/sales/{id}/prints` | signed-in (checked in service) | inline | Log a print `{ format: thermal\|a4\|a5\|escpos\|pdf }` (later prints are marked COPY) |
| GET | `/api/v1/sales/{id}/receipt` | [sales.view, sales.view_own, pos.sell] | – | Receipt data in the bill currency plus the bill design (previews, ESC/POS) |
| POST | `/api/v1/sales/{id}/returns` | [sales.return, pos.sell] | returnSchema |  |
| POST | `/api/v1/sales/{id}/sms` | [pos.sell, sales.view, sales.view_own] | inline | v1.6: `{ phone, purpose?: invoice\|payment\|order\|transaction, consent?, resend? }` queues an SMS through the branch's gateway; returns at once with `message_id`. Errors 422 bad number / `CONSENT_REQUIRED`, 409 `SMS_OFF` / `SMS_NOT_SET_UP`, 429 `RATE_LIMITED` (5 an hour per sale) |
| POST | `/api/v1/sales/{id}/void` | sales.void | voidSchema |  |
| GET | `/api/v1/search` | signed-in (checked in service) | – | Global search `?q=` (products, customers, sales, suppliers, pages); results limited by permissions. Used by the Ctrl+K palette |
| GET | `/api/v1/settings/credentials` | comms.credentials | – | v1.6: which provider credentials are set (`set`, last 4 characters, who/when, from .env). Never the values. Super Admin |
| PUT | `/api/v1/settings/credentials` | comms.credentials | inline | v1.6: `{ key, value }` saves one credential encrypted (`value: ""` clears it). Audited. Super Admin |
| POST | `/api/v1/settings/email-test` | settings.manage | inline | Send a test email `{ to }` |
| PUT | `/api/v1/settings/sequences` | settings.manage | inline |  |
| POST | `/api/v1/settings/sms-test` | settings.manage | inline | v1.6: `{ phone, gateway? }` sends a test SMS synchronously and reports the gateway's answer |
| POST | `/api/v1/settings/whatsapp-check` | settings.manage | – | v1.6: reads the WhatsApp phone number and the bill template's approval from Meta |
| POST | `/api/v1/settings/whatsapp-test` | settings.manage | inline | v1.5: `{ phone }` sends (API) or prepares (click-to-send) a sample bill |
| PUT | `/api/v1/settings/{group}` | settings.manage | – |  |
| POST | `/api/v1/statements/{kind}/{id}/email` | [customers.view, suppliers.view] | inline | `kind` = customer or supplier; `{ to?, from?, to_date? }` |
| POST | `/api/v1/suppliers/{id}/payments` | purchases.payment | purchasePaymentSchema |  |
| POST | `/api/v1/sync/push` | pos.sell | inline | Upload queued offline sales in order |
| GET | `/api/v1/system/backup` | system.manage | – | Stream a pg_dump SQL backup |
| GET | `/api/v1/system/health` | public | – | Liveness and DB check (public) |
| POST | `/api/v1/users` | users.manage | userSchema |  |
| PUT | `/api/v1/users/{id}` | users.manage | userSchema |  |
| POST | `/api/v1/users/{id}/revoke-sessions` | users.manage | – |  |
| DELETE | `/api/v1/users/{id}/two-factor` | users.manage | – | Admin reset of a user's two-factor |
| POST | `/api/v1/users/{id}/unlock` | users.manage | – |  |

## Example: checkout

```http
POST /api/v1/pos/checkout
Idempotency-Key: 6f1c…
Content-Type: application/json

{
  "client_uuid": "6f1c\u2026",
  "register_id": 1,
  "customer_id": null,
  "lines": [
    {
      "product_id": 12,
      "qty": 2
    }
  ],
  "payments": [
    {
      "method_id": 1,
      "amount": 20
    }
  ]
}
```

Response `data`: `{ id, invoice_no, grand_total, change, balance_due, duplicate }`. Re-sending the same `client_uuid` returns the original sale with `duplicate: true`.

## Example: payment in a foreign currency

A payment line may carry `currency_code` and `foreign_amount` instead of `amount`. The server
converts it at its own stored rate (Settings > Currencies) and returns change in the main currency:

```json
"payments": [{ "method_id": 1, "amount": 0, "currency_code": "EUR", "foreign_amount": 35 }]
```

## Example: a bill in another currency (v1.2)

Send `currency_code` on the checkout to bill the customer in that currency. Prices are converted
from the main currency at the stored rate; the books (`grand_total`, payments) stay in the main
currency and the bill-currency figures are stored as `doc_*` columns.

```json
{ "currency_code": "LKR", "lines": [{ "product_id": 7, "qty": 3 }],
  "payments": [{ "method_id": 1, "amount": 0, "currency_code": "LKR", "foreign_amount": 7500 }] }
```

Paying exactly the bill-currency total always settles the sale exactly (no one-cent differences).

## Two-factor sign-in

1. `POST /auth/login` → `{ mfa_required: true }` (no full session yet).
2. `POST /auth/mfa` with `{ "code": "123456" }` → signed in. Five wrong codes end the attempt.

When Settings > Security requires two-factor for administrators, an administrator without it
gets `mfa_setup_required: true` and every other API call answers 403 until it is set up through
`/account/two-factor`.

## Public pages (no sign-in, v1.5)

| Method | Path | Notes |
|---|---|---|
| GET | `/bill/{token}` | The customer's digital bill. The token is a 24-character secret from the WhatsApp message; only its SHA-256 hash is stored. Expired links answer "expired". Not indexed. |
| GET | `/bill/{token}/pdf` | The same bill as an A4 PDF (30 requests a minute per address) |

## Provider webhooks (no sign-in, v1.6)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/v1/webhooks/whatsapp` | Meta's subscription check: answers `hub.challenge` only when `hub.mode=subscribe` and `hub.verify_token` equals the saved verify token, otherwise 403 |
| POST | `/api/v1/webhooks/whatsapp` | Meta's status updates (`entry[].changes[].value.statuses[]`: sent, delivered, read, failed). The `X-Hub-Signature-256` header must be the HMAC-SHA256 of the raw body with the app secret (401 when wrong, 403 when no app secret is saved). Rate limited |
