import { ScrollText } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { DT } from "@/components/shared/fmt";

export const metadata = { title: "Audit log" };

function Json({ v }: { v: unknown }) {
  if (v == null) return <span className="text-muted">—</span>;
  return <pre className="scroll-thin max-h-60 max-w-[28rem] overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-2 p-2 font-mono text-[11px] leading-relaxed">{JSON.stringify(v, null, 2)}</pre>;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageCtx("audit.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp, 50);
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const where = sql`true
    ${q ? sql`and (a.action ilike ${like} or a.entity ilike ${like} or a.entity_id ilike ${like} or a.user_name ilike ${like})` : sql``}
    ${sp.user ? sql`and a.user_id = ${Number(sp.user)}` : sql``}
    ${sp.entity ? sql`and a.entity = ${sp.entity}` : sql``}
    ${date(sp.from) ? sql`and a.created_at >= ${date(sp.from)}::date` : sql``}
    ${date(sp.to) ? sql`and a.created_at < ${date(sp.to)}::date + 1` : sql``}`;
  const [rows, [{ total }], users, entities] = await Promise.all([
    sql`select a.*, b.code as branch_code from audit_logs a left join branches b on b.id = a.branch_id where ${where} order by a.created_at desc, a.id desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from audit_logs a where ${where}`,
    sql`select id, name from users where deleted_at is null order by name`,
    sql`select distinct entity from audit_logs where entity is not null order by 1`,
  ]);
  return (
    <>
      <PageHeader title="Audit log" description="Every sensitive action (sign-ins, sales, voids, returns, price and stock changes, settings and permissions) is recorded here and cannot be edited." />
      <Card>
        <ListControls placeholder="Action, record or user" filters={[
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
          { name: "user", label: "User", type: "select", options: users.map((u) => ({ value: String(u.id), label: u.name as string })) },
          { name: "entity", label: "Record type", type: "select", options: entities.map((e) => ({ value: e.entity as string, label: e.entity as string })) },
        ]} />
        {rows.length === 0 ? <EmptyState icon={ScrollText} title="No audit entries match" /> : (
          <Table>
            <thead><tr><Th>When</Th><Th>User</Th><Th>Action</Th><Th>Record</Th><Th>Branch</Th><Th>IP</Th><Th>Details</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id as number} className="align-top hover:bg-surface-2/60">
                  <Td className="text-muted"><DT v={r.created_at as string} /></Td>
                  <Td><p className="text-ink">{(r.user_name as string) ?? "System"}</p>{r.role_name && <p className="text-xs text-muted">{r.role_name as string}</p>}</Td>
                  <Td><code className="rounded bg-surface-2 px-1.5 py-0.5 text-[12px]">{r.action as string}</code></Td>
                  <Td className="text-[13px]">{r.entity ? `${r.entity}${r.entity_id ? ` #${r.entity_id}` : ""}` : "—"}</Td>
                  <Td className="text-[13px]">{(r.branch_code as string) ?? "—"}</Td>
                  <Td className="font-mono text-[12px] text-muted">{(r.ip as string) ?? "—"}</Td>
                  <Td>
                    {r.before || r.after ? (
                      <details className="text-[13px]">
                        <summary className="cursor-pointer text-brand hover:underline">View</summary>
                        <div className="mt-2 grid gap-2">
                          {r.before != null && <div><p className="mb-1 text-xs font-medium text-muted">Before</p><Json v={r.before} /></div>}
                          {r.after != null && <div><p className="mb-1 text-xs font-medium text-muted">After</p><Json v={r.after} /></div>}
                        </div>
                      </details>
                    ) : <span className="text-muted">—</span>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total as number} basePath="/audit" params={sp} />
      </Card>
    </>
  );
}
