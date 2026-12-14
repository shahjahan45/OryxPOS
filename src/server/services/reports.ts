import { sql } from "../db";
import { forbidden, notFound } from "../errors";
import { can, type Ctx } from "../auth";
import { getSettings } from "../settings";
import { depreciation, depreciationForPeriod } from "@/lib/domain/depreciation";
import { KIND_LABEL } from "@/lib/domain/ledger-kinds";
import { countRows } from "@/lib/denominations";

export type ColType = "text" | "money" | "number" | "percent" | "date" | "datetime" | "badge";
export interface Column { key: string; label: string; type: ColType; total?: boolean }
export interface ReportParams {
  from: string; to: string; branchIds: number[]; tz: string; group?: string; q?: string;
  /** v1.7: true when the selection is the whole business (all branches, user sees every branch): shared accounts count. */
  whole?: boolean; today?: string;
}
export interface ReportDef {
  key: string;
  title: string;
  description: string;
  section: "Sales" | "Financial" | "Inventory" | "Purchases";
  perm: string;
  options?: { key: string; label: string; values: { value: string; label: string }[] };
  usesDates?: boolean;
  /** v1.7: a position "as of today" for the whole business; no branch or date choice. */
  noBranch?: boolean;
  columns: (p: ReportParams) => Column[];
  run: (p: ReportParams) => Promise<Record<string, unknown>[]>;
}

const ids = (p: ReportParams) => sql(p.branchIds.length ? p.branchIds : [0]);
const localDate = (col: string, p: ReportParams) => sql`(${sql.unsafe(col)} at time zone ${p.tz})::date`;
const inRange = (col: string, p: ReportParams) => sql`${localDate(col, p)} between ${p.from}::date and ${p.to}::date`;

export const REPORTS: ReportDef[] = [
  {
    key: "daily-closing", title: "Daily closing", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "End-of-day figures per branch: bills, sales, discounts, tax, returns, takings by payment type, cash in/out and expenses.",
    columns: () => [
      { key: "day", label: "Date", type: "date" }, { key: "branch", label: "Branch", type: "text" },
      { key: "bills", label: "Bills", type: "number", total: true }, { key: "gross", label: "Gross sales", type: "money", total: true },
      { key: "discounts", label: "Discounts", type: "money", total: true }, { key: "tax", label: "Tax", type: "money", total: true },
      { key: "returns", label: "Returns", type: "money", total: true }, { key: "net", label: "Net sales", type: "money", total: true },
      { key: "cash", label: "Cash", type: "money", total: true }, { key: "card", label: "Card", type: "money", total: true },
      { key: "other", label: "Other payments", type: "money", total: true }, { key: "on_account", label: "On account", type: "money", total: true },
      { key: "cash_in", label: "Cash in", type: "money", total: true }, { key: "cash_out", label: "Cash out", type: "money", total: true },
      { key: "expenses", label: "Expenses", type: "money", total: true },
    ],
    run: async (p) => sql`
      with days as (select d::date as day from generate_series(${p.from}::date, ${p.to}::date, interval '1 day') d),
      br as (select id, name from branches where id in ${ids(p)} and deleted_at is null),
      s as (select branch_id, ${localDate("created_at", p)} as day, count(*)::int as bills, sum(subtotal) as gross, sum(discount_total) as discounts,
              sum(tax_total) as tax, sum(grand_total) as total, sum(balance_due) as on_account
            from sales where status = 'completed' and branch_id in ${ids(p)} and ${inRange("created_at", p)} group by 1, 2),
      pay as (select s.branch_id, ${localDate("sp.created_at", p)} as day,
              sum(sp.amount) filter (where pm.type = 'cash') as cash,
              sum(sp.amount) filter (where pm.type = 'card') as card,
              sum(sp.amount) filter (where pm.type not in ('cash','card','credit')) as other
            from sale_payments sp join sales s on s.id = sp.sale_id join payment_methods pm on pm.id = sp.method_id
            where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("sp.created_at", p)} group by 1, 2),
      r as (select branch_id, ${localDate("created_at", p)} as day, sum(total) as returns from sale_returns where branch_id in ${ids(p)} and ${inRange("created_at", p)} group by 1, 2),
      cm as (select rs.branch_id, ${localDate("cm.created_at", p)} as day, sum(cm.amount) filter (where cm.type = 'in') as cash_in, sum(cm.amount) filter (where cm.type = 'out') as cash_out
            from cash_movements cm join register_sessions rs on rs.id = cm.session_id where rs.branch_id in ${ids(p)} and ${inRange("cm.created_at", p)} group by 1, 2),
      e as (select branch_id, expense_date as day, sum(amount) as expenses from expenses where status = 'active' and branch_id in ${ids(p)} and expense_date between ${p.from}::date and ${p.to}::date group by 1, 2)
      select to_char(days.day, 'YYYY-MM-DD') as day, br.name as branch, coalesce(s.bills,0) as bills, coalesce(s.gross,0) as gross, coalesce(s.discounts,0) as discounts,
        coalesce(s.tax,0) as tax, coalesce(r.returns,0) as returns, coalesce(s.total,0) - coalesce(r.returns,0) as net,
        coalesce(pay.cash,0) as cash, coalesce(pay.card,0) as card, coalesce(pay.other,0) as other, coalesce(s.on_account,0) as on_account,
        coalesce(cm.cash_in,0) as cash_in, coalesce(cm.cash_out,0) as cash_out, coalesce(e.expenses,0) as expenses
      from days cross join br
      left join s on s.branch_id = br.id and s.day = days.day left join pay on pay.branch_id = br.id and pay.day = days.day
      left join r on r.branch_id = br.id and r.day = days.day
      left join cm on cm.branch_id = br.id and cm.day = days.day left join e on e.branch_id = br.id and e.day = days.day
      where coalesce(s.bills,0) + coalesce(r.returns,0) + coalesce(cm.cash_in,0) + coalesce(cm.cash_out,0) + coalesce(e.expenses,0) > 0
      order by days.day desc, br.name`,
  },
  {
    key: "cash-counts", title: "Cash count history", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Notes and coins counted when each register was closed, with the expected cash and the difference. Group by denomination to see the totals.",
    options: { key: "group", label: "Show", values: [{ value: "session", label: "Each closing" }, { value: "denomination", label: "Totals by denomination" }] },
    columns: (p) => p.group === "denomination"
      ? [{ key: "denomination", label: "Note / coin", type: "number" }, { key: "closings", label: "Closings", type: "number" },
         { key: "count", label: "Pieces counted", type: "number", total: true }, { key: "amount", label: "Amount", type: "money", total: true }]
      : [{ key: "closed_at", label: "Closed", type: "datetime" }, { key: "register", label: "Register", type: "text" },
         { key: "cashier", label: "Closed by", type: "text" }, { key: "breakdown", label: "Counted notes and coins", type: "text" },
         { key: "expected_cash", label: "Expected", type: "money", total: true }, { key: "counted_cash", label: "Counted", type: "money", total: true },
         { key: "difference", label: "Over / short", type: "money", total: true }],
    run: async (p) => {
      if (p.group === "denomination") {
        return sql`select d.key::numeric as denomination, count(distinct rs.id)::int as closings, sum(d.value::numeric) as count, sum(d.key::numeric * d.value::numeric) as amount
          from register_sessions rs cross join lateral jsonb_each_text(coalesce(rs.denominations, '{}'::jsonb)) d
          where rs.status = 'closed' and rs.branch_id in ${ids(p)} and ${inRange("rs.closed_at", p)} and d.key ~ '^[0-9]+([.][0-9]+)?$' and d.value ~ '^[0-9]+$'
          group by 1 having sum(d.value::numeric) > 0 order by 1 desc`;
      }
      const rows = await sql`select rs.closed_at, b.name || ' · ' || r.name as register, coalesce(cu.name, u.name) as cashier, rs.denominations,
          rs.expected_cash, rs.counted_cash, rs.difference
        from register_sessions rs join branches b on b.id = rs.branch_id join registers r on r.id = rs.register_id
        join users u on u.id = rs.user_id left join users cu on cu.id = rs.closed_by
        where rs.status = 'closed' and rs.branch_id in ${ids(p)} and ${inRange("rs.closed_at", p)} order by rs.closed_at desc`;
      return rows.map(({ denominations, ...r }) => {
        const parts = countRows(denominations as Record<string, number> | null);
        return { ...r, breakdown: parts.length ? parts.map((x) => `${x.value >= 1 ? x.value : x.value.toFixed(2)} × ${x.count}`).join(", ") : "Total only" };
      });
    },
  },
  {
    key: "shift-summary", title: "Shift summary", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Every register shift: cashier, opening float, takings by payment type, expected and counted cash and the difference.",
    columns: () => [
      { key: "opened_at", label: "Opened", type: "datetime" }, { key: "closed_at", label: "Closed", type: "datetime" },
      { key: "branch", label: "Branch", type: "text" }, { key: "register", label: "Register", type: "text" }, { key: "cashier", label: "Cashier", type: "text" },
      { key: "status", label: "Status", type: "badge" }, { key: "bills", label: "Bills", type: "number", total: true },
      { key: "sales", label: "Sales", type: "money", total: true }, { key: "opening_float", label: "Opening float", type: "money", total: true },
      { key: "cash", label: "Cash taken", type: "money", total: true }, { key: "card", label: "Card", type: "money", total: true },
      { key: "other", label: "Other", type: "money", total: true }, { key: "refunds", label: "Cash refunds", type: "money", total: true },
      { key: "expected_cash", label: "Expected cash", type: "money", total: true }, { key: "counted_cash", label: "Counted", type: "money", total: true },
      { key: "difference", label: "Over / short", type: "money", total: true },
    ],
    run: async (p) => sql`
      select rs.opened_at, rs.closed_at, b.name as branch, r.name as register, u.name as cashier, rs.status, rs.opening_float,
        (select count(*)::int from sales s where s.session_id = rs.id and s.status = 'completed') as bills,
        (select coalesce(sum(grand_total),0) from sales s where s.session_id = rs.id and s.status = 'completed') as sales,
        coalesce((select sum(sp.amount) from sale_payments sp join payment_methods pm on pm.id = sp.method_id join sales s on s.id = sp.sale_id
          where sp.session_id = rs.id and pm.type = 'cash' and s.status = 'completed'), 0) as cash,
        coalesce((select sum(sp.amount) from sale_payments sp join payment_methods pm on pm.id = sp.method_id join sales s on s.id = sp.sale_id
          where sp.session_id = rs.id and pm.type = 'card' and s.status = 'completed'), 0) as card,
        coalesce((select sum(sp.amount) from sale_payments sp join payment_methods pm on pm.id = sp.method_id join sales s on s.id = sp.sale_id
          where sp.session_id = rs.id and pm.type not in ('cash','card','credit') and s.status = 'completed'), 0) as other,
        coalesce((select sum(r2.refund_amount) from sale_returns r2 join payment_methods pm on pm.id = r2.refund_method_id where r2.session_id = rs.id and pm.type = 'cash'), 0) as refunds,
        rs.expected_cash, rs.counted_cash, rs.difference
      from register_sessions rs join registers r on r.id = rs.register_id join branches b on b.id = rs.branch_id join users u on u.id = rs.user_id
      where rs.branch_id in ${ids(p)} and ${inRange("rs.opened_at", p)}
      order by rs.opened_at desc`,
  },
  {
    key: "sales-by-currency", title: "Sales by bill currency", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Bills per currency they were issued in: totals in that currency and their value in the main currency. Currencies are never added together.",
    columns: () => [
      { key: "currency", label: "Bill currency", type: "text" }, { key: "bills", label: "Bills", type: "number", total: true },
      { key: "doc_total", label: "Total in bill currency", type: "number" }, { key: "avg_rate", label: "Average rate", type: "number" },
      { key: "main_total", label: "Value in main currency", type: "money", total: true }, { key: "main_tax", label: "Tax (main currency)", type: "money", total: true },
    ],
    run: async (p) => {
      const main = (await getSettings()).currency.code.toUpperCase();
      return sql`
        select coalesce(currency_code, ${main}) as currency, count(*)::int as bills,
          round(sum(coalesce(doc_grand_total, grand_total)), 2) as doc_total,
          case when bool_or(currency_code is not null) then round(avg(fx_rate), 6) else 1 end as avg_rate,
          sum(grand_total) as main_total, sum(tax_total) as main_tax
        from sales where status = 'completed' and branch_id in ${ids(p)} and ${inRange("created_at", p)}
        group by 1 order by main_total desc`;
    },
  },
  {
    key: "payments-by-currency", title: "Payments by currency", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Money received per payment method and currency: the amount counted in that currency and what was booked in the main currency.",
    columns: () => [
      { key: "currency", label: "Currency", type: "text" }, { key: "method", label: "Method", type: "text" }, { key: "payments", label: "Payments", type: "number", total: true },
      { key: "received", label: "Received (in that currency)", type: "number" }, { key: "booked", label: "Booked (main currency)", type: "money", total: true },
    ],
    run: async (p) => {
      const main = (await getSettings()).currency.code.toUpperCase();
      return sql`
        select coalesce(sp.currency_code, ${main}) as currency, pm.name as method, count(*)::int as payments,
          round(sum(coalesce(sp.foreign_amount, sp.amount)), 2) as received, sum(sp.amount) as booked
        from sale_payments sp join sales s on s.id = sp.sale_id join payment_methods pm on pm.id = sp.method_id
        where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("sp.created_at", p)}
        group by 1, 2, pm.sort_order order by 1, pm.sort_order`;
    },
  },
  {
    key: "branch-comparison", title: "Branch comparison", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Sales, returns, gross profit and expenses side by side for every branch you can see.",
    columns: () => [
      { key: "branch", label: "Branch", type: "text" }, { key: "bills", label: "Bills", type: "number", total: true },
      { key: "sales", label: "Sales", type: "money", total: true }, { key: "returns", label: "Returns", type: "money", total: true },
      { key: "revenue", label: "Revenue (excl. tax)", type: "money", total: true }, { key: "cogs", label: "Cost of goods", type: "money", total: true },
      { key: "gross_profit", label: "Gross profit", type: "money", total: true }, { key: "expenses", label: "Expenses", type: "money", total: true },
      { key: "net", label: "Net", type: "money", total: true },
    ],
    run: async (p) => sql`
      select b.name as branch, coalesce(s.bills,0) as bills, coalesce(s.sales,0) as sales, coalesce(r.total,0) as returns,
        coalesce(s.revenue,0) - coalesce(r.net,0) as revenue, coalesce(s.cogs,0) - coalesce(r.cost,0) as cogs,
        (coalesce(s.revenue,0) - coalesce(r.net,0)) - (coalesce(s.cogs,0) - coalesce(r.cost,0)) as gross_profit,
        coalesce(e.total,0) as expenses,
        (coalesce(s.revenue,0) - coalesce(r.net,0)) - (coalesce(s.cogs,0) - coalesce(r.cost,0)) - coalesce(e.total,0) as net
      from branches b
      left join lateral (select count(*)::int as bills, sum(grand_total) as sales, sum(grand_total - tax_total) as revenue, sum(cost_total) as cogs
        from sales where branch_id = b.id and status = 'completed' and ${inRange("created_at", p)}) s on true
      left join lateral (select sum(r.total) as total, sum(r.net_total) as net,
        sum((select coalesce(sum(qty*unit_cost),0) from sale_return_items i where i.return_id = r.id and i.restock)) as cost
        from sale_returns r where r.branch_id = b.id and ${inRange("r.created_at", p)}) r on true
      left join lateral (select sum(amount) as total from expenses where branch_id = b.id and status = 'active' and expense_date between ${p.from}::date and ${p.to}::date) e on true
      where b.id in ${ids(p)} and b.deleted_at is null
      order by sales desc nulls last`,
  },
  {
    key: "sales-summary", title: "Sales summary", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Transactions, gross sales, discounts, tax, returns and net sales by day, week, month or year.",
    options: { key: "group", label: "Group by", values: [{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "year", label: "Year" }] },
    columns: () => [
      { key: "period", label: "Period", type: "text" },
      { key: "transactions", label: "Transactions", type: "number", total: true },
      { key: "gross", label: "Gross sales", type: "money", total: true },
      { key: "discounts", label: "Discounts", type: "money", total: true },
      { key: "tax", label: "Tax", type: "money", total: true },
      { key: "returns", label: "Returns", type: "money", total: true },
      { key: "net", label: "Net sales (after returns)", type: "money", total: true },
    ],
    run: async (p) => {
      const g = ["day", "week", "month", "year"].includes(p.group ?? "") ? p.group! : "day";
      const fmt = { day: "YYYY-MM-DD", week: 'IYYY-"W"IW', month: "YYYY-MM", year: "YYYY" }[g as "day"];
      return sql`
        with s as (
          select to_char(date_trunc(${g}, created_at at time zone ${p.tz}), ${fmt}) as period, count(*)::int as transactions,
            sum(subtotal) as gross, sum(discount_total) as discounts, sum(tax_total) as tax, sum(grand_total) as total
          from sales where status = 'completed' and branch_id in ${ids(p)} and ${inRange("created_at", p)} group by 1),
        r as (
          select to_char(date_trunc(${g}, created_at at time zone ${p.tz}), ${fmt}) as period, sum(total) as returns
          from sale_returns where branch_id in ${ids(p)} and ${inRange("created_at", p)} group by 1)
        select coalesce(s.period, r.period) as period, coalesce(s.transactions,0) as transactions, coalesce(s.gross,0) as gross,
          coalesce(s.discounts,0) as discounts, coalesce(s.tax,0) as tax, coalesce(r.returns,0) as returns,
          coalesce(s.total,0) - coalesce(r.returns,0) as net
        from s full join r on r.period = s.period order by 1`;
    },
  },
  {
    key: "product-performance", title: "Product performance", section: "Sales", perm: "reports.financial", usesDates: true,
    description: "Quantity sold, revenue, cost, profit and margin per product (net of returns).",
    columns: () => [
      { key: "name", label: "Product", type: "text" }, { key: "sku", label: "SKU", type: "text" },
      { key: "qty", label: "Qty sold", type: "number", total: true }, { key: "revenue", label: "Revenue (excl. tax)", type: "money", total: true },
      { key: "cost", label: "Cost", type: "money", total: true }, { key: "profit", label: "Profit", type: "money", total: true },
      { key: "margin", label: "Margin", type: "percent" },
    ],
    run: async (p) => sql`
      with sold as (
        select si.product_id, sum(si.qty) as qty, sum(si.net_amount) as revenue, sum(si.qty * si.cost_price) as cost
        from sale_items si join sales s on s.id = si.sale_id
        where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} group by 1),
      ret as (
        select ri.product_id, sum(ri.qty) as qty, sum(ri.net_amount) as revenue, sum(ri.qty * ri.unit_cost) as cost
        from sale_return_items ri join sale_returns r on r.id = ri.return_id
        where r.branch_id in ${ids(p)} and ${inRange("r.created_at", p)} group by 1)
      select pr.name, pr.sku, coalesce(sold.qty,0) - coalesce(ret.qty,0) as qty,
        coalesce(sold.revenue,0) - coalesce(ret.revenue,0) as revenue, coalesce(sold.cost,0) - coalesce(ret.cost,0) as cost,
        (coalesce(sold.revenue,0) - coalesce(ret.revenue,0)) - (coalesce(sold.cost,0) - coalesce(ret.cost,0)) as profit,
        case when coalesce(sold.revenue,0) - coalesce(ret.revenue,0) > 0 then
          round(100 * ((coalesce(sold.revenue,0) - coalesce(ret.revenue,0)) - (coalesce(sold.cost,0) - coalesce(ret.cost,0))) / (coalesce(sold.revenue,0) - coalesce(ret.revenue,0)), 2) end as margin
      from sold full join ret on ret.product_id = sold.product_id join products pr on pr.id = coalesce(sold.product_id, ret.product_id)
      order by revenue desc`,
  },
  {
    key: "category-performance", title: "Category performance", section: "Sales", perm: "reports.financial", usesDates: true,
    description: "Product performance aggregated by category.",
    columns: () => [
      { key: "category", label: "Category", type: "text" }, { key: "qty", label: "Qty sold", type: "number", total: true },
      { key: "revenue", label: "Revenue (excl. tax)", type: "money", total: true }, { key: "cost", label: "Cost", type: "money", total: true },
      { key: "profit", label: "Profit", type: "money", total: true }, { key: "margin", label: "Margin", type: "percent" },
    ],
    run: async (p) => sql`
      select coalesce(c.name, 'Uncategorised') as category, sum(si.qty - si.returned_qty) as qty,
        sum(si.net_amount * (si.qty - si.returned_qty) / si.qty) as revenue, sum((si.qty - si.returned_qty) * si.cost_price) as cost,
        sum(si.net_amount * (si.qty - si.returned_qty) / si.qty) - sum((si.qty - si.returned_qty) * si.cost_price) as profit,
        case when sum(si.net_amount * (si.qty - si.returned_qty) / si.qty) > 0 then round(100 * (sum(si.net_amount * (si.qty - si.returned_qty) / si.qty) - sum((si.qty - si.returned_qty) * si.cost_price)) / sum(si.net_amount * (si.qty - si.returned_qty) / si.qty), 2) end as margin
      from sale_items si join sales s on s.id = si.sale_id join products pr on pr.id = si.product_id left join categories c on c.id = pr.category_id
      where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)}
      group by 1 order by revenue desc`,
  },
  {
    key: "profit-loss", title: "Income statement (profit and loss)", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Revenue, cost of goods sold, gross profit, expenses, depreciation, other income and net profit for the period.",
    columns: () => [{ key: "line", label: "Line", type: "text" }, { key: "amount", label: "Amount", type: "money" }],
    run: async (p) => {
      const [s] = await sql`select coalesce(sum(grand_total - tax_total),0) as revenue, coalesce(sum(cost_total),0) as cogs
        from sales where status = 'completed' and branch_id in ${ids(p)} and ${inRange("created_at", p)}`;
      const [r] = await sql`select coalesce(sum(r.net_total),0) as returns,
          coalesce(sum((select coalesce(sum(qty*unit_cost),0) from sale_return_items i where i.return_id = r.id and i.restock)),0) as cost_back
        from sale_returns r where r.branch_id in ${ids(p)} and ${inRange("r.created_at", p)}`;
      const exp = await sql`select ec.name, sum(e.amount) as amount from expenses e join expense_categories ec on ec.id = e.category_id
        where e.status = 'active' and e.branch_id in ${ids(p)} and e.expense_date between ${p.from}::date and ${p.to}::date group by 1 order by 2 desc`;
      const inc = await sql`select coalesce(ic.name, 'Other income') as name, sum(ae.amount) as amount from account_entries ae
        left join income_categories ic on ic.id = ae.income_category_id
        where ae.kind = 'other_income' and ae.voided_at is null and ae.branch_id in ${ids(p)} and ae.entry_date between ${p.from}::date and ${p.to}::date
        group by 1 order by 2 desc`;
      const assets = await sql`select to_char(purchase_date, 'YYYY-MM-DD') as purchase_date, cost, salvage_value, useful_life_months, status,
          to_char(disposed_on, 'YYYY-MM-DD') as disposed_on, disposal_amount
        from fixed_assets where branch_id in ${ids(p)} and purchase_date <= ${p.to}::date`;
      let dep = 0, gain = 0;
      for (const a of assets) {
        const asset = { purchase_date: a.purchase_date as string, cost: Number(a.cost), salvage_value: Number(a.salvage_value),
          useful_life_months: a.useful_life_months ? Number(a.useful_life_months) : null, disposed_on: a.disposed_on as string | null };
        dep += depreciationForPeriod(asset, p.from, p.to);
        if (a.status === "disposed" && a.disposed_on && a.disposed_on >= p.from && a.disposed_on <= p.to)
          gain += Number(a.disposal_amount ?? 0) - depreciation(asset, a.disposed_on as string).bookValue;
      }
      dep = Math.round(dep * 100) / 100; gain = Math.round(gain * 100) / 100;
      const revenue = Number(s.revenue) - Number(r.returns);
      const cogs = Number(s.cogs) - Number(r.cost_back);
      const gross = revenue - cogs;
      const expTotal = exp.reduce((a, e) => a + Number(e.amount), 0) + dep;
      const operating = gross - expTotal;
      const incTotal = inc.reduce((a, e) => a + Number(e.amount), 0) + gain;
      return [
        { line: "Revenue", _heading: true },
        { line: "Sales (excl. tax)", amount: Number(s.revenue) },
        { line: "Less: sales returns", amount: -Number(r.returns) },
        { line: "Net revenue", amount: revenue, _strong: true },
        { line: "Cost of goods sold", amount: -cogs },
        { line: "Gross profit", amount: gross, _strong: true },
        { line: "Operating expenses", _heading: true },
        ...exp.map((e) => ({ line: `Expense: ${e.name}`, amount: -Number(e.amount) })),
        ...(dep ? [{ line: "Depreciation of fixed assets", amount: -dep }] : []),
        { line: "Total expenses", amount: -expTotal, _strong: true },
        { line: "Operating profit", amount: operating, _strong: true },
        ...(inc.length || gain ? [{ line: "Other income", _heading: true }] : []),
        ...inc.map((e) => ({ line: `Income: ${e.name}`, amount: Number(e.amount) })),
        ...(gain ? [{ line: gain > 0 ? "Gain on sale of assets" : "Loss on sale of assets", amount: gain }] : []),
        ...(inc.length || gain ? [{ line: "Total other income", amount: incTotal, _strong: true }] : []),
        { line: "Net profit", amount: operating + incTotal, _strong: true, _total: true },
      ];
    },
  },
  {
    key: "daybook", title: "Daybook", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Every money movement in time order: sales takings, customer and supplier payments, refunds, expenses, vouchers, cheques and transfers.",
    columns: () => [
      { key: "ts", label: "Date and time", type: "datetime" }, { key: "type", label: "Type", type: "text" },
      { key: "reference", label: "Reference", type: "text" }, { key: "description", label: "Details", type: "text" },
      { key: "party", label: "Party", type: "text" }, { key: "account", label: "Account", type: "text" },
      { key: "money_in", label: "Money in", type: "money", total: true }, { key: "money_out", label: "Money out", type: "money", total: true },
    ],
    run: async (p) => {
      const rows = await sql`select l.ts, l.kind, l.reference, l.description, l.party, a.name as account,
          case when l.direction = 'in' then l.amount end as money_in, case when l.direction = 'out' then l.amount end as money_out
        from account_ledger l join money_accounts a on a.id = l.account_id
        where l.branch_id in ${ids(p)} and l.entry_date between ${p.from}::date and ${p.to}::date
        order by l.entry_date, l.ts, l.source, l.source_id`;
      return rows.map(({ kind, ...r }) => ({ ...r, type: KIND_LABEL[kind as string] ?? String(kind) }));
    },
  },
  {
    key: "cash-flow", title: "Cash flow statement", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Cash and bank money in and out for the period, by operating, investing and financing activity (direct method). Transfers between your own accounts are left out.",
    columns: () => [{ key: "line", label: "Line", type: "text" }, { key: "amount", label: "Amount", type: "money" }],
    run: async (p) => {
      const g = await sql`select kind, direction, sum(amount) as amount from account_ledger
        where branch_id in ${ids(p)} and entry_date between ${p.from}::date and ${p.to}::date and kind <> 'transfer' group by 1, 2`;
      const v = (kind: string, dir: string) => Number(g.find((x) => x.kind === kind && x.direction === dir)?.amount ?? 0);
      const receipts = v("sale", "in") + v("customer_payment", "in") + v("cheque", "in");
      const refunds = v("refund", "out");
      const suppliers = v("supplier_payment", "out") + v("cheque", "out");
      const expenses = v("expense", "out");
      const other = v("other_income", "in");
      const adj = v("adjustment", "in") - v("adjustment", "out");
      const operating = receipts - refunds - suppliers - expenses + other + adj;
      const investing = v("asset_sale", "in") - v("asset_purchase", "out");
      const financing = v("owner_capital", "in") - v("owner_drawing", "out");
      const net = operating + investing + financing;
      const rows: Record<string, unknown>[] = [
        { line: "Operating activities", _heading: true },
        { line: "Received from customers (sales, payments on account, cheques)", amount: receipts },
        { line: "Refunds paid to customers", amount: -refunds },
        { line: "Paid to suppliers (incl. cheques issued)", amount: -suppliers },
        { line: "Expenses paid", amount: -expenses },
        { line: "Other income received", amount: other },
        ...(adj ? [{ line: "Adjustments", amount: adj }] : []),
        { line: "Net cash from operating activities", amount: operating, _strong: true },
        { line: "Investing activities", _heading: true },
        { line: "Fixed assets bought", amount: -v("asset_purchase", "out") },
        { line: "Fixed assets sold", amount: v("asset_sale", "in") },
        { line: "Net cash from investing activities", amount: investing, _strong: true },
        { line: "Financing activities", _heading: true },
        { line: "Owner capital introduced", amount: v("owner_capital", "in") },
        { line: "Owner drawings", amount: -v("owner_drawing", "out") },
        { line: "Net cash from financing activities", amount: financing, _strong: true },
        { line: "Net change in cash and bank", amount: net, _strong: true, _total: true },
      ];
      if (p.whole) {
        const [o] = await sql`select coalesce((select sum(opening_balance) from money_accounts a
              where (a.opening_date is null or a.opening_date < ${p.from}::date)), 0)
            + coalesce((select sum(case direction when 'in' then amount else -amount end) from account_ledger where entry_date < ${p.from}::date), 0) as opening,
          coalesce((select sum(opening_balance) from money_accounts a where a.opening_date >= ${p.from}::date and a.opening_date <= ${p.to}::date), 0) as new_openings`;
        const opening = Number(o.opening), newOpen = Number(o.new_openings);
        rows.push({ line: "Cash and bank at the start", amount: opening });
        if (newOpen) rows.push({ line: "Opening balances of accounts started in this period", amount: newOpen });
        rows.push({ line: "Cash and bank at the end", amount: Math.round((opening + newOpen + net) * 10000) / 10000, _strong: true, _total: true });
      }
      return rows;
    },
  },
  {
    key: "balance-sheet", title: "Balance sheet", section: "Financial", perm: "reports.financial", noBranch: true,
    description: "What the business owns and owes today: cash and bank, customer balances, stock at cost and fixed assets, against supplier balances and the owner's equity.",
    columns: () => [{ key: "line", label: "Line", type: "text" }, { key: "amount", label: "Amount", type: "money" }],
    run: async (p) => {
      const scope = p.whole ? sql`true` : sql`(a.branch_id is null or a.branch_id in ${ids(p)})`;
      const accounts = await sql`select a.name, a.type, a.opening_balance + coalesce((select sum(case l.direction when 'in' then l.amount else -l.amount end)
          from account_ledger l where l.account_id = a.id), 0) as balance
        from money_accounts a where ${scope} order by case a.type when 'cash' then 0 when 'bank' then 1 else 2 end, a.name`;
      const [c] = await sql`select coalesce(sum(balance) filter (where balance > 0), 0) as receivable, coalesce(-sum(balance) filter (where balance < 0), 0) as advances
        from customers where deleted_at is null`;
      const [su] = await sql`select coalesce(sum(balance) filter (where balance > 0), 0) as payable, coalesce(-sum(balance) filter (where balance < 0), 0) as advances
        from suppliers where deleted_at is null`;
      const [st] = await sql`select coalesce(sum(sl.quantity * pr.cost_price), 0) as value from stock_levels sl join products pr on pr.id = sl.product_id
        where pr.deleted_at is null and pr.track_stock and sl.quantity > 0 and sl.branch_id in ${ids(p)}`;
      const fa = await sql`select to_char(purchase_date, 'YYYY-MM-DD') as purchase_date, cost, salvage_value, useful_life_months, status, to_char(disposed_on, 'YYYY-MM-DD') as disposed_on
        from fixed_assets where branch_id in ${ids(p)} and status = 'active' and purchase_date <= ${p.today ?? p.to}::date`;
      const book = fa.reduce((t, a) => t + depreciation({ purchase_date: a.purchase_date as string, cost: Number(a.cost), salvage_value: Number(a.salvage_value),
        useful_life_months: a.useful_life_months ? Number(a.useful_life_months) : null }, p.today ?? p.to).bookValue, 0);
      const [eq] = await sql`select coalesce(sum(amount) filter (where kind = 'owner_capital'), 0) as capital, coalesce(sum(amount) filter (where kind = 'owner_drawing'), 0) as drawings
        from account_entries where voided_at is null and kind in ('owner_capital','owner_drawing') and branch_id in ${ids(p)}`;
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const cash = accounts.reduce((t, a) => t + Number(a.balance), 0);
      const current = cash + Number(c.receivable) + Number(su.advances) + Number(st.value);
      const assetsTotal = r2(current + book);
      const liabilities = r2(Number(su.payable) + Number(c.advances));
      const capital = Number(eq.capital), drawings = Number(eq.drawings);
      const retained = r2(assetsTotal - liabilities - (capital - drawings));
      return [
        { line: "Current assets", _heading: true },
        ...accounts.map((a) => ({ line: `${a.name} (${a.type})`, amount: Number(a.balance) })),
        { line: "Customers owe you (receivables)", amount: Number(c.receivable) },
        ...(Number(su.advances) ? [{ line: "Advances paid to suppliers", amount: Number(su.advances) }] : []),
        { line: "Stock at cost", amount: Number(st.value) },
        { line: "Total current assets", amount: r2(current), _strong: true },
        { line: "Fixed assets", _heading: true },
        { line: "Fixed assets at book value (cost less depreciation)", amount: r2(book) },
        { line: "Total assets", amount: assetsTotal, _strong: true, _total: true },
        { line: "Liabilities", _heading: true },
        { line: "You owe suppliers (payables)", amount: Number(su.payable) },
        ...(Number(c.advances) ? [{ line: "Customer advances and credit notes", amount: Number(c.advances) }] : []),
        { line: "Total liabilities", amount: liabilities, _strong: true },
        { line: "Owner's equity", _heading: true },
        { line: "Owner capital introduced", amount: capital },
        { line: "Less: owner drawings", amount: -drawings },
        { line: "Retained profit and opening balances (balancing figure)", amount: retained },
        { line: "Total equity", amount: r2(capital - drawings + retained), _strong: true },
        { line: "Total liabilities and equity", amount: r2(liabilities + capital - drawings + retained), _strong: true, _total: true },
      ];
    },
  },
  {
    key: "inventory-valuation", title: "Inventory valuation", section: "Inventory", perm: "reports.inventory",
    description: "Stock quantity × cost and × selling price per product and branch (weighted average cost).",
    columns: () => [
      { key: "name", label: "Product", type: "text" }, { key: "sku", label: "SKU", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "qty", label: "Qty", type: "number", total: true }, { key: "cost_price", label: "Unit cost", type: "money" },
      { key: "cost_value", label: "Cost value", type: "money", total: true }, { key: "retail_value", label: "Retail value", type: "money", total: true },
    ],
    run: async (p) => sql`
      select pr.name, pr.sku, b.name as branch, sl.quantity as qty, pr.cost_price, sl.quantity * pr.cost_price as cost_value,
        sl.quantity * pr.selling_price as retail_value
      from stock_levels sl join products pr on pr.id = sl.product_id join branches b on b.id = sl.branch_id
      where pr.deleted_at is null and pr.track_stock and sl.branch_id in ${ids(p)} and sl.quantity <> 0 order by pr.name, b.name`,
  },
  {
    key: "low-stock", title: "Low-stock products", section: "Inventory", perm: "reports.inventory",
    description: "Products at or below their minimum stock level.",
    columns: () => [
      { key: "name", label: "Product", type: "text" }, { key: "sku", label: "SKU", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "qty", label: "In stock", type: "number" }, { key: "min_stock", label: "Minimum", type: "number" }, { key: "shortfall", label: "Reorder qty", type: "number", total: true },
    ],
    run: async (p) => sql`
      select pr.name, pr.sku, b.name as branch, coalesce(sl.quantity,0) as qty, coalesce(sl.min_quantity, pr.min_stock) as min_stock,
        coalesce(sl.min_quantity, pr.min_stock) - coalesce(sl.quantity,0) as shortfall
      from products pr cross join branches b left join stock_levels sl on sl.product_id = pr.id and sl.branch_id = b.id
      where pr.deleted_at is null and pr.is_active and pr.track_stock and b.deleted_at is null and b.id in ${ids(p)}
        and coalesce(sl.quantity,0) > 0 and coalesce(sl.quantity,0) <= coalesce(sl.min_quantity, pr.min_stock)
      order by shortfall desc`,
  },
  {
    key: "out-of-stock", title: "Out-of-stock products", section: "Inventory", perm: "reports.inventory",
    description: "Products with zero or negative stock.",
    columns: () => [
      { key: "name", label: "Product", type: "text" }, { key: "sku", label: "SKU", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "qty", label: "In stock", type: "number" }, { key: "last_sold", label: "Last sold", type: "datetime" },
    ],
    run: async (p) => sql`
      select pr.name, pr.sku, b.name as branch, coalesce(sl.quantity,0) as qty,
        (select max(s.created_at) from sale_items si join sales s on s.id = si.sale_id where si.product_id = pr.id and s.branch_id = b.id) as last_sold
      from products pr cross join branches b left join stock_levels sl on sl.product_id = pr.id and sl.branch_id = b.id
      where pr.deleted_at is null and pr.is_active and pr.track_stock and b.deleted_at is null and b.id in ${ids(p)} and coalesce(sl.quantity,0) <= 0
      order by pr.name`,
  },
  {
    key: "purchases", title: "Purchases", section: "Purchases", perm: "purchases.view", usesDates: true,
    description: "Purchases by supplier and period with paid and outstanding amounts.",
    columns: () => [
      { key: "ref_no", label: "Reference", type: "text" }, { key: "purchase_date", label: "Date", type: "date" },
      { key: "supplier", label: "Supplier", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "grand_total", label: "Total", type: "money", total: true }, { key: "returned_total", label: "Returned", type: "money", total: true },
      { key: "paid_total", label: "Paid", type: "money", total: true }, { key: "balance_due", label: "Due", type: "money", total: true },
      { key: "payment_status", label: "Status", type: "badge" },
    ],
    run: async (p) => sql`
      select pu.ref_no, pu.purchase_date, s.name as supplier, b.name as branch, pu.grand_total, pu.returned_total, pu.paid_total, pu.balance_due, pu.payment_status
      from purchases pu join suppliers s on s.id = pu.supplier_id join branches b on b.id = pu.branch_id
      where pu.branch_id in ${ids(p)} and pu.purchase_date between ${p.from}::date and ${p.to}::date order by pu.purchase_date desc, pu.id desc`,
  },
  {
    key: "sales-returns", title: "Sales returns", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Returns by date with reason, refund method and processing user.",
    columns: () => [
      { key: "return_no", label: "Return #", type: "text" }, { key: "created_at", label: "Date", type: "datetime" },
      { key: "invoice_no", label: "Invoice", type: "text" }, { key: "customer", label: "Customer", type: "text" },
      { key: "reason", label: "Reason", type: "text" }, { key: "total", label: "Total", type: "money", total: true },
      { key: "refund_amount", label: "Refunded", type: "money", total: true }, { key: "refund_method", label: "Refund method", type: "text" },
      { key: "user", label: "Processed by", type: "text" },
    ],
    run: async (p) => sql`
      select r.return_no, r.created_at, s.invoice_no, c.name as customer, r.reason, r.total, r.refund_amount, pm.name as refund_method, u.name as user
      from sale_returns r join sales s on s.id = r.sale_id join customers c on c.id = r.customer_id left join payment_methods pm on pm.id = r.refund_method_id
      left join users u on u.id = r.user_id where r.branch_id in ${ids(p)} and ${inRange("r.created_at", p)} order by r.created_at desc`,
  },
  {
    key: "purchase-returns", title: "Purchase returns", section: "Purchases", perm: "purchases.view", usesDates: true,
    description: "Goods returned to suppliers.",
    columns: () => [
      { key: "ref_no", label: "Reference", type: "text" }, { key: "created_at", label: "Date", type: "datetime" },
      { key: "purchase", label: "Purchase", type: "text" }, { key: "supplier", label: "Supplier", type: "text" },
      { key: "reason", label: "Reason", type: "text" }, { key: "total", label: "Total", type: "money", total: true },
    ],
    run: async (p) => sql`
      select r.ref_no, r.created_at, pu.ref_no as purchase, s.name as supplier, r.reason, r.total
      from purchase_returns r join purchases pu on pu.id = r.purchase_id join suppliers s on s.id = r.supplier_id
      where r.branch_id in ${ids(p)} and ${inRange("r.created_at", p)} order by r.created_at desc`,
  },
  {
    key: "expenses", title: "Expenses by category", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Expense totals per category and branch.",
    columns: () => [
      { key: "category", label: "Category", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "count", label: "Entries", type: "number", total: true }, { key: "amount", label: "Amount", type: "money", total: true },
      { key: "tax_amount", label: "Tax", type: "money", total: true },
    ],
    run: async (p) => sql`
      select ec.name as category, b.name as branch, count(*)::int as count, sum(e.amount) as amount, sum(e.tax_amount) as tax_amount
      from expenses e join expense_categories ec on ec.id = e.category_id join branches b on b.id = e.branch_id
      where e.status = 'active' and e.branch_id in ${ids(p)} and e.expense_date between ${p.from}::date and ${p.to}::date
      group by 1, 2 order by amount desc`,
  },
  {
    key: "payment-methods", title: "Payment methods", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Payments received per method (sales and account payments).",
    columns: () => [
      { key: "method", label: "Method", type: "text" }, { key: "count", label: "Payments", type: "number", total: true },
      { key: "amount", label: "Amount", type: "money", total: true },
    ],
    run: async (p) => sql`
      select pm.name as method, count(*)::int as count, sum(sp.amount) as amount
      from sale_payments sp join sales s on s.id = sp.sale_id join payment_methods pm on pm.id = sp.method_id
      where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("sp.created_at", p)} group by pm.name, pm.sort_order order by pm.sort_order`,
  },
  {
    key: "cashier-performance", title: "Cashier performance", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Sales, transactions, average value, discounts, voids, returns and cash over/short per cashier.",
    columns: () => [
      { key: "cashier", label: "Cashier", type: "text" }, { key: "transactions", label: "Sales", type: "number", total: true },
      { key: "total", label: "Sales total", type: "money", total: true }, { key: "average", label: "Average sale", type: "money" },
      { key: "discounts", label: "Discounts", type: "money", total: true }, { key: "voids", label: "Voids", type: "number", total: true },
      { key: "returns", label: "Returns", type: "money", total: true }, { key: "over_short", label: "Cash over/short", type: "money", total: true },
    ],
    run: async (p) => sql`
      with s as (select cashier_id as uid, count(*) filter (where status='completed')::int as transactions,
          coalesce(sum(grand_total) filter (where status='completed'),0) as total, coalesce(sum(discount_total) filter (where status='completed'),0) as discounts,
          count(*) filter (where status='voided')::int as voids
        from sales where branch_id in ${ids(p)} and ${inRange("created_at", p)} group by 1),
      r as (select user_id as uid, sum(total) as returns from sale_returns where branch_id in ${ids(p)} and ${inRange("created_at", p)} group by 1),
      c as (select user_id as uid, sum(difference) as over_short from register_sessions where status='closed' and branch_id in ${ids(p)} and ${inRange("closed_at", p)} group by 1)
      select u.name as cashier, coalesce(s.transactions,0) as transactions, coalesce(s.total,0) as total,
        case when coalesce(s.transactions,0) > 0 then s.total / s.transactions else 0 end as average,
        coalesce(s.discounts,0) as discounts, coalesce(s.voids,0) as voids, coalesce(r.returns,0) as returns, coalesce(c.over_short,0) as over_short
      from users u left join s on s.uid = u.id left join r on r.uid = u.id left join c on c.uid = u.id
      where s.uid is not null or r.uid is not null or c.uid is not null order by total desc`,
  },
  {
    key: "salesperson-performance", title: "Salesperson performance", section: "Sales", perm: "reports.sales", usesDates: true,
    description: "Sales attributed to each salesperson. Commission rules are pending confirmation.",
    columns: () => [
      { key: "salesperson", label: "Salesperson", type: "text" }, { key: "transactions", label: "Sales", type: "number", total: true },
      { key: "total", label: "Sales total", type: "money", total: true }, { key: "net", label: "Net (excl. tax, after returns)", type: "money", total: true },
    ],
    run: async (p) => sql`
      select u.name as salesperson, count(*)::int as transactions, sum(s.grand_total) as total,
        sum(s.grand_total - s.tax_total) - coalesce(sum((select sum(net_total) from sale_returns r where r.sale_id = s.id)),0) as net
      from sales s join users u on u.id = coalesce(s.salesperson_id, s.cashier_id)
      where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} group by u.name order by total desc`,
  },
  {
    key: "tax-summary", title: "Tax summary", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Output tax on sales (net of returns) and input tax on purchases, by rate.",
    columns: () => [
      { key: "rate", label: "Rate %", type: "number" }, { key: "taxable_sales", label: "Taxable sales", type: "money", total: true },
      { key: "output_tax", label: "Output tax", type: "money", total: true }, { key: "taxable_purchases", label: "Taxable purchases", type: "money", total: true },
      { key: "input_tax", label: "Input tax", type: "money", total: true }, { key: "net_tax", label: "Net tax payable", type: "money", total: true },
    ],
    run: async (p) => sql`
      with o as (select si.tax_rate as rate, sum(si.net_amount) as taxable, sum(si.tax_amount) as tax
          from sale_items si join sales s on s.id = si.sale_id where s.status='completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)} group by 1),
        r as (select si.tax_rate as rate, sum(ri.net_amount) as taxable, sum(ri.tax_amount) as tax
          from sale_return_items ri join sale_items si on si.id = ri.sale_item_id join sale_returns rt on rt.id = ri.return_id
          where rt.branch_id in ${ids(p)} and ${inRange("rt.created_at", p)} group by 1),
        i as (select pi.tax_rate as rate, sum(pi.line_total - pi.tax_amount) as taxable, sum(pi.tax_amount) as tax
          from purchase_items pi join purchases pu on pu.id = pi.purchase_id where pu.branch_id in ${ids(p)} and pu.purchase_date between ${p.from}::date and ${p.to}::date group by 1),
        rates as (select rate from o union select rate from r union select rate from i)
      select rates.rate, coalesce(o.taxable,0) - coalesce(r.taxable,0) as taxable_sales, coalesce(o.tax,0) - coalesce(r.tax,0) as output_tax,
        coalesce(i.taxable,0) as taxable_purchases, coalesce(i.tax,0) as input_tax,
        coalesce(o.tax,0) - coalesce(r.tax,0) - coalesce(i.tax,0) as net_tax
      from rates left join o on o.rate = rates.rate left join r on r.rate = rates.rate left join i on i.rate = rates.rate order by 1`,
  },
  {
    key: "register-sessions", title: "Register sessions / Z-reports", section: "Financial", perm: "registers.view", usesDates: true,
    description: "Each register session with opening float, expected and counted cash and the difference.",
    columns: () => [
      { key: "id", label: "Session", type: "text" }, { key: "register", label: "Register", type: "text" }, { key: "user", label: "Cashier", type: "text" },
      { key: "opened_at", label: "Opened", type: "datetime" }, { key: "closed_at", label: "Closed", type: "datetime" },
      { key: "opening_float", label: "Float", type: "money" }, { key: "expected_cash", label: "Expected cash", type: "money", total: true },
      { key: "counted_cash", label: "Counted", type: "money", total: true }, { key: "difference", label: "Over/short", type: "money", total: true },
      { key: "status", label: "Status", type: "badge" },
    ],
    run: async (p) => sql`
      select rs.id, r.name as register, u.name as user, rs.opened_at, rs.closed_at, rs.opening_float, rs.expected_cash, rs.counted_cash, rs.difference, rs.status
      from register_sessions rs join registers r on r.id = rs.register_id join users u on u.id = rs.user_id
      where rs.branch_id in ${ids(p)} and ${inRange("rs.opened_at", p)} order by rs.opened_at desc`,
  },
  {
    key: "stock-movements", title: "Stock movements", section: "Inventory", perm: "reports.inventory", usesDates: true,
    description: "The full inventory ledger: every stock change with before and after quantities.",
    columns: () => [
      { key: "created_at", label: "Date", type: "datetime" }, { key: "product", label: "Product", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "type", label: "Type", type: "badge" }, { key: "qty_change", label: "Change", type: "number" },
      { key: "qty_before", label: "Before", type: "number" }, { key: "qty_after", label: "After", type: "number" },
      { key: "reference", label: "Reference", type: "text" }, { key: "user", label: "User", type: "text" },
    ],
    run: async (p) => sql`
      select m.created_at, pr.name as product, b.name as branch, m.type, m.qty_change, m.qty_before, m.qty_after,
        coalesce(m.reference_type || ' #' || m.reference_id, '') as reference, u.name as user
      from stock_movements m join products pr on pr.id = m.product_id join branches b on b.id = m.branch_id left join users u on u.id = m.user_id
      where m.branch_id in ${ids(p)} and ${inRange("m.created_at", p)} ${p.q ? sql`and pr.name ilike ${"%" + p.q + "%"}` : sql``}
      order by m.created_at desc, m.id desc limit 5000`,
  },
  {
    key: "receivables", title: "Receivables (customer balances)", section: "Financial", perm: "reports.financial",
    description: "Customers who owe money, with aging of unpaid invoices.",
    columns: () => [
      { key: "code", label: "Code", type: "text" }, { key: "name", label: "Customer", type: "text" }, { key: "phone", label: "Phone", type: "text" },
      { key: "d0_30", label: "0–30 days", type: "money", total: true }, { key: "d31_60", label: "31–60", type: "money", total: true },
      { key: "d61_90", label: "61–90", type: "money", total: true }, { key: "d90", label: "90+", type: "money", total: true },
      { key: "balance", label: "Account balance", type: "money", total: true },
    ],
    run: async () => sql`
      select c.code, c.name, c.phone,
        coalesce(sum(s.balance_due) filter (where now() - s.created_at <= interval '30 days'),0) as d0_30,
        coalesce(sum(s.balance_due) filter (where now() - s.created_at > interval '30 days' and now() - s.created_at <= interval '60 days'),0) as d31_60,
        coalesce(sum(s.balance_due) filter (where now() - s.created_at > interval '60 days' and now() - s.created_at <= interval '90 days'),0) as d61_90,
        coalesce(sum(s.balance_due) filter (where now() - s.created_at > interval '90 days'),0) as d90, c.balance
      from customers c left join sales s on s.customer_id = c.id and s.status = 'completed' and s.balance_due > 0
      where c.deleted_at is null and c.balance > 0 group by c.id order by c.balance desc`,
  },
  {
    key: "payables", title: "Payables (supplier balances)", section: "Financial", perm: "reports.financial",
    description: "Amounts owed to suppliers with aging of unpaid purchases.",
    columns: () => [
      { key: "code", label: "Code", type: "text" }, { key: "name", label: "Supplier", type: "text" },
      { key: "d0_30", label: "0–30 days", type: "money", total: true }, { key: "d31_60", label: "31–60", type: "money", total: true },
      { key: "d61_90", label: "61–90", type: "money", total: true }, { key: "d90", label: "90+", type: "money", total: true },
      { key: "balance", label: "Account balance", type: "money", total: true },
    ],
    run: async () => sql`
      select s.code, s.name,
        coalesce(sum(p.balance_due) filter (where current_date - p.purchase_date <= 30),0) as d0_30,
        coalesce(sum(p.balance_due) filter (where current_date - p.purchase_date between 31 and 60),0) as d31_60,
        coalesce(sum(p.balance_due) filter (where current_date - p.purchase_date between 61 and 90),0) as d61_90,
        coalesce(sum(p.balance_due) filter (where current_date - p.purchase_date > 90),0) as d90, s.balance
      from suppliers s left join purchases p on p.supplier_id = s.id and p.balance_due > 0
      where s.deleted_at is null and s.balance > 0 group by s.id order by s.balance desc`,
  },
  {
    key: "expiry", title: "Expiry (batches)", section: "Inventory", perm: "reports.inventory",
    description: "Batches in stock that have expired or expire within the warning period (Settings > POS > Inventory).",
    options: { key: "group", label: "Show", values: [{ value: "all", label: "Expired and expiring" }, { value: "expired", label: "Expired only" }, { value: "expiring", label: "Expiring soon only" }] },
    columns: () => [
      { key: "name", label: "Product", type: "text" }, { key: "sku", label: "SKU", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "batch_no", label: "Batch", type: "text" }, { key: "expiry_date", label: "Expires", type: "date" }, { key: "days_left", label: "Days left", type: "number" },
      { key: "quantity", label: "Qty", type: "number", total: true }, { key: "cost_value", label: "Cost value", type: "money", total: true },
      { key: "status", label: "Status", type: "badge" },
    ],
    run: async (p) => {
      const s = await getSettings();
      const today = new Date().toLocaleDateString("en-CA", { timeZone: p.tz });
      const days = s.inventory.near_expiry_days ?? 30;
      const mode = p.group === "expired" || p.group === "expiring" ? p.group : "all";
      return sql`
        select pr.name, pr.sku, b.name as branch, pb.batch_no, pb.expiry_date, (pb.expiry_date - ${today}::date) as days_left, pb.quantity,
          pb.quantity * coalesce(nullif(pb.unit_cost, 0), pr.cost_price) as cost_value,
          case when pb.expiry_date < ${today}::date then 'expired' else 'expiring' end as status
        from product_batches pb join products pr on pr.id = pb.product_id join branches b on b.id = pb.branch_id
        where pb.quantity > 0 and pb.expiry_date is not null and pb.branch_id in ${ids(p)}
          and ${mode === "expired" ? sql`pb.expiry_date < ${today}::date` : mode === "expiring" ? sql`pb.expiry_date between ${today}::date and ${today}::date + ${days}::int` : sql`pb.expiry_date <= ${today}::date + ${days}::int`}
        order by pb.expiry_date, pr.name`;
    },
  },
  {
    key: "commissions", title: "Staff commissions", section: "Sales", perm: "reports.financial", usesDates: true,
    description: "Commission per salesperson (or cashier when no salesperson was chosen), net of returns. Rate: the category's rate, else the person's rate, else the default (Settings > Commissions).",
    columns: () => [
      { key: "person", label: "Staff member", type: "text" }, { key: "sales", label: "Sales", type: "number", total: true },
      { key: "net_sales", label: "Net sales (excl. tax)", type: "money", total: true }, { key: "profit", label: "Gross profit", type: "money", total: true },
      { key: "basis", label: "Commission basis", type: "money", total: true }, { key: "commission", label: "Commission", type: "money", total: true },
    ],
    run: async (p) => {
      const c = (await getSettings()).commission;
      return sql`
        with lines as (
          select coalesce(s.salesperson_id, s.cashier_id) as user_id, s.id as sale_id,
            si.net_amount * (si.qty - si.returned_qty) / si.qty as net,
            (si.net_amount / si.qty - si.cost_price) * (si.qty - si.returned_qty) as profit,
            coalesce(cat.commission_pct, u.commission_pct, ${c.default_pct}::numeric) as pct
          from sale_items si join sales s on s.id = si.sale_id join products pr on pr.id = si.product_id
          left join categories cat on cat.id = pr.category_id join users u on u.id = coalesce(s.salesperson_id, s.cashier_id)
          where s.status = 'completed' and s.branch_id in ${ids(p)} and ${inRange("s.created_at", p)})
        select u.name as person, count(distinct l.sale_id)::int as sales, sum(l.net) as net_sales, sum(l.profit) as profit,
          sum(${c.basis === "gross_profit" ? sql`greatest(l.profit, 0)` : sql`l.net`}) as basis,
          round(sum(${c.basis === "gross_profit" ? sql`greatest(l.profit, 0)` : sql`l.net`} * l.pct / 100), 4) as commission
        from lines l join users u on u.id = l.user_id group by u.name order by commission desc`;
    },
  },
  {
    key: "open-purchase-orders", title: "Open purchase orders", section: "Purchases", perm: "purchases.view",
    description: "Ordered quantities not yet received, per order line.",
    columns: () => [
      { key: "ref_no", label: "Order", type: "text" }, { key: "supplier", label: "Supplier", type: "text" }, { key: "branch", label: "Branch", type: "text" },
      { key: "expected_date", label: "Expected", type: "date" }, { key: "product", label: "Product", type: "text" },
      { key: "ordered", label: "Ordered", type: "number" }, { key: "received", label: "Received", type: "number" },
      { key: "outstanding", label: "Outstanding", type: "number", total: true }, { key: "value", label: "Outstanding value", type: "money", total: true },
    ],
    run: async (p) => sql`
      select po.ref_no, s.name as supplier, b.name as branch, po.expected_date, pr.name as product, i.qty as ordered, i.received_qty as received,
        i.qty - i.received_qty as outstanding, (i.qty - i.received_qty) * i.unit_cost * (1 + i.tax_rate / 100) as value
      from purchase_order_items i join purchase_orders po on po.id = i.po_id join suppliers s on s.id = po.supplier_id
      join branches b on b.id = po.branch_id join products pr on pr.id = i.product_id
      where po.status in ('ordered','partial') and i.received_qty < i.qty and po.branch_id in ${ids(p)}
      order by po.expected_date nulls last, po.id, i.id`,
  },
  {
    key: "foreign-currency", title: "Foreign-currency payments", section: "Financial", perm: "reports.financial", usesDates: true,
    description: "Sale payments taken in other currencies, with the rate used and the amount booked in the main currency.",
    columns: () => [
      { key: "created_at", label: "Date", type: "datetime" }, { key: "invoice_no", label: "Invoice", type: "text" }, { key: "currency_code", label: "Currency", type: "text" },
      { key: "foreign_amount", label: "Foreign amount", type: "number" }, { key: "fx_rate", label: "Rate", type: "number" },
      { key: "amount", label: "Booked (main currency)", type: "money", total: true }, { key: "method", label: "Method", type: "text" },
    ],
    run: async (p) => sql`
      select sp.created_at, s.invoice_no, sp.currency_code, sp.foreign_amount, sp.fx_rate, sp.amount, pm.name as method
      from sale_payments sp join sales s on s.id = sp.sale_id join payment_methods pm on pm.id = sp.method_id
      where sp.currency_code is not null and s.branch_id in ${ids(p)} and ${inRange("sp.created_at", p)} order by sp.created_at`,
  },
];

export function getReport(key: string) {
  const r = REPORTS.find((x) => x.key === key);
  if (!r) throw notFound("Report not found.");
  return r;
}

export function visibleReports(ctx: Ctx) {
  return REPORTS.filter((r) => can(ctx.user, r.perm));
}

export async function resolveParams(ctx: Ctx, sp: Record<string, string | undefined>, opts: { noBranch?: boolean } = {}): Promise<ReportParams> {
  const settings = await getSettings();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: settings.business.timezone || "UTC" });
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : today.slice(0, 8) + "01";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : today;
  let branchIds: number[];
  if (opts.noBranch) branchIds = ctx.user.branchIds;
  else if (!sp.branch || sp.branch === "current") branchIds = ctx.branchId ? [ctx.branchId] : [];
  else if (sp.branch === "all") branchIds = ctx.user.branchIds;
  else branchIds = [Number(sp.branch)].filter((b) => ctx.user.branchIds.includes(b));
  const whole = ctx.user.allBranches && ctx.user.branchIds.every((b) => branchIds.includes(b));
  return { from, to, branchIds, tz: settings.business.timezone || "UTC", group: sp.group, q: sp.q, whole, today };
}

export async function runReport(ctx: Ctx, key: string, sp: Record<string, string | undefined>) {
  const def = getReport(key);
  if (!can(ctx.user, def.perm)) throw forbidden();
  const params = await resolveParams(ctx, sp, { noBranch: def.noBranch });
  const rows = await def.run(params);
  const columns = def.columns(params);
  const totals: Record<string, number> = {};
  for (const c of columns) if (c.total) totals[c.key] = rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0);
  return { def, params, columns, rows, totals };
}
