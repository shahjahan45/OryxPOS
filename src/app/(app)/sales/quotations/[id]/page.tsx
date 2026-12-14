import { notFound } from "next/navigation";
import { Printer, ShoppingCart, ScanBarcode } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { AppError } from "@/server/errors";
import { getQuotation } from "@/server/services/quotations";
import { businessToday, getSettings } from "@/server/settings";
import { PageHeader, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { M, DT, D } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { QuoteStatus } from "../quote-status";
import { QuoteActions } from "./quote-actions";

export const metadata = { title: "Quotation" };

export default async function QuotationDetail({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageCtx("quotations.manage", "sales.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  let q;
  try { q = await getQuotation(ctx, id); } catch (e) { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; }
  const today = businessToday(await getSettings());
  const manage = can(ctx.user, "quotations.manage");
  const billable = manage && can(ctx.user, "pos.sell") && (q.status === "open" || q.status === "accepted") && q.branch_id === ctx.branchId;
  const disc = (t: string | null, v: number) => (!t || !v ? "" : t === "percent" ? `${v}%` : null);
  return (
    <>
      <PageHeader title={q.quote_no} crumbs={[{ label: "Sales", href: "/sales" }, { label: "Quotations", href: "/sales/quotations" }, { label: q.quote_no }]}
        description={<span className="flex flex-wrap items-center gap-2"><QuoteStatus status={q.status} validUntil={q.valid_until} invoiceNo={q.converted_invoice_no} saleId={q.converted_sale_id} today={today} /><DT v={q.created_at} /><span>· {q.branch_name}</span></span>}
        actions={<>
          <a href={`/print/quotations/${id}`} target="_blank" rel="noopener"><Button variant="outline"><Printer className="h-4 w-4" />Print / PDF</Button></a>
          {billable && <LinkButton href={`/pos?quote=${id}`} variant="outline"><ShoppingCart className="h-4 w-4" />Standard POS</LinkButton>}
          {billable && <LinkButton href={`/pos/market?quote=${id}`}><ScanBarcode className="h-4 w-4" />Bill on Supermarket POS</LinkButton>}
        </>} />
      {manage && q.branch_id !== ctx.branchId && (q.status === "open" || q.status === "accepted") && (
        <p className="mb-4 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-muted">This quotation belongs to {q.branch_name}. Switch to that branch to bill it.</p>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <Table>
            <thead><tr><Th>Item</Th><Th align="right">Qty</Th><Th align="right">Unit price</Th><Th align="right">Discount</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>
              {q.items.map((i) => (
                <tr key={i.id}>
                  <Td><span className="font-medium">{i.name}</span><span className="block font-mono text-xs text-muted">{i.sku}</span>{!i.available && <span className="text-xs text-danger">No longer for sale</span>}</Td>
                  <Td align="right" className="num">{formatQty(i.qty)} {i.unit}</Td>
                  <Td align="right"><M v={i.unit_price} /></Td>
                  <Td align="right">{disc(i.discount_type, i.discount_value) ?? <M v={i.discount_value} />}</Td>
                  <Td align="right"><M v={i.line_total} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Customer" />
            <CardBody className="space-y-1 text-sm">
              <p className="font-medium">{q.customer_name || "—"}</p>
              {q.customer_phone && <p className="text-muted">{q.customer_phone}</p>}
              {q.price_level_name && <p className="text-muted">{q.price_level_name} prices</p>}
              {q.valid_until && <p className="text-muted">Valid until <D v={q.valid_until} /></p>}
              {q.created_by_name && <p className="text-muted">Prepared by {q.created_by_name}</p>}
              {manage && q.status !== "converted" && <div className="flex flex-wrap gap-2 border-t border-line pt-3 !mt-3"><QuoteActions id={id} status={q.status} quoteNo={q.quote_no} /></div>}
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd><M v={q.subtotal} /></dd></div>
                {Number(q.discount_total) > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd>−<M v={q.discount_total} /></dd></div>}
                {Number(q.tax_total) > 0 && <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd><M v={q.tax_total} /></dd></div>}
                <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><dt>Total</dt><dd><M v={q.grand_total} /></dd></div>
              </dl>
              {q.note && <p className="mt-3 whitespace-pre-line border-t border-line pt-3 text-sm text-muted">{q.note}</p>}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
