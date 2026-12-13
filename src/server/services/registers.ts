import { sql, type Tx } from "../db";
import { AppError, conflict, forbidden, notFound, unprocessable } from "../errors";
import { assertBranchAccess, can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { getSettings } from "../settings";
import { m, M } from "../money";

export async function openRegister(ctx: Ctx, registerId: number, openingFloat: number) {
  return sql.begin(async (tx) => {
    const [reg] = await tx`select * from registers where id = ${registerId} and deleted_at is null and is_active`;
    if (!reg) throw notFound("Register not found.");
    assertBranchAccess(ctx.user, reg.branch_id);
    if (reg.branch_id !== ctx.branchId) throw unprocessable("Switch to the register's branch first.");
    const [br] = await tx`select is_active from branches where id = ${reg.branch_id}`;
    if (!br?.is_active) throw unprocessable("This branch is deactivated. Activate it under Branches before opening a register.");
    const [open] = await tx`select id, user_id from register_sessions where register_id = ${registerId} and status = 'open'`;
    if (open) throw conflict("This register is already open.");
    const [mine] = await tx`select r.name from register_sessions s join registers r on r.id = s.register_id where s.user_id = ${ctx.user.id} and s.status = 'open'`;
    if (mine) throw conflict(`You already have ${mine.name} open. Close it first.`);
    const [s] = await tx`insert into register_sessions (register_id, branch_id, user_id, opening_float)
      values (${registerId}, ${reg.branch_id}, ${ctx.user.id}, ${openingFloat}) returning id`;
    await auditCtx(ctx, { action: "register.open", entity: "register_session", entityId: s.id, after: { register: reg.name, opening_float: openingFloat } }, tx);
    return { id: s.id };
  });
}

async function loadSession(tx: Tx, sessionId: number) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [s] = await tx<any[]>`select s.*, r.name as register_name, u.name as user_name, b.name as branch_name
    from register_sessions s join registers r on r.id = s.register_id join users u on u.id = s.user_id
    join branches b on b.id = s.branch_id where s.id = ${sessionId}`;
  if (!s) throw notFound("Register session not found.");
  return s;
}

function assertSessionOwner(ctx: Ctx, s: { user_id: number; branch_id: number }) {
  assertBranchAccess(ctx.user, s.branch_id);
  if (s.user_id !== ctx.user.id && !can(ctx.user, "registers.view")) throw forbidden("This register session belongs to another user.");
}

export async function cashMovement(ctx: Ctx, sessionId: number, input: { type: "in" | "out"; amount: number; reason: string }) {
  return sql.begin(async (tx) => {
    const s = await loadSession(tx, sessionId);
    assertSessionOwner(ctx, s);
    if (s.status !== "open") throw conflict("This register session is closed.");
    if (input.type === "out") {
      const sum = await sessionSummary(tx, sessionId);
      if (input.amount > sum.expected_cash + 1e-9) throw unprocessable("Cash out exceeds the cash in the drawer.");
    }
    const [r] = await tx`insert into cash_movements (session_id, type, amount, reason, user_id)
      values (${sessionId}, ${input.type}, ${input.amount}, ${input.reason}, ${ctx.user.id}) returning id`;
    await auditCtx(ctx, { action: `register.cash_${input.type}`, entity: "register_session", entityId: sessionId, after: input }, tx);
    return { id: r.id };
  });
}

/** Computes X/Z report figures for a session. */
export async function sessionSummary(tx: Tx, sessionId: number) {
  const settings = await getSettings(tx);
  const d = settings.currency.decimals;
  const s = await loadSession(tx, sessionId);
  const byMethod = await tx<{ method: string; type: string; amount: number; count: number }[]>`
    select pm.name as method, pm.type, coalesce(sum(sp.amount),0) as amount, count(*)::int as count
    from sale_payments sp join payment_methods pm on pm.id = sp.method_id join sales sa on sa.id = sp.sale_id
    where sp.session_id = ${sessionId} and sa.status = 'completed'
    group by pm.name, pm.type, pm.sort_order order by pm.sort_order`;
  const [sales] = await tx<{ count: number; gross: number; discounts: number; tax: number; total: number; voids: number; credit: number }[]>`
    select count(*) filter (where status='completed')::int as count,
      coalesce(sum(subtotal) filter (where status='completed'),0) as gross,
      coalesce(sum(discount_total) filter (where status='completed'),0) as discounts,
      coalesce(sum(tax_total) filter (where status='completed'),0) as tax,
      coalesce(sum(grand_total) filter (where status='completed'),0) as total,
      count(*) filter (where status='voided')::int as voids,
      coalesce(sum(balance_due) filter (where status='completed'),0) as credit
    from sales where session_id = ${sessionId}`;
  const [refunds] = await tx<{ cash: number; total: number; count: number }[]>`
    select coalesce(sum(r.refund_amount) filter (where pm.type='cash'),0) as cash, coalesce(sum(r.total),0) as total, count(*)::int as count
    from sale_returns r left join payment_methods pm on pm.id = r.refund_method_id where r.session_id = ${sessionId}`;
  const [moves] = await tx<{ cin: number; cout: number }[]>`
    select coalesce(sum(amount) filter (where type='in'),0) as cin, coalesce(sum(amount) filter (where type='out'),0) as cout
    from cash_movements where session_id = ${sessionId}`;
  const cashSales = byMethod.filter((b) => b.type === "cash").reduce((a, b) => a + m(b.amount, d), 0);
  const expected = m(s.opening_float, d) + cashSales + m(moves.cin, d) - m(moves.cout, d) - m(refunds.cash, d);
  const movements = await tx`select cm.*, u.name as user_name from cash_movements cm left join users u on u.id = cm.user_id where session_id = ${sessionId} order by id`;
  return {
    session: s,
    by_method: byMethod,
    sales,
    refunds,
    cash_in: Number(moves.cin),
    cash_out: Number(moves.cout),
    cash_sales: M(cashSales, d),
    expected_cash: M(expected, d),
    movements,
  };
}

export async function closeRegister(ctx: Ctx, sessionId: number, input: { counted_cash: number; denominations?: Record<string, number> | null; note?: string | null }) {
  const settings = await getSettings();
  const d = settings.currency.decimals;
  return sql.begin(async (tx) => {
    const [lock] = await tx`select id, status from register_sessions where id = ${sessionId} for update`;
    if (!lock) throw notFound("Register session not found.");
    const s = await loadSession(tx, sessionId);
    assertSessionOwner(ctx, s);
    if (s.status !== "open") throw conflict("This register session is already closed.");
    const sum = await sessionSummary(tx, sessionId);
    const diff = m(input.counted_cash, d) - m(sum.expected_cash, d);
    if (diff !== 0 && !input.note) {
      throw new AppError(422, "VALIDATION_ERROR", "Explain the cash difference before closing.", [{ path: "note", message: "Required when counted cash differs from expected." }]);
    }
    const totals = { by_method: sum.by_method, sales: sum.sales, refunds: sum.refunds, cash_in: sum.cash_in, cash_out: sum.cash_out, cash_sales: sum.cash_sales };
    await tx`update register_sessions set status = 'closed', expected_cash = ${sum.expected_cash}, counted_cash = ${input.counted_cash},
      difference = ${M(diff, d)}, denominations = ${input.denominations ? tx.json(input.denominations) : null}, totals = ${tx.json(totals as never)},
      close_note = ${input.note ?? null}, closed_at = now(), closed_by = ${ctx.user.id} where id = ${sessionId}`;
    await auditCtx(ctx, { action: "register.close", entity: "register_session", entityId: sessionId,
      after: { expected: sum.expected_cash, counted: input.counted_cash, difference: M(diff, d) } }, tx);
    return { id: sessionId, expected_cash: sum.expected_cash, difference: M(diff, d) };
  });
}
