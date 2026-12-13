import Link from "next/link";
import { Search, Receipt, Package, Users, Building2, Truck } from "lucide-react";
import { globalSearch } from "@/server/services/search";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { M, DT } from "@/components/shared/fmt";
import { SearchBox } from "./search-box";

export const metadata = { title: "Search" };

type Row = Record<string, unknown>;

function Section({ title, icon: Icon, rows, render }: { title: string; icon: React.ComponentType<{ className?: string }>; rows: Row[]; render: (r: Row) => { href: string; main: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode } }) {
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><Icon className="h-4 w-4 text-brand" />{title}<span className="text-xs font-normal text-muted">{rows.length}{rows.length === 10 ? "+" : ""}</span></span>} />
      <ul className="divide-y divide-line">
        {rows.map((r, i) => {
          const x = render(r);
          return (
            <li key={i}>
              <Link href={x.href} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-surface-2/60">
                <div className="min-w-0"><p className="truncate text-sm font-medium text-ink">{x.main}</p>{x.sub && <p className="truncate text-xs text-muted">{x.sub}</p>}</div>
                {x.right && <div className="shrink-0 text-right text-[13px]">{x.right}</div>}
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const u = ctx.user;
  const { sales, products, customers, suppliers, purchases } = await globalSearch(ctx, q);
  const none = q.length >= 2 && ![sales, products, customers, suppliers, purchases].some((x) => x.length);
  return (
    <>
      <PageHeader title="Search" description="Find invoices, products, customers, suppliers and purchases in the current branch." />
      <SearchBox initial={q} />
      {q.length < 2 ? <Card><EmptyState icon={Search} title="Type at least 2 characters" description="Search by invoice number, product name, SKU or barcode, customer name or phone." /></Card>
        : none ? <Card><EmptyState icon={Search} title={`Nothing found for “${q}”`} description="Check the spelling, or try a shorter search." /></Card> : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Sales" icon={Receipt} rows={sales} render={(r) => ({ href: `/sales/${r.id}`, main: r.invoice_no as string, sub: <>{r.customer as string} · <DT v={r.created_at as string} /></>, right: <><M v={r.grand_total as number} /><div className="mt-0.5"><StatusBadge status={r.status === "voided" ? "voided" : (r.payment_status as string)} /></div></> })} />
          <Section title="Products" icon={Package} rows={products} render={(r) => ({ href: `/products/${r.id}`, main: r.name as string, sub: `${r.sku}${r.barcode ? ` · ${r.barcode}` : ""}`, right: <><M v={r.selling_price as number} /><p className="text-xs text-muted">{Number(r.qty)} in stock</p></> })} />
          <Section title="Customers" icon={Users} rows={customers} render={(r) => ({ href: `/customers/${r.id}`, main: r.name as string, sub: [r.code, r.phone, r.email].filter(Boolean).join(" · "), right: Number(r.balance) > 0 ? <><p className="text-xs text-muted">Owes</p><M v={r.balance as number} /></> : undefined })} />
          <Section title="Suppliers" icon={Building2} rows={suppliers} render={(r) => ({ href: `/suppliers/${r.id}`, main: r.name as string, sub: [r.code, r.phone].filter(Boolean).join(" · "), right: Number(r.balance) > 0 ? <><p className="text-xs text-muted">You owe</p><M v={r.balance as number} /></> : undefined })} />
          <Section title="Purchases" icon={Truck} rows={purchases} render={(r) => ({ href: `/purchases/${r.id}`, main: r.ref_no as string, sub: `${r.supplier}${r.supplier_invoice_no ? ` · ${r.supplier_invoice_no}` : ""}`, right: <M v={r.grand_total as number} /> })} />
        </div>
      )}
    </>
  );
}
