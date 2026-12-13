import Link from "next/link";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { PerPageSelect } from "./per-page-select";

export const PER_PAGE_OPTIONS = [10, 25, 50, 100] as const;

/** Page numbers to show: always first and last, the current page with its neighbours, gaps as null. */
export function pageWindow(page: number, last: number, around = 1): (number | null)[] {
  const set = new Set<number>([1, last]);
  for (let p = page - around; p <= page + around; p++) if (p >= 1 && p <= last) set.add(p);
  // avoid a lonely gap of one page: show it instead of "…"
  if (page - around - 1 === 2) set.add(2);
  if (page + around + 1 === last - 1) set.add(last - 1);
  const pages = [...set].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  pages.forEach((p, i) => { if (i && p - pages[i - 1] > 1) out.push(null); out.push(p); });
  return out;
}

const btn = "press inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg px-2.5 text-[13px] font-medium transition-colors duration-150";

export function Pagination({ page, perPage, total, basePath, params }: { page: number; perPage: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const last = Math.max(1, Math.ceil(total / perPage));
  const href = (p: number) => {
    const sp = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
    sp.set("page", String(p));
    return `${basePath}?${sp.toString()}`;
  };
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  const to = Math.min(total, page * perPage);
  const nav = (p: number, label: string, children: React.ReactNode, disabled: boolean) => disabled
    ? <span className={cn(btn, "cursor-not-allowed text-muted opacity-40")} aria-hidden>{children}</span>
    : <Link href={href(p)} scroll={false} aria-label={label} className={cn(btn, "text-muted hover:bg-surface-2 hover:text-ink")}>{children}</Link>;
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[13px] text-muted">
      <div className="flex items-center gap-3">
        <span className="num">Showing <strong className="font-semibold text-ink">{from.toLocaleString()}–{to.toLocaleString()}</strong> of <strong className="font-semibold text-ink">{total.toLocaleString()}</strong></span>
        <PerPageSelect value={perPage} options={[...PER_PAGE_OPTIONS]} />
      </div>
      {last > 1 && (
        <div className="flex items-center gap-0.5">
          {nav(1, "First page", <ChevronsLeft className="h-4 w-4" />, page <= 1)}
          {nav(page - 1, "Previous page", <><ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Prev</span></>, page <= 1)}
          <span className="mx-1 hidden items-center gap-0.5 sm:flex">
            {pageWindow(page, last).map((p, i) => p === null
              ? <span key={`g${i}`} className="px-1.5 text-muted" aria-hidden>…</span>
              : p === page
                ? <span key={p} aria-current="page" className={cn(btn, "num bg-brand text-brand-foreground shadow-sm")}>{p}</span>
                : <Link key={p} href={href(p)} scroll={false} aria-label={`Page ${p}`} className={cn(btn, "num text-ink hover:bg-surface-2")}>{p}</Link>)}
          </span>
          <span className="num px-2 sm:hidden">{page} / {last}</span>
          {nav(page + 1, "Next page", <><span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" /></>, page >= last)}
          {nav(last, "Last page", <ChevronsRight className="h-4 w-4" />, page >= last)}
        </div>
      )}
    </nav>
  );
}

/** Page and page size from the query string (?page=, ?per_page=). */
export function pageParams(sp: Record<string, string | undefined>, perPage = 25) {
  const page = Math.max(1, Number(sp.page) || 1);
  const asked = Number(sp.per_page);
  const size = (PER_PAGE_OPTIONS as readonly number[]).includes(asked) ? asked : perPage;
  return { page, perPage: size, offset: (page - 1) * size };
}
