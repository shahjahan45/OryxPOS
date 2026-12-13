import { Database, Download, HardDrive, ShieldCheck, Activity } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Stat, Table, Th, Td } from "@/components/ui/misc";
import { DT } from "@/components/shared/fmt";
import pkg from "../../../../../package.json";

export const metadata = { title: "System & backup" };

export default async function SystemPage() {
  const ctx = await pageCtx("system.manage", "settings.view");
  const t = Date.now();
  const [[info], counts, backups] = await Promise.all([
    sql`select current_setting('server_version') as pg, pg_size_pretty(pg_database_size(current_database())) as size,
          (select version from schema_migrations order by applied_at desc limit 1) as schema,
          (select count(*)::int from sessions where revoked_at is null and expires_at > now()) as sessions`,
    sql`select 'Products' as label, count(*)::int as n from products where deleted_at is null
        union all select 'Customers', count(*)::int from customers where deleted_at is null
        union all select 'Sales', count(*)::int from sales
        union all select 'Purchases', count(*)::int from purchases
        union all select 'Users', count(*)::int from users where deleted_at is null
        union all select 'Audit entries', count(*)::int from audit_logs`,
    sql`select a.created_at, u.name from audit_logs a left join users u on u.id = a.user_id where a.action = 'system.backup' order by a.created_at desc limit 5`,
  ]);
  const latency = Date.now() - t;
  const manage = can(ctx.user, "system.manage");
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Application" value={`v${pkg.version}`} sub={`Database schema ${info.schema}`} icon={ShieldCheck} />
        <Stat label="Database" value={`PostgreSQL ${String(info.pg).split(" ")[0]}`} sub={`Responded in ${latency} ms`} icon={Database} tone="success" />
        <Stat label="Database size" value={info.size as string} icon={HardDrive} tone="info" />
        <Stat label="Signed-in sessions" value={info.sessions as number} icon={Activity} tone="warning" />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Backup" description="Download a complete SQL backup of the database (all data, all branches)." />
          <CardBody className="space-y-4 text-[13px]">
            {manage ? (
              <a href="/api/v1/system/backup" className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] bg-brand px-4 text-sm font-medium text-brand-foreground hover:bg-brand-hover"><Download className="h-4 w-4" />Download backup (.sql)</a>
            ) : <p className="text-muted">Only users with “system.manage” can download backups.</p>}
            <div className="rounded-lg bg-surface-2 p-3 text-muted">
              <p className="font-medium text-ink">Restoring</p>
              <p className="mt-1">Restore is done from the server command line so it cannot be triggered by accident: create an empty database, then run <code className="rounded bg-surface px-1">psql &quot;$DATABASE_URL&quot; -f pos-backup.sql</code>. See BACKUP_AND_RESTORE.md for scheduled backups and the full procedure.</p>
            </div>
            <div>
              <p className="mb-1 font-medium text-ink">Recent downloads</p>
              {backups.length ? <ul className="space-y-1">{backups.map((b, i) => <li key={i} className="text-muted"><DT v={b.created_at as string} /> · {(b.name as string) ?? "system"}</li>)}</ul> : <p className="text-muted">No backups downloaded from the app yet.</p>}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Data" />
          <Table>
            <thead><tr><Th>Record type</Th><Th align="right">Count</Th></tr></thead>
            <tbody>{counts.map((c) => <tr key={c.label as string}><Td>{c.label as string}</Td><Td align="right">{(c.n as number).toLocaleString()}</Td></tr>)}</tbody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
