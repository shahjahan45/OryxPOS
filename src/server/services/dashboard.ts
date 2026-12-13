import { getSettings } from "../settings";
import { sql } from "../db";
import { can, type Ctx } from "../auth";
import type { ReportParams } from "./reports";

const ids = (p: ReportParams) => sql(p.branchIds.length ? p.branchIds : [0]);
const inRange = (col: string, p: { from: string; to: string; tz: string }) =>
  sql`(${sql.unsafe(col)} at time zone ${p.tz})::date between ${p.from}::date and ${p.to}::date`;

function previousRange(from: string, to: string) {
  const f = new Date(from + "T00:00:00Z");
  const t = new Date(to + "T00:00:00Z");
  const days = Math.round((t.getTime() - f.getTime()) / 86400000) + 1;
  const pt = new Date(f.getTime() - 86400000);
  const pf = new Date(pt.getTime() - (days - 1) * 86400000);
  return { from: pf.toISOString().slice(0, 10), to: pt.toISOString().slice(0, 10) };
}

async function salesFigures(p: ReportParams, range: { from: string; to: string }, cashierId?: number) {
  const r = { ...p, ...range };
  const own = cashierId ? sql`and (cashier_id = ${cashierId} or salesperson_id = ${cashierId})` : sql``;
  const [s] = await sql`
    select count(*)::int as count, coalesce(sum(grand_total),0) as total, coalesce(sum(grand_total - tax_total),0) as revenue,
      coalesce(sum(cost_total),0) as cogs, coalesce(sum(discount_total),0) as discounts, count(distinct customer_id)::int as customers
    from sales where status = 'completed' and branch_id in ${ids(p)} and ${inRange("created_at", r)} ${own}`;
  const [ret] = await sql`
    select coalesce(sum(r.total),0) as total, coalesce(sum(r.net_total),0) as net,
      coalesce(sum((select coalesce(sum(qty*unit_cost),0) from sale_return_items i where i.return_id = r.id and i.restock)),0) as cost_back
    from sale_returns r where r.branch_id in ${ids(p)} and ${inRange("r.created_at", r)} ${cashierId ? sql`and r.user_id = ${cashierId}` : sql``}`;
  const [exp] = await sql`select coalesce(sum(amount),0) as total from expenses where status='active' and branch_id in ${ids(p)} and expense_date between ${r.from}::date and ${r.to}::date`;
  const [pur] = await sql`select coalesce(sum(grand_total),0) as total from purchases where branch_id in ${ids(p)} and purchase_date between ${r.from}::date and ${r.to}::date`;
  const revenue = Number(s.revenue) - Number(ret.net);
  const gross = revenue - (Number(s.cogs) - Number(ret.cost_back));
  return {
    sales: Number(s.total), count: s.count as number, revenue, gross, net: gross - Number(exp.total),
    expenses: Number(exp.total), purchases: Number(pur.total), returns: Number(ret.total),
    aov: s.count ? Number(s.total) / s.count : 0, customers: s.customers as number, discounts: Number(s.discounts),
  };
}

export async function dashboard(ctx: Ctx, p: ReportParams) {
  const ownOnly = !can(ctx.user, "sales.view") && !can(ctx.user, "reports.sales");
  const cashier = ownOnly ? ctx.user.id : undefined;
  const prev = previousRange(p.from, p.to);
  const [cur, before] = await Promise.all([salesFigures(p, p, cashier), salesFigures(p, prev, cashier)]);
  const own = cashier ? sql`and (s.cashier_id = ${cashier} or s.salesperson_id = ${cashier})` : sql``;

  const trend = await sql`
    select to_char(d, 'YYYY-MM-DD') as date, coalesce(x.total,0) as total, coalesce(x.count,0) as count
    from generate_series(${p.from}::date, ${p.to}::date, interval '1 day') d
    left join (select (created_at at time zone ${p.tz})::date as day, sum(grand_total) as total, count(*)::int as count
      from sales s where status='completed' and branch_id in ${ids(p)} and ${inRange("created_at", p)} ${own} group by 1) x on x.day = d::date
    order by d`;
  const byMethod = await sql`
    select pm.name, coalesce(sum(sp.amount),0) as amount from sale_payments sp join sales s on s.id = sp.sale_id join payment_methods pm on pm.id = sp.method_id
    where s.status='completed' and s.branch_id in ${ids(p)} and ${inRange("sp.created_at", p)} ${own} group by pm.name, pm.sort_order order by pm.sort_order`;
  const [credit] = await sql`select coalesce(sum(balance_due),0) as amount from sales s where status='completed' and branch_id in ${ids(p)} and ${inRange("created_at", p)} ${own}`;
  const topProducts = await sql`
    select si.name, sum(si.qty - si.returned_qty) as qty, sum(si.line_total * (si.qty - si.returned_qty) / si.qty) as total
    from sale_items si join sales s on s.id = si.sale_id where s.status='completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} ${own}
    group by si.name order by total desc limit 5`;
  const byCategory = await sql`
    select coalesce(c.name,'Uncategorised') as name, sum(si.line_total * (si.qty - si.returned_qty) / si.qty) as total
    from sale_items si join sales s on s.id = si.sale_id join products pr on pr.id = si.product_id left join categories c on c.id = pr.category_id
    where s.status='completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} ${own} group by 1 order by total desc limit 6`;
  const topCashiers = ownOnly ? [] : await sql`
    select u.name, count(*)::int as count, sum(s.grand_total) as total from sales s join users u on u.id = coalesce(s.salesperson_id, s.cashier_id)
    where s.status='completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} group by u.name order by total desc limit 5`;
  const topCustomers = ownOnly ? [] : await sql`
    select c.name, count(*)::int as count, sum(s.grand_total) as total from sales s join customers c on c.id = s.customer_id
    where s.status='completed' and not c.is_walk_in and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} group by c.name order by total desc limit 5`;

  const stock = can(ctx.user, "inventory.view") || can(ctx.user, "products.view")
    ? await sql`
      select pr.id, pr.name, pr.sku, b.name as branch, coalesce(sl.quantity,0) as qty, coalesce(sl.min_quantity, pr.min_stock) as min_stock
      from products pr cross join branches b left join stock_levels sl on sl.product_id = pr.id and sl.branch_id = b.id
      where pr.deleted_at is null and pr.is_active and pr.track_stock and b.deleted_at is null and b.id in ${ids(p)}
        and coalesce(sl.quantity,0) <= coalesce(sl.min_quantity, pr.min_stock)
      order by coalesce(sl.quantity,0), pr.name limit 200`
    : [];
  const [pendingTransfers] = await sql`select count(*)::int as n from stock_transfers where status = 'sent' and to_branch_id in ${ids(p)}`;
  const settingsNow = await getSettings();
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: settingsNow.business.timezone || "UTC" });
  const [expiry] = await sql`select count(*) filter (where expiry_date < ${todayStr}::date)::int as expired,
      count(*) filter (where expiry_date >= ${todayStr}::date and expiry_date <= ${todayStr}::date + ${settingsNow.inventory.near_expiry_days ?? 30}::int)::int as expiring
    from product_batches where quantity > 0 and expiry_date is not null and branch_id in ${ids(p)}`;
  const [recv] = await sql`select coalesce(sum(balance),0) as amount from customers where deleted_at is null and balance > 0`;
  const [pay] = await sql`select coalesce(sum(balance),0) as amount from suppliers where deleted_at is null and balance > 0`;
  const openRegisters = await sql`
    select rs.id, r.name as register, u.name as user, rs.opened_at, rs.opening_float,
      rs.opening_float + coalesce((select sum(sp.amount) from sale_payments sp join payment_methods pm on pm.id = sp.method_id join sales s on s.id = sp.sale_id where sp.session_id = rs.id and pm.type='cash' and s.status='completed'),0)
      + coalesce((select sum(case when type='in' then amount else -amount end) from cash_movements where session_id = rs.id),0)
      - coalesce((select sum(r2.refund_amount) from sale_returns r2 join payment_methods pm on pm.id = r2.refund_method_id where r2.session_id = rs.id and pm.type='cash'),0) as cash
    from register_sessions rs join registers r on r.id = rs.register_id join users u on u.id = rs.user_id
    where rs.status = 'open' and rs.branch_id in ${ids(p)} ${ownOnly ? sql`and rs.user_id = ${ctx.user.id}` : sql``} order by rs.opened_at`;
  const recent = await sql`
    select s.id, s.invoice_no, s.created_at, s.grand_total, s.payment_status, s.status, c.name as customer
    from sales s join customers c on c.id = s.customer_id where s.branch_id in ${ids(p)} ${own} order by s.created_at desc limit 8`;

  return {
    ownOnly, cur, prev: before, prevRange: prev, trend, byMethod, credit: Number(credit.amount), topProducts, byCategory, topCashiers, topCustomers,
    lowStock: stock.filter((s) => Number(s.qty) > 0), outOfStock: stock.filter((s) => Number(s.qty) <= 0),
    pendingTransfers: pendingTransfers.n as number, expiredBatches: expiry.expired as number, expiringBatches: expiry.expiring as number,
    nearExpiryDays: settingsNow.inventory.near_expiry_days ?? 30, receivables: Number(recv.amount), payables: Number(pay.amount),
    openRegisters, recent,
  };
}
