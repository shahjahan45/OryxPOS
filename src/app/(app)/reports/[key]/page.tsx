import { notFound } from "next/navigation";
import { FileSpreadsheet, FileText, BarChart3 } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getReport, runReport } from "@/server/services/reports";
import { getSettings } from "@/server/settings";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { PeriodFilter } from "@/components/shared/period-filter";
import { ReportOption, ReportSearch, PrintReportButton } from "./controls";
import { M, D, DT } from "@/components/shared/fmt";
import { formatQty, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const MAX_ROWS = 1000;

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  try { return { title: getReport(key).title }; } catch { return { title: "Report" }; }
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { key } = await params;
  let def;
  try { def = getReport(key); } catch { notFound(); }
  const ctx = await pageCtx(def.perm);
  const sp = await searchParams;
  const [r, settings] = await Promise.all([runReport(ctx, key, sp), getSettings()]);
  const branches = ctx.user.branchIds.length;
  const scope = def.noBranch ? "Whole business" : !sp.branch || sp.branch === "current" ? "Current branch" : sp.branch === "all" ? (branches > 1 ? "All my branches" : "All branches") : "Selected branch";
  const qs = new URLSearchParams(Object.entries({ from: r.params.from, to: r.params.to, branch: sp.branch, group: sp.group, q: sp.q }).filter(([, v]) => v) as [string, string][]).toString();
  const rows = r.rows.slice(0, MAX_ROWS);
  const canExport = can(ctx.user, "reports.export");
  const numeric = (t: string) => t === "money" || t === "number" || t === "percent";

  const cell = (type: string, v: unknown) => {
    if (v == null || v === "") return <span className="text-muted">—</span>;
    switch (type) {
      case "money": return <M v={v as number} className={Number(v) < 0 ? "text-danger" : ""} />;
      case "number": return <span className="num">{formatQty(v as number)}</span>;
      case "percent": return <span className="num">{Number(v).toFixed(1)}%</span>;
      case "date": return <D v={v as string} />;
      case "datetime": return <DT v={v as string} />;
      case "badge": return <StatusBadge status={String(v)} />;
      default: return String(v).length > 40 ? <span className="block min-w-48 max-w-xs">{String(v)}</span> : <span>{String(v)}</span>;
    }
  };

  return (
    <>
      <PageHeader title={def.title} description={def.description}
        crumbs={[{ label: "Reports", href: "/reports" }, { label: def.title }]}
        actions={<div className="no-print flex flex-wrap gap-2">
          <PrintReportButton />
          {canExport && <a href={`/api/v1/reports/${key}?${qs}&format=xlsx`} className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2"><FileSpreadsheet className="h-4 w-4" />Excel</a>}
          {canExport && <a href={`/api/v1/reports/${key}?${qs}&format=csv`} className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2"><FileText className="h-4 w-4" />CSV</a>}
        </div>} />

      <div className="no-print mb-4">
        <PeriodFilter from={r.params.from} to={r.params.to} branch={sp.branch} showDates={!!def.usesDates} showBranch={!def.noBranch}
          extra={<>
            {def.options && <ReportOption name={def.options.key} label={def.options.label} values={def.options.values} value={sp[def.options.key] ?? def.options.values[0].value} />}
            {key === "stock-movements" && <ReportSearch value={sp.q ?? ""} />}
          </>} />
      </div>

      {/* Print header */}
      <div className="print-only mb-4">
        <p className="text-lg font-semibold">{settings.business.name}</p>
        <p className="text-base font-medium">{def.title}</p>
        <p className="text-[12px] text-muted">{def.usesDates ? `${formatDate(r.params.from)} – ${formatDate(r.params.to)} · ` : ""}{scope} · Printed {new Date().toLocaleString("en-GB", { timeZone: r.params.tz })}</p>
      </div>

      <Card>
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3 text-[13px] text-muted">
          <span>{def.usesDates ? <>{formatDate(r.params.from)} – {formatDate(r.params.to)} · </> : "As of now · "}{scope}</span>
          <span>{r.rows.length.toLocaleString()} {r.rows.length === 1 ? "row" : "rows"}{r.rows.length > MAX_ROWS ? ` · showing first ${MAX_ROWS.toLocaleString()}, export for the full list` : ""}</span>
        </div>
        {rows.length === 0 ? <EmptyState icon={BarChart3} title="Nothing to report" description="No records match this period and branch. Try a wider date range." /> : (
          <Table>
            <thead><tr>{r.columns.map((c) => <Th key={c.key} align={numeric(c.type) ? "right" : undefined}>{c.label}</Th>)}</tr></thead>
            <tbody>
              {rows.map((row, i) => row._heading ? (
                <tr key={i} className="bg-surface">
                  <Td className="pt-5 text-[12px] font-semibold uppercase tracking-wide text-muted" colSpan={r.columns.length}>{String(row[r.columns[0].key])}</Td>
                </tr>
              ) : (
                <tr key={i} className={cn("hover:bg-surface-2/60", row._strong ? "bg-surface-2/50 font-semibold" : "", row._total ? "border-t-2 border-line-strong text-[15px]" : "")}>
                  {r.columns.map((c) => <Td key={c.key} align={numeric(c.type) ? "right" : undefined}>{cell(c.type, row[c.key])}</Td>)}
                </tr>
              ))}
            </tbody>
            {Object.keys(r.totals).length > 0 && (
              <tfoot>
                <tr className="bg-surface-2 font-semibold">
                  {r.columns.map((c, i) => (
                    <Td key={c.key} align={numeric(c.type) ? "right" : undefined}>
                      {i === 0 ? "Total" : c.key in r.totals ? (c.type === "money" ? <M v={r.totals[c.key]} /> : <span className="num">{formatQty(r.totals[c.key])}</span>) : ""}
                    </Td>
                  ))}
                </tr>
              </tfoot>
            )}
          </Table>
        )}
      </Card>
    </>
  );
}
