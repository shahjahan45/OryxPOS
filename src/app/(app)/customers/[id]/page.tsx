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
import { EntityForm } from "@/components/shared/entity-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { PaymentForm } from "@/components/shared/payment-form";
import { StatementView } from "@/components/shared/statement-view";
import { M, DT } from "@/components/shared/fmt";
import { listPriceLevels } from "@/server/services/price-levels";
import { customerFields } from "../fields";
import { customerTimeline, listFollowups } from "@/server/services/followups";
import { AddFollowupButtons, FollowupActions, FOLLOWUP_KIND_LABEL } from "@/components/customers/followup-bits";
import { D } from "@/components/shared/fmt";
import { ShoppingBag, MessageSquareText } from "lucide-react";

export default async function CustomerDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await pageCtx("customers.view");
  const priceLevels = await listPriceLevels(true);
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [c] = await sql`select * from customers where id = ${id} and deleted_at is null`;
  if (!c || c.is_walk_in) notFound();
  const sp = await searchParams;
  const s = await getSettings();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: s.business.timezone || "UTC" });
  const from = sp.from ?? today.slice(0, 5) + "01-01";
  const to = sp.to ?? today;
  const followPerm = can(ctx.user, "customers.followup");
  const [ledger, history, open, users, [stats], methods] = await Promise.all([
    customerLedger(id),
    customerTimeline(ctx, id, 25),
    listFollowups(ctx, { customerId: id, status: "open" }),
    followPerm ? sql<{ id: number; name: string }[]>`select id, name from users where deleted_at is null and status = 'active' and customer_id is null order by name` : Promise.resolve([] as { id: number; name: string }[]),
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
          {canManage && <EntityForm title="Edit customer" endpoint="/api/v1/resources/customers" id={id} fields={customerFields(false, priceLevels)} initial={c} size="lg" trigger={<Button variant="outline"><Pencil className="h-4 w-4" />Edit</Button>} />}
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
            <CardHeader title="Follow-ups" description="Calls and visits to make" />
            {followPerm && <div className="border-b border-line px-5 py-3"><AddFollowupButtons customerId={id} users={users.map((u) => ({ id: Number(u.id), name: u.name }))} today={today} /></div>}
            {open.length === 0 ? <CardBody><p className="text-sm text-muted">No follow-up planned.</p></CardBody> : (
              <ul className="divide-y divide-line">
                {open.map((f) => (
                  <li key={f.id} className="flex items-start justify-between gap-3 px-5 py-3" data-testid="customer-followup">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{f.subject}</p>
                      <p className={f.overdue ? "text-xs font-medium text-danger" : "text-xs text-muted"}>{FOLLOWUP_KIND_LABEL[f.kind]} · <D v={f.due_date!} />{f.overdue ? " · overdue" : ""}{f.assigned_name ? ` · ${f.assigned_name}` : ""}</p>
                    </div>
                    {followPerm && <FollowupActions id={f.id} subject={f.subject} status={f.status} />}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Visit history" description="Purchases, calls and visits" />
            {history.length === 0 ? <CardBody><p className="text-sm text-muted">No purchases or contacts yet.</p></CardBody> : (
              <ol className="relative space-y-0 px-5 py-3" data-testid="visit-history">
                {history.map((h) => (
                  <li key={`${h.type}-${h.id}`} className="relative flex gap-3 pb-4 last:pb-0">
                    <span className={h.type === "sale" ? "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand" : "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-info-soft text-info"}>
                      {h.type === "sale" ? <ShoppingBag className="h-3.5 w-3.5" /> : <MessageSquareText className="h-3.5 w-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        {h.type === "sale"
                          ? <Link href={`/sales/${h.id}`} className="font-mono text-sm font-medium text-brand hover:underline">{h.title}</Link>
                          : <p className="text-sm font-medium">{h.title}</p>}
                        {h.amount != null && <M v={h.amount} className="text-sm font-semibold" />}
                      </div>
                      <p className="text-xs text-muted"><DT v={h.at} /> · {h.type === "sale" ? `${h.detail}${h.status === "voided" ? " · voided" : ""}` : `${FOLLOWUP_KIND_LABEL[h.kind ?? "other"]}${h.status === "cancelled" ? " (cancelled)" : ""}`}{h.by_name ? ` · ${h.by_name}` : ""}</p>
                      {h.type === "contact" && h.detail && <p className="mt-0.5 whitespace-pre-line text-xs text-ink/80">{h.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
