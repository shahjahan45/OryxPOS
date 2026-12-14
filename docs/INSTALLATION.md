# Installation

## Requirements

| | Minimum | Tested with |
|---|---|---|
| Node.js | 20.12 | 22 |
| PostgreSQL | 14 | 16 |
| RAM | 1 GB for app + DB (small shop) | |
| Browser | Current Chrome, Edge, Safari or Firefox | Chromium |

`pg_dump` (PostgreSQL client) is needed on the app server only for the in-app backup download.

## Windows PC (one click)

For a shop PC running Windows 10 or 11. Time needed: about 15 minutes.

1. **Install PostgreSQL 16** from <https://www.postgresql.org/download/windows/> (keep port 5432,
   write down the password you choose for `postgres`) and **Node.js 22 LTS** from
   <https://nodejs.org>. If you skip this, the installer offers to install both with `winget`.
2. Unzip OryxPOS, for example to `C:\OryxPOS`, and open the `source` folder.
3. Double-click **`install-windows.cmd`**. It asks for:
   * the `postgres` password from step 1,
   * the first administrator's username, email and password,
   * the port (3000 is fine).

   It then creates the `oryxpos` database and its own database user with a random password,
   writes `.env`, installs the packages, creates the tables and the administrator, builds the
   app, and puts two shortcuts on the desktop:
   * **OryxPOS** for the back office (owner, managers),
   * **OryxPOS Cashier** for the till.

   If you answer *Y*, the server also starts by itself when Windows starts.
4. Double-click **OryxPOS** on the desktop and sign in. You must change the administrator's
   password at first sign-in.

**What the shortcuts do.** `start-oryxpos.cmd` starts the server (`start-server.cmd`, a minimised
window; keep it open) when it is not running yet. It then opens OryxPOS in its own window in
Edge or Chrome, with a separate browser profile started with `--kiosk-printing`. Receipts then
print straight to the **default Windows printer**, with no print dialog. Make the receipt printer
the default printer in Windows Settings > Printers.

**No internet needed.** The server and the database run on this PC, so billing keeps working
when the internet is down. Other tills that open OryxPOS over the shop network
(`http://<this PC's IP>:3000`) keep selling if they lose the connection to this PC. Their
sales are kept on the till and uploaded automatically when the connection returns (see the
cloud icon in the POS header).

**Other PCs in the shop.** On the main PC, allow Node.js through the Windows firewall
(*Private networks*). On each till, create a shortcut to
`msedge --app=http://<main PC IP>:3000/cashier --kiosk-printing --user-data-dir=%LOCALAPPDATA%\OryxPOS\browser`.
The installer sets `COOKIE_SECURE=false` because the shop network uses plain `http`.

**Running it again** is safe: when `.env` exists, the installer keeps the database and only
reinstalls packages, applies upgrades and rebuilds.

## Manual installation (any OS)

## 1. Create the database

```sql
-- as the postgres superuser
CREATE USER pos WITH PASSWORD 'a-strong-password';
CREATE DATABASE pos OWNER pos;
```

The schema uses the `pg_trgm` extension (fast product search). It is a *trusted* extension in
PostgreSQL 13+, so the database owner can create it. On managed services where that is not
allowed, run `CREATE EXTENSION pg_trgm;` once as an administrator before installing.

## 2. Configure

```bash
cp .env.example .env
```

Set at least `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `APP_SECRET` (a long random
string, for example from `openssl rand -base64 48`; needed for two-factor sign-in and kept the
same forever). To send email (receipts, statements, purchase orders, password reset) set the
`SMTP_*` values and `APP_URL`; without them the email buttons explain that email is off. Every variable is documented in
`.env.example`. If you will open the app over plain `http://` on a private network (not
recommended), set `COOKIE_SECURE=false`, otherwise sign-in cookies will be refused.

## 3. Install

```bash
npm ci
npm run db:migrate     # runs database/install.sql on the empty database
npm run db:admin       # creates the Super Administrator (must change password at first sign-in)
npm run build
npm start              # listens on port 3000 (PORT=8080 npm start to change)
```

Alternative without Node tooling for the database step:
`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/install.sql`.

### Demo store (optional)

On an **empty** database run `npm run db:demo` instead of `db:admin` to get two branches,
users for every role, 100 products (including T-shirt variants and batch-tracked items with
expiry dates), 90 days of sales, purchases, returns and expenses, purchase orders and EUR/GBP
currencies.
Alternatively load the SQL files: `install.sql`, then `demo-data.sql`
(see docs/ADMIN_CREDENTIALS.md for the logins). Do not use demo data in production.

## 4. First-time setup (in the app)

Sign in as the Super Administrator and go to **Settings**:

1. **Business**: trading name, address, tax number, **time zone**, **currency**, tax label and
   whether shelf prices include tax.
2. **Tax & payments**: your tax rates and payment methods.
3. **Branches & registers**: rename the main branch, add branches and tills.
4. **Numbering**: invoice prefixes and starting numbers.
5. **POS**: discount limit and cash rounding. **Bill designer**: logo, receipt style, header/footer and paper width. **Printers**: your receipt printer(s).
6. **Users**: create staff accounts, assign roles, branches and manager PINs.
7. Optional: **Currencies** (foreign currencies and rates), **Commissions**, **Language**
   (labels and text direction) and **Security & email** (require two-factor for admins, test email).

Then add products (Products > New product, or receive them through a Purchase) and open a
register on the POS.

## Upgrading to 1.6 (from 1.1 to 1.5)

On Windows follow **docs/UPGRADE_WINDOWS.md** (one double-click). Elsewhere:

```bash
npm ci
npm run db:backup      # backups/pos-<date>.sql
npm run db:migrate     # applies every missing database/upgrades/upgrade_*.sql in order
npm run build && npm start
```

The 1.6 upgrade adds saved PDF invoices, the message queue and log, encrypted provider
credentials, consents, branch countries, automatic-rate settings and two permissions. `APP_SECRET`
must be set in `.env` (it encrypts the WhatsApp and SMS credentials). Set the providers up in
Settings > Communications (user guide, "Communications"). The 1.5 upgrade adds the digital bill log and settings (WhatsApp click-to-send works at once; for
automatic sending add `WHATSAPP_TOKEN` to `.env`, see the user guide). The 1.4 upgrade adds indexes (with the `pg_trgm` extension that ships with PostgreSQL), columns with
defaults, a permission and settings, in one transaction. After it, choose the till of each
register (Standard or Supermarket) and its printers under Settings > Branches & registers.

## Upgrading from 1.1.0 (older notes)

On Windows follow **docs/UPGRADE_WINDOWS.md** (one double-click). Elsewhere:

```bash
npm ci
npm run db:backup      # backups/pos-<date>.sql
npm run db:migrate     # applies database/upgrades/upgrade_1.1.0_to_1.2.0.sql
npm run build && npm start
```

The 1.2 upgrade only adds tables, columns and settings, in one transaction; the main currency and
all amounts stay as they are.

## Upgrading from 1.0.0

1. Back up the database (docs/BACKUP_AND_RESTORE.md).
2. Replace the application files with the new version and keep your `.env`; add `APP_SECRET`
   (and the optional `SMTP_*` / `APP_URL`) from `.env.example`.
3. `npm ci && npm run db:migrate && npm run build`, then restart. `db:migrate` applies
   `database/upgrades/upgrade_1.0.0_to_1.1.0.sql` once; existing data is kept.

## Install as an app (PWA)

Open the site in Chrome/Edge and choose *Install*, or on iOS/Android use *Add to Home Screen*.
The POS screen then opens full-screen and keeps working through short internet outages.
