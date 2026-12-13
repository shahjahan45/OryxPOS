import { Receipt, ShoppingBag, CreditCard, AlertTriangle } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { getSettings, businessToday } from "@/server/settings";
import { Stat } from "@/components/ui/misc";
import { formatMoney } from "@/lib/format";
import { QuickAccess, LiveClock } from "./quick-access";

export const metadata = { title: "Home" };

function greeting(tz: string) {
  const h = Number(new Date().toLocaleString("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function HomePage() {
  const ctx = await pageCtx("dashboard.view", "pos.sell");
  const s = await getSettings();
  const tz = s.business.timezone || "UTC";
  const today = businessToday(s);
  const [branch] = await sql`select name from branches where id = ${ctx.branchId}`;
  const showStats = can(ctx.user, "dashboard.view");
  const own = !can(ctx.user, "sales.view") ? sql`and cashier_id = ${ctx.user.id}` : sql``;
  const [stats] = showStats
    ? await sql`select
        (select coalesce(sum(grand_total),0) from sales where status='completed' and branch_id = ${ctx.branchId} and (created_at at time zone ${tz})::date = ${today}::date ${own}) as sales,
        (select count(*)::int from sales where status='completed' and branch_id = ${ctx.branchId} and (created_at at time zone ${tz})::date = ${today}::date ${own}) as count,
        (select count(*)::int from register_sessions where status='open' and branch_id = ${ctx.branchId}) as open_registers,
        (select count(*)::int from stock_levels sl join products p on p.id = sl.product_id
          where sl.branch_id = ${ctx.branchId} and p.track_stock and p.is_active and p.deleted_at is null and sl.quantity <= greatest(coalesce(sl.min_quantity, p.min_stock), 0)) as low_stock`
    : [null];
  const money = (n: unknown) => formatMoney(Number(n), s.currency);
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-orange-500 via-orange-600 to-rose-700 p-6 text-white shadow-pop sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-white/10 blur-2xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-sky-300/20 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-orange-50/90">{greeting(tz)} · {branch?.name ?? ""}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">{ctx.user.name.split(" ")[0]}, welcome to {s.business.name}</h1>
            <p className="mt-1 text-[14px] text-orange-50/90">Pick a task below. Your most used screens appear first.</p>
          </div>
          <LiveClock timezone={tz} />
        </div>
      </section>
      {stats && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Sales today" value={money(stats.sales)} icon={Receipt} tone="brand" href="/sales" />
          <Stat label="Bills today" value={stats.count} icon={ShoppingBag} tone="info" href="/sales" />
          <Stat label="Open registers" value={stats.open_registers} icon={CreditCard} tone="success" href="/registers" />
          <Stat label="Low or out of stock" value={stats.low_stock} icon={AlertTriangle} tone={stats.low_stock > 0 ? "warning" : "success"} href="/inventory?filter=low" />
        </div>
      )}
      <QuickAccess />
    </div>
  );
}
