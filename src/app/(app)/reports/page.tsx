import Link from "next/link";
import { BarChart3, ChevronRight, Coins, Boxes, Truck, Receipt } from "lucide-react";
import { pageCtx } from "@/server/request";
import { visibleReports } from "@/server/services/reports";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card, CardHeader } from "@/components/ui/card";

export const metadata = { title: "Reports" };

const ICONS = { Sales: Receipt, Financial: Coins, Inventory: Boxes, Purchases: Truck } as const;

export default async function ReportsPage() {
  const ctx = await pageCtx("reports.sales", "reports.financial", "reports.inventory", "purchases.view", "registers.view");
  const list = visibleReports(ctx);
  const sections = (["Sales", "Financial", "Inventory", "Purchases"] as const).map((s) => ({ s, items: list.filter((r) => r.section === s) })).filter((x) => x.items.length);
  return (
    <>
      <PageHeader title="Reports" description="Every report can be filtered by date and branch, printed, and exported to Excel or CSV." />
      {!sections.length ? <Card><EmptyState icon={BarChart3} title="No reports available" description="Your role does not include any report permissions." /></Card> : (
        <div className="grid gap-5 lg:grid-cols-2">
          {sections.map(({ s, items }) => {
            const Icon = ICONS[s];
            return (
              <Card key={s}>
                <CardHeader title={<span className="inline-flex items-center gap-2"><Icon className="h-4 w-4 text-brand" aria-hidden />{s}</span>} />
                <ul className="divide-y divide-line">
                  {items.map((r) => (
                    <li key={r.key}>
                      <Link href={`/reports/${r.key}`} className="group flex items-center gap-3 px-5 py-3 hover:bg-surface-2/60">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink group-hover:text-brand">{r.title}</p>
                          <p className="mt-0.5 text-[13px] text-muted">{r.description}</p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
