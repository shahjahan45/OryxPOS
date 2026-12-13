import Link from "next/link";
import {
  ArrowDownRight, ArrowUpRight, Banknote, Boxes, CreditCard, PackageX, Receipt, ShoppingCart, TrendingUp, Truck, Users, Wallet,
  AlertTriangle, ArrowLeftRight, Plus, Minus, CalendarX } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { dashboard } from "@/server/services/dashboard";
import { resolveParams } from "@/server/services/reports";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { PeriodFilter } from "@/components/shared/period-filter";
import { M, DT } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { TrendChart } from "./trend-chart";

export const metadata = { title: "Dashboard" };

function Delta({ cur, prev, invert }: { cur: number; prev: number; invert?: boolean }) {
  if (!prev) return <span className="text-muted">No data for previous period</span>;
  const pct = ((cur - prev) / Math.abs(prev)) * 100;
  const up = pct >= 0;
  const good = invert ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={good ? "inline-flex items-center gap-0.5 font-medium text-success" : "inline-flex items-center gap-0.5 font-medium text-danger"}>
        <Icon className="h-3.5 w-3.5" aria-hidden />{up ? "+" : ""}{pct.toFixed(1)}%
      </span>
      <span className="text-muted">vs previous period</span>
    </span>
  );
}

function Kpi({ label, value, icon: Icon, delta, href }: { label: string; value: React.ReactNode; icon: React.ComponentType<{ className?: string }>; delta?: React.ReactNode; href?: string }) {
  const body = (
    <div className="h-full rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[13px] text-muted">{label}</p>
        <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      </div>
      <p className="num mt-1.5 truncate text-[22px] font-semibold tracking-tight text-ink">{value}</p>
      {delta && <div className="mt-1 text-xs">{delta}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full rounded-[var(--radius-card)]">{body}</Link> : body;
}

/** Ranked list with a thin single-hue magnitude bar; the value is always printed, so the bar is never the only cue. */
function BarList({ rows, valueKind = "money" }: { rows: { name: string; value: number; sub?: string }[]; valueKind?: "money" | "qty" }) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-ink">{r.name}</span>
            <span className="shrink-0 text-ink">{valueKind === "money" ? <M v={r.value} /> : <span className="num">{formatQty(r.value)}</span>}
              {r.sub && <span className="ml-1.5 text-muted">{r.sub}</span>}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("dashboard.view");
  const sp = await searchParams;
  const params = await resolveParams(ctx, { ...sp, from: sp.from ?? undefined });
  // Default dashboard period: today when nothing is chosen, so the opening view is "how is today going".
  if (!sp.from && !sp.to) { params.from = params.to; }
  const d = await dashboard(ctx, params);
  const u = ctx.user;
  const showFinance = !d.ownOnly && can(u, "dashboard.financial");
  const showStock = can(u, "inventory.view") || can(u, "products.view");
  const pmTotal = d.byMethod.reduce((a, r) => a + Number(r.amount), 0) + d.credit;
  const trend = d.trend.map((r) => ({ date: r.date as string, total: Number(r.total), count: Number(r.count) }));
  const single = params.from === params.to;
  const qs = `from=${params.from}&to=${params.to}${sp.branch ? `&branch=${sp.branch}` : ""}`;

  return (
    <>
      <PageHeader title="Dashboard" description={d.ownOnly ? "Your own sales for the selected period." : "Sales, stock and cash at a glance."}
        actions={<>
          <span className="hidden self-center sm:inline-flex"><AutoRefresh seconds={60} /></span>
          {can(u, "pos.sell") && <LinkButton href="/pos"><ShoppingCart className="h-4 w-4" />Open POS</LinkButton>}
          {can(u, "purchases.create") && <LinkButton href="/purchases/new" variant="outline"><Truck className="h-4 w-4" />New purchase</LinkButton>}
        </>} />

      <PeriodFilter from={params.from} to={params.to} branch={sp.branch} showBranch={!d.ownOnly} className="mb-5" />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Sales" icon={Receipt} value={<M v={d.cur.sales} />} delta={<Delta cur={d.cur.sales} prev={d.prev.sales} />} href={can(u, "sales.view") ? `/sales?from=${params.from}&to=${params.to}` : undefined} />
        <Kpi label="Transactions" icon={ShoppingCart} value={d.cur.count.toLocaleString()} delta={<Delta cur={d.cur.count} prev={d.prev.count} />} />
        <Kpi label="Average sale" icon={TrendingUp} value={<M v={d.cur.aov} />} delta={<Delta cur={d.cur.aov} prev={d.prev.aov} />} />
        {showFinance
          ? <Kpi label="Gross profit" icon={Banknote} value={<M v={d.cur.gross} />} delta={<Delta cur={d.cur.gross} prev={d.prev.gross} />} href={`/reports/profit-loss?${qs}`} />
          : <Kpi label="Returns" icon={Minus} value={<M v={d.cur.returns} />} delta={<Delta cur={d.cur.returns} prev={d.prev.returns} invert />} />}
      </section>

      {showFinance && (
        <section aria-label="Financial figures" className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Net profit (after expenses)" icon={TrendingUp} value={<M v={d.cur.net} className={d.cur.net < 0 ? "text-danger" : ""} />} delta={<Delta cur={d.cur.net} prev={d.prev.net} />} />
          <Kpi label="Expenses" icon={Wallet} value={<M v={d.cur.expenses} />} delta={<Delta cur={d.cur.expenses} prev={d.prev.expenses} invert />} href="/expenses" />
          <Kpi label="Customers owe you" icon={Users} value={<M v={d.receivables} />} delta={<span className="text-muted">All branches, today</span>} href={`/reports/receivables`} />
          <Kpi label="You owe suppliers" icon={Truck} value={<M v={d.payables} />} delta={<span className="text-muted">All branches, today</span>} href={`/reports/payables`} />
        </section>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={single ? "Sales today" : "Daily sales"} description={single ? "Pick a longer period to see the trend." : `${params.from} to ${params.to}`} />
          <CardBody>
            {single
              ? <div className="flex h-40 flex-col items-center sm:h-64 justify-center gap-1 text-center"><p className="num text-4xl font-semibold tracking-tight text-ink"><M v={d.cur.sales} /></p><p className="text-[13px] text-muted">{d.cur.count} sales · {d.cur.customers} customers · <M v={d.cur.discounts} /> discounts given</p></div>
              : <TrendChart data={trend} />}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="How customers paid" description="Share of takings by payment method." />
          <CardBody>
            {pmTotal > 0 ? (
              <BarList rows={[...d.byMethod.map((r) => ({ name: r.name as string, value: Number(r.amount), sub: `${((Number(r.amount) / pmTotal) * 100).toFixed(0)}%` })),
                ...(d.credit > 0 ? [{ name: "On account (unpaid)", value: d.credit, sub: `${((d.credit / pmTotal) * 100).toFixed(0)}%` }] : [])].filter((r) => r.value > 0)} />
            ) : <EmptyState icon={CreditCard} title="No payments yet" description="Payments appear here as sales are made." className="py-8" />}
          </CardBody>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader title="Top products" description="By net sales value." />
          <CardBody>{d.topProducts.length ? <BarList rows={d.topProducts.map((r) => ({ name: r.name as string, value: Number(r.total), sub: `× ${formatQty(r.qty as number)}` }))} />
            : <EmptyState icon={Boxes} title="No products sold" className="py-8" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Sales by category" />
          <CardBody>{d.byCategory.length ? <BarList rows={d.byCategory.map((r) => ({ name: r.name as string, value: Number(r.total) }))} />
            : <EmptyState icon={Boxes} title="No sales yet" className="py-8" />}</CardBody>
        </Card>
        {!d.ownOnly ? (
          <Card>
            <CardHeader title="Top staff" description="By sales value (salesperson, or cashier when none)." />
            <CardBody>{d.topCashiers.length ? <BarList rows={d.topCashiers.map((r) => ({ name: r.name as string, value: Number(r.total), sub: `${r.count} sales` }))} />
              : <EmptyState icon={Users} title="No sales yet" className="py-8" />}</CardBody>
          </Card>
        ) : (
          <Card>
            <CardHeader title="Your returns" />
            <CardBody><p className="num text-2xl font-semibold"><M v={d.cur.returns} /></p></CardBody>
          </Card>
        )}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="self-start xl:col-span-2">
          <CardHeader title="Recent sales" action={(can(u, "sales.view") || can(u, "sales.view_own")) && <Link href="/sales" className="text-[13px] font-medium text-brand hover:underline">View all</Link>} />
          {d.recent.length ? (
            <Table>
              <thead><tr><Th>Invoice</Th><Th>Customer</Th><Th>Time</Th><Th>Status</Th><Th align="right">Total</Th></tr></thead>
              <tbody>
                {d.recent.map((s) => (
                  <tr key={s.id as number} className="hover:bg-surface-2/60">
                    <Td><Link href={`/sales/${s.id}`} className="font-medium text-brand hover:underline">{s.invoice_no as string}</Link></Td>
                    <Td className="max-w-[12rem] truncate">{s.customer as string}</Td>
                    <Td className="text-muted"><DT v={s.created_at as string} /></Td>
                    <Td><StatusBadge status={s.status === "voided" ? "voided" : (s.payment_status as string)} /></Td>
                    <Td align="right"><M v={s.grand_total as number} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : <EmptyState icon={Receipt} title="No sales yet" description="Sales made at the POS will show here." />}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Open registers" action={can(u, "registers.view") && <Link href="/registers" className="text-[13px] font-medium text-brand hover:underline">All sessions</Link>} />
            <CardBody className="space-y-2">
              {d.openRegisters.length ? d.openRegisters.map((r) => (
                <Link key={r.id as number} href={`/registers/${r.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 hover:border-line-strong">
                  <div className="min-w-0"><p className="truncate text-[13px] font-medium text-ink">{r.register as string} · {r.user as string}</p>
                    <p className="text-xs text-muted">Opened <DT v={r.opened_at as string} /></p></div>
                  <div className="text-right"><p className="text-xs text-muted">Cash in drawer</p><M v={r.cash as number} className="text-[13px] font-medium" /></div>
                </Link>
              )) : <p className="text-[13px] text-muted">No register is open right now.</p>}
            </CardBody>
          </Card>

          {showStock && (
            <Card>
              <CardHeader title="Stock alerts" action={<Link href="/reports/low-stock" className="text-[13px] font-medium text-brand hover:underline">Report</Link>} />
              <CardBody className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Link href="/reports/out-of-stock" className="rounded-lg bg-danger-soft px-2 py-2.5"><PackageX className="mx-auto h-4 w-4 text-danger" aria-hidden /><p className="num mt-1 text-lg font-semibold text-ink">{d.outOfStock.length}</p><p className="text-[11px] text-muted">Out of stock</p></Link>
                  <Link href="/reports/low-stock" className="rounded-lg bg-warning-soft px-2 py-2.5"><AlertTriangle className="mx-auto h-4 w-4 text-warning" aria-hidden /><p className="num mt-1 text-lg font-semibold text-ink">{d.lowStock.length}</p><p className="text-[11px] text-muted">Low stock</p></Link>
                  <Link href="/inventory/transfers" className="rounded-lg bg-info-soft px-2 py-2.5"><ArrowLeftRight className="mx-auto h-4 w-4 text-info" aria-hidden /><p className="num mt-1 text-lg font-semibold text-ink">{d.pendingTransfers}</p><p className="text-[11px] text-muted">To receive</p></Link>
                </div>
                {(d.expiredBatches > 0 || d.expiringBatches > 0) && (
                  <Link href="/reports/expiry" className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger-soft/60 px-3 py-2 text-[13px] hover:underline">
                    <CalendarX className="h-4 w-4 shrink-0 text-danger" aria-hidden />
                    <span className="text-ink">{d.expiredBatches > 0 && <><strong className="num">{d.expiredBatches}</strong> expired batch{d.expiredBatches === 1 ? "" : "es"} in stock</>}{d.expiredBatches > 0 && d.expiringBatches > 0 && " · "}{d.expiringBatches > 0 && <><strong className="num">{d.expiringBatches}</strong> expiring within {d.nearExpiryDays} days</>}</span>
                  </Link>
                )}
                {[...d.outOfStock, ...d.lowStock].slice(0, 6).map((s) => (
                  <Link key={`${s.id}-${s.branch}`} href={`/products/${s.id}`} className="flex items-center justify-between gap-3 text-[13px] hover:underline">
                    <span className="min-w-0 truncate text-ink">{s.name as string}<span className="ml-1 text-muted">{s.branch as string}</span></span>
                    <span className={Number(s.qty) <= 0 ? "num shrink-0 font-medium text-danger" : "num shrink-0 font-medium text-warning"}>{formatQty(s.qty as number)} / {formatQty(s.min_stock as number)}</span>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}

          {!d.ownOnly && d.topCustomers.length > 0 && (
            <Card>
              <CardHeader title="Top customers" />
              <CardBody><BarList rows={d.topCustomers.map((r) => ({ name: r.name as string, value: Number(r.total), sub: `${r.count} ${r.count === 1 ? "visit" : "visits"}` }))} /></CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
