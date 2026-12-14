import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { branchOverview } from "@/server/services/branches";
import { PageHeader } from "@/components/ui/misc";
import { BranchesView } from "./branches-view";

export const metadata = { title: "Branches" };
export const dynamic = "force-dynamic";

export default async function BranchesPage() {
  const ctx = await pageCtx("branches.manage", "branches.all");
  const [o, currencies] = await Promise.all([branchOverview(ctx), sql`select code from currencies where is_active order by sort_order, code`]);
  const num = (v: unknown) => Number(v ?? 0);
  return (
    <>
      <PageHeader title="Branches" description="Every branch at a glance: today's and this month's sales, staff, registers and stock alerts." />
      <BranchesView
        branches={o.branches.map((b) => ({
          id: num(b.id), code: String(b.code), name: String(b.name), address: b.address ?? "", phone: b.phone ?? "", email: b.email ?? "", is_active: !!b.is_active,
          manager_name: b.manager_name ?? "", tax_number: b.tax_number ?? "", default_currency: b.default_currency ?? "", country: b.country ?? "", receipt_header: b.receipt_header ?? "", receipt_footer: b.receipt_footer ?? "",
          staff: num(b.staff), registers: num(b.registers), open_registers: num(b.open_registers), printers: num(b.printers),
          today_sales: num(b.today_sales), today_bills: num(b.today_bills), month_sales: num(b.month_sales), month_bills: num(b.month_bills),
          month_expenses: num(b.month_expenses), low_stock: num(b.low_stock),
        }))}
        trend={o.trend.map((t) => ({ branch_id: num(t.branch_id), date: String(t.date), total: num(t.total) }))}
        activeBranchId={ctx.branchId}
        canManage={can(ctx.user, "branches.manage")}
        canStaff={can(ctx.user, "users.manage")}
        currencies={currencies.map((c) => String(c.code))}
      />
    </>
  );
}
