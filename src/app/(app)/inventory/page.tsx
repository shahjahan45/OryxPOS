import Link from "next/link";
import { Boxes } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Stat, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { InventoryTabs } from "./tabs";

export const metadata = { title: "Stock" };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("inventory.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp, 50);
  const canCost = can(ctx.user, "products.view_cost");
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const where = sql`p.deleted_at is null and p.track_stock
    ${q ? sql`and (p.name ilike ${like} or p.sku ilike ${like} or p.barcode = ${q})` : sql``}
    ${sp.category ? sql`and p.category_id = ${Number(sp.category)}` : sql``}
    ${sp.stock === "low" ? sql`and coalesce(sl.quantity,0) > 0 and coalesce(sl.quantity,0) <= coalesce(sl.min_quantity, p.min_stock)` : sp.stock === "out" ? sql`and coalesce(sl.quantity,0) <= 0` : sp.stock === "ok" ? sql`and coalesce(sl.quantity,0) > coalesce(sl.min_quantity, p.min_stock)` : sql``}`;
  const [rows, [agg], cats] = await Promise.all([
    sql`select p.id, p.name, p.sku, p.cost_price, p.selling_price, coalesce(sl.quantity,0) as qty, coalesce(sl.min_quantity, p.min_stock) as min, c.name as category, u.short_name as unit,
          (select max(created_at) from stock_movements m where m.product_id = p.id and m.branch_id = ${ctx.branchId}) as last_move
        from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId}
        left join categories c on c.id = p.category_id left join units u on u.id = p.unit_id
        where ${where} order by p.name limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total, coalesce(sum(coalesce(sl.quantity,0) * p.cost_price) filter (where coalesce(sl.quantity,0) > 0),0) as cost_value,
          coalesce(sum(coalesce(sl.quantity,0) * p.selling_price) filter (where coalesce(sl.quantity,0) > 0),0) as retail_value,
          count(*) filter (where coalesce(sl.quantity,0) > 0 and coalesce(sl.quantity,0) <= coalesce(sl.min_quantity, p.min_stock))::int as low,
          count(*) filter (where coalesce(sl.quantity,0) <= 0)::int as out
        from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId} where ${where}`,
    sql`select id, name from categories where deleted_at is null order by name`,
  ]);
  return (
    <>
      <PageHeader title="Stock" description="Quantities on hand in the current branch. Every change is recorded in the stock ledger." />
      <InventoryTabs />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {canCost && <Stat label="Stock value (cost)" value={<M v={agg.cost_value} />} />}
        <Stat label="Stock value (retail)" value={<M v={agg.retail_value} />} tone="info" />
        <Stat label="Low stock" value={agg.low} tone="warning" href="/inventory?stock=low" />
        <Stat label="Out of stock" value={agg.out} tone="danger" href="/inventory?stock=out" />
      </div>
      <Card>
        <ListControls placeholder="Search name, SKU or barcode" filters={[
          { name: "category", label: "Category", type: "select", options: cats.map((c) => ({ value: String(c.id), label: c.name })) },
          { name: "stock", label: "Stock", type: "select", options: [{ value: "ok", label: "In stock" }, { value: "low", label: "Low" }, { value: "out", label: "Out" }] },
        ]}>
          {can(ctx.user, "reports.inventory") && <Link href="/reports/stock-movements" className="text-[13px] text-brand hover:underline">Stock movement ledger →</Link>}
        </ListControls>
        {rows.length === 0 ? <EmptyState icon={Boxes} title="No stock items match" /> : (
          <Table>
            <thead><tr><Th>Product</Th><Th>Category</Th><Th align="right">On hand</Th><Th align="right">Minimum</Th>{canCost && <Th align="right">Value (cost)</Th>}<Th>Status</Th></tr></thead>
            <tbody>{rows.map((r) => {
              const out = Number(r.qty) <= 0, low = !out && Number(r.qty) <= Number(r.min);
              return (
                <tr key={r.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/products/${r.id}`} className="font-medium hover:text-brand hover:underline">{r.name}</Link><div className="text-xs text-muted">{r.sku}</div></Td>
                  <Td className="text-muted">{r.category ?? "—"}</Td>
                  <Td align="right" className="font-medium">{formatQty(r.qty)} <span className="text-xs text-muted">{r.unit}</span></Td>
                  <Td align="right">{formatQty(r.min)}</Td>
                  {canCost && <Td align="right"><M v={Math.max(0, Number(r.qty)) * Number(r.cost_price)} /></Td>}
                  <Td>{out ? <Badge tone="danger">Out of stock</Badge> : low ? <Badge tone="warning">Low</Badge> : <Badge tone="success">In stock</Badge>}</Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={agg.total} basePath="/inventory" params={sp} />
      </Card>
    </>
  );
}
