import { toMainCurrency } from "./currencies";
import { saveLevelPrices } from "./price-levels";
import { sql } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { assertBranchAccess, can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { businessToday, getSettings } from "../settings";
import { nextDocNumber } from "../sequences";
import { moveStock, saveAllocations, takeFromAllocations, totalStock } from "../stock";
import type { Tx } from "../db";
import { paymentStatus, weightedAverageCost } from "@/lib/domain/cart";
import { m, M } from "../money";
import type { ProductInput, PurchaseInput } from "@/lib/schemas";

// ---------------------------------------------------------------- products
async function checkVariantRules(tx: Tx, input: ProductInput, selfId?: number) {
  if (input.has_variants && input.parent_id) throw unprocessable("A variant cannot have variants of its own.", [{ path: "has_variants", message: "Not allowed for a variant" }]);
  if (input.parent_id) {
    if (selfId && input.parent_id === selfId) throw unprocessable("A product cannot be its own parent.");
    const [parent] = await tx`select id, has_variants from products where id = ${input.parent_id} and deleted_at is null`;
    if (!parent || !parent.has_variants) throw unprocessable("The parent product does not accept variants.", [{ path: "parent_id", message: "Choose a product with variants" }]);
  }
}

/**
 * One code, one product: a barcode may not repeat, and may not equal another product's SKU
 * (a scan would otherwise be ambiguous). Answers with the product that already uses it.
 */
export async function assertUniqueCodes(tx: Tx, codes: { sku?: string | null; barcode?: string | null }, selfId: number | null = null) {
  const sku = codes.sku?.trim() || null;
  const barcode = codes.barcode?.trim() || null;
  if (barcode) {
    const [d] = await tx`select id, name, sku, barcode from products where deleted_at is null and id <> ${selfId ?? 0}
      and (barcode = ${barcode} or lower(sku) = lower(${barcode})) limit 1`;
    if (d) throw unprocessable(`Barcode ${barcode} is already used by “${d.name}” (${d.barcode === barcode ? "barcode" : "SKU"}).`, [{ path: "barcode", message: `Already used by ${d.name}` }]);
  }
  if (sku) {
    const [d] = await tx`select id, name from products where deleted_at is null and id <> ${selfId ?? 0}
      and (lower(sku) = lower(${sku}) or barcode = ${sku}) limit 1`;
    if (d) throw unprocessable(`SKU ${sku} is already used by “${d.name}”.`, [{ path: "sku", message: `Already used by ${d.name}` }]);
  }
}

export async function createProduct(ctx: Ctx, input: ProductInput) {
  if (!can(ctx.user, "products.manage")) throw forbidden();
  return sql.begin(async (tx) => {
    await checkVariantRules(tx, input);
    if (input.parent_id) {
      if (!input.variant_label) throw unprocessable("Enter the variant (e.g. Red / L).", [{ path: "variant_label", message: "Required for a variant" }]);
      const [parent] = await tx`select name from products where id = ${input.parent_id}`;
      input = { ...input, name: `${parent.name} - ${input.variant_label}` };
    }
    let sku = input.sku?.trim();
    if (!sku) {
      const [{ n }] = await tx`select coalesce(max(id),0) + 1 as n from products`;
      sku = `SKU-${String(n).padStart(6, "0")}`;
    }
    await assertUniqueCodes(tx, { sku, barcode: input.has_variants ? null : input.barcode });
    // A parent with variants is a catalogue grouping: it is not sold and holds no stock itself.
    const trackStock = input.has_variants ? false : input.track_stock;
    const trackBatches = trackStock && input.track_batches;
    const [p] = await tx`insert into products (name, sku, barcode, category_id, brand_id, unit_id, tax_rate_id, cost_price, selling_price,
        track_stock, min_stock, description, image_url, is_active, created_by, updated_by, track_batches, has_variants, parent_id, variant_label)
      values (${input.name}, ${sku}, ${input.has_variants ? null : input.barcode ?? null}, ${input.category_id ?? null}, ${input.brand_id ?? null}, ${input.unit_id ?? null},
        ${input.tax_rate_id ?? null}, ${input.cost_price}, ${input.selling_price}, ${trackStock}, ${input.min_stock},
        ${input.description ?? null}, ${input.image_url ?? null}, ${input.is_active}, ${ctx.user.id}, ${ctx.user.id},
        ${trackBatches}, ${!!input.has_variants}, ${input.parent_id ?? null}, ${input.parent_id ? input.variant_label ?? null : null})
      returning id`;
    await tx`insert into price_history (product_id, new_cost, new_price, source, changed_by) values (${p.id}, ${input.cost_price}, ${input.selling_price}, 'manual', ${ctx.user.id})`;
    await saveLevelPrices(tx, ctx, Number(p.id), input.level_prices);
    if (input.opening_stock && input.opening_stock > 0 && trackStock) {
      await moveStock(tx, { productId: p.id, branchId: ctx.branchId, qty: input.opening_stock, type: "opening", unitCost: input.cost_price,
        refType: "product", refId: p.id, userId: ctx.user.id, note: "Opening stock",
        batch: trackBatches ? { batchNo: input.opening_batch_no || "OPENING", expiryDate: input.opening_expiry_date } : null });
    }
    await auditCtx(ctx, { action: "product.create", entity: "product", entityId: p.id, after: { ...input, sku } }, tx);
    return { id: p.id, sku };
  });
}

export async function updateProduct(ctx: Ctx, id: number, input: ProductInput, canSeeCost: boolean) {
  if (!can(ctx.user, "products.manage")) throw forbidden();
  return sql.begin(async (tx) => {
    const [before] = await tx`select * from products where id = ${id} and deleted_at is null for update`;
    if (!before) throw notFound("Product not found.");
    // parent/variant structure is fixed after creation except switching a fresh product into a parent
    const parentId = before.parent_id ? Number(before.parent_id) : null;
    let hasVariants = Boolean(before.has_variants);
    if (input.has_variants !== undefined && input.has_variants !== hasVariants) {
      if (input.has_variants) {
        if (parentId) throw unprocessable("A variant cannot have variants of its own.");
        const [{ q }] = await tx`select coalesce(sum(abs(quantity)),0) as q from stock_levels where product_id = ${id}`;
        const [{ n }] = await tx`select count(*)::int as n from sale_items where product_id = ${id}`;
        if (Number(q) > 0 || n > 0) throw conflict("This product already has stock or sales. Create a new parent product and add it as a variant instead.");
      } else {
        const [{ n }] = await tx`select count(*)::int as n from products where parent_id = ${id} and deleted_at is null`;
        if (n > 0) throw conflict("Delete or move its variants first.");
      }
      hasVariants = !!input.has_variants;
    }
    const trackStock = hasVariants ? false : input.track_stock;
    const trackBatches = trackStock && input.track_batches;
    if (trackBatches && !before.track_batches) {
      // Start batch tracking: existing stock becomes an "UNBATCHED" batch per branch (no expiry).
      const levels = await tx`select branch_id, quantity from stock_levels where product_id = ${id}`;
      for (const l of levels) {
        const [{ q }] = await tx`select coalesce(sum(quantity),0) as q from product_batches where product_id = ${id} and branch_id = ${l.branch_id}`;
        const diff = Number((Number(l.quantity) - Number(q)).toFixed(4));
        if (diff !== 0) {
          await tx`insert into product_batches (product_id, branch_id, batch_no, quantity, unit_cost) values (${id}, ${l.branch_id}, 'UNBATCHED', ${diff}, ${before.cost_price})
            on conflict (product_id, branch_id, batch_no) do update set quantity = product_batches.quantity + ${diff}, updated_at = now()`;
        }
      }
    } else if (!trackBatches && before.track_batches) {
      // Stop batch tracking: batch quantities are cleared (history stays in the stock ledger).
      await tx`update product_batches set quantity = 0, updated_at = now() where product_id = ${id} and quantity <> 0`;
    }
    const cost = canSeeCost ? input.cost_price : Number(before.cost_price);
    let name = input.name;
    if (parentId) {
      if (!input.variant_label) throw unprocessable("Enter the variant (e.g. Red / L).", [{ path: "variant_label", message: "Required for a variant" }]);
      const [parent] = await tx`select name from products where id = ${parentId}`;
      name = `${parent.name} - ${input.variant_label}`;
    }
    await assertUniqueCodes(tx, { sku: input.sku?.trim() || before.sku, barcode: hasVariants ? null : input.barcode }, id);
    await tx`update products set name = ${name}, sku = ${input.sku?.trim() || before.sku}, barcode = ${hasVariants ? null : input.barcode ?? null},
      category_id = ${input.category_id ?? null}, brand_id = ${input.brand_id ?? null}, unit_id = ${input.unit_id ?? null},
      tax_rate_id = ${input.tax_rate_id ?? null}, cost_price = ${cost}, selling_price = ${input.selling_price},
      track_stock = ${trackStock}, min_stock = ${input.min_stock}, description = ${input.description ?? null},
      image_url = ${input.image_url ?? null}, is_active = ${input.is_active}, updated_by = ${ctx.user.id},
      track_batches = ${trackBatches}, has_variants = ${hasVariants}, variant_label = ${parentId ? input.variant_label ?? null : null} where id = ${id}`;
    if (Number(before.cost_price) !== cost || Number(before.selling_price) !== input.selling_price) {
      await tx`insert into price_history (product_id, old_cost, new_cost, old_price, new_price, source, changed_by)
        values (${id}, ${before.cost_price}, ${cost}, ${before.selling_price}, ${input.selling_price}, 'manual', ${ctx.user.id})`;
    }
    await saveLevelPrices(tx, ctx, id, input.level_prices);
    if (hasVariants && name !== before.name) {
      await tx`update products set name = ${name} || ' - ' || variant_label, updated_by = ${ctx.user.id} where parent_id = ${id} and variant_label is not null`;
    }
    await auditCtx(ctx, { action: "product.update", entity: "product", entityId: id, before, after: input }, tx);
    return { id };
  });
}

/** Creates variants of a parent product from a list of labels (e.g. every size × colour combination). */
export async function createVariants(ctx: Ctx, parentId: number, input: { labels: string[]; selling_price?: number | null; cost_price?: number | null }) {
  if (!can(ctx.user, "products.manage")) throw forbidden();
  return sql.begin(async (tx) => {
    const [p] = await tx`select * from products where id = ${parentId} and deleted_at is null for update`;
    if (!p || !p.has_variants) throw unprocessable("This product does not have variants.");
    const existing = new Set((await tx`select lower(variant_label) as l from products where parent_id = ${parentId} and deleted_at is null`).map((r) => r.l as string));
    const labels = [...new Set(input.labels.map((l) => l.trim()).filter(Boolean))].filter((l) => !existing.has(l.toLowerCase()));
    if (!labels.length) throw unprocessable("All of these variants already exist.");
    if (labels.length > 200) throw unprocessable("Create at most 200 variants at a time.");
    const [{ n }] = await tx`select count(*)::int as n from products where parent_id = ${parentId}`;
    const created: { id: number; sku: string; name: string }[] = [];
    let i = n;
    for (const label of labels) {
      let sku = `${p.sku}-${String(++i).padStart(2, "0")}`;
      while ((await tx`select 1 from products where sku = ${sku}`).length) sku = `${p.sku}-${String(++i).padStart(2, "0")}`;
      const name = `${p.name} - ${label}`;
      const price = input.selling_price ?? Number(p.selling_price);
      const cost = input.cost_price ?? Number(p.cost_price);
      const [v] = await tx`insert into products (name, sku, category_id, brand_id, unit_id, tax_rate_id, cost_price, selling_price, track_stock, min_stock,
          description, image_url, is_active, created_by, updated_by, track_batches, parent_id, variant_label)
        values (${name}, ${sku}, ${p.category_id}, ${p.brand_id}, ${p.unit_id}, ${p.tax_rate_id}, ${cost}, ${price}, true, ${p.min_stock},
          ${p.description}, ${p.image_url}, ${p.is_active}, ${ctx.user.id}, ${ctx.user.id}, false, ${parentId}, ${label}) returning id`;
      await tx`insert into price_history (product_id, new_cost, new_price, source, changed_by) values (${v.id}, ${cost}, ${price}, 'manual', ${ctx.user.id})`;
      created.push({ id: v.id, sku, name });
    }
    await auditCtx(ctx, { action: "product.variants_create", entity: "product", entityId: parentId, after: { labels } }, tx);
    return { created };
  });
}

export async function deleteProduct(ctx: Ctx, id: number, restore = false) {
  if (!can(ctx.user, "products.manage")) throw forbidden();
  if (!restore) {
    const [{ n }] = await sql`select count(*)::int as n from products where parent_id = ${id} and deleted_at is null`;
    if (n > 0) throw conflict("Delete its variants first.");
  }
  const [p] = await sql`update products set deleted_at = ${restore ? null : new Date()}, deleted_by = ${restore ? null : ctx.user.id}
    where id = ${id} returning id, name`;
  if (!p) throw notFound("Product not found.");
  await auditCtx(ctx, { action: restore ? "product.restore" : "product.delete", entity: "product", entityId: id, after: { name: p.name } });
  return { id };
}

// ---------------------------------------------------------------- adjustments
export async function createAdjustment(ctx: Ctx, input: {
  reason: string; note?: string | null;
  items: { product_id: number; qty_change: number; batch_id?: number | null; batch_no?: string | null; expiry_date?: string | null }[];
}) {
  if (!can(ctx.user, "inventory.adjust")) throw forbidden();
  assertBranchAccess(ctx.user, ctx.branchId);
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const refNo = await nextDocNumber(tx, ctx.branchId, "adjustment");
    const [adj] = await tx`insert into stock_adjustments (ref_no, branch_id, reason, note, created_by)
      values (${refNo}, ${ctx.branchId}, ${input.reason}, ${input.note ?? null}, ${ctx.user.id}) returning id`;
    let value = 0;
    for (const it of input.items) {
      const [p] = await tx`select id, name, cost_price, track_stock, track_batches from products where id = ${it.product_id} and deleted_at is null`;
      if (!p) throw unprocessable(`Product #${it.product_id} not found.`);
      if (!p.track_stock) throw unprocessable(`${p.name} does not track stock.`);
      let allocations = null;
      let batch = null;
      if (p.track_batches && it.batch_id) {
        const [b] = await tx`select id from product_batches where id = ${it.batch_id} and product_id = ${p.id} and branch_id = ${ctx.branchId}`;
        if (!b) throw unprocessable(`That batch of ${p.name} is not in this branch.`);
        allocations = [{ batchId: Number(b.id), qty: Math.abs(it.qty_change) }];
      } else if (p.track_batches && it.qty_change > 0 && it.batch_no) {
        batch = { batchNo: it.batch_no, expiryDate: it.expiry_date ?? null };
      }
      const [row] = await tx`insert into stock_adjustment_items (adjustment_id, product_id, qty_change, unit_cost, batch_id)
        values (${adj.id}, ${p.id}, ${it.qty_change}, ${p.cost_price}, ${it.batch_id ?? null}) returning id`;
      const type = input.reason === "expired" ? "expired" : input.reason === "damage" ? "damage" : input.reason === "opening_stock" ? "opening" : "adjustment";
      const res = await moveStock(tx, { productId: p.id, branchId: ctx.branchId, qty: it.qty_change, type, unitCost: Number(p.cost_price),
        refType: "adjustment", refId: adj.id, userId: ctx.user.id, note: input.reason, productName: p.name,
        allocations, batch, allowExpired: true, today: businessToday(settings) });
      await saveAllocations(tx, "adjustment_item", row.id, res.allocations);
      value += Math.round(it.qty_change * m(p.cost_price, d));
    }
    await tx`update stock_adjustments set total_value = ${M(value, d)} where id = ${adj.id}`;
    await auditCtx(ctx, { action: "stock.adjust", entity: "stock_adjustment", entityId: adj.id, after: input }, tx);
    return { id: adj.id, ref_no: refNo };
  });
}

// ---------------------------------------------------------------- transfers
export async function createTransfer(ctx: Ctx, input: { to_branch_id: number; note?: string | null; items: { product_id: number; qty: number }[] }) {
  if (!can(ctx.user, "inventory.transfer")) throw forbidden();
  assertBranchAccess(ctx.user, ctx.branchId);
  if (input.to_branch_id === ctx.branchId) throw unprocessable("Choose a different destination branch.");
  const today = businessToday(await getSettings());
  return sql.begin(async (tx) => {
    const [dest] = await tx`select id from branches where id = ${input.to_branch_id} and deleted_at is null and is_active`;
    if (!dest) throw unprocessable("Destination branch not found.");
    const refNo = await nextDocNumber(tx, ctx.branchId, "transfer");
    const [t] = await tx`insert into stock_transfers (ref_no, from_branch_id, to_branch_id, note, created_by)
      values (${refNo}, ${ctx.branchId}, ${input.to_branch_id}, ${input.note ?? null}, ${ctx.user.id}) returning id`;
    for (const it of input.items) {
      const [p] = await tx`select id, name, cost_price from products where id = ${it.product_id} and deleted_at is null and track_stock`;
      if (!p) throw unprocessable(`Product #${it.product_id} cannot be transferred.`);
      const [row] = await tx`insert into stock_transfer_items (transfer_id, product_id, qty, unit_cost) values (${t.id}, ${p.id}, ${it.qty}, ${p.cost_price}) returning id`;
      const res = await moveStock(tx, { productId: p.id, branchId: ctx.branchId, qty: -it.qty, type: "transfer_out", unitCost: Number(p.cost_price),
        refType: "transfer", refId: t.id, userId: ctx.user.id, productName: p.name, today });
      await saveAllocations(tx, "transfer_item", row.id, res.allocations);
    }
    await auditCtx(ctx, { action: "stock.transfer_send", entity: "stock_transfer", entityId: t.id, after: input }, tx);
    return { id: t.id, ref_no: refNo };
  });
}

export async function receiveTransfer(ctx: Ctx, id: number) {
  if (!can(ctx.user, "inventory.transfer")) throw forbidden();
  return sql.begin(async (tx) => {
    const [t] = await tx`select * from stock_transfers where id = ${id} for update`;
    if (!t) throw notFound("Transfer not found.");
    assertBranchAccess(ctx.user, t.to_branch_id);
    if (t.status !== "sent") throw conflict("This transfer is not awaiting receipt.");
    const items = await tx`select * from stock_transfer_items where transfer_id = ${id}`;
    for (const it of items) {
      // Batches travel with the stock: the same batch number and expiry are recreated at the destination.
      const allocs = await tx`select b.batch_no, to_char(b.mfg_date, 'YYYY-MM-DD') as mfg, to_char(b.expiry_date, 'YYYY-MM-DD') as exp, b.unit_cost, a.qty
        from stock_allocations a join product_batches b on b.id = a.batch_id where a.ref_type = 'transfer_item' and a.ref_id = ${it.id} order by a.id`;
      if (allocs.length) {
        for (const a of allocs) {
          await moveStock(tx, { productId: it.product_id, branchId: t.to_branch_id, qty: Number(a.qty), type: "transfer_in",
            unitCost: Number(it.unit_cost), refType: "transfer", refId: id, userId: ctx.user.id,
            batch: { batchNo: a.batch_no, mfgDate: a.mfg, expiryDate: a.exp } });
        }
      } else {
        await moveStock(tx, { productId: it.product_id, branchId: t.to_branch_id, qty: Number(it.qty), type: "transfer_in",
          unitCost: Number(it.unit_cost), refType: "transfer", refId: id, userId: ctx.user.id });
      }
      await tx`update stock_transfer_items set qty_received = qty where id = ${it.id}`;
    }
    await tx`update stock_transfers set status = 'received', received_by = ${ctx.user.id}, received_at = now() where id = ${id}`;
    await auditCtx(ctx, { action: "stock.transfer_receive", entity: "stock_transfer", entityId: id }, tx);
    return { id };
  });
}

export async function cancelTransfer(ctx: Ctx, id: number) {
  if (!can(ctx.user, "inventory.transfer")) throw forbidden();
  return sql.begin(async (tx) => {
    const [t] = await tx`select * from stock_transfers where id = ${id} for update`;
    if (!t) throw notFound("Transfer not found.");
    assertBranchAccess(ctx.user, t.from_branch_id);
    if (t.status !== "sent") throw conflict("Only transfers in transit can be cancelled.");
    const items = await tx`select * from stock_transfer_items where transfer_id = ${id}`;
    for (const it of items) {
      const allocations = await takeFromAllocations(tx, "transfer_item", it.id, Number(it.qty));
      await moveStock(tx, { productId: it.product_id, branchId: t.from_branch_id, qty: Number(it.qty), type: "transfer_in",
        unitCost: Number(it.unit_cost), refType: "transfer", refId: id, userId: ctx.user.id, note: "Transfer cancelled", allocations });
    }
    await tx`update stock_transfers set status = 'cancelled' where id = ${id}`;
    await auditCtx(ctx, { action: "stock.transfer_cancel", entity: "stock_transfer", entityId: id }, tx);
    return { id };
  });
}

// ---------------------------------------------------------------- purchases
export async function createPurchase(ctx: Ctx, input: PurchaseInput) {
  if (!can(ctx.user, "purchases.create")) throw forbidden();
  assertBranchAccess(ctx.user, ctx.branchId);
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const [sup] = await tx`select id, name from suppliers where id = ${input.supplier_id} and deleted_at is null for update`;
    if (!sup) throw unprocessable("Supplier not found.");
    let subtotal = 0, taxTotal = 0;
    const lines = input.items.map((it) => {
      const net = Math.round(it.qty * m(it.unit_cost, d));
      const tax = Math.round((net * it.tax_rate) / 100);
      subtotal += net; taxTotal += tax;
      return { ...it, net, tax };
    });
    const discount = m(input.discount, d);
    if (discount > subtotal) throw unprocessable("Discount cannot exceed the subtotal.");
    const grand = subtotal - discount + taxTotal + m(input.shipping, d);
    const paid = input.payment ? Math.min(m(input.payment.amount, d), grand) : 0;
    // Receiving against a purchase order: lines must belong to it and cannot exceed what is still outstanding.
    let po: { id: number; ref_no: string } | null = null;
    const poItems = new Map<number, { product_id: number; outstanding: number }>();
    if (input.purchase_order_id) {
      const [o] = await tx`select * from purchase_orders where id = ${input.purchase_order_id} for update`;
      if (!o) throw unprocessable("Purchase order not found.");
      if (Number(o.supplier_id) !== Number(sup.id)) throw unprocessable("The purchase order belongs to a different supplier.");
      if (Number(o.branch_id) !== ctx.branchId) throw unprocessable("Receive this purchase order in its own branch.");
      if (o.status !== "ordered" && o.status !== "partial") throw conflict("Only ordered or partly received purchase orders can be received.");
      po = { id: Number(o.id), ref_no: o.ref_no };
      for (const r of await tx`select id, product_id, qty, received_qty from purchase_order_items where po_id = ${o.id} for update`) {
        poItems.set(Number(r.id), { product_id: Number(r.product_id), outstanding: Number(r.qty) - Number(r.received_qty) });
      }
    }
    const refNo = await nextDocNumber(tx, ctx.branchId, "purchase");
    const [pur] = await tx`insert into purchases (ref_no, supplier_invoice_no, supplier_id, branch_id, purchase_date, due_date, subtotal,
        discount, tax_total, shipping, grand_total, paid_total, balance_due, payment_status, note, created_by, purchase_order_id)
      values (${refNo}, ${input.supplier_invoice_no ?? null}, ${sup.id}, ${ctx.branchId}, ${input.purchase_date}, ${input.due_date ?? null},
        ${M(subtotal, d)}, ${M(discount, d)}, ${M(taxTotal, d)}, ${input.shipping}, ${M(grand, d)}, ${M(paid, d)}, ${M(grand - paid, d)},
        ${paymentStatus(grand, paid)}, ${input.note ?? null}, ${ctx.user.id}, ${po?.id ?? null})
      returning id`;
    for (const l of lines) {
      const [p] = await tx`select id, name, cost_price, selling_price, track_stock, track_batches, has_variants from products where id = ${l.product_id} and deleted_at is null for update`;
      if (!p) throw unprocessable(`Product #${l.product_id} not found.`);
      if (p.has_variants) throw unprocessable(`${p.name} has variants; buy the individual variants instead.`);
      if (l.po_item_id) {
        if (!po) throw unprocessable("Order lines can only be received with their purchase order.");
        const pi = poItems.get(l.po_item_id);
        if (!pi || pi.product_id !== Number(p.id)) throw unprocessable(`${p.name} is not on purchase order ${po.ref_no}.`);
        if (l.qty > pi.outstanding + 1e-9) throw unprocessable(`Only ${pi.outstanding} of ${p.name} is still outstanding on ${po.ref_no}.`);
        pi.outstanding -= l.qty;
        await tx`update purchase_order_items set received_qty = received_qty + ${l.qty} where id = ${l.po_item_id}`;
      }
      const batchNo = p.track_batches ? (l.batch_no?.trim() || refNo) : null;
      if (p.track_batches && l.expiry_date && l.mfg_date && l.expiry_date < l.mfg_date) throw unprocessable(`${p.name}: expiry date is before the manufacture date.`);
      await tx`insert into purchase_items (purchase_id, product_id, qty, unit_cost, tax_rate, tax_amount, line_total, batch_no, mfg_date, expiry_date, po_item_id)
        values (${pur.id}, ${p.id}, ${l.qty}, ${l.unit_cost}, ${l.tax_rate}, ${M(l.tax, d)}, ${M(l.net + l.tax, d)},
          ${batchNo}, ${p.track_batches ? l.mfg_date ?? null : null}, ${p.track_batches ? l.expiry_date ?? null : null}, ${l.po_item_id ?? null})`;
      const onHand = await totalStock(tx, p.id);
      const newCost = weightedAverageCost(onHand, Number(p.cost_price), l.qty, l.unit_cost);
      if (p.track_stock) {
        await moveStock(tx, { productId: p.id, branchId: ctx.branchId, qty: l.qty, type: "purchase", unitCost: l.unit_cost,
          refType: "purchase", refId: pur.id, userId: ctx.user.id,
          batch: batchNo ? { batchNo, mfgDate: l.mfg_date ?? null, expiryDate: l.expiry_date ?? null } : null });
      }
      const newPrice = input.update_selling_price && l.selling_price !== undefined ? l.selling_price : Number(p.selling_price);
      if (newCost !== Number(p.cost_price) || newPrice !== Number(p.selling_price)) {
        await tx`update products set cost_price = ${newCost}, selling_price = ${newPrice}, updated_by = ${ctx.user.id} where id = ${p.id}`;
        await tx`insert into price_history (product_id, old_cost, new_cost, old_price, new_price, source, reference_id, changed_by)
          values (${p.id}, ${p.cost_price}, ${newCost}, ${p.selling_price}, ${newPrice}, 'purchase', ${pur.id}, ${ctx.user.id})`;
      }
    }
    if (paid > 0 && input.payment) {
      await tx`insert into purchase_payments (purchase_id, supplier_id, method_id, amount, user_id)
        values (${pur.id}, ${sup.id}, ${input.payment.method_id}, ${M(paid, d)}, ${ctx.user.id})`;
    }
    await tx`update suppliers set balance = balance + ${M(grand - paid, d)} where id = ${sup.id}`;
    if (po) {
      const [{ open }] = await tx`select count(*)::int as open from purchase_order_items where po_id = ${po.id} and received_qty < qty`;
      await tx`update purchase_orders set status = ${open === 0 ? "received" : "partial"}, closed_at = ${open === 0 ? new Date() : null} where id = ${po.id}`;
    }
    await auditCtx(ctx, { action: "purchase.create", entity: "purchase", entityId: pur.id, after: { ref_no: refNo, total: M(grand, d) } }, tx);
    return { id: pur.id, ref_no: refNo, grand_total: M(grand, d) };
  });
}

export async function addPurchasePayment(ctx: Ctx, purchaseId: number, input: { method_id: number; amount: number; reference?: string | null; note?: string | null }) {
  if (!can(ctx.user, "purchases.payment")) throw forbidden();
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const [p] = await tx`select * from purchases where id = ${purchaseId} for update`;
    if (!p) throw notFound("Purchase not found.");
    assertBranchAccess(ctx.user, p.branch_id);
    const due = m(p.balance_due, d);
    const amt = m(input.amount, d);
    if (due <= 0) throw conflict("This purchase is already paid.");
    if (amt > due) throw unprocessable(`Amount exceeds the balance due (${M(due, d)}).`, [{ path: "amount", message: "Exceeds balance due" }]);
    const [meth] = await tx`select type from payment_methods where id = ${input.method_id} and is_active`;
    if (!meth || meth.type === "credit") throw unprocessable("Choose a valid payment method.");
    await tx`insert into purchase_payments (purchase_id, supplier_id, method_id, amount, reference, note, user_id)
      values (${purchaseId}, ${p.supplier_id}, ${input.method_id}, ${M(amt, d)}, ${input.reference ?? null}, ${input.note ?? null}, ${ctx.user.id})`;
    const paid = m(p.paid_total, d) + amt;
    const net = m(p.grand_total, d) - m(p.returned_total, d);
    await tx`update purchases set paid_total = ${M(paid, d)}, balance_due = ${M(due - amt, d)}, payment_status = ${paymentStatus(net, paid)} where id = ${purchaseId}`;
    await tx`update suppliers set balance = balance - ${M(amt, d)} where id = ${p.supplier_id}`;
    await auditCtx(ctx, { action: "purchase.payment", entity: "purchase", entityId: purchaseId, after: input }, tx);
    return { balance_due: M(due - amt, d) };
  });
}

export async function createPurchaseReturn(ctx: Ctx, purchaseId: number, input: { reason: string; items: { purchase_item_id: number; qty: number }[] }) {
  if (!can(ctx.user, "purchases.return")) throw forbidden();
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const [p] = await tx`select * from purchases where id = ${purchaseId} for update`;
    if (!p) throw notFound("Purchase not found.");
    assertBranchAccess(ctx.user, p.branch_id);
    const items = await tx`select pi.*, pr.name from purchase_items pi join products pr on pr.id = pi.product_id where purchase_id = ${purchaseId} for update of pi`;
    const byId = new Map(items.map((i) => [i.id as number, i]));
    const refNo = await nextDocNumber(tx, p.branch_id, "purchase_return");
    const [r] = await tx`insert into purchase_returns (ref_no, purchase_id, supplier_id, branch_id, reason, user_id)
      values (${refNo}, ${purchaseId}, ${p.supplier_id}, ${p.branch_id}, ${input.reason}, ${ctx.user.id}) returning id`;
    let total = 0;
    for (const it of input.items) {
      const pi = byId.get(it.purchase_item_id);
      if (!pi) throw unprocessable("Item does not belong to this purchase.");
      const remaining = Number(pi.qty) - Number(pi.returned_qty);
      if (it.qty > remaining + 1e-9) throw unprocessable(`Cannot return ${it.qty} of ${pi.name}; only ${remaining} remaining.`);
      const line = Math.round((m(pi.line_total, d) * it.qty) / Number(pi.qty));
      total += line;
      const [ri] = await tx`insert into purchase_return_items (return_id, purchase_item_id, product_id, qty, unit_cost, total)
        values (${r.id}, ${pi.id}, ${pi.product_id}, ${it.qty}, ${pi.unit_cost}, ${M(line, d)}) returning id`;
      await tx`update purchase_items set returned_qty = returned_qty + ${it.qty} where id = ${pi.id}`;
      // Goods go back to the supplier from the batch they arrived in (expired stock included), else first-expiry-first-out.
      let allocations = null;
      if (pi.batch_no) {
        const [b] = await tx`select id, quantity from product_batches where product_id = ${pi.product_id} and branch_id = ${p.branch_id} and batch_no = ${pi.batch_no}`;
        if (b && Number(b.quantity) + 1e-9 >= it.qty) allocations = [{ batchId: Number(b.id), qty: it.qty }];
      }
      const res = await moveStock(tx, { productId: pi.product_id, branchId: p.branch_id, qty: -it.qty, type: "purchase_return",
        unitCost: Number(pi.unit_cost), refType: "purchase_return", refId: r.id, userId: ctx.user.id, productName: pi.name,
        allocations, allowExpired: true });
      await saveAllocations(tx, "purchase_return_item", ri.id, res.allocations);
    }
    await tx`update purchase_returns set total = ${M(total, d)} where id = ${r.id}`;
    // debit note: reduce what we owe on this purchase first, remainder becomes supplier credit
    const due = m(p.balance_due, d);
    const reduce = Math.min(due, total);
    const returned = m(p.returned_total, d) + total;
    const net = m(p.grand_total, d) - returned;
    await tx`update purchases set returned_total = ${M(returned, d)}, balance_due = ${M(due - reduce, d)},
      payment_status = ${paymentStatus(net, m(p.paid_total, d))} where id = ${purchaseId}`;
    await tx`update suppliers set balance = balance - ${M(total, d)} where id = ${p.supplier_id}`;
    await auditCtx(ctx, { action: "purchase.return", entity: "purchase", entityId: purchaseId, after: { ref_no: refNo, total: M(total, d) } }, tx);
    return { id: r.id, ref_no: refNo, total: M(total, d) };
  });
}

/** Supplier payment on account, allocated to the oldest unpaid purchases. */
export async function paySupplier(ctx: Ctx, supplierId: number, input: { method_id: number; amount: number; reference?: string | null; note?: string | null }) {
  if (!can(ctx.user, "purchases.payment")) throw forbidden();
  return applySupplierPayment(ctx, supplierId, input);
}

/** The payment itself; v1.7: also used by the cheque register when an issued cheque clears (outer tx, "Cheque (cleared)"). */
export async function applySupplierPayment(ctx: Ctx, supplierId: number, input: { method_id: number; amount: number; reference?: string | null; note?: string | null; paid_at?: string | null },
  opts: { tx?: Tx; chequeRegister?: boolean } = {}) {
  const settings = await getSettings();
  const d = settings.currency.decimals;
  const run = async (tx: Tx) => {
    const [s] = await tx`select * from suppliers where id = ${supplierId} and deleted_at is null for update`;
    if (!s) throw notFound("Supplier not found.");
    const [meth] = await tx`select type, code from payment_methods where id = ${input.method_id} and (is_active or ${!!opts.chequeRegister})`;
    if (!meth || meth.type === "credit" || (meth.code === "cheque_register") !== !!opts.chequeRegister) throw unprocessable("Choose a valid payment method.");
    let left = m(input.amount, d);
    const open = await tx`select * from purchases where supplier_id = ${supplierId} and balance_due > 0 and status = 'received' order by purchase_date, id for update`;
    for (const p of open) {
      if (left <= 0) break;
      const due = m(p.balance_due, d);
      const pay = Math.min(due, left);
      left -= pay;
      await tx`insert into purchase_payments (purchase_id, supplier_id, method_id, amount, reference, note, user_id, paid_at)
        values (${p.id}, ${supplierId}, ${input.method_id}, ${M(pay, d)}, ${input.reference ?? null}, ${input.note ?? null}, ${ctx.user.id}, ${input.paid_at ?? businessToday(settings)})`;
      const paid = m(p.paid_total, d) + pay;
      await tx`update purchases set paid_total = ${M(paid, d)}, balance_due = ${M(due - pay, d)},
        payment_status = ${paymentStatus(m(p.grand_total, d) - m(p.returned_total, d), paid)} where id = ${p.id}`;
    }
    if (left > 0) {
      await tx`insert into purchase_payments (purchase_id, supplier_id, method_id, amount, reference, note, user_id, paid_at)
        values (null, ${supplierId}, ${input.method_id}, ${M(left, d)}, ${input.reference ?? null}, ${input.note ?? "On account"}, ${ctx.user.id}, ${input.paid_at ?? businessToday(settings)})`;
    }
    await tx`update suppliers set balance = balance - ${input.amount} where id = ${supplierId}`;
    await auditCtx(ctx, { action: "supplier.payment", entity: "supplier", entityId: supplierId, after: input }, tx);
    return { ok: true };
  };
  return opts.tx ? run(opts.tx) : sql.begin(run);
}

// ---------------------------------------------------------------- expenses
export async function createExpense(ctx: Ctx, input: { category_id: number; method_id: number; amount: number; tax_amount: number; expense_date: string; reference?: string | null; note?: string | null; currency_code?: string | null }) {
  if (!can(ctx.user, "expenses.manage")) throw forbidden();
  assertBranchAccess(ctx.user, ctx.branchId);
  if (input.tax_amount > input.amount) throw unprocessable("The tax cannot be more than the amount.", [{ path: "tax_amount", message: "More than the amount" }]);
  // v1.6: an expense paid in another currency is booked in the main currency at today's rate; the rate is kept
  const amt = await toMainCurrency(input.currency_code, input.amount);
  const tax = amt.rate ? Number((input.tax_amount * amt.rate).toFixed(4)) : input.tax_amount;
  return sql.begin(async (tx) => {
    const refNo = await nextDocNumber(tx, ctx.branchId, "expense");
    const [e] = await tx`insert into expenses (ref_no, branch_id, category_id, method_id, amount, tax_amount, expense_date, reference, note, created_by, currency_code, fx_rate, foreign_amount, foreign_tax)
      values (${refNo}, ${ctx.branchId}, ${input.category_id}, ${input.method_id}, ${amt.main}, ${tax}, ${input.expense_date},
        ${input.reference ?? null}, ${input.note ?? null}, ${ctx.user.id}, ${amt.code}, ${amt.rate}, ${amt.code ? input.amount : null}, ${amt.code ? input.tax_amount : null}) returning id`;
    await auditCtx(ctx, { action: "expense.create", entity: "expense", entityId: e.id, after: { ...input, booked_amount: amt.main, fx_rate: amt.rate } }, tx);
    return { id: e.id, ref_no: refNo, amount: amt.main, currency_code: amt.code, fx_rate: amt.rate };
  });
}

export async function voidExpense(ctx: Ctx, id: number) {
  if (!can(ctx.user, "expenses.manage")) throw forbidden();
  const [cur] = await sql`select branch_id from expenses where id = ${id}`;
  if (!cur) throw notFound("Expense not found.");
  assertBranchAccess(ctx.user, cur.branch_id);
  const [e] = await sql`update expenses set status = 'voided' where id = ${id} and status = 'active' returning id, branch_id, amount`;
  if (!e) throw conflict("This expense is already voided.");
  await auditCtx(ctx, { action: "expense.void", entity: "expense", entityId: id, before: { amount: e.amount } });
  return { id };
}
