import Link from "next/link";
import { CalendarClock, AlertTriangle, CalendarDays, UserCheck, Phone, MessageCircle } from "lucide-react";
import { pageCtx } from "@/server/request";
import { followupSummary, listFollowups } from "@/server/services/followups";
import { PageHeader, EmptyState, Stat, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { D, DT } from "@/components/shared/fmt";
import { TabsNav } from "@/components/shared/tabs-nav";
import { FollowupActions, FOLLOWUP_KIND_LABEL } from "@/components/customers/followup-bits";
import { cn } from "@/lib/utils";

export const metadata = { title: "Customer follow-ups" };

const SCOPES: Record<string, string> = { "": "All open", overdue: "Overdue", today: "Due today", week: "Next 7 days", mine: "Mine", done: "Done" };

/** v1.7: calls and visits to make, across customers. Done ones form each customer's visit history. */
export default async function FollowupsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("customers.followup");
  const sp = await searchParams;
  const scope = sp.scope && sp.scope in SCOPES ? sp.scope : "";
  const [rows, s] = await Promise.all([
    listFollowups(ctx, scope === "done" ? { status: "done" } : { status: "open", scope: scope || undefined }),
    followupSummary(ctx),
  ]);
  const wa = (phone: string) => `https://wa.me/${phone.replace(/[^\d]/g, "")}`;
  return (
    <>
      <PageHeader title="Customer follow-ups" description="Calls and visits to make. Plan one from a customer's page; when you mark it done, it goes into their visit history."
        crumbs={[{ label: "Customers", href: "/customers" }, { label: "Follow-ups" }]} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Overdue" value={s.overdue} icon={AlertTriangle} tone={s.overdue ? "danger" : "success"} href="/customers/follow-ups?scope=overdue" />
        <Stat label="Due today" value={s.today} icon={CalendarClock} tone={s.today ? "warning" : "success"} href="/customers/follow-ups?scope=today" />
        <Stat label="Next 7 days" value={s.week} icon={CalendarDays} tone="info" href="/customers/follow-ups?scope=week" />
        <Stat label="Assigned to me" value={s.mine} icon={UserCheck} tone="brand" href="/customers/follow-ups?scope=mine" />
      </div>
      <TabsNav tabs={Object.entries(SCOPES).map(([k, label]) => ({ href: k ? `/customers/follow-ups?scope=${k}` : "/customers/follow-ups", label }))} active={scope ? `/customers/follow-ups?scope=${scope}` : "/customers/follow-ups"} />
      <Card>
        {rows.length === 0 ? <EmptyState icon={CalendarClock} title={scope === "done" ? "No finished follow-ups yet" : "Nothing to follow up"} description="Open a customer and choose Follow-up to plan a call or visit." /> : (
          <Table>
            <thead><tr><Th>{scope === "done" ? "Closed" : "Due"}</Th><Th>Customer</Th><Th>About</Th><Th>Type</Th><Th>{scope === "done" ? "By" : "Assigned to"}</Th><Th /></tr></thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className="align-top hover:bg-surface-2/60" data-testid="followup-row">
                  <Td className={cn("whitespace-nowrap", f.overdue && "font-medium text-danger")}>
                    {scope === "done" ? (f.done_at ? <DT v={f.done_at} /> : "—") : f.due_date ? <D v={f.due_date} /> : "—"}
                    {f.overdue && <span className="block text-xs">Overdue</span>}
                  </Td>
                  <Td>
                    <Link href={`/customers/${f.customer_id}`} className="font-medium text-brand hover:underline">{f.customer_name}</Link>
                    {f.customer_phone && (
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                        <a href={`tel:${f.customer_phone}`} className="inline-flex items-center gap-1 hover:text-ink"><Phone className="h-3 w-3" />{f.customer_phone}</a>
                        <a href={wa(f.customer_phone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink" title="Open WhatsApp"><MessageCircle className="h-3 w-3" />WhatsApp</a>
                      </span>
                    )}
                  </Td>
                  <Td className="max-w-md"><span className="font-medium">{f.subject}</span>
                    {(f.outcome || f.note) && <span className="block whitespace-pre-line text-xs text-muted">{f.outcome || f.note}</span>}</Td>
                  <Td><Badge tone={f.status === "cancelled" ? "neutral" : "info"} icon={false}>{f.status === "cancelled" ? "Cancelled" : FOLLOWUP_KIND_LABEL[f.kind] ?? f.kind}</Badge></Td>
                  <Td className="text-muted">{scope === "done" ? f.done_name ?? "—" : f.assigned_name ?? "Anyone"}</Td>
                  <Td align="right"><FollowupActions id={f.id} subject={f.subject} status={f.status} canReopen={!!f.due_date} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
