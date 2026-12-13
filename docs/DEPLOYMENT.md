# Deployment

The hosting target was not specified, so the package supports any Linux host with Docker, or
any host with Node.js 20+ and PostgreSQL 14+.

## Docker Compose (recommended)

```bash
cp .env.example .env          # edit ADMIN_* and set POSTGRES_PASSWORD
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" >> .env
sed -i "s|^APP_SECRET=.*|APP_SECRET=$(openssl rand -hex 32)|" .env   # 2FA encryption key; keep it forever
docker compose up -d --build  # app on :3000, PostgreSQL in a volume
docker compose exec app npx tsx scripts/create-admin.ts
```

The app container applies `install.sql` (first start) and any pending upgrade scripts on every
start, then runs `next start`. It contains `pg_dump` for in-app backups. A health check calls
`GET /api/v1/system/health`.

## Without Docker (systemd example)

```ini
[Unit]
Description=POS
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/pos
EnvironmentFile=/opt/pos/.env
ExecStartPre=/usr/bin/npx tsx scripts/migrate.ts
ExecStart=/usr/bin/npx next start -p 3000
Restart=always
User=pos

[Install]
WantedBy=multi-user.target
```

## HTTPS and reverse proxy (required in production)

Serve the app over HTTPS: session cookies are `Secure` in production, and browsers only allow
the PWA install and offline mode on HTTPS. Example Nginx site:

```nginx
server {
  listen 443 ssl http2;
  server_name pos.example.com;
  ssl_certificate     /etc/letsencrypt/live/pos.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/pos.example.com/privkey.pem;
  client_max_body_size 5m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
  }
}
```

The API rejects cross-site writes by checking the `Origin` header against `Host`, so keep the
`Host` header when proxying.

## Scaling notes

* One app instance comfortably serves a few branches. For several instances behind a load
  balancer, note that the login/API rate limiter is in memory per instance.
* Tune `DATABASE_POOL_MAX` so `instances × pool` stays below PostgreSQL `max_connections`.

## Updating to a new version

1. Take a backup (docs/BACKUP_AND_RESTORE.md).
2. Replace the source with the new release (keep `.env`). From 1.0.0 to 1.1.0, add `APP_SECRET`
   (and optionally `SMTP_*`, `APP_URL`) from `.env.example` to your `.env`.
3. `npm ci && npm run db:migrate && npm run build`, then restart. With Docker:
   `docker compose up -d --build`.

`db:migrate` applies `database/upgrades/upgrade_<from>_to_<to>.sql` files in order and records
each in `schema_migrations`, so it is safe to run repeatedly.
