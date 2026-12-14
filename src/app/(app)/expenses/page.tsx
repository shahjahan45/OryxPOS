import { Wallet, Plus, Ban } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { EntityForm } from "@/components/shared/entity-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { ResourceTable } from "@/components/shared/resource-table";
import { M, D } from "@/components/shared/fmt";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("expenses.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const s = await getSettings();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: s.business.timezone || "UTC" });
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const where = sql`e.branch_id = ${ctx.branchId}
    ${q ? sql`and (e.ref_no ilike ${like} or e.reference ilike ${like} or e.note ilike ${like})` : sql``}
    ${sp.category ? sql`and e.category_id = ${Number(sp.category)}` : sql``}
    ${sp.status ? sql`and e.status = ${sp.status}` : sql``}
    ${date(sp.from) ? sql`and e.expense_date >= ${date(sp.from)}::date` : sql``}
    ${date(sp.to) ? sql`and e.expense_date <= ${date(sp.to)}::date` : sql``}`;
  const main = s.currency.code.toUpperCase();
  const [rows, [agg], cats, methods, curs, [br]] = await Promise.all([
    sql`select e.*, c.name as category, pm.name as method, u.name as user_name from expenses e join expense_categories c on c.id = e.category_id
        join payment_methods pm on pm.id = e.method_id left join users u on u.id = e.created_by where ${where} order by e.expense_date desc, e.id desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total, coalesce(sum(e.amount) filter (where e.status='active'),0) as amount from expenses e where ${where}`,
    sql`select id, name, parent_id from expense_categories where deleted_at is null order by name`,
    sql`select id, name from payment_methods where is_active and type <> 'credit' order by sort_order`,
    sql`select code, rate from currencies where is_active and code <> ${main} order by sort_order, code`,
    sql`select default_currency from branches where id = ${ctx.branchId}`,
  ]);
  const branchCur = br?.default_currency && curs.some((c) => c.code === br.default_currency) ? br.default_currency as string : "";
  const canManage = can(ctx.user, "expenses.manage");
  return (
    <>
      <PageHeader title="Expenses" description="Operating costs recorded for the current branch."
        actions={canManage && <EntityForm title="Record expense" endpoint="/api/v1/expenses" successMessage="Expense recorded" initial={{ expense_date: today, tax_amount: 0, currency_code: branchCur }}
          fields={[
            { name: "category_id", label: "Category", type: "select", required: true, options: cats.map((c) => ({ value: c.id, label: c.name })) },
            { name: "method_id", label: "Paid with", type: "select", required: true, options: methods.map((m) => ({ value: m.id, label: m.name })) },
            ...(curs.length ? [{ name: "currency_code", label: "Currency", type: "select" as const, emptyOption: `${main} (main currency)`, options: curs.map((c) => ({ value: c.code as string, label: `${c.code} · 1 = ${Number(c.rate)} ${main}` })), hint: `Booked in ${main} at today's rate; the rate is kept with the expense.` }] : []),
            { name: "amount", label: "Amount", type: "number", required: true },
            { name: "tax_amount", label: "Tax included in amount", type: "number" },
            { name: "expense_date", label: "Date", type: "date", required: true },
            { name: "reference", label: "Reference / receipt no." },
            { name: "note", label: "Note", type: "textarea" },
          ]} trigger={<Button><Plus className="h-4 w-4" />Record expense</Button>} />} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <ListControls placeholder="Reference or note" filters={[
            { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
            { name: "category", label: "Category", type: "select", options: cats.map((c) => ({ value: String(c.id), label: c.name })) },
            { name: "status", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "voided", label: "Voided" }] },
          ]}><span className="text-[13px] text-muted">Total: <M v={agg.amount} className="font-semibold text-ink" /></span></ListControls>
          {rows.length === 0 ? <EmptyState icon={Wallet} title="No expenses found" /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Category</Th><Th>Details</Th><Th>Paid with</Th><Th align="right">Amount</Th><Th /></tr></thead>
              <tbody>{rows.map((e) => (
                <tr key={e.id} className={e.status === "voided" ? "opacity-60" : ""}>
                  <Td><D v={e.expense_date} /><div className="font-mono text-xs text-muted">{e.ref_no}</div></Td>
                  <Td>{e.category}</Td>
                  <Td className="max-w-64 truncate text-[13px]">{[e.reference, e.note].filter(Boolean).join(" · ") || "—"}<div className="text-xs text-muted">{e.user_name}</div></Td>
                  <Td className="text-muted">{e.method}</Td>
                  <Td align="right" className="font-medium"><M v={e.amount} />{e.currency_code && <div className="num text-xs font-normal text-muted" title={`Rate used: 1 ${e.currency_code} = ${Number(e.fx_rate)} ${main}`}>{e.currency_code} {Number(e.foreign_amount).toFixed(2)}</div>}</Td>
                  <Td align="right">{e.status === "voided" ? <Badge>Voided</Badge> : canManage && <ConfirmAction trigger={<Button variant="ghost" size="icon-sm" aria-label="Void expense"><Ban className="h-4 w-4 text-danger" /></Button>} title="Void expense" message={`Void ${e.ref_no}? It will no longer count in reports.`} endpoint={`/api/v1/expenses/${e.id}/void`} confirmLabel="Void" successMessage="Expense voided" />}</Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
          <Pagination page={page} perPage={perPage} total={agg.total} basePath="/expenses" params={sp} />
        </Card>
        <ResourceTable resource="expense_categories" label="Expense category" title="Expense categories" rows={[...cats]} canEdit={canManage}
          columns={[{ key: "name", label: "Name" }]} fields={[{ name: "name", label: "Name", required: true, full: true }]} />
      </div>
    </>
  );
}
