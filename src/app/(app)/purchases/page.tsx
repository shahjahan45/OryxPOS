import Link from "next/link";
import { Truck, Plus } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, D } from "@/components/shared/fmt";

export const metadata = { title: "Purchases" };

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("purchases.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const where = sql`p.branch_id = ${ctx.branchId}
    ${q ? sql`and (p.ref_no ilike ${like} or p.supplier_invoice_no ilike ${like} or s.name ilike ${like})` : sql``}
    ${sp.status ? sql`and p.payment_status = ${sp.status}` : sql``}
    ${sp.supplier ? sql`and p.supplier_id = ${Number(sp.supplier)}` : sql``}
    ${date(sp.from) ? sql`and p.purchase_date >= ${date(sp.from)}::date` : sql``}
    ${date(sp.to) ? sql`and p.purchase_date <= ${date(sp.to)}::date` : sql``}`;
  const [rows, [agg], suppliers] = await Promise.all([
    sql`select p.*, s.name as supplier, (select count(*)::int from purchase_items where purchase_id = p.id) as items
        from purchases p join suppliers s on s.id = p.supplier_id where ${where} order by p.purchase_date desc, p.id desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total, coalesce(sum(p.grand_total),0) as amount, coalesce(sum(p.balance_due),0) as due from purchases p join suppliers s on s.id = p.supplier_id where ${where}`,
    sql`select id, name from suppliers where deleted_at is null order by name`,
  ]);
  return (
    <>
      <PageHeader title="Purchases" description="Supplier invoices received into the current branch."
        actions={can(ctx.user, "purchases.create") && <LinkButton href="/purchases/new"><Plus className="h-4 w-4" />New purchase</LinkButton>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs text-muted">Purchases</p><p className="num text-xl font-semibold">{agg.total}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Total value</p><p className="text-xl font-semibold"><M v={agg.amount} /></p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Outstanding</p><p className="text-xl font-semibold text-warning"><M v={agg.due} /></p></Card>
      </div>
      <Card>
        <ListControls placeholder="Reference, supplier invoice or supplier" filters={[
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
          { name: "supplier", label: "Supplier", type: "select", options: suppliers.map((s) => ({ value: String(s.id), label: s.name })) },
          { name: "status", label: "Payment", type: "select", options: [{ value: "paid", label: "Paid" }, { value: "partial", label: "Partial" }, { value: "unpaid", label: "Unpaid" }] },
        ]} />
        {rows.length === 0 ? <EmptyState icon={Truck} title="No purchases found" description="Record a supplier invoice to receive stock." /> : (
          <Table>
            <thead><tr><Th>Reference</Th><Th>Date</Th><Th>Supplier</Th><Th align="right">Items</Th><Th align="right">Total</Th><Th align="right">Due</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/purchases/${p.id}`} className="font-mono font-medium text-brand hover:underline">{p.ref_no}</Link>{p.supplier_invoice_no && <div className="text-xs text-muted">Supplier inv. {p.supplier_invoice_no}</div>}</Td>
                  <Td><D v={p.purchase_date} /></Td><Td>{p.supplier}</Td><Td align="right">{p.items}</Td>
                  <Td align="right" className="font-medium"><M v={p.grand_total} /></Td>
                  <Td align="right">{Number(p.balance_due) > 0 ? <M v={p.balance_due} className="text-warning" /> : "—"}</Td>
                  <Td><StatusBadge status={p.payment_status} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={agg.total} basePath="/purchases" params={sp} />
      </Card>
    </>
  );
}
