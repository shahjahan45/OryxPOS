import { ClipboardList } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { StockDocForm } from "@/components/shared/stock-doc-form";
import { M, DT } from "@/components/shared/fmt";
import { formatQty, titleCase } from "@/lib/format";
import { InventoryTabs } from "../tabs";

export const metadata = { title: "Stock adjustments" };
const REASONS = ["count_correction", "damage", "expired", "theft", "internal_use", "gift", "opening_stock", "other"].map((v) => ({ value: v, label: titleCase(v) }));

export default async function AdjustmentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("inventory.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const [rows, [{ total }]] = await Promise.all([
    sql`select a.*, u.name as user_name, (select json_agg(json_build_object('name', p.name, 'qty', i.qty_change)) from stock_adjustment_items i join products p on p.id = i.product_id where i.adjustment_id = a.id) as items
        from stock_adjustments a left join users u on u.id = a.created_by where a.branch_id = ${ctx.branchId} order by a.created_at desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from stock_adjustments where branch_id = ${ctx.branchId}`,
  ]);
  return (
    <>
      <PageHeader title="Stock" actions={can(ctx.user, "inventory.adjust") && <StockDocForm mode="adjustment" reasons={REASONS} />} />
      <InventoryTabs />
      <Card>
        {rows.length === 0 ? <EmptyState icon={ClipboardList} title="No adjustments yet" description="Adjustments record stock counts, damage, expiry and losses." /> : (
          <Table>
            <thead><tr><Th>Reference</Th><Th>Date</Th><Th>Reason</Th><Th>Items</Th>{can(ctx.user, "products.view_cost") && <Th align="right">Value</Th>}<Th>By</Th></tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={a.id}>
                <Td className="font-mono">{a.ref_no}</Td><Td><DT v={a.created_at} /></Td><Td><Badge tone="neutral" icon={false}>{titleCase(a.reason)}</Badge>{a.note && <div className="text-xs text-muted">{a.note}</div>}</Td>
                <Td className="text-[13px]">{(a.items as { name: string; qty: number }[] | null)?.map((i, k) => <div key={k}><span className={Number(i.qty) > 0 ? "text-success" : "text-danger"}>{Number(i.qty) > 0 ? "+" : ""}{formatQty(i.qty)}</span> {i.name}</div>)}</Td>
                {can(ctx.user, "products.view_cost") && <Td align="right"><M v={a.total_value} /></Td>}
                <Td className="text-muted">{a.user_name}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total} basePath="/inventory/adjustments" params={sp} />
      </Card>
    </>
  );
}
