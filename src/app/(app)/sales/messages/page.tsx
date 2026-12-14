import Link from "next/link";
import { Download, MessagesSquare, MessageSquare } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { listMessages } from "@/server/services/messages";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { DT } from "@/components/shared/fmt";
import { MessageBadge, MESSAGE_STATUS } from "@/components/shared/message-badge";
import { WhatsappIcon } from "@/components/pos/digital-bill";
import { displayMobile } from "@/lib/digital-bill";
import { RetryMessageButton } from "./retry-button";

export const metadata = { title: "Communication log" };

const PROVIDER: Record<string, string> = { meta: "WhatsApp API", click: "WhatsApp (click)", textlk: "Text.lk", ooredoo: "Ooredoo" };
const PURPOSE: Record<string, string> = { invoice: "Bill", payment: "Payment", order: "Order", transaction: "Transaction", test: "Test" };

/** v1.6: every WhatsApp and SMS message sent to customers, with filters, export and retry. */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("comms.view");
  const sp = await searchParams;
  const { page, perPage } = pageParams(sp);
  const branchId = sp.branch ? Number(sp.branch) : null;
  const r = await listMessages(ctx, { q: sp.q, from: sp.from, to: sp.to, branch: branchId, channel: sp.channel, status: sp.status, provider: sp.provider, page, per: perPage });
  const branches = await sql<{ id: number; name: string }[]>`select id, name from branches where id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [-1])} and deleted_at is null order by name`;
  const exportQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);
  exportQs.set("format", "csv");
  const s = r.summary;
  const n = (k: string) => (s[k] ?? 0).toLocaleString();
  return (
    <>
      <PageHeader title="Communication log" description="Every bill and notice sent to customers on WhatsApp or by SMS, from your branches." crumbs={[{ label: "Sales", href: "/sales" }, { label: "Communication log" }]}
        actions={<>
          <a href={`/api/v1/messages?${exportQs.toString()}`}><span className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border border-line bg-surface px-4 text-sm font-medium hover:bg-surface-2"><Download className="h-4 w-4" />Export CSV</span></a>
          {can(ctx.user, "settings.view") && <LinkButton href="/settings/communications" variant="outline">Settings</LinkButton>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[["Messages", r.total.toLocaleString(), ""], ["Delivered or read", ((s.delivered ?? 0) + (s.read ?? 0)).toLocaleString(), "text-success"], ["Sent", n("sent"), ""], ["Waiting", ((s.pending ?? 0) + (s.sending ?? 0)).toLocaleString(), ""], ["Failed", n("failed"), s.failed ? "text-danger" : ""]].map(([label, v, tone]) => (
          <Card key={label} className="p-4"><p className="text-xs text-muted">{label}</p><p className={`num text-xl font-semibold ${tone}`}>{v}</p></Card>
        ))}
      </div>
      <Card>
        <ListControls placeholder="Customer, mobile number or invoice" filters={[
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
          { name: "branch", label: "Branch", type: "select", options: branches.map((b) => ({ value: String(b.id), label: b.name })) },
          { name: "channel", label: "Channel", type: "select", options: [{ value: "whatsapp", label: "WhatsApp" }, { value: "sms", label: "SMS" }] },
          { name: "provider", label: "Provider", type: "select", options: Object.entries(PROVIDER).map(([value, label]) => ({ value, label })) },
          { name: "status", label: "Status", type: "select", options: Object.entries(MESSAGE_STATUS).map(([value, v]) => ({ value, label: v.label })) },
        ]} />
        {r.rows.length === 0 ? <EmptyState icon={MessagesSquare} title="No messages found" description="Bills sent from the POS on WhatsApp or by SMS appear here." /> : (
          <Table>
            <thead><tr><Th>Date and time</Th><Th>Customer and mobile</Th><Th>Invoice and branch</Th><Th>Channel</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {r.rows.map((m) => (
                <tr key={m.id} className="hover:bg-surface-2/60" data-testid="message-row">
                  <Td><DT v={m.created_at} /><div className="text-xs text-muted">{PURPOSE[m.purpose] ?? m.purpose}{m.sent_by ? ` · ${m.sent_by}` : ""}</div></Td>
                  <Td><div className="max-w-44 truncate">{m.customer_name ?? "—"}</div><div className="num whitespace-nowrap text-xs text-muted">{displayMobile(m.phone)}</div></Td>
                  <Td>{m.sale_id && m.invoice_no ? <Link href={`/sales/${m.sale_id}`} className="font-mono text-[13px] font-medium text-brand hover:underline">{m.invoice_no}</Link> : <span className="text-muted">—</span>}<div className="max-w-40 truncate text-xs text-muted">{m.branch_name ?? "—"}</div></Td>
                  <Td className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">{m.channel === "whatsapp" ? <WhatsappIcon className="h-3.5 w-3.5 text-[#1faa55]" /> : <MessageSquare className="h-3.5 w-3.5 text-info" />}{m.channel === "whatsapp" ? "WhatsApp" : "SMS"}</span>
                    <div className="text-xs text-muted">{PROVIDER[m.provider] ?? m.provider}</div>
                  </Td>
                  <Td>
                    <MessageBadge status={m.status} />
                    {m.error && <p className="mt-0.5 line-clamp-2 max-w-56 whitespace-normal text-xs text-danger" title={m.error}>{m.error}</p>}
                    {m.attempts > 1 && <p className="text-xs text-muted">{m.attempts} attempts</p>}
                    {m.retry_of && <p className="text-xs text-muted">Retry of #{m.retry_of}</p>}
                  </Td>
                  <Td align="right">{m.status === "failed" && m.provider !== "click" && (m.retried ? <span className="text-xs text-muted">Retried</span> : <RetryMessageButton id={m.id} />)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={r.total} basePath="/sales/messages" params={sp} />
      </Card>
    </>
  );
}
