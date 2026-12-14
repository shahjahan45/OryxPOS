# OryxPOS v1.7.0

OryxPOS is a multi-branch point of sale and back-office web app: fast touch/keyboard/barcode selling with
offline mode, receipts, returns, cash registers with X/Z reports, products and stock across
branches, purchasing, customers and suppliers with statements, expenses, a live dashboard,
32 exportable reports, role-based permissions, an audit trail and a customer self-service portal.
Version 1.1 adds product variants, batch/expiry tracking (FEFO), purchase orders, barcode labels,
foreign-currency payments, staff commissions, email (receipts, statements, orders, password
reset), two-factor sign-in and editable interface language/direction. Version 1.2 adds a redesigned
interface with dark mode and a home page of quick-access tiles, bills in LKR/QAR/SAR/AED/USD or any
other currency, a bill designer with live preview, A5/A4/PDF invoices, thermal receipt printers
(LAN, USB, Bluetooth/serial, shared Windows printers), parallel bills on the POS, a branches page,
daily closing and shift reports. Version 1.3 brings the OryxPOS brand, separate cashier (PIN) and
admin sign-in, a redesigned dark-ready POS and payment screen, automatic receipt printing, the
"Elegant" small bill with a promotion under the barcode, a Ctrl+K command palette, sidebar
submenus, reminders with live alerts, and a one-click Windows installer. Version 1.4 adds a
barcode-first **Supermarket POS** for large catalogues (server-side scan and search, scale labels,
always-visible cart and checkout), a **POS home** dashboard for cashiers, printers per branch and
terminal (58/80 mm, A4/A5, labels) with preview, a supermarket receipt layout and smoother
animations. Version 1.5 adds **paperless digital bills on WhatsApp**: after a sale the cashier types
the customer's mobile number and the bill goes to their WhatsApp (click-to-send with no set-up, or
automatic through the WhatsApp Business API). Version 1.6 saves every invoice as a **PDF** (preview,
print, download, share), adds **branch currencies** with optional automatic exchange rates,
**WhatsApp Cloud API** sending with delivery statuses, **SMS** through Text.lk (Sri Lanka) and
Ooredoo (Qatar), encrypted provider credentials for the Super Admin, and a **communication log**
with filters, export and safe retry. Messages are sent in the background, so they never slow down
a sale. Version 1.7 shows a **bill preview** after every sale (switch layout, print, share), adds
**price levels** (Default, Family, Wholesale) and **quotations** that turn into bills on the POS,
**Cash & bank** (cash, bank and wallet accounts, cash book, transfers, cheques, other income, owner
capital and drawings, fixed assets with depreciation), the **daybook, cash flow statement, balance
sheet and income statement**, **customer follow-ups** with visit history, **shipping labels** and a
**cash count history** by note and coin. See `docs/CHANGELOG.md`.

**New Windows PC?** Double-click `install-windows.cmd` (see [docs/INSTALLATION.md](docs/INSTALLATION.md#windows-pc-one-click)).
**Upgrading from 1.1 to 1.6 on Windows?** Follow [docs/UPGRADE_WINDOWS.md](docs/UPGRADE_WINDOWS.md)
(double-click `upgrade-windows.cmd`; your data is kept).

Sign-in pages: back office `http://localhost:3000/login`, cashiers `http://localhost:3000/cashier`
(cashiers land on the POS home, `/pos/home`; Supermarket POS `/pos/market`, Standard POS `/pos`).

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · PostgreSQL 16 · installable PWA.

## Quick start (local)

```bash
cp .env.example .env              # set DATABASE_URL, APP_SECRET and ADMIN_* values
npm ci
npm run db:migrate                # creates the schema from database/install.sql
npm run db:admin                  # creates your Super Administrator from ADMIN_* in .env
# optional, on an EMPTY database instead of db:admin: npm run db:demo  (demo store, 90 days of data)
npm run build && npm start        # http://localhost:3000
```

Docker: `cp .env.example .env && docker compose up -d --build`, then
`docker compose exec app npx tsx scripts/create-admin.ts`. See `docs/DEPLOYMENT.md`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run db:migrate` | Install schema on an empty DB, then apply `database/upgrades/*` |
| `npm run db:backup` | Back up the database to `backups/` with pg_dump |
| `npm run db:admin` | Create (or reset) the Super Administrator from env vars |
| `npm run db:demo` | Load the demo store (empty database only) |
| `npm test` | Unit + integration tests (uses `TEST_DATABASE_URL`, wiped each run) |
| `npm run test:e2e` | Browser smoke test of every screen for every role (needs a running server with demo data) |
| `npm run typecheck` / `npm run lint` | Static checks |

## Documentation

| | |
|---|---|
| [INSTALLATION](docs/INSTALLATION.md) | Local and production install |
| [UPGRADE_WINDOWS](docs/UPGRADE_WINDOWS.md) | Upgrade 1.1 to 1.4 → 1.5 on Windows, step by step |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Docker, reverse proxy, HTTPS, updates |
| [USER_GUIDE](docs/USER_GUIDE.md) | How each role uses the system |
| [ADMIN_CREDENTIALS](docs/ADMIN_CREDENTIALS.md) | First admin, demo logins |
| [BACKUP_AND_RESTORE](docs/BACKUP_AND_RESTORE.md) | Backups and restore |
| [API](docs/API.md) + `docs/openapi.json` | REST API v1 |
| [DESIGN_SYSTEM](docs/DESIGN_SYSTEM.md) | Visual language and components |
| [TESTING_REPORT](docs/TESTING_REPORT.md) | What was tested and results |
| [CHANGELOG](docs/CHANGELOG.md) | Version history |
| [KNOWN_LIMITATIONS](docs/KNOWN_LIMITATIONS.md) | Limits, assumptions and items to confirm |

## Project layout

```
database/        install.sql (schema + base data), upgrades/
scripts/         migrate, create-admin, backup, demo-seed, windows/install.ps1
install-windows.cmd, start-oryxpos.cmd, start-server.cmd, upgrade-windows.cmd   Windows helpers
src/app/         pages (App Router) and REST API under src/app/api/v1
src/server/      database access, auth/RBAC, services (business logic), reports
src/lib/         shared domain logic (cart/tax engine), validation schemas, formatting
src/components/  UI kit, app shell, POS screen
tests/           unit, integration (PostgreSQL), e2e smoke
```
