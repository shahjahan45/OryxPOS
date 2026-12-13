"use client";
import { useApp, useMoney } from "@/components/app/app-context";
import { formatDate, formatDateTime } from "@/lib/format";

export function M({ v, className }: { v: number | string | null | undefined; className?: string }) {
  const f = useMoney();
  return <span className={"num " + (className ?? "")}>{f(v)}</span>;
}
export function DT({ v }: { v: string | Date | null | undefined }) {
  const { timezone } = useApp();
  return <span className="whitespace-nowrap">{formatDateTime(v, timezone)}</span>;
}
export function D({ v }: { v: string | Date | null | undefined }) {
  const { timezone } = useApp();
  return <span className="whitespace-nowrap">{formatDate(v, timezone)}</span>;
}
