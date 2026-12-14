import Link from "next/link";
import { FileCheck2, Plus, Send, Landmark, Check, X, Ban, AlertTriangle, Clock } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { businessToday, getSettings } from "@/server/settings";
import { listAccounts, listCheques } from "@/server/services/finance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Stat, Table, Th, Td } from "@/components/ui/misc";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { EntityForm } from "@/components/shared/entity-form";
import { M, D } from "@/components/shared/fmt";

export const metadata = { title: "Cheques" };

const STATUS: Record<string, { label: string; tone: "brand" | "info" | "success" | "danger" | "neutral" }> = {
  pending: { label: "In hand", tone: "brand" }, deposited: { label: "Deposited", tone: "info" }, cleared: { label: "Cleared", tone: "success" },
  bounced: { label: "Bounced", tone: "danger" }, cancelled: { label: "Cancelled", tone: "neutral" },
};

/** v1.7: cheque register: received from customers and issued to suppliers, with due dates; cleared, bounced or cancelled. */
export default async function ChequesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("cheques.manage", "accounts.view");
  const sp = await searchParams;
  const { page, perPage } = pageParams(sp);
  const today = businessToday(await getSettings());
  const [r, accounts, customers, suppliers] = await Promise.all([
    listCheques(ctx, { direction: sp.direction || null, status: sp.status || null, due: sp.due || null, q: sp.q || null, page, per: perPage }),
    listAccounts(ctx, { activeOnly: true }),
    sql`select id, name, phone from customers where deleted_at is null and is_active and not is_walk_in order by (balance > 0) desc, name limit 1000`,
    sql`select id, name from suppliers where deleted_at is null order by name limit 1000`,
  ]);
  const manage = can(ctx.user, "cheques.manage");
  const banks = accounts.filter((a) => a.type === "bank" && (a.branch_id === null || a.branch_id === ctx.branchId)).map((a) => ({ value: a.id, label: a.name }));
  const s = r.summary;
  const common = [
    { name: "cheque_no", label: "Cheque no.", required: true },
    { name: "bank_name", label: "Bank", placeholder: "e.g. QNB, Doha Bank" },
    { name: "amount", label: "Amount", type: "number" as const, step: "any", required: true },
    { name: "due_date", label: "Cheque date (due)", type: "date" as const, required: true, hint: "The date written on the cheque." },
  ];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Received, not cleared" value={<M v={s.received_open} />} sub={`${s.received_count} cheque${s.received_count === 1 ? "" : "s"}`} icon={FileCheck2} tone="brand" href="/finance/cheques?direction=received&status=open" />
        <Stat label="Issued, not cleared" value={<M v={s.issued_open} />} sub={`${s.issued_count} cheque${s.issued_count === 1 ? "" : "s"}`} icon={Send} tone="info" href="/finance/cheques?direction=issued&status=open" />
        <Stat label="Due in 7 days" value={s.due_week} icon={Clock} tone={s.due_week ? "warning" : "success"} href="/finance/cheques?due=week" />
        <Stat label="Past due date" value={s.overdue} sub={s.bounced ? `${s.bounced} bounced in total` : undefined} icon={AlertTriangle} tone={s.overdue ? "danger" : "success"} href="/finance/cheques?due=overdue" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">A customer&apos;s cheque lowers what they owe when it clears, not before. A bounced cheque moves no money, so the customer still owes the amount.</p>
        {manage && (
          <div className="flex flex-wrap gap-2">
            <EntityForm title="Cheque from a customer" endpoint="/api/v1/finance/cheques" successMessage="Cheque recorded" hidden={{ direction: "received" }} initial={{ issue_date: today, due_date: today, account_id: banks[0]?.value }}
              fields={[
                { name: "customer_id", label: "Customer", type: "select", emptyOption: "Not a customer with an account", options: customers.map((c) => ({ value: c.id, label: c.phone ? `${c.name} · ${c.phone}` : c.name })) },
                { name: "party_name", label: "Or the name on the cheque", placeholder: "When it is not a customer with an account" },
                ...common,
                { name: "issue_date", label: "Received on", type: "date", required: true },
                { name: "account_id", label: "Bank to deposit in", type: "select", emptyOption: "Choose later", options: banks },
                { name: "note", label: "Note", type: "textarea", full: true },
              ]} trigger={<Button data-testid="cheque-receive"><Plus className="h-4 w-4" />Cheque received</Button>} />
            <EntityForm title="Cheque to a supplier" endpoint="/api/v1/finance/cheques" successMessage="Cheque recorded" hidden={{ direction: "issued" }} initial={{ issue_date: today, due_date: today, account_id: banks[0]?.value }}
              fields={[
                { name: "supplier_id", label: "Supplier", type: "select", emptyOption: "Not a supplier", options: suppliers.map((x) => ({ value: x.id, label: x.name })) },
                { name: "party_name", label: "Or pay to", placeholder: "When it is not a supplier" },
                ...common,
                { name: "issue_date", label: "Given on", type: "date", required: true },
                { name: "account_id", label: "Drawn on (bank account)", type: "select", required: true, options: banks },
                { name: "note", label: "Note", type: "textarea", full: true },
              ]} trigger={<Button variant="outline"><Send className="h-4 w-4" />Cheque issued</Button>} />
          </div>
        )}
      </div>
      <Card>
        <ListControls placeholder="Cheque no., name or bank" filters={[
          { name: "direction", label: "Cheques", type: "select", options: [{ value: "received", label: "Received" }, { value: "issued", label: "Issued" }] },
          { name: "status", label: "Status", type: "select", options: [{ value: "open", label: "Not cleared" }, { value: "pending", label: "In hand" }, { value: "deposited", label: "Deposited" }, { value: "cleared", label: "Cleared" }, { value: "bounced", label: "Bounced" }, { value: "cancelled", label: "Cancelled" }] },
          { name: "due", label: "Due", type: "select", options: [{ value: "week", label: "In the next 7 days" }, { value: "overdue", label: "Past due date" }] },
        ]} />
        {r.rows.length === 0 ? <EmptyState icon={FileCheck2} title="No cheques found" description="Record cheques you receive from customers or give to suppliers." /> : (
          <Table>
            <thead><tr><Th>Cheque</Th><Th>From / to</Th><Th>Due</Th><Th align="right">Amount</Th><Th>Status</Th><Th>Bank account</Th><Th /></tr></thead>
            <tbody>
              {r.rows.map((c) => {
                const open = c.status === "pending" || c.status === "deposited";
                const overdue = open && c.due_date < r.today;
                const st = STATUS[c.status as string];
                return (
                  <tr key={c.id} className="align-top hover:bg-surface-2/60" data-testid="cheque-row">
                    <Td><span className="font-mono font-medium">{c.cheque_no}</span><span className="block text-xs text-muted">{c.bank_name || "—"} · {c.direction === "received" ? "Received" : "Issued"}</span></Td>
                    <Td>{c.customer_id ? <Link href={`/customers/${c.customer_id}`} className="text-brand hover:underline">{c.party_name}</Link> : c.supplier_id ? <Link href={`/suppliers/${c.supplier_id}`} className="text-brand hover:underline">{c.party_name}</Link> : c.party_name}
                      <span className="block text-xs text-muted">{c.direction === "received" ? "Received" : "Given"} <D v={c.issue_date} /></span></Td>
                    <Td className={overdue ? "font-medium text-danger" : ""}><D v={c.due_date} />{overdue && <span className="block text-xs">Past due</span>}</Td>
                    <Td align="right" className="font-semibold"><M v={c.amount} /></Td>
                    <Td><Badge tone={st.tone} icon={false}>{st.label}</Badge>
                      {c.status === "cleared" && c.cleared_on && <span className="block text-xs text-muted"><D v={c.cleared_on} /></span>}
                      {c.status === "bounced" && <span className="block max-w-48 text-xs text-danger">{c.bounce_reason}</span>}</Td>
                    <Td className="text-muted">{c.account_name ?? "—"}</Td>
                    <Td align="right">
                      {manage && open && (
                        <div className="flex justify-end gap-1">
                          {c.direction === "received" && c.status === "pending" && (
                            <EntityForm title={`Deposit cheque ${c.cheque_no}`} endpoint={`/api/v1/finance/cheques/${c.id}/action`} hidden={{ action: "deposit" }} submitLabel="Deposited" size="sm" successMessage="Marked as deposited"
                              initial={{ date: today, account_id: c.account_id ?? banks[0]?.value }}
                              fields={[{ name: "account_id", label: "Bank account", type: "select", required: true, options: banks, full: true }, { name: "date", label: "Deposited on", type: "date", full: true }]}
                              trigger={<Button variant="ghost" size="sm" title="Deposited in the bank"><Landmark className="h-4 w-4" /><span className="hidden 2xl:inline">Deposit</span></Button>} />
                          )}
                          <EntityForm title={`Cheque ${c.cheque_no} cleared`} description={c.direction === "received" ? "The money is in the bank." : "The money left the bank."} endpoint={`/api/v1/finance/cheques/${c.id}/action`}
                            hidden={{ action: "clear" }} submitLabel="Mark cleared" size="sm" successMessage="Cheque cleared" initial={{ date: today, account_id: c.account_id ?? banks[0]?.value }}
                            fields={[{ name: "account_id", label: "Bank account", type: "select", required: true, options: banks, full: true }, { name: "date", label: "Cleared on", type: "date", full: true }]}
                            trigger={<Button variant="ghost" size="sm" className="text-success" title="Cleared" data-testid="cheque-clear"><Check className="h-4 w-4" /><span className="hidden 2xl:inline">Cleared</span></Button>} />
                          <EntityForm title={`Cheque ${c.cheque_no} bounced`} description="No money moves. A customer still owes the amount." endpoint={`/api/v1/finance/cheques/${c.id}/action`}
                            hidden={{ action: "bounce" }} submitLabel="Mark bounced" size="sm" successMessage="Marked as bounced" initial={{ date: today }}
                            fields={[{ name: "reason", label: "Reason", required: true, placeholder: "e.g. Insufficient funds", full: true }, { name: "date", label: "Returned on", type: "date", full: true }]}
                            trigger={<Button variant="ghost" size="sm" className="text-danger" title="Bounced"><Ban className="h-4 w-4" /><span className="hidden 2xl:inline">Bounced</span></Button>} />
                          <EntityForm title={`Cancel cheque ${c.cheque_no}?`} description="For a cheque given back or torn up." endpoint={`/api/v1/finance/cheques/${c.id}/action`}
                            hidden={{ action: "cancel" }} submitLabel="Cancel cheque" size="sm" successMessage="Cheque cancelled"
                            fields={[{ name: "reason", label: "Reason", full: true }]}
                            trigger={<Button variant="ghost" size="icon-sm" title="Cancel" aria-label={`Cancel cheque ${c.cheque_no}`}><X className="h-4 w-4" /></Button>} />
                        </div>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={r.total} basePath="/finance/cheques" params={sp} />
      </Card>
    </div>
  );
}
