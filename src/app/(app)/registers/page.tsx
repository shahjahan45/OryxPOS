import Link from "next/link";
import { CreditCard, ShoppingCart } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, DT } from "@/components/shared/fmt";

export const metadata = { title: "Registers" };

export default async function RegistersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("registers.view", "pos.register");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const all = can(ctx.user, "registers.view");
  const where = sql`rs.branch_id = ${ctx.branchId} ${all ? sql`` : sql`and rs.user_id = ${ctx.user.id}`}`;
  const [registers, rows, [{ total }]] = await Promise.all([
    sql`select r.id, r.name, s.id as session_id, s.opened_at, u.name as user_name from registers r
        left join register_sessions s on s.register_id = r.id and s.status = 'open' left join users u on u.id = s.user_id
        where r.branch_id = ${ctx.branchId} and r.deleted_at is null order by r.name`,
    sql`select rs.*, r.name as register, u.name as user_name from register_sessions rs join registers r on r.id = rs.register_id join users u on u.id = rs.user_id
        where ${where} order by rs.opened_at desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from register_sessions rs where ${where}`,
  ]);
  return (
    <>
      <PageHeader title="Registers" description="Register sessions, cash reconciliation and Z-reports."
        actions={can(ctx.user, "pos.sell") && <LinkButton href="/pos"><ShoppingCart className="h-4 w-4" />Open POS</LinkButton>} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {registers.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex items-center justify-between"><p className="font-medium">{r.name}</p><StatusBadge status={r.session_id ? "open" : "closed"} /></div>
            {r.session_id ? <p className="mt-1 text-[13px] text-muted">{r.user_name} since <DT v={r.opened_at} /> · <Link href={`/registers/${r.session_id}`} className="text-brand hover:underline">View / close</Link></p>
              : <p className="mt-1 text-[13px] text-muted">Not in use</p>}
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader title="Sessions" />
        {rows.length === 0 ? <EmptyState icon={CreditCard} title="No register sessions yet" description="Open a register from the POS screen." /> : (
          <Table>
            <thead><tr><Th>Session</Th><Th>Register</Th><Th>Cashier</Th><Th>Opened</Th><Th>Closed</Th><Th align="right">Expected cash</Th><Th align="right">Counted</Th><Th align="right">Over / short</Th><Th>Status</Th></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/registers/${s.id}`} className="font-mono text-brand hover:underline">#{s.id}</Link></Td><Td>{s.register}</Td><Td>{s.user_name}</Td>
                <Td><DT v={s.opened_at} /></Td><Td>{s.closed_at ? <DT v={s.closed_at} /> : "—"}</Td>
                <Td align="right">{s.expected_cash != null ? <M v={s.expected_cash} /> : "—"}</Td><Td align="right">{s.counted_cash != null ? <M v={s.counted_cash} /> : "—"}</Td>
                <Td align="right" className={Number(s.difference) < 0 ? "text-danger" : Number(s.difference) > 0 ? "text-warning" : ""}>{s.difference != null ? <M v={s.difference} /> : "—"}</Td>
                <Td><StatusBadge status={s.status} /></Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total} basePath="/registers" params={sp} />
      </Card>
    </>
  );
}
