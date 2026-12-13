import * as React from "react";
import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, actions, crumbs }: {
  title: string; description?: React.ReactNode; actions?: React.ReactNode; crumbs?: { label: string; href?: string }[];
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-[13px] text-muted">
            {crumbs.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {c.href ? <Link href={c.href} className="hover:text-ink hover:underline">{c.label}</Link> : <span>{c.label}</span>}
                {i < crumbs.length - 1 && <ChevronRight className="h-3.5 w-3.5" />}
              </span>
            ))}
          </nav>
        )}
        <h1 className="truncate text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }: {
  icon: LucideIcon; title: string; description?: string; action?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <p className="font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden style={style} className={cn("skeleton rounded-md", className)} />;
}

export function Table({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("scroll-thin relative w-full overflow-x-auto", className)}>
      <table className="w-full min-w-max border-collapse text-sm">{children}</table>
    </div>
  );
}
export const Th = ({ className, children, align }: { className?: string; children?: React.ReactNode; align?: "right" | "center" }) => (
  <th className={cn("sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-surface-2/95 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted backdrop-blur", align === "right" && "text-right", align === "center" && "text-center", className)}>{children}</th>
);
export const Td = ({ className, children, align, colSpan }: { className?: string; children?: React.ReactNode; align?: "right" | "center"; colSpan?: number }) => (
  <td colSpan={colSpan} className={cn("border-b border-line px-4 py-2.5 align-middle", align === "right" && "text-right num", align === "center" && "text-center", className)}>{children}</td>
);

export function Stat({ label, value, sub, icon: Icon, tone = "brand", href }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: LucideIcon; tone?: "brand" | "success" | "warning" | "danger" | "info"; href?: string;
}) {
  const toneCls = { brand: "bg-brand-soft text-brand", success: "bg-success-soft text-success", warning: "bg-warning-soft text-warning", danger: "bg-danger-soft text-danger", info: "bg-info-soft text-info" }[tone];
  const inner = (
    <div className="flex h-full items-start gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong">
      {Icon && <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", toneCls)}><Icon className="h-[18px] w-[18px]" aria-hidden /></div>}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-muted">{label}</p>
        <p className="num mt-0.5 truncate text-xl font-semibold text-ink">{value}</p>
        {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
      </div>
    </div>
  );
  return href ? <Link href={href} className="lift block h-full rounded-[var(--radius-card)] focus-visible:outline-2">{inner}</Link> : inner;
}
