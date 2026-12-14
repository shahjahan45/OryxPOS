import { notFound } from "next/navigation";
import Link from "next/link";
import { Printer, FileText, Ban, Package } from "lucide-react";
import { EmailDocButton } from "@/components/shared/email-doc-button";
import { WhatsappBillButton } from "@/components/shared/whatsapp-bill-button";
import { getSettings } from "@/server/settings";
import { displayMobile } from "@/lib/digital-bill";
import { LinkButton } from "@/components/ui/button";
import { saleMessages } from "@/server/services/messages";
import { smsAvailability } from "@/server/services/sms-notifications";
import { MessageBadge, EVENT_LABEL } from "@/components/shared/message-badge";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { getSale } from "@/server/services/sales";
import { AppError } from "@/server/errors";
import { PageHeader, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { M, DT } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { SalePaymentForm, ReturnForm } from "./sale-actions";

export default async function SaleDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ return?: string }> }) {
  const ctx = await pageCtx("sales.view", "sales.view_own", "pos.sell");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  let data;
  try { data = await getSale(ctx, id); } catch (e) { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; }
  const { sale, items, payments, returns } = data;
  const sp = await searchParams;
  const methods = await sql`select id, name, type from payment_methods where is_active order by sort_order`;
  const returnItems = await sql`select ri.*, si.name from sale_return_items ri join sale_items si on si.id = ri.sale_item_id join sale_returns r on r.id = ri.return_id where r.sale_id = ${id}`;
  const prints = await sql`select rp.*, u.name as user_name from receipt_prints rp left join users u on u.id = rp.user_id where sale_id = ${id} order by rp.id`;
  const dr = (await getSettings()).digital_receipt;
  const digitalBills = await sql`select d.id, d.method, d.phone, d.status, d.error, d.view_count, d.created_at, u.name as user_name
    from digital_receipts d left join users u on u.id = d.created_by where d.sale_id = ${id} order by d.id`;
  const messages = await saleMessages(id);
  const sms = await smsAvailability(Number(sale.branch_id));
  const completed = sale.status === "completed";
  const canReturn = completed && items.some((i) => Number(i.returned_qty) < Number(i.qty)) && (can(ctx.user, "sales.return") || can(ctx.user, "pos.sell"));

  return (
    <>
      <PageHeader title={`Invoice ${sale.invoice_no}`} crumbs={[{ label: "Sales", href: "/sales" }, { label: sale.invoice_no }]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={completed ? sale.payment_status : "voided"} /><DT v={sale.created_at} /><span>· {sale.branch_name}{sale.register_name ? ` · ${sale.register_name}` : ""}</span>{sale.source !== "online" && <Badge tone="warning" icon={false}>{sale.source}</Badge>}{sale.price_level_name && <Badge tone="info" icon={false}>{sale.price_level_name} prices</Badge>}{sale.quotation_no && <Link href={`/sales/quotations/${sale.quotation_id}`} className="font-mono text-brand hover:underline">from {sale.quotation_no}</Link>}</span>}
        actions={<>
          <a href={`/print/sales/${id}?format=thermal`} target="_blank" rel="noopener"><Button variant="outline"><Printer className="h-4 w-4" />Receipt</Button></a>
          <a href={`/print/sales/${id}?format=a4`} target="_blank" rel="noopener"><Button variant="outline"><FileText className="h-4 w-4" />A4 invoice / PDF</Button></a>
          <a href={`/print/shipping?ids=${id}`} target="_blank" rel="noopener" data-testid="sale-shipping-label"><Button variant="outline"><Package className="h-4 w-4" />Shipping label</Button></a>
          <EmailDocButton endpoint={`/api/v1/sales/${id}/email`} defaultTo={sale.is_walk_in ? "" : sale.customer_email ?? ""} />
          <WhatsappBillButton saleId={id} defaultPhone={sale.is_walk_in ? (digitalBills.at(-1)?.phone ? "+" + digitalBills.at(-1)!.phone : "") : sale.customer_phone ?? ""}
            cfg={{ enabled: dr.enabled, ask_after_sale: dr.ask_after_sale, default_receipt: dr.default_receipt, country: dr.country, whatsapp_mode: dr.whatsapp_mode, whatsapp_open: dr.whatsapp_open,
              require_consent: dr.require_consent, sms: sms.enabled ? { enabled: true, ready: sms.ready, gateway: sms.gateway } : null }} />
          {completed && Number(sale.balance_due) > 0 && can(ctx.user, "sales.payment") && <SalePaymentForm saleId={id} due={Number(sale.balance_due)} methods={methods.filter((m) => m.type !== "credit").map((m) => ({ id: m.id, name: m.name }))} />}
          {canReturn && <ReturnForm saleId={id} open={sp.return === "1"} items={items.map((i) => ({ id: i.id, name: i.name, qty: Number(i.qty), returned: Number(i.returned_qty), line_total: Number(i.line_total) }))}
            methods={methods.map((m) => ({ id: m.id, name: m.name, type: m.type }))} due={Number(sale.balance_due)} needsApproval={!can(ctx.user, "sales.return")} walkIn={sale.is_walk_in} />}
          {completed && Number(sale.returned_total) === 0 && can(ctx.user, "sales.void") && (
            <ConfirmAction trigger={<Button variant="outline" className="text-danger"><Ban className="h-4 w-4" />Void</Button>} title={`Void ${sale.invoice_no}?`} reason
              message="Stock is returned and the customer's balance is reversed. The invoice stays in the records marked as voided. This cannot be undone."
              endpoint={`/api/v1/sales/${id}/void`} confirmLabel="Void sale" successMessage="Sale voided" />
          )}
        </>} />
      {sale.status === "voided" && <div className="mb-4 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm">Voided by {sale.voided_by_name} on <DT v={sale.voided_at} />. Reason: {sale.void_reason}</div>}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Items" />
          <Table>
            <thead><tr><Th>Product</Th><Th align="right">Qty</Th><Th align="right">Unit price</Th><Th align="right">Discount</Th><Th align="right">Tax</Th><Th align="right">Total</Th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <Td><p className="font-medium">{i.name}</p><p className="text-xs text-muted">{i.sku}{Number(i.returned_qty) > 0 && <span className="ml-1 text-warning">· {formatQty(i.returned_qty)} returned</span>}</p></Td>
                  <Td align="right">{formatQty(i.qty)}</Td>
                  <Td align="right"><M v={i.unit_price} /></Td>
                  <Td align="right">{Number(i.discount_amount) + Number(i.cart_discount_share) > 0 ? <M v={Number(i.discount_amount) + Number(i.cart_discount_share)} className="text-success" /> : "—"}</Td>
                  <Td align="right"><M v={i.tax_amount} /> <span className="text-xs text-muted">({Number(i.tax_rate)}%)</span></Td>
                  <Td align="right" className="font-medium"><M v={i.line_total} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <CardBody className="border-t border-line">
            <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd><M v={sale.subtotal} /></dd></div>
              {Number(sale.discount_total) > 0 && <div className="flex justify-between"><dt className="text-muted">Discount{sale.discount_reason ? ` (${sale.discount_reason})` : ""}</dt><dd className="text-success">−<M v={sale.discount_total} /></dd></div>}
              <div className="flex justify-between"><dt className="text-muted">Tax{sale.tax_inclusive ? " (included)" : ""}</dt><dd><M v={sale.tax_total} /></dd></div>
              {Number(sale.rounding) !== 0 && <div className="flex justify-between"><dt className="text-muted">Rounding</dt><dd><M v={sale.rounding} /></dd></div>}
              <div className="flex justify-between border-t border-line pt-1.5 text-base font-semibold"><dt>Total</dt><dd><M v={sale.grand_total} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Paid</dt><dd><M v={sale.paid_total} /></dd></div>
              {Number(sale.change_total) > 0 && <div className="flex justify-between"><dt className="text-muted">Change given</dt><dd><M v={sale.change_total} /></dd></div>}
              {Number(sale.returned_total) > 0 && <div className="flex justify-between"><dt className="text-muted">Returned</dt><dd>−<M v={sale.returned_total} /></dd></div>}
              <div className="flex justify-between font-semibold"><dt>Balance due</dt><dd className={Number(sale.balance_due) > 0 ? "text-warning" : ""}><M v={sale.balance_due} /></dd></div>
            </dl>
          </CardBody>
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <dl className="space-y-3 text-sm">
                <div><dt className="text-xs text-muted">Customer</dt><dd>{sale.is_walk_in ? sale.customer_name : <Link className="text-brand hover:underline" href={`/customers/${sale.customer_id}`}>{sale.customer_name}</Link>}</dd></div>
                <div><dt className="text-xs text-muted">Cashier</dt><dd>{sale.cashier_name}</dd></div>
                {sale.salesperson_name && <div><dt className="text-xs text-muted">Salesperson</dt><dd>{sale.salesperson_name}</dd></div>}
                {sale.approved_by_name && <div><dt className="text-xs text-muted">Discount approved by</dt><dd>{sale.approved_by_name}</dd></div>}
                {sale.offline_receipt_no && <div><dt className="text-xs text-muted">Offline receipt</dt><dd className="font-mono">{sale.offline_receipt_no}</dd></div>}
                {sale.note && <div><dt className="text-xs text-muted">Note</dt><dd>{sale.note}</dd></div>}
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Payments" />
            <ul className="divide-y divide-line text-sm">
              {payments.length === 0 && <li className="px-5 py-4 text-muted">No payments recorded.</li>}
              {payments.map((p) => (
                <li key={p.id} className="flex justify-between px-5 py-3">
                  <div><p>{p.method_name}{p.reference ? <span className="text-muted"> · {p.reference}</span> : null}{p.currency_code ? <span className="text-muted"> · {Number(p.foreign_amount)} {p.currency_code} @ {Number(p.fx_rate)}</span> : null}</p><p className="text-xs text-muted"><DT v={p.created_at} /> · {p.user_name}</p></div>
                  <M v={p.amount} className="font-medium" />
                </li>
              ))}
            </ul>
          </Card>
          {returns.length > 0 && (
            <Card>
              <CardHeader title="Returns" />
              <ul className="divide-y divide-line text-sm">
                {returns.map((r) => (
                  <li key={r.id} className="px-5 py-3">
                    <div className="flex justify-between"><span className="font-mono">{r.return_no}</span><M v={r.total} className="font-medium" /></div>
                    <p className="text-xs text-muted"><DT v={r.created_at} /> · {r.user_name} · {r.reason}</p>
                    <p className="text-xs text-muted">Refunded {r.refund_method_name ? `by ${r.refund_method_name}` : ""}: <M v={r.refund_amount} />{Number(r.credit_amount) > 0 && <> · reduced balance <M v={r.credit_amount} /></>}</p>
                    <ul className="mt-1 text-xs">{returnItems.filter((ri) => ri.return_id === r.id).map((ri) => <li key={ri.id}>{formatQty(ri.qty)} × {ri.name}{!ri.restock && <span className="text-warning"> (not restocked)</span>}</li>)}</ul>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Receipt prints" />
            <ul className="divide-y divide-line text-sm">
              {prints.length === 0 && <li className="px-5 py-3 text-muted">Not printed yet.</li>}
              {prints.map((p) => <li key={p.id} className="flex justify-between px-5 py-2.5"><span><DT v={p.created_at} /> · {p.user_name}</span><Badge tone={p.is_reprint ? "warning" : "neutral"} icon={false}>{p.is_reprint ? "Reprint" : "Original"} · {p.format}</Badge></li>)}
            </ul>
          </Card>
          {(messages.length > 0 || digitalBills.length > 0) && (
            <Card>
              <CardHeader title="Messages" description={prints.length === 0 ? "Paperless: no paper receipt printed. Delivery history of every message for this invoice." : "Delivery history of every message for this invoice."}
                action={can(ctx.user, "comms.view") ? <LinkButton href={`/sales/messages?q=${encodeURIComponent(sale.invoice_no)}`} size="sm" variant="ghost">Log</LinkButton> : undefined} />
              <ul className="divide-y divide-line text-sm" data-testid="sale-messages">
                {messages.map((m) => (
                  <li key={m.id} className="px-5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5"><span className="num">{displayMobile(m.phone)}</span><span className="text-xs text-muted">{m.channel === "sms" ? `SMS · ${m.provider === "textlk" ? "Text.lk" : "Ooredoo"}` : m.provider === "click" ? "WhatsApp (click)" : "WhatsApp"}</span></span>
                      <MessageBadge status={m.status} />
                    </div>
                    <ol className="mt-1 space-y-0.5 border-l border-line pl-3 text-xs text-muted">
                      {m.events.map((e, i) => <li key={i}><DT v={e.created_at} /> · <span className="text-ink">{EVENT_LABEL[e.status] ?? e.status}</span>{e.detail ? ` · ${e.detail}` : ""}</li>)}
                    </ol>
                    <p className="mt-0.5 text-xs text-muted">by {m.sent_by ?? "—"}</p>
                  </li>
                ))}
                {digitalBills.filter((d) => d.view_count > 0).map((d) => (
                  <li key={`v${d.id}`} className="px-5 py-2 text-xs text-muted">Bill link sent to {displayMobile(d.phone)} opened {d.view_count}×</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
