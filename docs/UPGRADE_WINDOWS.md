# Upgrading to OryxPOS 1.7 on Windows (from 1.1, 1.2, 1.3, 1.4, 1.5 or 1.6)

This keeps all your products, sales, customers and settings. The upgrade only **adds** new
tables and columns, and it runs as one transaction: if anything goes wrong, the database is left
exactly as it was. A full backup is made first anyway.

Time needed: about 10 minutes.

## Before you start

- Your old POS folder (version 1.1 to 1.6) with its `.env` file.
- PostgreSQL running as before (the POS worked yesterday = it is running).
- Node.js 20 or newer (`node -v` in a Command Prompt shows the version).

## Steps

1. **Stop the old POS.** Close the Command Prompt window that runs `npm start` or `npm run dev`
   (or press `Ctrl+C` in it).
2. **Unzip version 1.7 into a new folder**, for example `C:\OryxPOS-1.7`. Open the `source` folder
   inside it: that is the new POS folder (it contains `package.json` and `upgrade-windows.cmd`).
   Keep the old folder until you have checked that everything works.
3. **Copy your `.env` file** from the old POS folder into the new POS folder.
4. **Double-click `upgrade-windows.cmd`** in the new POS folder. It will:
   1. install the packages (and add an `APP_SECRET` to `.env` if it has none),
   2. back up the database into the `backups` folder,
   3. upgrade the database to 1.7.0 (from an older version it applies each step in order),
   4. build the app.

   Wait until it says **Done**. If Windows asks whether to allow Node.js through the firewall,
   choose *Private networks*.
5. **Start OryxPOS**: double-click `start-oryxpos.cmd` in the new folder (it starts the server and
   opens the app window). For desktop shortcuts and automatic start with Windows, double-click
   `install-windows.cmd` once: with your `.env` in place it keeps your database and only adds the
   shortcuts. You can also still run `npm start` and open <http://localhost:3000>.

   **New in 1.7:** a bill preview opens after every sale (you can switch it off in Settings > POS).
   New: **Cash & bank** in the menu. Open it once and check the two starting accounts ("Cash in
   hand" and "Bank account"): enter each one's **opening balance and date**, rename the bank
   account, and under *Payment methods and accounts* check which account each payment method pays
   into. Your past sales and payments already appear in the cash book. Also new: Family and
   Wholesale prices (Settings > Price levels), quotations (Sales > Quotations), cheques, fixed
   assets, the daybook, cash flow statement and balance sheet (Reports), customer follow-ups
   (Customers > Follow-ups) and shipping labels (on a sale).

   **New in 1.6:** every sale's invoice is saved as a PDF (Preview, Download and Share on the
   completion screen); the communication log is under Sales > Communication log. Nothing else
   changes until you set it up: automatic WhatsApp and SMS stay off until the Super Admin enters
   the provider details in **Settings > Communications** (see "Communications" in the user guide),
   and automatic exchange rates stay off until switched on in Settings > Currencies. Check each
   branch's **Country** under Settings > Branches (empty means Qatar; set Sri Lanka branches to LK).
   Keep the `.env` file safe: its `APP_SECRET` unlocks the saved WhatsApp and SMS credentials.

   **New in 1.5:** digital bills on WhatsApp are switched on, with paper still the default.
   After a sale, type the customer's mobile number and press **WhatsApp**: WhatsApp opens with the
   bill typed in, press **Send** there. The till PC needs WhatsApp (or WhatsApp Business) installed
   and signed in with the shop's number, or WhatsApp Web open in the browser. Settings are under
   Settings > Digital bills.

   **New in 1.4:** after signing in, cashiers land on the **POS home**. Choose which till each
   register uses (Standard or **Supermarket**) under Settings > Branches & registers, and set the
   receipt, A4 and label printers of each register there too. Settings > Printers now has a
   *Used for* field: your existing printers are kept as receipt printers.

   **New in 1.3:** cashiers sign in at <http://localhost:3000/cashier> (the **OryxPOS Cashier**
   shortcut), with their password or PIN. Owners and managers use <http://localhost:3000/login>.
   If you made your own roles that should open the back office, give them the
   *Back office access* permission in Settings > Roles.

## After the upgrade

- Look at **Settings > Bill designer** to add your logo and choose the receipt style.
- Add your receipt printer under **Settings > Printers** (see "Receipt printers" in the user
  guide). Until then, receipts print through the normal print dialog, as in 1.1.
- The currencies LKR, QAR, SAR, AED and USD are added **switched off**. Turn on the ones you take
  under **Settings > Currencies** and check their exchange rates.
- Your main (book-keeping) currency stays what it was. It can only be changed before the first
  sale, because recorded amounts are never converted.

## If something goes wrong

| Message | What to do |
|---|---|
| `.env file is missing` | Copy `.env` from the old folder (step 3). |
| `pg_dump was not found` | It comes with PostgreSQL. Reinstall PostgreSQL with "Command Line Tools" ticked, or add `PG_DUMP=C:\Program Files\PostgreSQL\16\bin\pg_dump.exe` to `.env` (use your version number). |
| `password authentication failed` | The `DATABASE_URL` in `.env` is wrong. Use the same value as in the old folder. |
| `Migration failed: ...` | Nothing was changed. Send the message shown to your support contact. |
| The new version does not start | Start the old folder again with `npm start`: it still works with the upgraded database for selling, but use the new version as soon as the problem is solved. |

### Restoring the backup

Only if you need to go back completely. In a Command Prompt (adjust the version number and file name):

```bat
"C:\Program Files\PostgreSQL\16\bin\dropdb.exe" -U postgres pos
"C:\Program Files\PostgreSQL\16\bin\createdb.exe" -U postgres -O pos pos
"C:\Program Files\PostgreSQL\16\bin\psql.exe" -U pos -d pos -f backups\pos-2026-12-07-1030.sql
```

## Doing it by hand

The script runs these commands, which you can also type yourself in the new folder:

```bat
npm ci
npm run db:backup
npm run db:migrate
npm run build
npm start
```
