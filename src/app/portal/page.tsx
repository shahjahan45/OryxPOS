import { redirect } from "next/navigation";
import { FileText, Receipt, Wallet, CreditCard } from "lucide-react";
import { sql } from "@/server/db";
import { getCurrentUser } from "@/server/request";
import { getT } from "@/server/settings";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/badge";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { M, DT } from "@/components/shared/fmt";

export const metadata = { title: "My account" };

export default async function PortalPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await getCurrentUser();
  if (!user?.customerId) redirect("/login");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp, 15);
  const cid = user.customerId;
  const [[c], sales, [{ total, spent }]] = await Promise.all([
    sql`select name, code, balance, credit_limit from customers where id = ${cid}`,
    sql`select s.id, s.invoice_no, s.created_at, s.grand_total, s.balance_due, s.status, s.payment_status, b.name as branch,
          (select count(*)::int from sale_items i where i.sale_id = s.id) as items
        from sales s join branches b on b.id = s.branch_id where s.customer_id = ${cid} order by s.created_at desc limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total, coalesce(sum(grand_total) filter (where status = 'completed'),0) as spent from sales where customer_id = ${cid}`,
  ]);
  const balance = Number(c.balance);
  const t = await getT();
  return (
    <>
      <h1 className="text-[22px] font-semibold tracking-tight text-ink">{t("portal.hello", { name: c.name as string })}</h1>
      <p className="mb-5 text-[13px] text-muted">{t("portal.account_no", { code: c.code as string })}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={balance > 0 ? t("portal.you_owe") : balance < 0 ? t("portal.credit_in_favour") : t("portal.balance")} value={<M v={Math.abs(balance)} />} icon={Wallet} tone={balance > 0 ? "warning" : "success"} />
        <Stat label={t("portal.credit_limit")} value={Number(c.credit_limit) > 0 ? <M v={c.credit_limit as number} /> : t("portal.none")} icon={CreditCard} tone="info" />
        <Stat label={t("portal.total_purchases")} value={<M v={spent as number} />} sub={t("portal.receipts", { n: total })} icon={Receipt} />
      </div>
      <Card className="mt-5">
        <CardHeader title={t("portal.purchases")} action={
          <a href={`/print/statement/customer/${cid}`} target="_blank" rel="noopener" className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-ctl)] border border-line-strong px-3 text-[13px] font-medium text-ink hover:bg-surface-2"><FileText className="h-4 w-4" />{t("portal.statement")}</a>
        } />
        {sales.length === 0 ? <EmptyState icon={Receipt} title={t("portal.no_purchases")} /> : (
          <Table>
            <thead><tr><Th>{t("portal.receipt")}</Th><Th>{t("portal.date")}</Th><Th>{t("portal.store")}</Th><Th>{t("portal.status")}</Th><Th align="right">{t("portal.total")}</Th><Th align="right">{t("portal.due")}</Th></tr></thead>
            <tbody>
              {sales.map((s) => (
                <tr key={s.id as number} className="hover:bg-surface-2/60">
                  <Td><a href={`/print/sales/${s.id}?format=a4`} target="_blank" rel="noopener" className="font-medium text-brand hover:underline">{s.invoice_no as string}</a><p className="text-xs text-muted">{t("portal.items", { n: s.items as number })}</p></Td>
                  <Td className="text-muted"><DT v={s.created_at as string} /></Td>
                  <Td>{s.branch as string}</Td>
                  <Td><StatusBadge status={s.status === "voided" ? "voided" : (s.payment_status as string)} /></Td>
                  <Td align="right"><M v={s.grand_total as number} /></Td>
                  <Td align="right">{Number(s.balance_due) > 0 ? <M v={s.balance_due as number} className="text-warning" /> : <span className="text-muted">—</span>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total as number} basePath="/portal" params={sp} />
      </Card>
    </>
  );
}
