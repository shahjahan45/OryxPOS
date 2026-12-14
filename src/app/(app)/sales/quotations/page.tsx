import Link from "next/link";
import { FileText, ShoppingCart } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { listQuotations } from "@/server/services/quotations";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, DT, D } from "@/components/shared/fmt";
import { QuoteStatus } from "./quote-status";

export const metadata = { title: "Quotations" };

/** v1.7: quotations (price offers) made at the till; open one on the POS to turn it into a sale. */
export default async function QuotationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("quotations.manage", "sales.view");
  const sp = await searchParams;
  const { page, perPage } = pageParams(sp);
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const status = ["open", "accepted", "converted", "cancelled"].includes(sp.status ?? "") ? sp.status : undefined;
  const r = await listQuotations(ctx, { q: sp.q || undefined, status, from: date(sp.from), to: date(sp.to), page, per: perPage });
  return (
    <>
      <PageHeader title="Quotations" description="Price offers for customers. Open one on the POS to bill it; the stock moves only when it becomes a sale."
        crumbs={[{ label: "Sales", href: "/sales" }, { label: "Quotations" }]}
        actions={can(ctx.user, "pos.sell") && <LinkButton href="/pos" variant="outline"><ShoppingCart className="h-4 w-4" />New quotation on the POS</LinkButton>} />
      <Card>
        <ListControls placeholder="Quotation no., customer or mobile" filters={[
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
          { name: "status", label: "Status", type: "select", options: [{ value: "open", label: "Open" }, { value: "accepted", label: "Accepted" }, { value: "converted", label: "Invoiced" }, { value: "cancelled", label: "Cancelled" }] },
        ]} />
        {r.rows.length === 0 ? <EmptyState icon={FileText} title="No quotations yet" description="On the POS, add items and choose Save as quotation." /> : (
          <Table>
            <thead><tr><Th>Quotation</Th><Th>Date</Th><Th>Customer</Th><Th align="right">Items</Th><Th align="right">Total</Th><Th>Valid until</Th><Th>Status</Th><Th>By</Th></tr></thead>
            <tbody>
              {r.rows.map((q) => (
                <tr key={q.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/sales/quotations/${q.id}`} className="font-mono font-medium text-brand hover:underline">{q.quote_no}</Link></Td>
                  <Td><DT v={q.created_at} /></Td>
                  <Td>{q.customer_name || <span className="text-muted">—</span>}{q.customer_phone && <span className="block text-xs text-muted">{q.customer_phone}</span>}</Td>
                  <Td align="right" className="num">{q.lines}</Td>
                  <Td align="right"><M v={q.grand_total} /></Td>
                  <Td>{q.valid_until ? <D v={q.valid_until} /> : "—"}</Td>
                  <Td><QuoteStatus status={q.status} validUntil={q.valid_until} invoiceNo={q.converted_invoice_no} saleId={q.converted_sale_id} /></Td>
                  <Td className="text-muted">{q.created_by_name}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={r.total} basePath="/sales/quotations" params={sp} />
      </Card>
    </>
  );
}
