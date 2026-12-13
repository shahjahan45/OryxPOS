# Backup and restore

All business data lives in the PostgreSQL database. Uploaded files are not used (product images
are URLs), so a database backup is a complete backup.

## Manual backup from the app

Settings > System & backup > **Download backup (.sql)** (Super Administrator / `system.manage`).
It streams a plain-SQL `pg_dump` and records the download in the audit log. Requires `pg_dump`
on the app server (included in the Docker image); keep its major version ≥ the server's.

## Scheduled backups (recommended)

```bash
# /etc/cron.d/pos-backup : every night at 02:30, keep 30 days
30 2 * * * pos pg_dump --no-owner -Fc "$DATABASE_URL" -f /var/backups/pos/pos-$(date +\%F).dump && find /var/backups/pos -name '*.dump' -mtime +30 -delete
```

Docker:

```bash
docker compose exec -T db pg_dump -U pos -Fc pos > pos-$(date +%F).dump
```

Copy backups off the server (another disk, cloud storage). Test a restore at least monthly.

## Restore

Restoring replaces the current data, so it is done from the command line, never from the app.

1. Stop the app.
2. Create an empty database (or drop and recreate the old one):
   ```bash
   dropdb pos && createdb -O pos pos
   ```
3. Restore:
   ```bash
   # plain SQL (downloaded from the app)
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f pos-backup-2026-12-06.sql
   # custom format (cron / docker examples above)
   pg_restore --no-owner -d "$DATABASE_URL" pos-2026-12-06.dump
   ```
4. Run `npm run db:migrate` (applies upgrades if the backup is from an older version), then start the app.

## What the delivery package contains

* `database/full-database-dump.sql`: complete dump (schema + demo data) of the tested demo store.
* `database/demo-data.sql`: data only; load after `install.sql` on an empty database.
