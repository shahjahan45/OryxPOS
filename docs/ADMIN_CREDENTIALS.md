# Administrator credentials

## Production: create your own Super Administrator

No default password ships with the system. Create the first account from environment variables:

```bash
# .env
ADMIN_NAME=Store Owner
ADMIN_EMAIL=owner@yourshop.com
ADMIN_USERNAME=admin
ADMIN_PASSWORD=a-temporary-password

npm run db:admin          # Docker: docker compose exec app npx tsx scripts/create-admin.ts
```

* The user must choose a new password at first sign-in (8+ characters with a letter and a number).
* Running the command again for an existing username **resets** its password (use it if you are
  locked out) and again forces a change at next sign-in. The reset is written to the audit log.
* Remove `ADMIN_PASSWORD` from `.env` afterwards.
* Accounts lock for 15 minutes after 5 wrong passwords; an administrator can unlock them in
  Settings > Users.
* Turn on two-factor sign-in for this account (your name > Two-factor sign-in) and consider
  Settings > Security & email > *Require two-factor for administrators*. If an administrator
  loses both the phone and the recovery codes, another administrator resets it in Settings >
  Users; if no other administrator exists, run
  `psql "$DATABASE_URL" -c "update users set totp_enabled=false, totp_secret=null, totp_recovery=null where username='admin'"`.

## Cashier PINs

Set a 4–8 digit PIN for a user in Settings > Users. On the cashier sign-in (`/cashier`) a cashier
may type the PIN instead of the password, when Settings > POS > *Cashiers may sign in with their
PIN* is on (default). Accounts that can manage users or settings always need their password.
Wrong PINs count towards the same 5-attempt lock as wrong passwords.

## Demo store logins (demo data only)

| Username | Password | Role | Branches | Notes |
|---|---|---|---|---|
| `admin` | `Admin@12345` | Super Administrator | All | Everything, incl. backups |
| `manager.admin` | `Demo@12345` | Administrator | All | Everything except system/backup |
| `manager` | `Demo@12345` | Branch Manager | Downtown | Approval PIN **2468** |
| `manager.air` | `Demo@12345` | Branch Manager | Airport | Approval PIN **1357** |
| `cashier` | `Demo@12345` | Cashier | Downtown | Discount limit 10%; PIN **1111** on the cashier sign-in |
| `cashier2` | `Demo@12345` | Cashier | Downtown | Discount limit 5% |
| `cashier.air` | `Demo@12345` | Cashier | Airport | |
| `inventory` | `Demo@12345` | Inventory Manager | All | |
| `accountant` | `Demo@12345` | Accountant | All | |
| `sales` | `Demo@12345` | Salesperson | Downtown | Sees own sales; 3% commission |
| `customer` | `Demo@12345` | Customer (portal) | – | Linked to customer Amelia Khan |

Cashiers (`cashier`, `cashier2`, `cashier.air`) and the salesperson (`sales`) sign in at `/cashier` and land on the POS home (`/pos/home`); everyone else at `/login`.

In the demo, *Register 1* of Downtown uses the **Supermarket POS**, Register 2 the Standard POS. Try the
scale label `2110042012508` (1.250 kg of Cheddar Cheese) and any product barcode on the Supermarket POS.
Demo accounts have two-factor sign-in off. These passwords are public. Never load demo data into a live system.
