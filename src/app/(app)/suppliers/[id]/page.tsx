import { notFound } from "next/navigation";
import Link from "next/link";
import { Pencil, Trash2, Plus } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { supplierLedger, statement } from "@/server/services/statements";
import { getSettings } from "@/server/settings";
import { PageHeader, Stat, Table, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { EntityForm } from "@/components/shared/entity-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { PaymentForm } from "@/components/shared/payment-form";
import { StatementView } from "@/components/shared/statement-view";
import { M, D } from "@/components/shared/fmt";
import { supplierFields } from "../../customers/fields";

export default async function SupplierDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await pageCtx("suppliers.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [s] = await sql`select * from suppliers where id = ${id} and deleted_at is null`;
  if (!s) notFound();
  const sp = await searchParams;
  const st0 = await getSettings();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: st0.business.timezone || "UTC" });
  const from = sp.from ?? today.slice(0, 5) + "01-01";
  const to = sp.to ?? today;
  const [ledger, recent, [stats], methods] = await Promise.all([
    supplierLedger(id),
    sql`select id, ref_no, purchase_date, grand_total, balance_due, payment_status from purchases where supplier_id = ${id} order by purchase_date desc, id desc limit 10`,
    sql`select count(*)::int as n, coalesce(sum(grand_total - returned_total),0) as total from purchases where supplier_id = ${id}`,
    sql`select id, name from payment_methods where is_active and type <> 'credit' order by sort_order`,
  ]);
  const st = statement(ledger, from, to, -1);
  const canManage = can(ctx.user, "suppliers.manage");
  return (
    <>
      <PageHeader title={s.name} crumbs={[{ label: "Suppliers", href: "/suppliers" }, { label: s.code }]} description={[s.contact_person, s.phone, s.email].filter(Boolean).join(" · ") || s.code}
        actions={<>
          {canManage && <ConfirmAction trigger={<Button variant="outline"><Trash2 className="h-4 w-4" />Delete</Button>} title="Delete supplier" message="The supplier is archived. Suppliers with an outstanding balance cannot be deleted." endpoint={`/api/v1/resources/suppliers/${id}`} method="DELETE" confirmLabel="Delete" redirectTo="/suppliers" successMessage="Supplier deleted" />}
          {canManage && <EntityForm title="Edit supplier" endpoint="/api/v1/resources/suppliers" id={id} fields={supplierFields(false)} initial={s} size="lg" trigger={<Button variant="outline"><Pencil className="h-4 w-4" />Edit</Button>} />}
          {can(ctx.user, "purchases.create") && <LinkButton href={`/purchases/new?supplier=${id}`} variant="outline"><Plus className="h-4 w-4" />New purchase</LinkButton>}
          {can(ctx.user, "purchases.payment") && <PaymentForm endpoint={`/api/v1/suppliers/${id}/payments`} title="Pay supplier" label="Pay supplier" balance={Number(s.balance)} methods={[...methods] as { id: number; name: string }[]} hint="Applied to the oldest unpaid purchases first" />}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="We owe" value={<M v={s.balance} />} tone={Number(s.balance) > 0 ? "warning" : "success"} />
        <Stat label="Total purchased" value={<M v={stats.total} />} sub={`${stats.n} purchases`} />
        <Stat label="Payment terms" value={s.payment_terms ?? "—"} tone="info" />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2"><StatementView title="Statement" st={st} linkBase="/purchases" from={from} to={to} printHref={`/print/statement/supplier/${id}`} emailTo={s.email} /></div>
        <div className="space-y-5">
          <Card><CardHeader title="Profile" /><CardBody><dl className="space-y-3 text-sm">{[["Tax ID", s.tax_id], ["Address", s.address], ["Notes", s.notes]].map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="whitespace-pre-line">{v || "—"}</dd></div>)}</dl></CardBody></Card>
          <Card>
            <CardHeader title="Recent purchases" />
            <Table><tbody>
              {recent.map((r) => <tr key={r.id}><Td><Link href={`/purchases/${r.id}`} className="font-mono text-brand hover:underline">{r.ref_no}</Link><div className="text-xs text-muted"><D v={r.purchase_date} /></div></Td><Td align="right"><M v={r.grand_total} /></Td><Td><StatusBadge status={r.payment_status} /></Td></tr>)}
              {recent.length === 0 && <tr><Td className="text-muted">No purchases yet.</Td></tr>}
            </tbody></Table>
          </Card>
        </div>
      </div>
    </>
  );
}
