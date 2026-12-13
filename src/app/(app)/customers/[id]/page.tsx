import { notFound } from "next/navigation";
import Link from "next/link";
import { Pencil, Trash2 } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { customerLedger, statement } from "@/server/services/statements";
import { getSettings } from "@/server/settings";
import { PageHeader, Stat, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { EntityForm } from "@/components/shared/entity-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { PaymentForm } from "@/components/shared/payment-form";
import { StatementView } from "@/components/shared/statement-view";
import { M, DT } from "@/components/shared/fmt";
import { customerFields } from "../fields";

export default async function CustomerDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await pageCtx("customers.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [c] = await sql`select * from customers where id = ${id} and deleted_at is null`;
  if (!c || c.is_walk_in) notFound();
  const sp = await searchParams;
  const s = await getSettings();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: s.business.timezone || "UTC" });
  const from = sp.from ?? today.slice(0, 5) + "01-01";
  const to = sp.to ?? today;
  const [ledger, recent, [stats], methods] = await Promise.all([
    customerLedger(id),
    sql`select id, invoice_no, created_at, grand_total, balance_due, payment_status, status from sales where customer_id = ${id} order by created_at desc limit 10`,
    sql`select count(*) filter (where status='completed')::int as n, coalesce(sum(grand_total - returned_total) filter (where status='completed'),0) as spent,
          max(created_at) as last from sales where customer_id = ${id}`,
    sql`select id, name from payment_methods where is_active and type <> 'credit' order by sort_order`,
  ]);
  const st = statement(ledger, from, to, 1);
  const canManage = can(ctx.user, "customers.manage");
  return (
    <>
      <PageHeader title={c.name} crumbs={[{ label: "Customers", href: "/customers" }, { label: c.code }]} description={[c.phone, c.email].filter(Boolean).join(" · ") || c.code}
        actions={<>
          {canManage && <ConfirmAction trigger={<Button variant="outline"><Trash2 className="h-4 w-4" />Delete</Button>} title="Delete customer" message="The customer is archived. Customers with an outstanding balance cannot be deleted." endpoint={`/api/v1/resources/customers/${id}`} method="DELETE" confirmLabel="Delete" redirectTo="/customers" successMessage="Customer deleted" />}
          {canManage && <EntityForm title="Edit customer" endpoint="/api/v1/resources/customers" id={id} fields={customerFields(false)} initial={c} size="lg" trigger={<Button variant="outline"><Pencil className="h-4 w-4" />Edit</Button>} />}
          {can(ctx.user, "customers.payment") && <PaymentForm endpoint={`/api/v1/customers/${id}/payments`} title="Receive payment" label="Receive payment" balance={Number(c.balance)} methods={[...methods] as { id: number; name: string }[]} hint="Applied to the oldest unpaid invoices first" />}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Balance owed" value={<M v={c.balance} />} tone={Number(c.balance) > 0 ? "warning" : "success"} />
        <Stat label="Credit limit" value={Number(c.credit_limit) > 0 ? <M v={c.credit_limit} /> : "No credit"} tone="info" />
        <Stat label="Lifetime purchases" value={<M v={stats.spent} />} sub={`${stats.n} invoices`} />
        <Stat label="Last purchase" value={stats.last ? <DT v={stats.last} /> : "—"} tone="info" />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2"><StatementView title="Statement" st={st} linkBase="/sales" from={from} to={to} printHref={`/print/statement/customer/${id}`} emailTo={c.email} /></div>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Profile" />
            <CardBody>
              <dl className="space-y-3 text-sm">
                {[["Type", c.type], ["Tax ID", c.tax_id], ["Address", c.address], ["Notes", c.notes]].map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="whitespace-pre-line capitalize-first">{v || "—"}</dd></div>)}
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Recent invoices" />
            <Table>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}><Td><Link href={`/sales/${r.id}`} className="font-mono text-brand hover:underline">{r.invoice_no}</Link><div className="text-xs text-muted"><DT v={r.created_at} /></div></Td><Td align="right"><M v={r.grand_total} /></Td><Td><StatusBadge status={r.status === "voided" ? "voided" : r.payment_status} /></Td></tr>
                ))}
                {recent.length === 0 && <tr><Td className="text-muted">No invoices yet.</Td></tr>}
              </tbody>
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}
