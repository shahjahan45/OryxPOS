import Link from "next/link";
import { Badge } from "@/components/ui/badge";

/** Status of a quotation; an open one past its date shows as expired. */
export function QuoteStatus({ status, validUntil, invoiceNo, saleId, today }: { status: string; validUntil?: string | null; invoiceNo?: string | null; saleId?: number | string | null; today?: string }) {
  const day = today ?? new Date().toISOString().slice(0, 10);
  if (status === "converted") return (
    <span className="inline-flex flex-wrap items-center gap-1.5"><Badge tone="success" icon={false}>Invoiced</Badge>
      {invoiceNo && saleId && <Link href={`/sales/${saleId}`} className="font-mono text-xs text-brand hover:underline">{invoiceNo}</Link>}</span>
  );
  if (status === "cancelled") return <Badge tone="neutral" icon={false}>Cancelled</Badge>;
  if (status === "open" && validUntil && validUntil < day) return <Badge tone="warning" icon={false}>Expired</Badge>;
  return status === "accepted" ? <Badge tone="info" icon={false}>Accepted</Badge> : <Badge tone="brand" icon={false}>Open</Badge>;
}
