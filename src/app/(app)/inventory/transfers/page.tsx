import { ArrowRightLeft, Check, X } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { StockDocForm } from "@/components/shared/stock-doc-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { DT } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { InventoryTabs } from "../tabs";

export const metadata = { title: "Stock transfers" };

export default async function TransfersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("inventory.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const [rows, [{ total }], branches] = await Promise.all([
    sql`select t.*, fb.name as from_name, tb.name as to_name, u.name as user_name, ru.name as received_name,
          (select json_agg(json_build_object('name', p.name, 'qty', i.qty)) from stock_transfer_items i join products p on p.id = i.product_id where i.transfer_id = t.id) as items
        from stock_transfers t join branches fb on fb.id = t.from_branch_id join branches tb on tb.id = t.to_branch_id
        left join users u on u.id = t.created_by left join users ru on ru.id = t.received_by
        where t.from_branch_id = ${ctx.branchId} or t.to_branch_id = ${ctx.branchId} order by (t.status = 'sent') desc, t.created_at desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from stock_transfers where from_branch_id = ${ctx.branchId} or to_branch_id = ${ctx.branchId}`,
    sql`select id, name from branches where deleted_at is null and is_active and id <> ${ctx.branchId} order by name`,
  ]);
  const canT = can(ctx.user, "inventory.transfer");
  return (
    <>
      <PageHeader title="Stock" actions={canT && branches.length > 0 && <StockDocForm mode="transfer" branches={branches.map((b) => ({ id: b.id, name: b.name }))} />} />
      <InventoryTabs />
      {branches.length === 0 && <p className="mb-4 rounded-lg bg-info-soft px-4 py-2.5 text-[13px] text-info">Transfers need at least two branches. Add a branch in Settings → Branches.</p>}
      <Card>
        {rows.length === 0 ? <EmptyState icon={ArrowRightLeft} title="No transfers yet" /> : (
          <Table>
            <thead><tr><Th>Reference</Th><Th>Sent</Th><Th>From → To</Th><Th>Items</Th><Th>Status</Th><Th align="right"><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>{rows.map((t) => (
              <tr key={t.id}>
                <Td className="font-mono">{t.ref_no}</Td><Td><DT v={t.sent_at} /><div className="text-xs text-muted">{t.user_name}</div></Td>
                <Td>{t.from_name} → {t.to_name}{t.note && <div className="text-xs text-muted">{t.note}</div>}</Td>
                <Td className="text-[13px]">{(t.items as { name: string; qty: number }[] | null)?.map((i, k) => <div key={k}>{formatQty(i.qty)} × {i.name}</div>)}</Td>
                <Td><StatusBadge status={t.status === "sent" ? "sent" : t.status} />{t.received_at && <div className="text-xs text-muted"><DT v={t.received_at} /> · {t.received_name}</div>}</Td>
                <Td align="right">
                  {canT && t.status === "sent" && (
                    <div className="flex justify-end gap-1">
                      {t.to_branch_id === ctx.branchId && <ConfirmAction trigger={<Button size="sm"><Check className="h-4 w-4" />Receive</Button>} title={`Receive ${t.ref_no}`} message="Adds the items to this branch's stock." endpoint={`/api/v1/inventory/transfers/${t.id}/receive`} destructive={false} confirmLabel="Receive" successMessage="Transfer received" />}
                      {t.from_branch_id === ctx.branchId && <ConfirmAction trigger={<Button size="sm" variant="outline"><X className="h-4 w-4" />Cancel</Button>} title={`Cancel ${t.ref_no}`} message="Returns the items to this branch's stock." endpoint={`/api/v1/inventory/transfers/${t.id}/cancel`} confirmLabel="Cancel transfer" successMessage="Transfer cancelled" />}
                    </div>
                  )}
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total} basePath="/inventory/transfers" params={sp} />
      </Card>
    </>
  );
}
