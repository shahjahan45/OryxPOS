import { sql, type Tx } from "../db";
import { levelPricesFor, resolveSaleLevel } from "./price-levels";
import { AppError, conflict, forbidden, notFound, unprocessable } from "../errors";
import { can, assertBranchAccess, verifyOverride, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { runInBackground } from "../background";
import { getSettings } from "../settings";
import { nextDocNumber } from "../sequences";
import { moveStock, saveAllocations, takeFromAllocations } from "../stock";
import { businessToday } from "../settings";
import { calculateCart, paymentStatus, settlePayments } from "@/lib/domain/cart";
import { m, M } from "../money";
import type { CheckoutInput, ReturnInput } from "@/lib/schemas";

interface ProductRow {
  id: number; name: string; sku: string; selling_price: number; cost_price: number;
  track_stock: boolean; is_active: boolean; tax_rate: number | null;
}

export async function getOpenSession(tx: Tx, registerId: number) {
  const [s] = await tx<{ id: number; user_id: number; branch_id: number }[]>`
    select id, user_id, branch_id from register_sessions where register_id = ${registerId} and status = 'open'`;
  return s ?? null;
}

export async function checkout(ctx: Ctx, input: CheckoutInput) {
  const idemKey = input.client_uuid;
  const existing = await findByIdempotency(idemKey);
  if (existing) return { ...existing, duplicate: true };

  const settings = await getSettings();
  const d = settings.currency.decimals;
  const branchId = ctx.branchId;
  assertBranchAccess(ctx.user, branchId);
  const isBackoffice = input.source === "backoffice";
  if (isBackoffice) {
    if (!can(ctx.user, "sales.payment") && !can(ctx.user, "pos.sell")) throw forbidden();
  } else if (!can(ctx.user, "pos.sell")) throw forbidden();

  try {
    const result = await sql.begin(async (tx) => {
      // register session (required for POS sales)
      let sessionId: number | null = null;
      let registerId: number | null = input.register_id ?? null;
      const [br] = await tx<{ is_active: boolean }[]>`select is_active from branches where id = ${branchId} and deleted_at is null`;
      if (!br?.is_active && input.source !== "offline") throw unprocessable("This branch is deactivated. Sales cannot be made in it.");
      if (!isBackoffice) {
        if (!registerId) throw unprocessable("Select a register and open it before selling.");
        const [reg] = await tx<{ branch_id: number }[]>`select branch_id from registers where id = ${registerId} and deleted_at is null`;
        if (!reg || reg.branch_id !== branchId) throw unprocessable("This register does not belong to the current branch.");
        const s = await getOpenSession(tx, registerId);
        if (!s) throw new AppError(409, "REGISTER_CLOSED", "The register is closed. Open the register to start selling.");
        sessionId = s.id;
      } else {
        registerId = null;
      }

      // customer
      let customerId = input.customer_id ?? null;
      if (!customerId) {
        const [w] = await tx<{ id: number }[]>`select id from customers where is_walk_in order by id limit 1`;
        customerId = w.id;
      }
      const [customer] = await tx<{ id: number; is_walk_in: boolean; credit_limit: number; balance: number; name: string; price_level_id: number | null }[]>`
        select id, is_walk_in, credit_limit, balance, name, price_level_id from customers where id = ${customerId} and deleted_at is null for update`;
      if (!customer) throw unprocessable("Customer not found.");
      // v1.7: price level (Family, Wholesale…): the customer's own, or one chosen on the till with pos.price_level
      const { level, isDefault: defaultLevel } = await resolveSaleLevel(tx, ctx, input.price_level_id, customer.price_level_id ? Number(customer.price_level_id) : null, input.source === "offline");
      const levelPrices = level && !defaultLevel ? await levelPricesFor(input.lines.map((l) => l.product_id), tx) : new Map<number, Record<string, number>>();

      // products
      const ids = [...new Set(input.lines.map((l) => l.product_id))];
      const products = await tx<ProductRow[]>`
        select p.id, p.name, p.sku, p.selling_price, p.cost_price, p.track_stock, p.is_active and not p.has_variants as is_active, t.rate as tax_rate
        from products p left join tax_rates t on t.id = p.tax_rate_id
        where p.id in ${tx(ids)} and p.deleted_at is null`;
      const byId = new Map(products.map((p) => [p.id, p]));
      for (const l of input.lines) {
        const p = byId.get(l.product_id);
        if (!p || !p.is_active) throw unprocessable(`Product #${l.product_id} is not available for sale.`);
      }

      // bill currency: the customer sees and pays this currency; the books stay in the main currency
      const mainCode = settings.currency.code.toUpperCase();
      const billCode = input.currency_code?.toUpperCase() && input.currency_code.toUpperCase() !== mainCode ? input.currency_code.toUpperCase() : null;
      let bill: { code: string; rate: number; decimals: number } | null = null;
      if (billCode) {
        const [c] = await tx`select code, rate, decimals from currencies where code = ${billCode} and is_active`;
        if (!c) throw unprocessable(`Currency ${billCode} is not active. Choose another bill currency.`);
        bill = { code: c.code, rate: Number(c.rate), decimals: Number(c.decimals) };
      }
      // v1.6: tills sell in the branch currency; another currency needs pos.change_currency
      if (input.source === "online" && !can(ctx.user, "pos.change_currency")) {
        const [bc] = await tx<{ code: string | null }[]>`
          select c.code from branches b left join currencies c on c.code = b.default_currency and c.is_active where b.id = ${branchId}`;
        const branchCode = bc?.code && bc.code !== mainCode ? bc.code : null;
        if (billCode !== branchCode) throw forbidden(`Bills at this branch are in ${branchCode ?? mainCode}. You are not allowed to bill in another currency.`);
      }
      const toMain = (v: number) => (bill ? v * bill.rate : v);
      const toBill = (v: number) => (bill ? Number((v / bill.rate).toFixed(bill.decimals)) : v);

      // price overrides (an override price is entered in the bill currency)
      let needsApproval: string | null = null;
      const lines = input.lines.map((l) => {
        const p = byId.get(l.product_id)!;
        let price = Number(levelPrices.get(l.product_id)?.[String(level?.id)] ?? p.selling_price);
        let billPrice = toBill(price);
        if (l.unit_price !== undefined && m(l.unit_price, bill ? bill.decimals : d) !== m(billPrice, bill ? bill.decimals : d)) {
          billPrice = Number(l.unit_price);
          price = toMain(billPrice);
          if (input.source !== "offline" && !can(ctx.user, "pos.discount_override")) needsApproval = "price override";
        }
        return { ...l, price, billPrice, p };
      });

      const amountDiscount = (type: string | null | undefined, v: number | undefined) => (type === "fixed" ? toMain(Number(v ?? 0)) : Number(v ?? 0));
      const calc = calculateCart({
        lines: lines.map((l) => ({
          qty: l.qty, unitPrice: l.price, taxRate: Number(l.p.tax_rate ?? 0),
          discountType: l.discount_type ?? null, discountValue: amountDiscount(l.discount_type, l.discount_value),
        })),
        cartDiscountType: input.cart_discount_type ?? null,
        cartDiscountValue: amountDiscount(input.cart_discount_type, input.cart_discount_value),
        pricesIncludeTax: settings.tax.prices_include_tax,
        decimals: d,
        roundingIncrement: bill ? 0 : settings.pos.cash_rounding,
      });
      // the same cart in the bill currency: what the receipt shows and what the customer pays
      const billCalc = bill ? calculateCart({
        lines: lines.map((l) => ({
          qty: l.qty, unitPrice: l.billPrice, taxRate: Number(l.p.tax_rate ?? 0),
          discountType: l.discount_type ?? null, discountValue: l.discount_value ?? 0,
        })),
        cartDiscountType: input.cart_discount_type ?? null,
        cartDiscountValue: input.cart_discount_value ?? 0,
        pricesIncludeTax: settings.tax.prices_include_tax,
        decimals: bill.decimals,
        roundingIncrement: 0,
      }) : null;

      // discount limits
      if (calc.discountTotal > 0) {
        if (!can(ctx.user, "pos.discount") && !can(ctx.user, "pos.discount_override")) throw forbidden("You are not allowed to give discounts.");
        const pct = calc.subtotal > 0 ? (calc.discountTotal / calc.subtotal) * 100 : 0;
        const limit = ctx.user.discountLimitPct ?? settings.pos.default_discount_limit_pct;
        if (pct > limit + 1e-9 && !can(ctx.user, "pos.discount_override")) needsApproval = `discount of ${pct.toFixed(1)}% (limit ${limit}%)`;
      }

      // payments
      const methodIds = [...new Set(input.payments.map((p) => p.method_id))];
      const methods = methodIds.length
        ? await tx<{ id: number; type: string; name: string; is_active: boolean }[]>`select id, type, name, is_active from payment_methods where id in ${tx(methodIds)}`
        : [];
      const methodById = new Map(methods.map((x) => [x.id, x]));
      // Payments in another currency: the server converts the foreign amount at its own current rate.
      const fxCodes = [...new Set(input.payments.map((p) => p.currency_code?.toUpperCase()).filter((c): c is string => !!c && c !== mainCode))];
      const fx = new Map<string, { rate: number; decimals: number }>();
      if (fxCodes.length) {
        for (const c of await tx`select code, rate, decimals from currencies where code in ${tx(fxCodes)} and is_active`) fx.set(c.code, { rate: Number(c.rate), decimals: Number(c.decimals) });
      }
      const realPayments = input.payments
        .map((p) => {
          const meth = methodById.get(p.method_id);
          if (!meth || !meth.is_active) throw unprocessable("Payment method is not available.");
          const code = p.currency_code?.toUpperCase();
          if (code && code !== settings.currency.code.toUpperCase()) {
            const cur = fx.get(code);
            if (!cur) throw unprocessable(`Currency ${code} is not accepted.`);
            if (meth.type === "credit") throw unprocessable("Credit (on account) is always in the main currency.");
            const foreign = Number((p.foreign_amount ?? 0).toFixed(cur.decimals));
            if (!(foreign > 0)) throw unprocessable(`Enter the amount received in ${code}.`);
            // Paid in the bill currency: convert in proportion to the bill, so paying exactly the bill total
            // settles exactly the main-currency total (no one-cent differences from rounding).
            const minor = bill && billCalc && code === bill.code && billCalc.grandTotal > 0
              ? Math.round((Math.round(foreign * 10 ** bill.decimals) * calc.grandTotal) / billCalc.grandTotal)
              : Math.round(foreign * cur.rate * 10 ** d);
            return { ...p, type: meth.type, minor, fx: { code, rate: cur.rate, foreign } };
          }
          return { ...p, type: meth.type, minor: m(p.amount, d), fx: null };
        })
        .filter((p) => p.minor > 0);
      const nonCredit = realPayments.filter((p) => p.type !== "credit");
      const settle = settlePayments(calc.grandTotal, nonCredit.map((p) => ({ methodType: p.type, amount: p.minor })));
      if (!settle.ok) throw unprocessable(settle.error);
      const balance = settle.balance;
      if (balance > 0) {
        if (customer.is_walk_in) throw unprocessable("Payment is short. Select a customer account to sell on credit, or collect the full amount.");
        if (!can(ctx.user, "sales.payment") && !can(ctx.user, "pos.sell")) throw forbidden();
        const newBal = m(customer.balance, d) + balance;
        if (newBal > m(customer.credit_limit, d) && !needsApproval) {
          if (!can(ctx.user, "pos.discount_override")) needsApproval = `credit above limit for ${customer.name}`;
        }
      }

      let approvedBy: number | null = null;
      if (needsApproval) {
        if (!input.approval) throw new AppError(403, "APPROVAL_REQUIRED", `Manager approval required: ${needsApproval}.`, { reason: needsApproval });
        approvedBy = await verifyOverride(input.approval.username, input.approval.secret, "pos.discount_override", branchId);
      } else if (calc.discountTotal > 0) {
        approvedBy = null;
      }

      // main-currency minor units -> bill-currency amount, at this bill's own ratio
      const bd = bill?.decimals ?? d;
      const docOf = (minorMain: number) => billCalc && calc.grandTotal > 0
        ? Number(((minorMain * billCalc.grandTotal) / calc.grandTotal / 10 ** bd).toFixed(bd))
        : bill ? Number((minorMain / 10 ** d / bill.rate).toFixed(bd)) : 0;

      // insert sale
      // v1.7: completing a quotation (it can become a sale once)
      let quotationId: number | null = null;
      if (input.quotation_id) {
        const [q] = await tx`select id, status, branch_id from quotations where id = ${input.quotation_id} for update`;
        const usable = q && Number(q.branch_id) === branchId && q.status !== "converted" && q.status !== "cancelled";
        // an offline sale already happened at the till: it is kept, only the link to the quotation is dropped
        if (!usable && input.source === "online") {
          if (!q || Number(q.branch_id) !== branchId) throw unprocessable("Quotation not found at this branch.");
          throw conflict(`This quotation is already ${q.status === "converted" ? "a sale" : "cancelled"}.`);
        }
        quotationId = usable ? Number(q.id) : null;
      }
      const invoiceNo = await nextDocNumber(tx, branchId, "sale");
      let costTotal = 0;
      lines.forEach((l) => (costTotal += Math.round(Number(l.qty) * m(l.p.cost_price, d))));
      const status = paymentStatus(calc.grandTotal, settle.paid);
      const createdAt = input.source === "offline" && input.offline_created_at ? new Date(input.offline_created_at) : new Date();
      const [sale] = await tx<{ id: number }[]>`
        insert into sales (invoice_no, branch_id, register_id, session_id, customer_id, cashier_id, salesperson_id, tax_inclusive,
          subtotal, discount_total, cart_discount_type, cart_discount_value, discount_reason, discount_approved_by, tax_total, rounding,
          grand_total, paid_total, change_total, balance_due, cost_total, payment_status, due_date, note, source, client_uuid,
          idempotency_key, offline_receipt_no, synced_at, created_at, currency_code, fx_rate, doc_subtotal, doc_discount_total, doc_tax_total,
          doc_rounding, doc_grand_total, doc_paid_total, doc_change_total, doc_balance_due, price_level_id, quotation_id)
        values (${invoiceNo}, ${branchId}, ${registerId}, ${sessionId}, ${customer.id}, ${ctx.user.id}, ${input.salesperson_id ?? null},
          ${settings.tax.prices_include_tax}, ${M(calc.subtotal, d)}, ${M(calc.discountTotal, d)}, ${input.cart_discount_type ?? null},
          ${input.cart_discount_value ?? 0}, ${input.discount_reason ?? null}, ${approvedBy}, ${M(calc.taxTotal, d)}, ${M(calc.rounding, d)},
          ${M(calc.grandTotal, d)}, ${M(settle.paid, d)}, ${M(settle.change, d)}, ${M(balance, d)}, ${M(costTotal, d)}, ${status},
          ${input.due_date ?? null}, ${input.note ?? null}, ${input.source}, ${input.client_uuid}, ${idemKey},
          ${input.offline_receipt_no ?? null}, ${input.source === "offline" ? new Date() : null}, ${createdAt},
          ${bill?.code ?? null}, ${bill?.rate ?? null}, ${billCalc ? M(billCalc.subtotal, bd) : null}, ${billCalc ? M(billCalc.discountTotal, bd) : null},
          ${billCalc ? M(billCalc.taxTotal, bd) : null}, ${billCalc ? M(billCalc.rounding, bd) : null}, ${billCalc ? M(billCalc.grandTotal, bd) : null},
          ${billCalc ? docOf(settle.paid) : null}, ${billCalc ? docOf(settle.change) : null}, ${billCalc ? docOf(balance) : null},
          ${level && !defaultLevel ? level.id : null}, ${quotationId})
        returning id`;
      if (quotationId) await tx`update quotations set status = 'converted', converted_sale_id = ${sale.id}, updated_at = now() where id = ${quotationId}`;

      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        const r = calc.lines[i];
        const [si] = await tx`insert into sale_items (sale_id, product_id, name, sku, qty, unit_price, cost_price, discount_type, discount_value,
            discount_amount, cart_discount_share, tax_rate, tax_amount, net_amount, line_total,
            doc_unit_price, doc_discount_amount, doc_tax_amount, doc_line_total)
          values (${sale.id}, ${l.p.id}, ${l.p.name}, ${l.p.sku}, ${l.qty}, ${l.price}, ${l.p.cost_price}, ${l.discount_type ?? null},
            ${l.discount_value ?? 0}, ${M(r.lineDiscount, d)}, ${M(r.cartDiscountShare, d)}, ${Number(l.p.tax_rate ?? 0)},
            ${M(r.tax, d)}, ${M(r.net, d)}, ${M(r.total, d)},
            ${billCalc ? l.billPrice : null}, ${billCalc ? M(billCalc.lines[i].lineDiscount + billCalc.lines[i].cartDiscountShare, bd) : null},
            ${billCalc ? M(billCalc.lines[i].tax, bd) : null}, ${billCalc ? M(billCalc.lines[i].total, bd) : null}) returning id`;
        if (l.p.track_stock) {
          const mv = await moveStock(tx, {
            productId: l.p.id, branchId, qty: -Number(l.qty), type: "sale", unitCost: Number(l.p.cost_price),
            refType: "sale", refId: sale.id, userId: ctx.user.id, productName: l.p.name, today: businessToday(settings),
            allowNegative: settings.pos.allow_negative_stock || input.source === "offline",
          });
          await saveAllocations(tx, "sale_item", si.id, mv.allocations);
        }
      }

      // payments: cash recorded as applied amount (after change)
      let changeLeft = settle.change;
      for (const p of nonCredit) {
        let amount = p.minor;
        if (p.type === "cash" && changeLeft > 0) {
          const dec = Math.min(changeLeft, amount);
          amount -= dec;
          changeLeft -= dec;
        }
        if (amount <= 0) continue;
        await tx`insert into sale_payments (sale_id, method_id, session_id, amount, tendered, reference, user_id, currency_code, fx_rate, foreign_amount)
          values (${sale.id}, ${p.method_id}, ${sessionId}, ${M(amount, d)}, ${M(p.minor, d)}, ${p.reference ?? null}, ${ctx.user.id},
            ${p.fx?.code ?? null}, ${p.fx?.rate ?? null}, ${p.fx?.foreign ?? null})`;
      }

      if (balance > 0) {
        await tx`update customers set balance = balance + ${M(balance, d)} where id = ${customer.id}`;
      }

      await auditCtx(ctx, {
        action: "sale.create", entity: "sale", entityId: sale.id,
        after: { invoice_no: invoiceNo, total: M(calc.grandTotal, d), discount: M(calc.discountTotal, d), approved_by: approvedBy, source: input.source },
      }, tx);

      return {
        id: sale.id, invoice_no: invoiceNo, grand_total: M(calc.grandTotal, d), change: M(settle.change, d), balance_due: M(balance, d), duplicate: false,
        currency_code: bill?.code ?? null, doc_grand_total: billCalc ? M(billCalc.grandTotal, bd) : null, doc_change: billCalc ? docOf(settle.change) : null,
      };
    });
    // the PDF invoice is made after the sale is saved; it never delays or fails the sale
    runInBackground("invoice-pdf", async () => {
      const { ensureInvoicePdf } = await import("./invoice-documents");
      await ensureInvoicePdf(null, result.id, "a4", "sale");
    });
    return result;
  } catch (e) {
    // a concurrent retry with the same idempotency key
    const pg = e as { code?: string; constraint_name?: string };
    if (pg.code === "23505" && /client_uuid|idempotency/.test(pg.constraint_name ?? "")) {
      const ex = await findByIdempotency(idemKey);
      if (ex) return { ...ex, duplicate: true };
    }
    throw e;
  }
}

async function findByIdempotency(key: string) {
  const [s] = await sql<{ id: number; invoice_no: string; grand_total: number; change_total: number; balance_due: number; currency_code: string | null; doc_grand_total: number | null; doc_change_total: number | null }[]>`
    select id, invoice_no, grand_total, change_total, balance_due, currency_code, doc_grand_total, doc_change_total from sales where idempotency_key = ${key} or client_uuid::text = ${key}`;
  if (!s) return null;
  return {
    id: s.id, invoice_no: s.invoice_no, grand_total: s.grand_total, change: s.change_total, balance_due: s.balance_due,
    currency_code: s.currency_code, doc_grand_total: s.doc_grand_total, doc_change: s.doc_change_total,
  };
}

/** `ctx` null = a trusted server caller that has checked access itself (a customer's digital bill link). */
export async function getSale(ctx: Ctx | null, id: number) {
  const [sale] = await sql`
    select s.*, c.name as customer_name, c.phone as customer_phone, c.address as customer_address, c.tax_id as customer_tax_id,
      c.is_walk_in, c.email as customer_email, u.name as cashier_name, sp.name as salesperson_name, b.name as branch_name,
      b.address as branch_address, b.phone as branch_phone, r.name as register_name, vu.name as voided_by_name, au.name as approved_by_name,
      (select quote_no from quotations q where q.id = s.quotation_id) as quotation_no, (select name from price_levels l where l.id = s.price_level_id) as price_level_name
    from sales s join customers c on c.id = s.customer_id join users u on u.id = s.cashier_id
    left join users sp on sp.id = s.salesperson_id join branches b on b.id = s.branch_id
    left join registers r on r.id = s.register_id left join users vu on vu.id = s.voided_by
    left join users au on au.id = s.discount_approved_by
    where s.id = ${id}`;
  if (!sale) throw notFound("Sale not found.");
  const portalOwner = !ctx || (can(ctx.user, "portal.access") && ctx.user.customerId != null && Number(sale.customer_id) === ctx.user.customerId);
  if (!portalOwner && ctx) {
    assertBranchAccess(ctx.user, sale.branch_id);
    if (!can(ctx.user, "sales.view") && sale.cashier_id !== ctx.user.id && sale.salesperson_id !== ctx.user.id) {
      throw forbidden();
    }
  }
  const items = await sql`select * from sale_items where sale_id = ${id} order by id`;
  const payments = await sql`
    select sp.*, pm.name as method_name, pm.type as method_type, u.name as user_name from sale_payments sp
    join payment_methods pm on pm.id = sp.method_id left join users u on u.id = sp.user_id where sp.sale_id = ${id} order by sp.id`;
  const returns = await sql`
    select r.*, u.name as user_name, pm.name as refund_method_name from sale_returns r left join users u on u.id = r.user_id
    left join payment_methods pm on pm.id = r.refund_method_id where r.sale_id = ${id} order by r.id`;
  const prints = await sql`select count(*)::int as n from receipt_prints where sale_id = ${id}`;
  return { sale, items, payments, returns, printCount: prints[0].n as number };
}

export async function recordReceiptPrint(ctx: Ctx, saleId: number, format: "thermal" | "a4" | "a5" | "escpos" | "pdf") {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from receipt_prints where sale_id = ${saleId}`;
  const isReprint = n > 0;
  if (isReprint && !can(ctx.user, "pos.reprint") && !can(ctx.user, "sales.view")) throw forbidden("You are not allowed to reprint receipts.");
  await sql`insert into receipt_prints (sale_id, user_id, is_reprint, format) values (${saleId}, ${ctx.user.id}, ${isReprint}, ${format})`;
  if (isReprint) await auditCtx(ctx, { action: "sale.reprint", entity: "sale", entityId: saleId, after: { format } });
  return { is_reprint: isReprint };
}

export async function addSalePayment(ctx: Ctx, saleId: number, input: { method_id: number; amount: number; reference?: string | null }) {
  if (!can(ctx.user, "sales.payment")) throw forbidden();
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const [sale] = await tx`select * from sales where id = ${saleId} for update`;
    if (!sale) throw notFound("Sale not found.");
    assertBranchAccess(ctx.user, sale.branch_id);
    if (sale.status === "voided") throw conflict("This sale is voided.");
    const due = m(sale.balance_due, d);
    const amt = m(input.amount, d);
    if (due <= 0) throw conflict("This invoice is already fully paid.");
    if (amt > due) throw unprocessable(`Amount exceeds the balance due (${M(due, d)}).`, [{ path: "amount", message: "Exceeds balance due" }]);
    const [meth] = await tx`select type from payment_methods where id = ${input.method_id} and is_active`;
    if (!meth || meth.type === "credit") throw unprocessable("Choose a valid payment method.");
    // attach to the user's open register session for cash reconciliation
    const [sess] = await tx`select id from register_sessions where user_id = ${ctx.user.id} and branch_id = ${sale.branch_id} and status = 'open' order by id desc limit 1`;
    await tx`insert into sale_payments (sale_id, method_id, session_id, amount, tendered, reference, user_id)
      values (${saleId}, ${input.method_id}, ${sess?.id ?? null}, ${M(amt, d)}, ${M(amt, d)}, ${input.reference ?? null}, ${ctx.user.id})`;
    await tx`insert into customer_payments (customer_id, branch_id, sale_id, method_id, amount, reference, user_id)
      values (${sale.customer_id}, ${sale.branch_id}, ${saleId}, ${input.method_id}, ${M(amt, d)}, ${input.reference ?? null}, ${ctx.user.id})`;
    const paid = m(sale.paid_total, d) + amt;
    const newDue = due - amt;
    const net = m(sale.grand_total, d) - m(sale.returned_total, d);
    await tx`update sales set paid_total = ${M(paid, d)}, balance_due = ${M(newDue, d)},
      payment_status = ${sale.returned_total > 0 ? sale.payment_status : paymentStatus(net, paid)} where id = ${saleId}`;
    await tx`update customers set balance = balance - ${M(amt, d)} where id = ${sale.customer_id}`;
    await auditCtx(ctx, { action: "sale.payment", entity: "sale", entityId: saleId, after: { amount: M(amt, d), method_id: input.method_id } }, tx);
    return { balance_due: M(newDue, d) };
  });
}

export async function voidSale(ctx: Ctx, saleId: number, reason: string) {
  if (!can(ctx.user, "sales.void")) throw forbidden("You are not allowed to void sales.");
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const [sale] = await tx`select * from sales where id = ${saleId} for update`;
    if (!sale) throw notFound("Sale not found.");
    assertBranchAccess(ctx.user, sale.branch_id);
    if (sale.status === "voided") throw conflict("This sale is already voided.");
    if (Number(sale.returned_total) > 0) throw conflict("This sale has returns and cannot be voided. Process a return instead.");
    const items = await tx`select * from sale_items where sale_id = ${saleId}`;
    for (const it of items) {
      const [p] = await tx`select track_stock from products where id = ${it.product_id}`;
      if (p?.track_stock) {
        const allocations = await takeFromAllocations(tx, "sale_item", it.id, Number(it.qty));
        await moveStock(tx, { productId: it.product_id, branchId: sale.branch_id, qty: Number(it.qty), type: "sale_void",
          unitCost: Number(it.cost_price), refType: "sale", refId: saleId, userId: ctx.user.id, allowNegative: true, allocations });
      }
    }
    if (Number(sale.balance_due) > 0) {
      await tx`update customers set balance = balance - ${sale.balance_due} where id = ${sale.customer_id}`;
    }
    // payments received on account after the sale reduced the customer's balance; restore it as a credit (advance)
    const [{ acct }] = await tx`select coalesce(sum(amount),0) as acct from customer_payments where sale_id = ${saleId}`;
    if (Number(acct) > 0) await tx`update customers set balance = balance - ${acct} where id = ${sale.customer_id}`;
    await tx`update sales set status = 'voided', payment_status = 'voided', void_reason = ${reason}, voided_by = ${ctx.user.id},
      voided_at = now() where id = ${saleId}`;
    await auditCtx(ctx, { action: "sale.void", entity: "sale", entityId: saleId, before: { status: sale.status, total: sale.grand_total }, after: { status: "voided", reason } }, tx);
    void d;
    return { ok: true };
  });
}

export async function createReturn(ctx: Ctx, saleId: number, input: ReturnInput) {
  const [dupe] = await sql`select id, return_no from sale_returns where idempotency_key = ${input.idempotency_key}`;
  if (dupe) return { id: dupe.id, return_no: dupe.return_no, duplicate: true };
  const settings = await getSettings();
  const d = settings.currency.decimals;

  let approvedBy: number | null = null;
  if (!can(ctx.user, "sales.return")) {
    if (!input.approval) throw new AppError(403, "APPROVAL_REQUIRED", "Manager approval required to process a return.", { reason: "return" });
    approvedBy = await verifyOverride(input.approval.username, input.approval.secret, "sales.return", ctx.branchId);
  }

  return sql.begin(async (tx) => {
    const [sale] = await tx`select * from sales where id = ${saleId} for update`;
    if (!sale) throw notFound("Sale not found.");
    assertBranchAccess(ctx.user, sale.branch_id);
    if (sale.status === "voided") throw conflict("Voided sales cannot be returned.");
    const saleItems = await tx`select * from sale_items where sale_id = ${saleId} for update`;
    const byId = new Map(saleItems.map((s) => [s.id as number, s]));

    let net = 0, tax = 0, total = 0, cost = 0;
    const rows: { si: (typeof saleItems)[number]; qty: number; net: number; tax: number; total: number; restock: boolean }[] = [];
    for (const it of input.items) {
      const si = byId.get(it.sale_item_id);
      if (!si) throw unprocessable("Item does not belong to this sale.");
      const remaining = Number(si.qty) - Number(si.returned_qty);
      if (it.qty > remaining + 1e-9) throw unprocessable(`Cannot return ${it.qty} of ${si.name}; only ${remaining} remaining.`);
      const frac = it.qty / Number(si.qty);
      // last unit(s) take the exact remainder to avoid rounding drift
      const isFinal = Math.abs(it.qty - remaining) < 1e-9;
      const prev = await tx`select coalesce(sum(net_amount),0) as n, coalesce(sum(tax_amount),0) as t, coalesce(sum(total),0) as tot
        from sale_return_items where sale_item_id = ${si.id}`;
      const lnet = isFinal ? m(si.net_amount, d) - m(prev[0].n, d) : Math.round(m(si.net_amount, d) * frac);
      const ltax = isFinal ? m(si.tax_amount, d) - m(prev[0].t, d) : Math.round(m(si.tax_amount, d) * frac);
      const ltot = isFinal ? m(si.line_total, d) - m(prev[0].tot, d) : Math.round(m(si.line_total, d) * frac);
      net += lnet; tax += ltax; total += ltot;
      cost += Math.round(it.qty * m(si.cost_price, d));
      rows.push({ si, qty: it.qty, net: lnet, tax: ltax, total: ltot, restock: it.restock });
    }

    // credit sales: first reduce what the customer still owes on this invoice
    const due = m(sale.balance_due, d);
    const creditAmount = Math.min(due, total);
    const refundAmount = total - creditAmount;
    let refundMethodId = input.refund_method_id ?? null;
    let sessionId: number | null = null;
    if (refundAmount > 0) {
      if (!refundMethodId) throw unprocessable("Choose how to refund the customer.", [{ path: "refund_method_id", message: "Required" }]);
      const [pm] = await tx`select type from payment_methods where id = ${refundMethodId} and is_active`;
      if (!pm) throw unprocessable("Refund method not available.");
      if (pm.type === "credit") {
        // store credit: customer balance goes negative (advance)
        const [cust] = await tx`select is_walk_in from customers where id = ${sale.customer_id}`;
        if (cust.is_walk_in) throw unprocessable("Store credit needs a customer account.");
      }
      if (pm.type === "cash") {
        const [s] = await tx`select id from register_sessions where branch_id = ${sale.branch_id} and user_id = ${ctx.user.id} and status = 'open' order by id desc limit 1`;
        if (!s) throw new AppError(409, "REGISTER_CLOSED", "Open your register to give a cash refund.");
        sessionId = s.id;
      }
    } else refundMethodId = null;

    const returnNo = await nextDocNumber(tx, sale.branch_id, "return");
    const [ret] = await tx`
      insert into sale_returns (return_no, sale_id, branch_id, customer_id, session_id, reason, net_total, tax_total, total, cost_total,
        refund_method_id, refund_amount, credit_amount, idempotency_key, user_id, approved_by)
      values (${returnNo}, ${saleId}, ${sale.branch_id}, ${sale.customer_id}, ${sessionId}, ${input.reason}, ${M(net, d)}, ${M(tax, d)},
        ${M(total, d)}, ${M(cost, d)}, ${refundMethodId}, ${M(refundAmount, d)}, ${M(creditAmount, d)}, ${input.idempotency_key},
        ${ctx.user.id}, ${approvedBy})
      returning id`;
    for (const r of rows) {
      await tx`insert into sale_return_items (return_id, sale_item_id, product_id, qty, net_amount, tax_amount, total, unit_cost, restock)
        values (${ret.id}, ${r.si.id}, ${r.si.product_id}, ${r.qty}, ${M(r.net, d)}, ${M(r.tax, d)}, ${M(r.total, d)}, ${r.si.cost_price}, ${r.restock})`;
      const [{ returned_qty: prevReturned }] = await tx`select returned_qty from sale_items where id = ${r.si.id}`;
      await tx`update sale_items set returned_qty = returned_qty + ${r.qty} where id = ${r.si.id}`;
      const [p] = await tx`select track_stock from products where id = ${r.si.product_id}`;
      if (p?.track_stock && r.restock) {
        const allocations = await takeFromAllocations(tx, "sale_item", r.si.id, r.qty, Number(prevReturned));
        await moveStock(tx, { productId: r.si.product_id, branchId: sale.branch_id, qty: r.qty, type: "sale_return",
          unitCost: Number(r.si.cost_price), refType: "sale_return", refId: ret.id, userId: ctx.user.id, allowNegative: true, allocations });
      }
    }

    const returned = m(sale.returned_total, d) + total;
    const fully = saleItems.every((si) => {
      const add = rows.filter((r) => r.si.id === si.id).reduce((a, r) => a + r.qty, 0);
      return Number(si.returned_qty) + add >= Number(si.qty) - 1e-9;
    });
    await tx`update sales set returned_total = ${M(returned, d)}, balance_due = ${M(due - creditAmount, d)},
      payment_status = ${fully ? "refunded" : "partially_refunded"} where id = ${saleId}`;
    if (creditAmount > 0) await tx`update customers set balance = balance - ${M(creditAmount, d)} where id = ${sale.customer_id}`;
    if (refundAmount > 0 && refundMethodId) {
      const [pm] = await tx`select type from payment_methods where id = ${refundMethodId}`;
      if (pm.type === "credit") await tx`update customers set balance = balance - ${M(refundAmount, d)} where id = ${sale.customer_id}`;
    }
    await auditCtx(ctx, { action: "sale.return", entity: "sale", entityId: saleId,
      after: { return_no: returnNo, total: M(total, d), refund: M(refundAmount, d), approved_by: approvedBy } }, tx);
    return { id: ret.id, return_no: returnNo, total: M(total, d), refund_amount: M(refundAmount, d), credit_amount: M(creditAmount, d), duplicate: false };
  });
}

/** Customer payment on account, allocated to the oldest unpaid invoices first. */
export async function receiveCustomerPayment(ctx: Ctx, customerId: number, input: { method_id: number; amount: number; reference?: string | null; note?: string | null }) {
  if (!can(ctx.user, "customers.payment")) throw forbidden();
  return applyCustomerPayment(ctx, customerId, input);
}

/**
 * The payment itself. v1.7: the cheque register calls it inside its own transaction when a cheque clears (outer tx,
 * the internal "Cheque (cleared)" method, no till session: a cheque never goes into the cash drawer).
 */
export async function applyCustomerPayment(ctx: Ctx, customerId: number, input: { method_id: number; amount: number; reference?: string | null; note?: string | null },
  opts: { tx?: Tx; chequeRegister?: boolean } = {}) {
  const settings = await getSettings();
  const d = settings.currency.decimals;
  const run = async (tx: Tx) => {
    const [c] = await tx`select * from customers where id = ${customerId} and deleted_at is null for update`;
    if (!c) throw notFound("Customer not found.");
    if (c.is_walk_in) throw unprocessable("Walk-in customer has no account.");
    const [meth] = await tx`select type, code from payment_methods where id = ${input.method_id} and (is_active or ${!!opts.chequeRegister})`;
    if (!meth || meth.type === "credit" || (meth.code === "cheque_register") !== !!opts.chequeRegister) throw unprocessable("Choose a valid payment method.");
    let left = m(input.amount, d);
    const [sess] = opts.chequeRegister ? [] : await tx`select id from register_sessions where user_id = ${ctx.user.id} and branch_id = ${ctx.branchId} and status = 'open' order by id desc limit 1`;
    const open = await tx`select id, balance_due, paid_total, grand_total, returned_total, payment_status from sales
      where customer_id = ${customerId} and status = 'completed' and balance_due > 0 order by created_at, id for update`;
    for (const s of open) {
      if (left <= 0) break;
      const due = m(s.balance_due, d);
      const pay = Math.min(due, left);
      left -= pay;
      await tx`insert into sale_payments (sale_id, method_id, session_id, amount, tendered, reference, user_id)
        values (${s.id}, ${input.method_id}, ${sess?.id ?? null}, ${M(pay, d)}, ${M(pay, d)}, ${input.reference ?? null}, ${ctx.user.id})`;
      await tx`insert into customer_payments (customer_id, branch_id, sale_id, method_id, amount, reference, note, user_id)
        values (${customerId}, ${ctx.branchId}, ${s.id}, ${input.method_id}, ${M(pay, d)}, ${input.reference ?? null}, ${input.note ?? null}, ${ctx.user.id})`;
      const paid = m(s.paid_total, d) + pay;
      await tx`update sales set paid_total = ${M(paid, d)}, balance_due = ${M(due - pay, d)},
        payment_status = ${Number(s.returned_total) > 0 ? s.payment_status : paymentStatus(m(s.grand_total, d), paid)} where id = ${s.id}`;
    }
    if (left > 0) {
      // opening balance or advance payment
      await tx`insert into customer_payments (customer_id, branch_id, sale_id, method_id, amount, reference, note, user_id)
        values (${customerId}, ${ctx.branchId}, null, ${input.method_id}, ${M(left, d)}, ${input.reference ?? null}, ${input.note ?? "On account"}, ${ctx.user.id})`;
    }
    await tx`update customers set balance = balance - ${input.amount} where id = ${customerId}`;
    await auditCtx(ctx, { action: "customer.payment", entity: "customer", entityId: customerId, after: { amount: input.amount, method_id: input.method_id } }, tx);
    const [after] = await tx`select balance from customers where id = ${customerId}`;
    return { balance: after.balance };
  };
  return opts.tx ? run(opts.tx) : sql.begin(run);
}
