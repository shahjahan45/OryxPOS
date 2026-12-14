import Link from "next/link";
import { Users, Plus } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { EntityForm } from "@/components/shared/entity-form";
import { M } from "@/components/shared/fmt";
import { listPriceLevels } from "@/server/services/price-levels";
import { customerFields } from "./fields";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("customers.view");
  const priceLevels = await listPriceLevels(true);
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const where = sql`c.deleted_at is null
    ${q ? sql`and (c.name ilike ${like} or c.phone ilike ${like} or c.email ilike ${like} or c.code ilike ${like})` : sql``}
    ${sp.balance === "owing" ? sql`and c.balance > 0` : sp.balance === "credit" ? sql`and c.balance < 0` : sql``}
    ${sp.status === "inactive" ? sql`and not c.is_active` : sp.status === "active" ? sql`and c.is_active` : sql``}`;
  const [rows, [{ total }]] = await Promise.all([
    sql`select c.*, (select count(*)::int from sales s where s.customer_id = c.id and s.status = 'completed') as invoices,
          (select max(created_at) from sales s where s.customer_id = c.id) as last_sale
        from customers c where ${where} order by c.is_walk_in desc, c.name limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from customers c where ${where}`,
  ]);
  const canCreate = can(ctx.user, "customers.create", ) || can(ctx.user, "customers.manage");
  return (
    <>
      <PageHeader title="Customers" description="Profiles, balances, credit limits and statements."
        actions={canCreate && <EntityForm title="New customer" endpoint="/api/v1/resources/customers" fields={customerFields(true, priceLevels)} size="lg" initial={{ type: "individual", is_active: true, credit_limit: 0 }} trigger={<Button><Plus className="h-4 w-4" />New customer</Button>} successMessage="Customer created" />} />
      <Card>
        <ListControls placeholder="Name, phone, email or code" filters={[
          { name: "balance", label: "Balance", type: "select", options: [{ value: "owing", label: "Owes money" }, { value: "credit", label: "Has credit" }] },
          { name: "status", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
        ]}>
          {can(ctx.user, "reports.export") && <a href={"/api/v1/reports/receivables?format=csv"} download className="text-[13px] text-brand hover:underline">Export receivables (CSV)</a>}
        </ListControls>
        {rows.length === 0 ? <EmptyState icon={Users} title="No customers found" /> : (
          <Table>
            <thead><tr><Th>Customer</Th><Th>Phone</Th><Th align="right">Invoices</Th><Th align="right">Credit limit</Th><Th align="right">Balance</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2/60">
                  <Td>{c.is_walk_in ? <span className="font-medium">{c.name}</span> : <Link href={`/customers/${c.id}`} className="font-medium hover:text-brand hover:underline">{c.name}</Link>}<div className="text-xs text-muted">{c.code}{c.email ? ` · ${c.email}` : ""}</div></Td>
                  <Td className="text-muted">{c.phone ?? "—"}</Td>
                  <Td align="right">{c.invoices}</Td>
                  <Td align="right">{Number(c.credit_limit) > 0 ? <M v={c.credit_limit} /> : "—"}</Td>
                  <Td align="right" className={Number(c.balance) > 0 ? "font-medium text-warning" : Number(c.balance) < 0 ? "text-success" : ""}><M v={c.balance} /></Td>
                  <Td>{c.is_walk_in ? <Badge tone="info">Default</Badge> : c.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total} basePath="/customers" params={sp} />
      </Card>
    </>
  );
}
