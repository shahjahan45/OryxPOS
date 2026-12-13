import Link from "next/link";
import { Leaf } from "lucide-react";
import { pageCtx } from "@/server/request";
import { listDigitalReceipts } from "@/server/services/digital-receipts";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, DT } from "@/components/shared/fmt";
import { can } from "@/server/auth";

export const metadata = { title: "Digital bills" };

/** v1.5: digital (WhatsApp) bills sent from this branch, and how much paper they saved. */
export default async function DigitalBillsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("sales.view");
  const sp = await searchParams;
  const { page, perPage } = pageParams(sp);
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const r = await listDigitalReceipts(ctx, { from: date(sp.from), to: date(sp.to), status: sp.status ?? null, search: sp.q ?? null, page, per: perPage });
  const s = r.summary;
  return (
    <>
      <PageHeader title="Digital bills" description="Bills sent to customers on WhatsApp from the current branch." crumbs={[{ label: "Sales", href: "/sales" }, { label: "Digital bills" }]}
        actions={can(ctx.user, "settings.view") && <LinkButton href="/settings/digital-bills" variant="outline">Settings</LinkButton>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted">Digital bills</p><p className="num text-xl font-semibold">{s.bills.toLocaleString()}</p><p className="text-xs text-muted">for {s.sales.toLocaleString()} sales</p></Card>
        <Card className="p-4"><p className="flex items-center gap-1.5 text-xs text-muted"><Leaf className="h-3.5 w-3.5 text-emerald-600" />Paper receipts saved</p><p className="num text-xl font-semibold text-emerald-700 dark:text-emerald-400">{s.paperless.toLocaleString()}</p><p className="text-xs text-muted">sales with no paper receipt printed</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Opened by customers</p><p className="num text-xl font-semibold">{s.views.toLocaleString()}</p><p className="text-xs text-muted">link views (when links are on)</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Failed</p><p className={`num text-xl font-semibold ${s.failed ? "text-danger" : ""}`}>{s.failed.toLocaleString()}</p><p className="text-xs text-muted">automatic sending only</p></Card>
      </div>
      <Card>
        <ListControls placeholder="Invoice no. or mobile number" filters={[
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
          { name: "status", label: "Status", type: "select", options: [{ value: "prepared", label: "WhatsApp opened" }, { value: "sent", label: "Sent automatically" }, { value: "failed", label: "Failed" }] },
        ]} />
        {r.rows.length === 0 ? <EmptyState icon={Leaf} title="No digital bills yet" description="Bills sent on WhatsApp from the POS appear here." /> : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th>Sent</Th><Th>Mobile</Th><Th>By</Th><Th align="right">Total</Th><Th>Status</Th><Th align="right">Views</Th></tr></thead>
            <tbody>
              {r.rows.map((d) => (
                <tr key={d.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/sales/${d.sale_id}`} className="font-mono font-medium text-brand hover:underline">{d.invoice_no}</Link></Td>
                  <Td><DT v={d.created_at} /></Td>
                  <Td className="num">{d.phone_display}</Td>
                  <Td className="text-muted">{d.sent_by}</Td>
                  <Td align="right"><M v={d.grand_total} /></Td>
                  <Td>
                    <Badge tone={d.status === "sent" ? "success" : d.status === "failed" ? "danger" : "neutral"} icon={false}>{d.status === "prepared" ? "WhatsApp opened" : d.status === "sent" ? "Sent" : "Failed"}</Badge>
                    {d.error && <p className="mt-0.5 max-w-xs truncate text-xs text-danger" title={d.error}>{d.error}</p>}
                  </Td>
                  <Td align="right">{d.view_count || <span className="text-muted">—</span>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={r.total} basePath="/sales/digital-bills" params={sp} />
      </Card>
    </>
  );
}
