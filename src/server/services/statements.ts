import { sql } from "../db";

export interface LedgerRow { date: Date; type: string; ref: string; ref_id: number | null; debit: number; credit: number; balance?: number }

export async function customerLedger(customerId: number): Promise<LedgerRow[]> {
  const [c] = await sql`select opening_balance, created_at from customers where id = ${customerId}`;
  const rows = await sql<LedgerRow[]>`
    select created_at as date, 'Invoice' as type, invoice_no as ref, id as ref_id, grand_total as debit, 0::numeric as credit from sales where customer_id = ${customerId} and status = 'completed'
    union all
    select sp.created_at, 'Payment · ' || pm.name, s.invoice_no, s.id, 0, sp.amount from sale_payments sp join sales s on s.id = sp.sale_id join payment_methods pm on pm.id = sp.method_id
      where s.customer_id = ${customerId} and s.status = 'completed'
    union all
    select cp.created_at, 'Payment · ' || pm.name, coalesce(s.invoice_no, 'On account'), cp.sale_id, 0, cp.amount from customer_payments cp join payment_methods pm on pm.id = cp.method_id
      left join sales s on s.id = cp.sale_id where cp.customer_id = ${customerId} and (cp.sale_id is null or s.status = 'voided')
    union all
    select r.created_at, 'Return', r.return_no, r.sale_id, 0, r.total from sale_returns r where r.customer_id = ${customerId}
    union all
    select r.created_at, 'Refund paid', r.return_no, r.sale_id, r.refund_amount, 0 from sale_returns r join payment_methods pm on pm.id = r.refund_method_id
      where r.customer_id = ${customerId} and r.refund_amount > 0 and pm.type <> 'credit'
    order by 1, 2 desc`;
  const out: LedgerRow[] = [];
  if (Number(c.opening_balance) !== 0) out.push({ date: c.created_at, type: "Opening balance", ref: "", ref_id: null, debit: Math.max(0, Number(c.opening_balance)), credit: Math.max(0, -Number(c.opening_balance)) });
  return out.concat(rows.map((r) => ({ ...r, debit: Number(r.debit), credit: Number(r.credit) })));
}

export async function supplierLedger(supplierId: number): Promise<LedgerRow[]> {
  const [s] = await sql`select opening_balance, created_at from suppliers where id = ${supplierId}`;
  const rows = await sql<LedgerRow[]>`
    select created_at as date, 'Purchase' as type, ref_no || coalesce(' / ' || supplier_invoice_no, '') as ref, id as ref_id, 0::numeric as debit, grand_total as credit from purchases where supplier_id = ${supplierId}
    union all
    select pp.created_at, 'Payment · ' || pm.name, coalesce(p.ref_no, 'On account'), pp.purchase_id, pp.amount, 0 from purchase_payments pp join payment_methods pm on pm.id = pp.method_id
      left join purchases p on p.id = pp.purchase_id where pp.supplier_id = ${supplierId}
    union all
    select r.created_at, 'Return (debit note)', r.ref_no, r.purchase_id, r.total, 0 from purchase_returns r where r.supplier_id = ${supplierId}
    order by 1, 2`;
  const out: LedgerRow[] = [];
  // For suppliers, "credit" increases what we owe; "debit" reduces it.
  if (Number(s.opening_balance) !== 0) out.push({ date: s.created_at, type: "Opening balance", ref: "", ref_id: null, debit: Math.max(0, -Number(s.opening_balance)), credit: Math.max(0, Number(s.opening_balance)) });
  return out.concat(rows.map((r) => ({ ...r, debit: Number(r.debit), credit: Number(r.credit) })));
}

/** Applies a period filter and running balance. sign = +1 for customers (debit increases), -1 for suppliers. */
export function statement(rows: LedgerRow[], from: string | null, to: string | null, sign: 1 | -1) {
  const f = from ? new Date(from + "T00:00:00") : null;
  const t = to ? new Date(to + "T23:59:59.999") : null;
  let opening = 0;
  const inPeriod: LedgerRow[] = [];
  for (const r of rows) {
    const d = new Date(r.date);
    const delta = sign * (r.debit - r.credit);
    if (f && d < f) opening += delta;
    else if (!t || d <= t) inPeriod.push(r);
  }
  let bal = opening;
  const lines = inPeriod.map((r) => { bal += sign * (r.debit - r.credit); return { ...r, balance: Math.round(bal * 10000) / 10000 }; });
  return {
    opening: Math.round(opening * 10000) / 10000, lines, closing: Math.round(bal * 10000) / 10000,
    debit: inPeriod.reduce((a, r) => a + r.debit, 0), credit: inPeriod.reduce((a, r) => a + r.credit, 0),
  };
}
