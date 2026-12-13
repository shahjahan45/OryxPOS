import Link from "next/link";
import { Receipt, ShoppingCart } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, DT } from "@/components/shared/fmt";

export const metadata = { title: "Sales" };

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("sales.view", "sales.view_own");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const ownOnly = !can(ctx.user, "sales.view");
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const where = sql`s.branch_id = ${ctx.branchId}
    ${ownOnly ? sql`and (s.cashier_id = ${ctx.user.id} or s.salesperson_id = ${ctx.user.id})` : sql``}
    ${q ? sql`and (s.invoice_no ilike ${like} or c.name ilike ${like} or c.phone ilike ${like} or s.offline_receipt_no ilike ${like})` : sql``}
    ${sp.status ? sql`and s.payment_status = ${sp.status}` : sql``}
    ${sp.cashier ? sql`and s.cashier_id = ${Number(sp.cashier)}` : sql``}
    ${sp.source ? sql`and s.source = ${sp.source}` : sql``}
    ${date(sp.from) ? sql`and s.created_at >= ${date(sp.from)}::date` : sql``}
    ${date(sp.to) ? sql`and s.created_at < ${date(sp.to)}::date + 1` : sql``}`;
  const [rows, [agg], cashiers] = await Promise.all([
    sql`select s.id, s.invoice_no, s.created_at, s.grand_total, s.paid_total, s.balance_due, s.payment_status, s.status, s.source, s.returned_total,
          c.name as customer, u.name as cashier, (select count(*)::int from sale_items where sale_id = s.id) as items
        from sales s join customers c on c.id = s.customer_id join users u on u.id = s.cashier_id
        where ${where} order by s.created_at desc, s.id desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total, coalesce(sum(s.grand_total) filter (where s.status='completed'),0) as amount,
          coalesce(sum(s.balance_due) filter (where s.status='completed'),0) as due
        from sales s join customers c on c.id = s.customer_id where ${where}`,
    ownOnly ? Promise.resolve([]) : sql`select distinct u.id, u.name from sales s join users u on u.id = s.cashier_id where s.branch_id = ${ctx.branchId} order by u.name`,
  ]);
  return (
    <>
      <PageHeader title="Sales" description={ownOnly ? "Your sales in the current branch." : "All invoices in the current branch."}
        actions={can(ctx.user, "pos.sell") && <LinkButton href="/pos"><ShoppingCart className="h-4 w-4" />Open POS</LinkButton>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs text-muted">Invoices</p><p className="num text-xl font-semibold">{agg.total.toLocaleString()}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Sales value (completed)</p><p className="text-xl font-semibold"><M v={agg.amount} /></p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Outstanding on these invoices</p><p className="text-xl font-semibold text-warning"><M v={agg.due} /></p></Card>
      </div>
      <Card>
        <ListControls placeholder="Invoice no., customer or phone" filters={[
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
          { name: "status", label: "Payment", type: "select", options: ["paid", "partial", "unpaid", "partially_refunded", "refunded", "voided"].map((v) => ({ value: v, label: v.replace("_", " ") })) },
          ...(ownOnly ? [] : [{ name: "cashier", label: "Cashier", type: "select" as const, options: cashiers.map((c) => ({ value: String(c.id), label: c.name })) }]),
          { name: "source", label: "Source", type: "select", options: [{ value: "online", label: "POS online" }, { value: "offline", label: "POS offline" }, { value: "backoffice", label: "Back office" }] },
        ]} />
        {rows.length === 0 ? <EmptyState icon={Receipt} title="No sales found" description="Try a different date range or filter." /> : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th>Date</Th><Th>Customer</Th><Th>Cashier</Th><Th align="right">Items</Th><Th align="right">Total</Th><Th align="right">Due</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/sales/${s.id}`} className="font-mono font-medium text-brand hover:underline">{s.invoice_no}</Link>{s.source === "offline" && <span className="ml-1.5 rounded bg-warning-soft px-1 text-[10px] text-warning">offline</span>}</Td>
                  <Td><DT v={s.created_at} /></Td>
                  <Td>{s.customer}</Td>
                  <Td className="text-muted">{s.cashier}</Td>
                  <Td align="right">{s.items}</Td>
                  <Td align="right" className="font-medium"><M v={s.grand_total} /></Td>
                  <Td align="right">{Number(s.balance_due) > 0 ? <M v={s.balance_due} className="text-warning" /> : <span className="text-muted">—</span>}</Td>
                  <Td><StatusBadge status={s.status === "voided" ? "voided" : s.payment_status} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={agg.total} basePath="/sales" params={sp} />
      </Card>
    </>
  );
}
