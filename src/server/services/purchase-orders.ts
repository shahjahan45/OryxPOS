import { sql } from "../db";
import type { Tx } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { assertBranchAccess, can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { getSettings } from "../settings";
import { nextDocNumber } from "../sequences";
import { m, M } from "../money";
import type { PurchaseOrderInput } from "@/lib/schemas";

/**
 * Purchase orders: draft -> ordered -> partial -> received, or cancelled.
 * A PO never moves stock; goods arrive through a purchase (goods received) that references the PO,
 * which updates received quantities and the PO status (see createPurchase).
 */

async function writeItems(tx: Tx, poId: number, input: PurchaseOrderInput, d: number) {
  let subtotal = 0, taxTotal = 0;
  const seen = new Set<number>();
  for (const it of input.items) {
    if (seen.has(it.product_id)) throw unprocessable("Each product can appear only once on an order.");
    seen.add(it.product_id);
    const [p] = await tx`select id, name, has_variants from products where id = ${it.product_id} and deleted_at is null`;
    if (!p) throw unprocessable(`Product #${it.product_id} not found.`);
    if (p.has_variants) throw unprocessable(`${p.name} has variants; order the individual variants instead.`);
    const net = Math.round(it.qty * m(it.unit_cost, d));
    const tax = Math.round((net * it.tax_rate) / 100);
    subtotal += net; taxTotal += tax;
    await tx`insert into purchase_order_items (po_id, product_id, qty, unit_cost, tax_rate) values (${poId}, ${it.product_id}, ${it.qty}, ${it.unit_cost}, ${it.tax_rate})`;
  }
  await tx`update purchase_orders set subtotal = ${M(subtotal, d)}, tax_total = ${M(taxTotal, d)}, grand_total = ${M(subtotal + taxTotal, d)} where id = ${poId}`;
  return M(subtotal + taxTotal, d);
}

async function checkSupplier(tx: Tx, id: number) {
  const [s] = await tx`select id from suppliers where id = ${id} and deleted_at is null and is_active`;
  if (!s) throw unprocessable("Supplier not found.", [{ path: "supplier_id", message: "Choose a supplier" }]);
}

export async function createPurchaseOrder(ctx: Ctx, input: PurchaseOrderInput) {
  if (!can(ctx.user, "purchases.create")) throw forbidden();
  assertBranchAccess(ctx.user, ctx.branchId);
  const d = (await getSettings()).currency.decimals;
  return sql.begin(async (tx) => {
    await checkSupplier(tx, input.supplier_id);
    const refNo = await nextDocNumber(tx, ctx.branchId, "purchase_order");
    const ordered = input.status === "ordered";
    const [po] = await tx`insert into purchase_orders (ref_no, supplier_id, branch_id, status, order_date, expected_date, note, created_by, ordered_at)
      values (${refNo}, ${input.supplier_id}, ${ctx.branchId}, ${input.status}, ${input.order_date}, ${input.expected_date ?? null},
        ${input.note ?? null}, ${ctx.user.id}, ${ordered ? new Date() : null}) returning id`;
    const total = await writeItems(tx, po.id, input, d);
    await auditCtx(ctx, { action: "purchase_order.create", entity: "purchase_order", entityId: po.id, after: { ref_no: refNo, status: input.status, total } }, tx);
    return { id: po.id, ref_no: refNo };
  });
}

export async function updatePurchaseOrder(ctx: Ctx, id: number, input: PurchaseOrderInput) {
  if (!can(ctx.user, "purchases.create")) throw forbidden();
  const d = (await getSettings()).currency.decimals;
  return sql.begin(async (tx) => {
    const [po] = await tx`select * from purchase_orders where id = ${id} for update`;
    if (!po) throw notFound("Purchase order not found.");
    assertBranchAccess(ctx.user, po.branch_id);
    if (po.status !== "draft") throw conflict("Only draft purchase orders can be edited.");
    await checkSupplier(tx, input.supplier_id);
    await tx`delete from purchase_order_items where po_id = ${id}`;
    const ordered = input.status === "ordered";
    await tx`update purchase_orders set supplier_id = ${input.supplier_id}, order_date = ${input.order_date}, expected_date = ${input.expected_date ?? null},
      note = ${input.note ?? null}, status = ${input.status}, ordered_at = ${ordered ? new Date() : null} where id = ${id}`;
    const total = await writeItems(tx, id, input, d);
    await auditCtx(ctx, { action: "purchase_order.update", entity: "purchase_order", entityId: id, before: { status: po.status, total: po.grand_total }, after: { status: input.status, total } }, tx);
    return { id };
  });
}

/** Moves a PO to "ordered" (sent to the supplier) or "cancelled". */
export async function setPurchaseOrderStatus(ctx: Ctx, id: number, action: "order" | "cancel" | "close") {
  if (!can(ctx.user, "purchases.create")) throw forbidden();
  return sql.begin(async (tx) => {
    const [po] = await tx`select * from purchase_orders where id = ${id} for update`;
    if (!po) throw notFound("Purchase order not found.");
    assertBranchAccess(ctx.user, po.branch_id);
    let status: string;
    if (action === "order") {
      if (po.status !== "draft") throw conflict("Only draft purchase orders can be marked as ordered.");
      status = "ordered";
      await tx`update purchase_orders set status = 'ordered', ordered_at = now() where id = ${id}`;
    } else if (action === "cancel") {
      if (po.status !== "draft" && po.status !== "ordered") throw conflict("Only draft or ordered purchase orders with nothing received can be cancelled. Close a partly received order instead.");
      status = "cancelled";
      await tx`update purchase_orders set status = 'cancelled', closed_at = now() where id = ${id}`;
    } else {
      // short-close a partly received order: the rest will not be delivered
      if (po.status !== "partial") throw conflict("Only partly received purchase orders can be closed.");
      status = "received";
      await tx`update purchase_orders set status = 'received', closed_at = now(), note = concat_ws(E'\n', note, ${"Closed short by " + ctx.user.name}::text) where id = ${id}`;
    }
    await auditCtx(ctx, { action: `purchase_order.${action}`, entity: "purchase_order", entityId: id, before: { status: po.status }, after: { status } }, tx);
    return { id, status };
  });
}

export async function getPurchaseOrder(ctx: Ctx, id: number) {
  if (!can(ctx.user, "purchases.view")) throw forbidden();
  const [po] = await sql`select po.*, to_char(po.order_date, 'YYYY-MM-DD') as order_day, to_char(po.expected_date, 'YYYY-MM-DD') as expected_day, s.name as supplier_name, s.email as supplier_email, s.phone as supplier_phone, s.address as supplier_address,
      b.name as branch_name, b.address as branch_address, u.name as created_by_name
    from purchase_orders po join suppliers s on s.id = po.supplier_id join branches b on b.id = po.branch_id left join users u on u.id = po.created_by
    where po.id = ${id}`;
  if (!po) throw notFound("Purchase order not found.");
  assertBranchAccess(ctx.user, po.branch_id);
  const items = await sql`select i.*, p.name, p.sku, p.track_batches, coalesce(un.short_name,'') as unit
    from purchase_order_items i join products p on p.id = i.product_id left join units un on un.id = p.unit_id where i.po_id = ${id} order by i.id`;
  const receipts = await sql`select id, ref_no, purchase_date, grand_total from purchases where purchase_order_id = ${id} order by id`;
  return Object.assign(po, { items, receipts });
}
