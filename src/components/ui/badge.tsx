import { CheckCircle2, CircleDashed, AlertTriangle, XCircle, Info, Ban, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { titleCase } from "@/lib/format";

const tones = {
  success: "bg-success-soft text-success ring-success/20",
  warning: "bg-warning-soft text-warning ring-warning/25",
  danger: "bg-danger-soft text-danger ring-danger/20",
  info: "bg-info-soft text-info ring-info/20",
  neutral: "bg-surface-2 text-muted ring-line-strong/60",
  brand: "bg-brand-soft text-brand ring-brand/20",
} as const;
export type Tone = keyof typeof tones;

const icons = { success: CheckCircle2, warning: AlertTriangle, danger: XCircle, info: Info, neutral: CircleDashed, brand: Info } as const;

export function Badge({ tone = "neutral", children, className, icon = true }: { tone?: Tone; children: React.ReactNode; className?: string; icon?: boolean }) {
  const Icon = icons[tone];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone], className)}>
      {icon && <Icon className="h-3 w-3" aria-hidden />}
      {children}
    </span>
  );
}

const statusTone: Record<string, Tone> = {
  paid: "success", completed: "success", received: "success", active: "success", open: "brand", in_stock: "success", closed: "neutral",
  ordered: "info", draft: "neutral", expired: "danger", expiring: "warning",
  partial: "warning", partially_refunded: "warning", sent: "warning", low: "warning", pending: "warning",
  unpaid: "danger", overdue: "danger", voided: "neutral", cancelled: "neutral", refunded: "info", inactive: "neutral", out: "danger",
};

export function StatusBadge({ status }: { status: string }) {
  const t = statusTone[status] ?? "neutral";
  if (status === "voided") {
    return <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-inset ring-line-strong/60"><Ban className="h-3 w-3" />Voided</span>;
  }
  if (status === "refunded" || status === "partially_refunded") {
    return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[t])}><RotateCcw className="h-3 w-3" />{titleCase(status)}</span>;
  }
  return <Badge tone={t}>{titleCase(status)}</Badge>;
}
