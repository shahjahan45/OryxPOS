import Link from "next/link";
import { ClipboardList, Plus } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, D } from "@/components/shared/fmt";

export const metadata = { title: "Purchase orders" };

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("purchases.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const where = sql`po.branch_id = ${ctx.branchId}
    ${q ? sql`and (po.ref_no ilike ${like} or s.name ilike ${like})` : sql``}
    ${sp.status ? sql`and po.status = ${sp.status}` : sql``}
    ${sp.supplier ? sql`and po.supplier_id = ${Number(sp.supplier)}` : sql``}`;
  const [rows, [agg], suppliers] = await Promise.all([
    sql`select po.*, s.name as supplier,
          (select coalesce(sum(qty),0) from purchase_order_items where po_id = po.id) as qty,
          (select coalesce(sum(received_qty),0) from purchase_order_items where po_id = po.id) as received
        from purchase_orders po join suppliers s on s.id = po.supplier_id where ${where} order by po.id desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total,
          count(*) filter (where po.status in ('ordered','partial'))::int as open,
          coalesce(sum(po.grand_total) filter (where po.status in ('ordered','partial')),0) as open_value,
          count(*) filter (where po.status in ('ordered','partial') and po.expected_date < current_date)::int as late
        from purchase_orders po join suppliers s on s.id = po.supplier_id where ${where}`,
    sql`select id, name from suppliers where deleted_at is null order by name`,
  ]);
  return (
    <>
      <PageHeader title="Purchase orders" description="Orders placed with suppliers from the current branch."
        actions={can(ctx.user, "purchases.create") && <LinkButton href="/purchases/orders/new"><Plus className="h-4 w-4" />New order</LinkButton>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs text-muted">Open orders</p><p className="num text-xl font-semibold">{agg.open}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Open order value</p><p className="text-xl font-semibold"><M v={agg.open_value} /></p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Past expected date</p><p className={`num text-xl font-semibold ${agg.late ? "text-warning" : ""}`}>{agg.late}</p></Card>
      </div>
      <Card>
        <ListControls placeholder="Order number or supplier" filters={[
          { name: "supplier", label: "Supplier", type: "select", options: suppliers.map((s) => ({ value: String(s.id), label: s.name })) },
          { name: "status", label: "Status", type: "select", options: ["draft", "ordered", "partial", "received", "cancelled"].map((v) => ({ value: v, label: v === "partial" ? "Partly received" : v[0].toUpperCase() + v.slice(1) })) },
        ]} />
        {rows.length === 0 ? <EmptyState icon={ClipboardList} title="No purchase orders" description="Create an order to send to a supplier, then receive it when the goods arrive." /> : (
          <Table>
            <thead><tr><Th>Order</Th><Th>Date</Th><Th>Supplier</Th><Th>Expected</Th><Th align="right">Received</Th><Th align="right">Total</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const late = ["ordered", "partial"].includes(p.status) && p.expected_date && new Date(p.expected_date) < new Date(new Date().toDateString());
                return (
                  <tr key={p.id} className="hover:bg-surface-2/60">
                    <Td><Link href={`/purchases/orders/${p.id}`} className="font-mono font-medium text-brand hover:underline">{p.ref_no}</Link></Td>
                    <Td><D v={p.order_date} /></Td><Td>{p.supplier}</Td>
                    <Td>{p.expected_date ? <span className={late ? "font-medium text-warning" : ""}><D v={p.expected_date} />{late && " · late"}</span> : "—"}</Td>
                    <Td align="right" className="num">{Math.round((Number(p.received) / Math.max(Number(p.qty), 1e-9)) * 100)}%</Td>
                    <Td align="right" className="font-medium"><M v={p.grand_total} /></Td>
                    <Td><StatusBadge status={p.status} /></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={agg.total} basePath="/purchases/orders" params={sp} />
      </Card>
    </>
  );
}
