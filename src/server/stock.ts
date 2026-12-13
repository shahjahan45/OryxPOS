import type { Tx } from "./db";
import { AppError } from "./errors";

export type MovementType =
  | "opening" | "sale" | "sale_return" | "sale_void" | "purchase" | "purchase_return"
  | "adjustment" | "transfer_out" | "transfer_in" | "damage" | "expired";

export interface BatchInfo { batchNo: string; mfgDate?: string | null; expiryDate?: string | null }
export interface Allocation { batchId: number; qty: number }

export interface StockMove {
  productId: number;
  branchId: number;
  qty: number; // signed
  type: MovementType;
  unitCost?: number;
  refType?: string;
  refId?: number;
  note?: string | null;
  userId?: number | null;
  allowNegative?: boolean;
  productName?: string;
  /** Inbound to a named batch (created if new). Batch-tracked products only. */
  batch?: BatchInfo | null;
  /** Explicit batches to take from / put back into (returns, voids, cancelled transfers, chosen batch). */
  allocations?: Allocation[] | null;
  /** Outbound may use expired batches (damage/expired write-offs, supplier returns). Sales never do. */
  allowExpired?: boolean;
  /** Business date (YYYY-MM-DD) used to decide what is expired. */
  today?: string;
}

const UNBATCHED = "UNBATCHED";

async function ensureBatch(tx: Tx, productId: number, branchId: number, b: BatchInfo, unitCost: number) {
  const [row] = await tx<{ id: number }[]>`
    insert into product_batches (product_id, branch_id, batch_no, mfg_date, expiry_date, unit_cost)
    values (${productId}, ${branchId}, ${b.batchNo.trim()}, ${b.mfgDate || null}, ${b.expiryDate || null}, ${unitCost})
    on conflict (product_id, branch_id, batch_no) do update set
      mfg_date = coalesce(excluded.mfg_date, product_batches.mfg_date),
      expiry_date = coalesce(excluded.expiry_date, product_batches.expiry_date)
    returning id`;
  return row.id;
}

/**
 * Applies a stock change with a row lock on the stock level so concurrent sales of the same product
 * cannot oversell, and writes the immutable ledger. For batch-tracked products the change is also
 * split across batches: inbound into the given batch, outbound first-expiry-first-out (FEFO), never
 * from expired batches for sales. Returns the batch allocations used (empty for untracked products).
 */
export async function moveStock(tx: Tx, m: StockMove): Promise<{ before: number; after: number; allocations: Allocation[] }> {
  await tx`insert into stock_levels (product_id, branch_id, quantity) values (${m.productId}, ${m.branchId}, 0) on conflict do nothing`;
  const [lvl] = await tx<{ quantity: number }[]>`
    select quantity from stock_levels where product_id = ${m.productId} and branch_id = ${m.branchId} for update`;
  const [prod] = await tx<{ track_batches: boolean; name: string }[]>`select track_batches, name from products where id = ${m.productId}`;
  const name = m.productName ?? prod?.name ?? `product #${m.productId}`;
  const before = Number(lvl.quantity);
  const after = Number((before + m.qty).toFixed(4));
  if (after < 0 && m.qty < 0 && !m.allowNegative) {
    throw new AppError(409, "INSUFFICIENT_STOCK", `Not enough stock for ${name}: available ${before}, requested ${-m.qty}.`, { product_id: m.productId, available: before });
  }

  // Split into (batch, qty) parts.
  let parts: { batchId: number | null; qty: number }[] = [{ batchId: null, qty: m.qty }];
  if (prod?.track_batches) {
    if (m.allocations?.length) {
      parts = m.allocations.map((a) => ({ batchId: a.batchId, qty: Math.sign(m.qty) * Math.abs(a.qty) }));
      if (m.qty < 0 && !m.allowNegative) {
        for (const a of m.allocations) {
          const [b] = await tx<{ quantity: number; batch_no: string }[]>`select quantity, batch_no from product_batches where id = ${a.batchId} for update`;
          if (!b || Number(b.quantity) + 1e-9 < Math.abs(a.qty)) throw new AppError(409, "INSUFFICIENT_STOCK", `Batch ${b?.batch_no ?? a.batchId} of ${name} has only ${b ? Number(b.quantity) : 0} left.`);
        }
      }
      const sum = parts.reduce((a, p) => a + p.qty, 0);
      if (Math.abs(sum - m.qty) > 1e-6) throw new AppError(500, "ALLOCATION_MISMATCH", "Batch allocation does not match the quantity.");
    } else if (m.qty > 0) {
      const id = await ensureBatch(tx, m.productId, m.branchId, m.batch ?? { batchNo: UNBATCHED }, m.unitCost ?? 0);
      parts = [{ batchId: id, qty: m.qty }];
    } else {
      const today = m.today ?? new Date().toISOString().slice(0, 10);
      const batches = await tx<{ id: number; quantity: number; expiry_date: string | null; batch_no: string }[]>`
        select id, quantity, to_char(expiry_date, 'YYYY-MM-DD') as expiry_date, batch_no from product_batches
        where product_id = ${m.productId} and branch_id = ${m.branchId} and quantity > 0
        order by expiry_date asc nulls last, id for update`;
      const usable = batches.filter((b) => m.allowExpired || !b.expiry_date || b.expiry_date >= today);
      let need = -m.qty;
      parts = [];
      for (const b of usable) {
        if (need <= 1e-9) break;
        const take = Math.min(need, Number(b.quantity));
        parts.push({ batchId: b.id, qty: -Number(take.toFixed(4)) });
        need = Number((need - take).toFixed(4));
      }
      if (need > 1e-9) {
        const expired = batches.filter((b) => !usable.includes(b)).reduce((a, b) => a + Number(b.quantity), 0);
        if (!m.allowNegative) {
          throw new AppError(409, expired > 0 ? "EXPIRED_STOCK" : "INSUFFICIENT_STOCK",
            expired > 0
              ? `Only ${usable.reduce((a, b) => a + Number(b.quantity), 0)} of ${name} is within its expiry date (${expired} expired). Expired stock cannot be sold.`
              : `Not enough stock for ${name} in batches.`,
            { product_id: m.productId });
        }
        // Allowed to go negative (offline sale or setting): book the remainder against the unbatched bucket.
        const id = await ensureBatch(tx, m.productId, m.branchId, { batchNo: UNBATCHED }, m.unitCost ?? 0);
        parts.push({ batchId: id, qty: -need });
      }
    }
  }

  let running = before;
  for (const p of parts) {
    const next = Number((running + p.qty).toFixed(4));
    if (p.batchId) await tx`update product_batches set quantity = quantity + ${p.qty}, updated_at = now() where id = ${p.batchId}`;
    await tx`insert into stock_movements (product_id, branch_id, type, qty_change, qty_before, qty_after, unit_cost, reference_type, reference_id, note, user_id, batch_id)
      values (${m.productId}, ${m.branchId}, ${m.type}, ${p.qty}, ${running}, ${next}, ${m.unitCost ?? 0}, ${m.refType ?? null}, ${m.refId ?? null}, ${m.note ?? null}, ${m.userId ?? null}, ${p.batchId})`;
    running = next;
  }
  await tx`update stock_levels set quantity = ${after}, updated_at = now() where product_id = ${m.productId} and branch_id = ${m.branchId}`;
  return { before, after, allocations: parts.filter((p) => p.batchId).map((p) => ({ batchId: p.batchId!, qty: Math.abs(p.qty) })) };
}

export async function saveAllocations(tx: Tx, refType: string, refId: number, allocs: Allocation[]) {
  for (const a of allocs) await tx`insert into stock_allocations (ref_type, ref_id, batch_id, qty) values (${refType}, ${refId}, ${a.batchId}, ${a.qty})`;
}

/**
 * Picks `qty` back out of earlier allocations (e.g. a partial return of a sale line) so stock goes
 * back into the same batches it came from; already-returned quantities are skipped.
 */
export async function takeFromAllocations(tx: Tx, refType: string, refId: number, qty: number, alreadyReturned = 0): Promise<Allocation[] | null> {
  const rows = await tx<{ batch_id: number; qty: number }[]>`select batch_id, qty from stock_allocations where ref_type = ${refType} and ref_id = ${refId} order by id`;
  if (!rows.length) return null;
  let skip = alreadyReturned, need = qty;
  const out: Allocation[] = [];
  for (const r of rows) {
    let avail = Number(r.qty);
    const s = Math.min(skip, avail); avail -= s; skip -= s;
    if (avail <= 0 || need <= 0) continue;
    const t = Math.min(avail, need);
    out.push({ batchId: r.batch_id, qty: Number(t.toFixed(4)) });
    need = Number((need - t).toFixed(4));
  }
  if (need > 1e-9) { if (out.length) out[out.length - 1].qty = Number((out[out.length - 1].qty + need).toFixed(4)); else out.push({ batchId: rows[rows.length - 1].batch_id, qty: need }); }
  return out;
}

/** Sum of stock for a product across all branches (for weighted-average cost). */
export async function totalStock(tx: Tx, productId: number) {
  const [r] = await tx<{ q: number }[]>`select coalesce(sum(quantity),0) as q from stock_levels where product_id = ${productId}`;
  return Number(r.q);
}
