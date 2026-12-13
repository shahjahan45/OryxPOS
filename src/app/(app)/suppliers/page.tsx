import Link from "next/link";
import { Building2, Plus } from "lucide-react";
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
import { supplierFields } from "../customers/fields";

export const metadata = { title: "Suppliers" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("suppliers.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const where = sql`s.deleted_at is null ${q ? sql`and (s.name ilike ${like} or s.phone ilike ${like} or s.email ilike ${like} or s.code ilike ${like} or s.contact_person ilike ${like})` : sql``}
    ${sp.balance === "owing" ? sql`and s.balance > 0` : sql``}`;
  const [rows, [{ total }]] = await Promise.all([
    sql`select s.*, (select count(*)::int from purchases p where p.supplier_id = s.id) as purchases from suppliers s where ${where} order by s.name limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from suppliers s where ${where}`,
  ]);
  return (
    <>
      <PageHeader title="Suppliers" description="Supplier profiles, payables and statements."
        actions={can(ctx.user, "suppliers.manage") && <EntityForm title="New supplier" endpoint="/api/v1/resources/suppliers" fields={supplierFields(true)} size="lg" initial={{ is_active: true }} trigger={<Button><Plus className="h-4 w-4" />New supplier</Button>} successMessage="Supplier created" />} />
      <Card>
        <ListControls placeholder="Name, contact, phone or code" filters={[{ name: "balance", label: "Balance", type: "select", options: [{ value: "owing", label: "We owe" }] }]} />
        {rows.length === 0 ? <EmptyState icon={Building2} title="No suppliers found" /> : (
          <Table>
            <thead><tr><Th>Supplier</Th><Th>Contact</Th><Th>Terms</Th><Th align="right">Purchases</Th><Th align="right">Payable</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/suppliers/${s.id}`} className="font-medium hover:text-brand hover:underline">{s.name}</Link><div className="text-xs text-muted">{s.code}</div></Td>
                  <Td className="text-muted">{[s.contact_person, s.phone].filter(Boolean).join(" · ") || "—"}</Td>
                  <Td className="text-muted">{s.payment_terms ?? "—"}</Td>
                  <Td align="right">{s.purchases}</Td>
                  <Td align="right" className={Number(s.balance) > 0 ? "font-medium text-warning" : ""}><M v={s.balance} /></Td>
                  <Td>{s.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total} basePath="/suppliers" params={sp} />
      </Card>
    </>
  );
}
