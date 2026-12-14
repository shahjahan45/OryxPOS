import { countRows } from "@/lib/denominations";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sessionSummary } from "@/server/services/registers";
import { AppError } from "@/server/errors";
import { PageHeader, Table, Th, Td, Stat } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { M, DT } from "@/components/shared/fmt";
import { CloseRegisterForm } from "./close-form";

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ close?: string }> }) {
  const ctx = await pageCtx("registers.view", "pos.register");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  let s;
  try { s = await sessionSummary(sql, id); } catch (e) { if (e instanceof AppError) notFound(); throw e; }
  const sess = s.session;
  if (!ctx.user.branchIds.includes(sess.branch_id) || (sess.user_id !== ctx.user.id && !can(ctx.user, "registers.view"))) notFound();
  const sp = await searchParams;
  const open = sess.status === "open";
  return (
    <>
      <PageHeader title={`${sess.register_name} · session #${id}`} crumbs={[{ label: "Registers", href: "/registers" }, { label: `#${id}` }]}
        description={<span className="flex items-center gap-2"><StatusBadge status={sess.status} />{sess.user_name} · opened <DT v={sess.opened_at} />{sess.closed_at && <> · closed <DT v={sess.closed_at} /></>}</span>}
        actions={<>
          <a href={`/print/register/${id}`} target="_blank" rel="noopener"><Button variant="outline"><Printer className="h-4 w-4" />{open ? "Print X-report" : "Print Z-report"}</Button></a>
          {open && <CloseRegisterForm sessionId={id} expected={s.expected_cash} defaultOpen={sp.close === "1"} />}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sales" value={<M v={s.sales.total} />} sub={`${s.sales.count} transactions · ${s.sales.voids} voided`} />
        <Stat label="Expected cash in drawer" value={<M v={s.expected_cash} />} tone="info" />
        <Stat label="Refunds" value={<M v={s.refunds.total} />} sub={`${s.refunds.count} returns`} tone="warning" />
        {open ? <Stat label="On credit" value={<M v={s.sales.credit} />} tone="warning" /> :
          <Stat label="Over / short" value={<M v={sess.difference} />} tone={Number(sess.difference) === 0 ? "success" : "danger"} sub={`Counted ${Number(sess.counted_cash).toFixed(2)}`} />}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Cash reconciliation" />
          <CardBody>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Opening float</dt><dd><M v={sess.opening_float} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">+ Cash sales and payments</dt><dd><M v={s.cash_sales} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">+ Cash in</dt><dd><M v={s.cash_in} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">− Cash out</dt><dd><M v={s.cash_out} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">− Cash refunds</dt><dd><M v={s.refunds.cash} /></dd></div>
              <div className="flex justify-between border-t border-line pt-2 font-semibold"><dt>Expected cash</dt><dd><M v={s.expected_cash} /></dd></div>
              {!open && <>
                <div className="flex justify-between"><dt className="text-muted">Counted cash</dt><dd><M v={sess.counted_cash} /></dd></div>
                <div className="flex justify-between font-semibold"><dt>Difference</dt><dd className={Number(sess.difference) < 0 ? "text-danger" : ""}><M v={sess.difference} /></dd></div>
                {sess.close_note && <p className="pt-1 text-[13px] text-muted">Note: {sess.close_note}</p>}
              </>}
            </dl>
            {!open && countRows(sess.denominations as Record<string, number> | null).length > 0 && (
              <div className="mt-4 border-t border-line pt-3" data-testid="session-denominations">
                <p className="mb-2 text-[13px] font-medium">Cash counted by denomination</p>
                <table className="w-full text-sm">
                  <tbody>
                    {countRows(sess.denominations as Record<string, number>).map((r) => (
                      <tr key={r.value}><td className="num py-0.5 text-muted">{r.value >= 1 ? r.value : r.value.toFixed(2)} × {r.count}</td><td className="py-0.5 text-right"><M v={r.amount} /></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Totals by payment method" />
          <Table>
            <thead><tr><Th>Method</Th><Th align="right">Count</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>
              {s.by_method.map((m) => <tr key={m.method}><Td>{m.method}</Td><Td align="right">{m.count}</Td><Td align="right"><M v={m.amount} /></Td></tr>)}
              {s.by_method.length === 0 && <tr><Td colSpan={3} className="text-muted">No payments yet.</Td></tr>}
            </tbody>
          </Table>
          <CardBody className="border-t border-line text-sm">
            <div className="flex justify-between"><span className="text-muted">Gross sales</span><M v={s.sales.gross} /></div>
            <div className="flex justify-between"><span className="text-muted">Discounts</span><M v={s.sales.discounts} /></div>
            <div className="flex justify-between"><span className="text-muted">Tax</span><M v={s.sales.tax} /></div>
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Cash movements" />
          <Table>
            <thead><tr><Th>Time</Th><Th>Type</Th><Th>Reason</Th><Th>User</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>
              {s.movements.map((m) => <tr key={m.id}><Td><DT v={m.created_at} /></Td><Td>{m.type === "in" ? "Cash in" : "Cash out"}</Td><Td>{m.reason}</Td><Td>{m.user_name}</Td><Td align="right"><M v={m.amount} /></Td></tr>)}
              {s.movements.length === 0 && <tr><Td colSpan={5} className="text-muted">No cash movements.</Td></tr>}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
