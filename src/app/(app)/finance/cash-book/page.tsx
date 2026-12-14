import Link from "next/link";
import { BookOpen, FileSpreadsheet } from "lucide-react";
import { pageCtx } from "@/server/request";
import { businessToday, getSettings } from "@/server/settings";
import { cashBook, listAccounts } from "@/server/services/finance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { PeriodFilter } from "@/components/shared/period-filter";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination } from "@/components/shared/pagination";
import { M, D } from "@/components/shared/fmt";
import { PrintReportButton } from "../../reports/[key]/controls";
import { cn } from "@/lib/utils";
import { KIND_LABEL } from "../labels";

export const metadata = { title: "Cash book" };


function link(r: { source: string; source_id: number; kind: string }) {
  if (r.source === "sale" || r.source === "return") return `/sales/${r.source_id}`;
  if (r.source === "customer") return `/customers/${r.source_id}`;
  if (r.source === "supplier") return `/suppliers/${r.source_id}`;
  if (r.source === "expense") return "/expenses";
  if (r.kind === "other_income") return "/finance/income";
  if (r.kind === "owner_capital" || r.kind === "owner_drawing") return "/finance/owner";
  if (r.kind === "cheque") return "/finance/cheques";
  if (r.kind === "asset_purchase" || r.kind === "asset_sale") return "/finance/assets";
  return null;
}

/** v1.7: the cash book of one account: opening balance, every movement with a running balance, closing balance. */
export default async function CashBookPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("accounts.view");
  const sp = await searchParams;
  const today = businessToday(await getSettings());
  const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const from = valid(sp.from) ?? today.slice(0, 8) + "01";
  const to = valid(sp.to) ?? today;
  const accounts = await listAccounts(ctx);
  const account = accounts.find((a) => a.id === Number(sp.account)) ?? accounts.find((a) => a.is_active) ?? null;
  if (!account) return <EmptyState icon={BookOpen} title="No accounts yet" description="Add a cash or bank account under Accounts." />;
  const page = Math.max(1, Number(sp.page) || 1);
  const r = await cashBook(ctx, { account_id: account.id, from, to, kind: sp.kind || null, q: sp.q || null, page, per: 100 });
  const qs = new URLSearchParams(Object.entries({ account_id: String(account.id), from, to, kind: sp.kind, q: sp.q }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="space-y-4">
      <nav className="no-print flex flex-wrap gap-1.5" aria-label="Accounts">
        {accounts.map((a) => (
          <Link key={a.id} href={`/finance/cash-book?${new URLSearchParams({ account: String(a.id), from, to }).toString()}`}
            className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors",
              a.id === account.id ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface text-muted hover:text-ink", !a.is_active && "opacity-60")}>
            {a.name}<span className="num text-xs font-normal"><M v={a.balance} /></span>
          </Link>
        ))}
      </nav>
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <PeriodFilter from={from} to={to} showBranch={false} />
        <div className="flex gap-2">
          <a href={`/api/v1/finance/cash-book?${qs}&format=csv`}><Button variant="outline"><FileSpreadsheet className="h-4 w-4" />CSV</Button></a>
          <PrintReportButton />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted">Opening balance · <D v={from} /></p><p className="num text-xl font-semibold"><M v={r.opening} /></p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Money in</p><p className="num text-xl font-semibold text-success">+<M v={r.money_in} /></p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Money out</p><p className="num text-xl font-semibold text-danger">−<M v={r.money_out} /></p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Closing balance · <D v={to} /></p><p className="num text-xl font-semibold">{r.closing === null ? <span className="text-sm font-normal text-muted">Clear the filters to see it</span> : <M v={r.closing} />}</p></Card>
      </div>
      <Card>
        <div className="no-print">
          <ListControls placeholder="Reference, details or name" filters={[{ name: "kind", label: "Type", type: "select", options: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })) }]} />
        </div>
        <h2 className="hidden px-4 pt-2 text-lg font-semibold print:block">Cash book · {account.name} · <D v={from} /> to <D v={to} /></h2>
        {r.rows.length === 0 ? <EmptyState icon={BookOpen} title="No money movements in this period" /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Details</Th><Th>Reference</Th><Th align="right">Money in</Th><Th align="right">Money out</Th>{!r.filtered && <Th align="right">Balance</Th>}</tr></thead>
            <tbody>
              {page === 1 && !r.filtered && (
                <tr className="bg-surface-2/50"><Td><D v={from} /></Td><Td className="font-medium" colSpan={4}>Opening balance</Td><Td align="right" className="font-semibold"><M v={r.opening} /></Td></tr>
              )}
              {r.rows.map((x, i) => {
                const href = link(x);
                return (
                  <tr key={i} className="hover:bg-surface-2/60">
                    <Td className="whitespace-nowrap"><D v={x.entry_date} /></Td>
                    <Td><span className="font-medium">{x.description}</span>{(x.party || x.branch_name) && <span className="block text-xs text-muted">{[x.party, x.branch_name].filter(Boolean).join(" · ")}</span>}</Td>
                    <Td>{href ? <Link href={href} className="font-mono text-xs text-brand hover:underline">{x.reference || "—"}</Link> : <span className="font-mono text-xs">{x.reference || "—"}</span>}</Td>
                    <Td align="right" className="text-success">{x.direction === "in" ? <M v={x.amount} /> : ""}</Td>
                    <Td align="right" className="text-danger">{x.direction === "out" ? <M v={x.amount} /> : ""}</Td>
                    {!r.filtered && <Td align="right" className="font-medium"><M v={x.balance} className={Number(x.balance) < 0 ? "text-danger" : ""} /></Td>}
                  </tr>
                );
              })}
              {!r.filtered && page * r.per >= r.total && (
                <tr className="bg-surface-2/50 font-semibold"><Td><D v={to} /></Td><Td colSpan={2}>Closing balance</Td><Td align="right"><M v={r.money_in} /></Td><Td align="right"><M v={r.money_out} /></Td><Td align="right"><M v={r.closing} /></Td></tr>
              )}
            </tbody>
          </Table>
        )}
        <div className="no-print"><Pagination page={page} perPage={r.per} total={r.total} basePath="/finance/cash-book" params={{ ...sp, account: String(account.id), from, to }} /></div>
      </Card>
    </div>
  );
}
