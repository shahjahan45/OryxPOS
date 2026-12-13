import { sql } from "@/server/db";
import { can, type Ctx } from "@/server/auth";

type Row = Record<string, unknown>;
export interface SearchResult { sales: Row[]; products: Row[]; customers: Row[]; suppliers: Row[]; purchases: Row[] }

/** One query box for the whole back office: invoices, products, customers, suppliers, purchases. Respects permissions and the active branch. */
export async function globalSearch(ctx: Ctx, query: string, limit = 10): Promise<SearchResult> {
  const q = query.trim().slice(0, 100);
  const u = ctx.user;
  const empty: Row[] = [];
  if (q.length < 2) return { sales: empty, products: empty, customers: empty, suppliers: empty, purchases: empty };
  const like = `%${q}%`;
  const canSales = can(u, "sales.view") || can(u, "sales.view_own");
  const ownOnly = !can(u, "sales.view");
  const [sales, products, customers, suppliers, purchases] = await Promise.all([
    canSales ? sql`select s.id, s.invoice_no, s.created_at, s.grand_total, s.status, s.payment_status, c.name as customer from sales s join customers c on c.id = s.customer_id
      where s.branch_id = ${ctx.branchId} ${ownOnly ? sql`and (s.cashier_id = ${u.id} or s.salesperson_id = ${u.id})` : sql``}
        and (s.invoice_no ilike ${like} or s.offline_receipt_no ilike ${like} or c.name ilike ${like} or c.phone ilike ${like}) order by s.created_at desc limit ${limit}` : empty,
    can(u, "products.view") || can(u, "pos.sell") ? sql`select p.id, p.name, p.sku, p.barcode, p.selling_price, coalesce(sl.quantity,0) as qty from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId}
      where p.deleted_at is null and (p.name ilike ${like} or p.sku ilike ${like} or p.barcode = ${q}) order by p.name limit ${limit}` : empty,
    can(u, "customers.view") ? sql`select id, name, code, phone, email, balance from customers where deleted_at is null and not is_walk_in and (name ilike ${like} or code ilike ${like} or phone ilike ${like} or email ilike ${like}) order by name limit ${limit}` : empty,
    can(u, "suppliers.view") ? sql`select id, name, code, phone, balance from suppliers where deleted_at is null and (name ilike ${like} or code ilike ${like} or phone ilike ${like}) order by name limit ${limit}` : empty,
    can(u, "purchases.view") ? sql`select p.id, p.ref_no, p.supplier_invoice_no, p.purchase_date, p.grand_total, s.name as supplier from purchases p join suppliers s on s.id = p.supplier_id
      where p.branch_id = ${ctx.branchId} and (p.ref_no ilike ${like} or p.supplier_invoice_no ilike ${like} or s.name ilike ${like}) order by p.id desc limit ${limit}` : empty,
  ]);
  return { sales, products, customers, suppliers, purchases } as SearchResult;
}
