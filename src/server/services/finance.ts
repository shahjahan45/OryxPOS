import crypto from "node:crypto";
import { sql, type Tx } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { assertBranchAccess, can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { businessToday, getSettings } from "../settings";
import { nextDocNumber } from "../sequences";
import { m, M } from "../money";
import { applyCustomerPayment } from "./sales";
import { applySupplierPayment } from "./inventory";
import { depreciation } from "@/lib/domain/depreciation";

/**
 * v1.7 Phase C: cash and bank. The cash book of an account is built from what is already recorded (sales, payments on
 * account, refunds, supplier payments, expenses: the account_ledger view) plus vouchers for everything else (other
 * income, owner capital and drawings, transfers, cleared cheques, assets, adjustments). Nothing is posted twice: each
 * payment method sends its money to one account (Settings > Cash & bank).
 */

const need = (ctx: Ctx, ...perms: string[]) => { if (!perms.some((p) => can(ctx.user, p))) throw forbidden(); };
const visibleBranches = (ctx: Ctx) => (ctx.user.allBranches ? null : ctx.user.branchIds.length ? ctx.user.branchIds : [-1]);

export interface MoneyAccount {
  id: number; name: string; type: "cash" | "bank" | "wallet"; branch_id: number | null; branch_name: string | null; bank_name: string | null; account_no: string | null;
  opening_balance: number; opening_date: string | null; is_active: boolean; note: string | null; balance: number; money_in: number; money_out: number; last_date: string | null;
}

/** Accounts the user can see (shared ones and those of their branches), with their balance today. */
export async function listAccounts(ctx: Ctx, opts: { activeOnly?: boolean } = {}): Promise<MoneyAccount[]> {
  need(ctx, "accounts.view", "cheques.manage", "assets.manage");
  const br = visibleBranches(ctx);
  const rows = await sql`
    select a.id, a.name, a.type, a.branch_id, b.name as branch_name, a.bank_name, a.account_no, a.opening_balance, to_char(a.opening_date, 'YYYY-MM-DD') as opening_date,
      a.is_active, a.note, coalesce(l.money_in, 0) as money_in, coalesce(l.money_out, 0) as money_out, to_char(l.last_date, 'YYYY-MM-DD') as last_date
    from money_accounts a left join branches b on b.id = a.branch_id
    left join (select account_id, sum(amount) filter (where direction = 'in') as money_in, sum(amount) filter (where direction = 'out') as money_out, max(entry_date) as last_date
               from account_ledger group by account_id) l on l.account_id = a.id
    where true ${br ? sql`and (a.branch_id is null or a.branch_id in ${sql(br)})` : sql``} ${opts.activeOnly ? sql`and a.is_active` : sql``}
    order by a.is_active desc, case a.type when 'cash' then 0 when 'bank' then 1 else 2 end, a.name`;
  return rows.map((r) => {
    const opening = Number(r.opening_balance), inn = Number(r.money_in), out = Number(r.money_out);
    return { ...(r as unknown as MoneyAccount), id: Number(r.id), branch_id: r.branch_id ? Number(r.branch_id) : null, opening_balance: opening, money_in: inn, money_out: out,
      balance: Math.round((opening + inn - out) * 10000) / 10000 };
  });
}

async function usableAccount(tx: Tx, ctx: Ctx, accountId: number, label = "account") {
  const [a] = await tx`select id, name, type, branch_id, is_active from money_accounts where id = ${accountId} for update`;
  if (!a) throw unprocessable(`Choose an ${label}.`, [{ path: "account_id", message: "Not found" }]);
  if (!a.is_active) throw unprocessable(`${a.name} is switched off.`);
  if (a.branch_id && Number(a.branch_id) !== ctx.branchId) throw unprocessable(`${a.name} belongs to another branch. Switch branch first.`);
  return { id: Number(a.id), name: a.name as string, type: a.type as string };
}

/** Where each payment method's money goes: the default account and any branch override. */
export async function methodAccounts(ctx: Ctx) {
  need(ctx, "accounts.view");
  const methods = await sql`select id, code, name, type, is_active, account_id from payment_methods where type <> 'credit' and code <> 'cheque_register' order by sort_order, name`;
  const overrides = await sql`select branch_id, method_id, account_id from branch_method_accounts`;
  return {
    methods: methods.map((x) => ({ id: Number(x.id), code: x.code as string, name: x.name as string, type: x.type as string, is_active: x.is_active as boolean, account_id: x.account_id ? Number(x.account_id) : null })),
    overrides: overrides.map((o) => ({ branch_id: Number(o.branch_id), method_id: Number(o.method_id), account_id: Number(o.account_id) })),
  };
}

export async function saveMethodAccounts(ctx: Ctx, input: { defaults: Record<string, number | null>; overrides?: { branch_id: number; method_id: number; account_id: number | null }[] }) {
  need(ctx, "accounts.manage");
  return sql.begin(async (tx) => {
    const accounts = new Set((await tx`select id from money_accounts`).map((a) => Number(a.id)));
    for (const [mid, aid] of Object.entries(input.defaults)) {
      if (aid !== null && !accounts.has(aid)) throw unprocessable("Unknown account.");
      await tx`update payment_methods set account_id = ${aid}, updated_at = now() where id = ${Number(mid)} and type <> 'credit' and code <> 'cheque_register'`;
    }
    for (const o of input.overrides ?? []) {
      if (o.account_id === null) await tx`delete from branch_method_accounts where branch_id = ${o.branch_id} and method_id = ${o.method_id}`;
      else {
        if (!accounts.has(o.account_id)) throw unprocessable("Unknown account.");
        await tx`insert into branch_method_accounts (branch_id, method_id, account_id) values (${o.branch_id}, ${o.method_id}, ${o.account_id})
          on conflict (branch_id, method_id) do update set account_id = excluded.account_id`;
      }
    }
    await auditCtx(ctx, { action: "accounts.methods", entity: "payment_method", entityId: null, after: input }, tx);
    return { ok: true };
  });
}

export interface LedgerRow {
  entry_date: string; ts: string; branch_id: number | null; branch_name: string | null; direction: "in" | "out"; amount: number; kind: string; reference: string; description: string;
  source: string; source_id: number; party: string | null; balance: number | null;
}

/** The cash book of one account for a period: opening balance, every movement with a running balance, closing balance. */
export async function cashBook(ctx: Ctx, f: { account_id: number; from: string; to: string; kind?: string | null; q?: string | null; page?: number; per?: number }) {
  need(ctx, "accounts.view");
  const [acc] = (await listAccounts(ctx)).filter((a) => a.id === f.account_id);
  if (!acc) throw notFound("Account not found.");
  const per = Math.min(500, Math.max(1, f.per ?? 100));
  const page = Math.max(1, f.page ?? 1);
  const filtered = !!(f.kind || f.q);
  const like = f.q ? `%${f.q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
  const [{ before }] = await sql`select coalesce(sum(case when direction = 'in' then amount else -amount end), 0) as before
    from account_ledger where account_id = ${acc.id} and entry_date < ${f.from}::date`;
  const opening = acc.opening_balance + Number(before);
  const [tot] = await sql`select coalesce(sum(amount) filter (where direction = 'in'), 0) as money_in, coalesce(sum(amount) filter (where direction = 'out'), 0) as money_out, count(*)::int as n
    from account_ledger l where account_id = ${acc.id} and entry_date between ${f.from}::date and ${f.to}::date
    ${f.kind ? sql`and kind = ${f.kind}` : sql``} ${like ? sql`and (reference ilike ${like} or description ilike ${like} or party ilike ${like})` : sql``}`;
  const rows = await sql`
    select to_char(l.entry_date, 'YYYY-MM-DD') as entry_date, l.ts, l.branch_id, b.name as branch_name, l.direction, l.amount, l.kind, l.reference, l.description, l.source, l.source_id, l.party,
      ${opening}::numeric + sum(case when l.direction = 'in' then l.amount else -l.amount end) over (order by l.entry_date, l.ts, l.source, l.source_id rows unbounded preceding) as balance
    from account_ledger l left join branches b on b.id = l.branch_id
    where l.account_id = ${acc.id} and l.entry_date between ${f.from}::date and ${f.to}::date
      ${f.kind ? sql`and l.kind = ${f.kind}` : sql``} ${like ? sql`and (l.reference ilike ${like} or l.description ilike ${like} or l.party ilike ${like})` : sql``}
    order by l.entry_date, l.ts, l.source, l.source_id limit ${per} offset ${(page - 1) * per}`;
  const moneyIn = Number(tot.money_in), moneyOut = Number(tot.money_out);
  return {
    account: acc, from: f.from, to: f.to, opening, money_in: moneyIn, money_out: moneyOut, closing: filtered ? null : Math.round((opening + moneyIn - moneyOut) * 10000) / 10000,
    total: Number(tot.n), page, per, filtered,
    rows: rows.map((r) => ({ ...(r as unknown as LedgerRow), amount: Number(r.amount), source_id: Number(r.source_id), branch_id: r.branch_id ? Number(r.branch_id) : null,
      balance: filtered ? null : Number(r.balance) })),
  };
}

// ---------------------------------------------------------------- vouchers
export type VoucherKind = "other_income" | "owner_capital" | "owner_drawing" | "adjustment";
export interface VoucherInput {
  kind: VoucherKind; account_id: number; amount: number; entry_date: string; direction?: "in" | "out" | null;
  income_category_id?: number | null; party_name?: string | null; reference?: string | null; note?: string | null;
}

async function insertEntry(tx: Tx, ctx: Ctx, e: { account_id: number; entry_date: string; direction: "in" | "out"; amount: number; kind: string; income_category_id?: number | null;
  party_name?: string | null; cheque_id?: number | null; asset_id?: number | null; transfer_group?: string | null; reference?: string | null; note?: string | null }) {
  const no = await nextDocNumber(tx, ctx.branchId, "voucher");
  const [r] = await tx`insert into account_entries (voucher_no, branch_id, account_id, entry_date, direction, amount, kind, income_category_id, party_name, cheque_id, asset_id,
      transfer_group, reference, note, created_by)
    values (${no}, ${ctx.branchId}, ${e.account_id}, ${e.entry_date}, ${e.direction}, ${e.amount}, ${e.kind}, ${e.income_category_id ?? null}, ${e.party_name ?? null},
      ${e.cheque_id ?? null}, ${e.asset_id ?? null}, ${e.transfer_group ?? null}, ${e.reference ?? null}, ${e.note ?? null}, ${ctx.user.id}) returning id`;
  return { id: Number(r.id), voucher_no: no };
}

async function notFuture(date: string) {
  const today = businessToday(await getSettings());
  if (date > today) throw unprocessable("The date cannot be in the future.", [{ path: "entry_date", message: "In the future" }]);
}

/** Other income, owner capital (money in), owner drawings (money out) or an adjustment (either way, with a reason). */
export async function createVoucher(ctx: Ctx, input: VoucherInput) {
  need(ctx, "accounts.manage");
  assertBranchAccess(ctx.user, ctx.branchId);
  await notFuture(input.entry_date);
  const d = (await getSettings()).currency.decimals;
  const direction = input.kind === "other_income" || input.kind === "owner_capital" ? "in" : input.kind === "owner_drawing" ? "out" : input.direction;
  if (!direction) throw unprocessable("Choose money in or money out.", [{ path: "direction", message: "Required" }]);
  if (input.kind === "other_income" && !input.income_category_id) throw unprocessable("Choose the kind of income.", [{ path: "income_category_id", message: "Required" }]);
  if (input.kind === "adjustment" && !input.note) throw unprocessable("Write why the balance is adjusted.", [{ path: "note", message: "Required" }]);
  return sql.begin(async (tx) => {
    const acc = await usableAccount(tx, ctx, input.account_id);
    if (input.income_category_id) {
      const [c] = await tx`select id from income_categories where id = ${input.income_category_id} and is_active`;
      if (!c) throw unprocessable("Choose the kind of income.", [{ path: "income_category_id", message: "Not found" }]);
    }
    const e = await insertEntry(tx, ctx, { ...input, direction, amount: M(m(input.amount, d), d), account_id: acc.id });
    await auditCtx(ctx, { action: `voucher.${input.kind}`, entity: "account_entry", entityId: e.id, after: { ...input, voucher_no: e.voucher_no } }, tx);
    return e;
  });
}

/** Moves money between two accounts (e.g. the day's cash banked): one voucher out, one in. */
export async function transferMoney(ctx: Ctx, input: { from_account_id: number; to_account_id: number; amount: number; entry_date: string; reference?: string | null; note?: string | null }) {
  need(ctx, "accounts.manage");
  assertBranchAccess(ctx.user, ctx.branchId);
  if (input.from_account_id === input.to_account_id) throw unprocessable("Choose two different accounts.", [{ path: "to_account_id", message: "Same account" }]);
  await notFuture(input.entry_date);
  const d = (await getSettings()).currency.decimals;
  return sql.begin(async (tx) => {
    const from = await usableAccount(tx, ctx, input.from_account_id);
    const to = await usableAccount(tx, ctx, input.to_account_id);
    const group = crypto.randomUUID();
    const amount = M(m(input.amount, d), d);
    const out = await insertEntry(tx, ctx, { account_id: from.id, entry_date: input.entry_date, direction: "out", amount, kind: "transfer", party_name: `To ${to.name}`, transfer_group: group, reference: input.reference, note: input.note });
    const inn = await insertEntry(tx, ctx, { account_id: to.id, entry_date: input.entry_date, direction: "in", amount, kind: "transfer", party_name: `From ${from.name}`, transfer_group: group, reference: input.reference, note: input.note });
    await auditCtx(ctx, { action: "voucher.transfer", entity: "account_entry", entityId: out.id, after: { ...input, vouchers: [out.voucher_no, inn.voucher_no] } }, tx);
    return { out, in: inn };
  });
}

/** Voids a voucher (both halves of a transfer). Cheque and asset vouchers are undone from the cheque or the asset. */
export async function voidVoucher(ctx: Ctx, id: number, reason: string) {
  need(ctx, "accounts.manage");
  return sql.begin(async (tx) => {
    const [e] = await tx`select * from account_entries where id = ${id} for update`;
    if (!e) throw notFound("Voucher not found.");
    assertBranchAccess(ctx.user, Number(e.branch_id));
    if (e.voided_at) throw conflict("This voucher is already voided.");
    if (e.kind === "cheque" || e.kind === "asset_purchase" || e.kind === "asset_sale") throw conflict("This voucher belongs to a cheque or an asset. Change it there.");
    const ids = e.transfer_group ? (await tx`select id from account_entries where transfer_group = ${e.transfer_group}`).map((x) => Number(x.id)) : [id];
    await tx`update account_entries set voided_at = now(), voided_by = ${ctx.user.id}, void_reason = ${reason} where id in ${tx(ids)}`;
    await auditCtx(ctx, { action: "voucher.void", entity: "account_entry", entityId: id, before: { voucher_no: e.voucher_no, amount: e.amount }, after: { reason, ids } }, tx);
    return { ok: true, voided: ids.length };
  });
}

export async function listVouchers(ctx: Ctx, f: { kinds: string[]; from?: string | null; to?: string | null; q?: string | null; page?: number; per?: number }) {
  need(ctx, "accounts.view");
  const per = Math.min(100, Math.max(1, f.per ?? 25));
  const page = Math.max(1, f.page ?? 1);
  const like = f.q ? `%${f.q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
  const br = visibleBranches(ctx);
  const where = sql`e.kind in ${sql(f.kinds)}
    ${br ? sql`and e.branch_id in ${sql(br)}` : sql``}
    ${f.from ? sql`and e.entry_date >= ${f.from}::date` : sql``} ${f.to ? sql`and e.entry_date <= ${f.to}::date` : sql``}
    ${like ? sql`and (e.voucher_no ilike ${like} or e.party_name ilike ${like} or e.reference ilike ${like} or e.note ilike ${like})` : sql``}`;
  const rows = await sql`select e.id, e.voucher_no, to_char(e.entry_date, 'YYYY-MM-DD') as entry_date, e.direction, e.amount, e.kind, e.party_name, e.reference, e.note,
      e.voided_at, e.void_reason, a.name as account_name, ic.name as category, u.name as created_by_name, e.transfer_group
    from account_entries e join money_accounts a on a.id = e.account_id left join income_categories ic on ic.id = e.income_category_id left join users u on u.id = e.created_by
    where ${where} order by e.entry_date desc, e.id desc limit ${per} offset ${(page - 1) * per}`;
  const [agg] = await sql`select count(*)::int as n, coalesce(sum(case when e.direction = 'in' then e.amount else 0 end) filter (where e.voided_at is null), 0) as money_in,
      coalesce(sum(case when e.direction = 'out' then e.amount else 0 end) filter (where e.voided_at is null), 0) as money_out
    from account_entries e where ${where}`;
  return { rows: rows.map((r) => ({ ...r, id: Number(r.id), amount: Number(r.amount) })), total: Number(agg.n), money_in: Number(agg.money_in), money_out: Number(agg.money_out), page, per };
}

// ---------------------------------------------------------------- cheques
export interface ChequeInput {
  direction: "received" | "issued"; cheque_no: string; bank_name?: string | null; customer_id?: number | null; supplier_id?: number | null; party_name?: string | null;
  amount: number; issue_date: string; due_date: string; account_id?: number | null; note?: string | null;
}

export async function createCheque(ctx: Ctx, input: ChequeInput) {
  need(ctx, "cheques.manage");
  assertBranchAccess(ctx.user, ctx.branchId);
  const d = (await getSettings()).currency.decimals;
  if (input.direction === "received" && input.supplier_id) throw unprocessable("A received cheque comes from a customer.");
  if (input.direction === "issued" && input.customer_id) throw unprocessable("An issued cheque goes to a supplier.");
  return sql.begin(async (tx) => {
    let party = input.party_name ?? null;
    if (input.customer_id) {
      const [c] = await tx`select name, is_walk_in from customers where id = ${input.customer_id} and deleted_at is null`;
      if (!c || c.is_walk_in) throw unprocessable("Choose a customer with an account.", [{ path: "customer_id", message: "Not found" }]);
      party = party || c.name;
    }
    if (input.supplier_id) {
      const [s] = await tx`select name from suppliers where id = ${input.supplier_id} and deleted_at is null`;
      if (!s) throw unprocessable("Supplier not found.", [{ path: "supplier_id", message: "Not found" }]);
      party = party || s.name;
    }
    if (!party) throw unprocessable(input.direction === "received" ? "Choose the customer or write who gave the cheque." : "Choose the supplier or write who the cheque is for.", [{ path: "party_name", message: "Required" }]);
    if (input.account_id) await usableAccount(tx, ctx, input.account_id, "bank account");
    if (input.direction === "issued" && !input.account_id) throw unprocessable("Choose the bank account the cheque is drawn on.", [{ path: "account_id", message: "Required" }]);
    const [dup] = await tx`select id from cheques where direction = ${input.direction} and cheque_no = ${input.cheque_no} and coalesce(bank_name,'') = ${input.bank_name ?? ""} and status <> 'cancelled'`;
    if (dup) throw conflict(`Cheque ${input.cheque_no} of this bank is already recorded.`);
    const [r] = await tx`insert into cheques (branch_id, direction, cheque_no, bank_name, customer_id, supplier_id, party_name, amount, issue_date, due_date, account_id, note, created_by)
      values (${ctx.branchId}, ${input.direction}, ${input.cheque_no}, ${input.bank_name ?? null}, ${input.customer_id ?? null}, ${input.supplier_id ?? null}, ${party},
        ${M(m(input.amount, d), d)}, ${input.issue_date}, ${input.due_date}, ${input.account_id ?? null}, ${input.note ?? null}, ${ctx.user.id}) returning id`;
    await auditCtx(ctx, { action: "cheque.create", entity: "cheque", entityId: Number(r.id), after: input }, tx);
    return { id: Number(r.id) };
  });
}

export type ChequeAction = "deposit" | "clear" | "bounce" | "cancel";

/**
 * deposit (received cheques: handed to the bank), clear (the money moved: a voucher on the bank account and, for a
 * customer or supplier, the payment on their account), bounce (no money; the customer still owes), cancel.
 */
export async function chequeAction(ctx: Ctx, id: number, input: { action: ChequeAction; date?: string | null; account_id?: number | null; reason?: string | null }) {
  need(ctx, "cheques.manage");
  const settings = await getSettings();
  const date = input.date || businessToday(settings);
  if (date > businessToday(settings)) throw unprocessable("The date cannot be in the future.", [{ path: "date", message: "In the future" }]);
  return sql.begin(async (tx) => {
    const [c] = await tx`select * from cheques where id = ${id} for update`;
    if (!c) throw notFound("Cheque not found.");
    assertBranchAccess(ctx.user, Number(c.branch_id));
    const open = c.status === "pending" || c.status === "deposited";
    if (!open) throw conflict(`This cheque is already ${c.status}.`);
    const bctx = { ...ctx, branchId: Number(c.branch_id) };
    const amount = Number(c.amount);
    if (input.action === "deposit") {
      if (c.direction !== "received") throw unprocessable("Only received cheques are deposited.");
      const acc = await usableAccount(tx, bctx, Number(input.account_id ?? c.account_id ?? 0), "bank account");
      await tx`update cheques set status = 'deposited', deposited_on = ${date}, account_id = ${acc.id}, updated_at = now() where id = ${id}`;
    } else if (input.action === "clear") {
      const acc = await usableAccount(tx, bctx, Number(input.account_id ?? c.account_id ?? 0), "bank account");
      const dir = c.direction === "received" ? "in" : "out";
      const ref = `Cheque ${c.cheque_no}${c.bank_name ? ` · ${c.bank_name}` : ""}`;
      await insertEntry(tx, bctx, { account_id: acc.id, entry_date: date, direction: dir, amount, kind: "cheque", party_name: c.party_name, cheque_id: id, reference: ref });
      const [meth] = await tx`select id from payment_methods where code = 'cheque_register'`;
      if (c.customer_id) await applyCustomerPayment(bctx, Number(c.customer_id), { method_id: Number(meth.id), amount, reference: ref, note: "Cheque cleared" }, { tx, chequeRegister: true });
      if (c.supplier_id) await applySupplierPayment(bctx, Number(c.supplier_id), { method_id: Number(meth.id), amount, reference: ref, note: "Cheque cleared", paid_at: date }, { tx, chequeRegister: true });
      await tx`update cheques set status = 'cleared', cleared_on = ${date}, account_id = ${acc.id}, updated_at = now() where id = ${id}`;
    } else if (input.action === "bounce") {
      if (!input.reason?.trim()) throw unprocessable("Write why the cheque bounced.", [{ path: "reason", message: "Required" }]);
      await tx`update cheques set status = 'bounced', bounced_on = ${date}, bounce_reason = ${input.reason.trim()}, updated_at = now() where id = ${id}`;
    } else {
      await tx`update cheques set status = 'cancelled', note = coalesce(note || E'\n', '') || ${`Cancelled: ${input.reason?.trim() || "no reason given"}`}, updated_at = now() where id = ${id}`;
    }
    await auditCtx(ctx, { action: `cheque.${input.action}`, entity: "cheque", entityId: id, before: { status: c.status }, after: { ...input, date } }, tx);
    return { id, status: { deposit: "deposited", clear: "cleared", bounce: "bounced", cancel: "cancelled" }[input.action] };
  });
}

export interface ChequeRow {
  id: number; direction: "received" | "issued"; cheque_no: string; bank_name: string | null; party_name: string; customer_id: number | null; supplier_id: number | null; amount: number;
  issue_date: string; due_date: string; status: "pending" | "deposited" | "cleared" | "bounced" | "cancelled"; cleared_on: string | null; bounced_on: string | null; deposited_on: string | null;
  bounce_reason: string | null; note: string | null; account_id: number | null; account_name: string | null; branch_name: string;
}
export async function listCheques(ctx: Ctx, f: { direction?: string | null; status?: string | null; due?: string | null; q?: string | null; page?: number; per?: number }) {
  need(ctx, "cheques.manage", "accounts.view");
  const per = Math.min(100, Math.max(1, f.per ?? 25));
  const page = Math.max(1, f.page ?? 1);
  const today = businessToday(await getSettings());
  const like = f.q ? `%${f.q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
  const br = visibleBranches(ctx);
  const scope = sql`${br ? sql`c.branch_id in ${sql(br)}` : sql`true`}`;
  const where = sql`${scope}
    ${f.direction ? sql`and c.direction = ${f.direction}` : sql``}
    ${f.status === "open" ? sql`and c.status in ('pending','deposited')` : f.status ? sql`and c.status = ${f.status}` : sql``}
    ${f.due === "overdue" ? sql`and c.status in ('pending','deposited') and c.due_date < ${today}::date` : f.due === "week" ? sql`and c.status in ('pending','deposited') and c.due_date between ${today}::date and ${today}::date + 7` : sql``}
    ${like ? sql`and (c.cheque_no ilike ${like} or c.party_name ilike ${like} or c.bank_name ilike ${like})` : sql``}`;
  const rows = await sql<(ChequeRow & { total_count: string })[]>`select c.id, c.direction, c.cheque_no, c.bank_name, c.party_name, c.customer_id, c.supplier_id, c.amount, to_char(c.issue_date, 'YYYY-MM-DD') as issue_date,
      to_char(c.due_date, 'YYYY-MM-DD') as due_date, c.status, to_char(c.cleared_on, 'YYYY-MM-DD') as cleared_on, to_char(c.bounced_on, 'YYYY-MM-DD') as bounced_on,
      to_char(c.deposited_on, 'YYYY-MM-DD') as deposited_on, c.bounce_reason, c.note, c.account_id, a.name as account_name, b.name as branch_name, count(*) over() as total_count
    from cheques c join branches b on b.id = c.branch_id left join money_accounts a on a.id = c.account_id
    where ${where} order by (c.status in ('pending','deposited')) desc, c.due_date, c.id limit ${per} offset ${(page - 1) * per}`;
  const [sum] = await sql`select
      coalesce(sum(amount) filter (where direction = 'received' and status in ('pending','deposited')), 0) as received_open,
      count(*) filter (where direction = 'received' and status in ('pending','deposited'))::int as received_count,
      coalesce(sum(amount) filter (where direction = 'issued' and status = 'pending'), 0) as issued_open,
      count(*) filter (where direction = 'issued' and status = 'pending')::int as issued_count,
      count(*) filter (where status in ('pending','deposited') and due_date < ${today}::date)::int as overdue,
      count(*) filter (where status in ('pending','deposited') and due_date between ${today}::date and ${today}::date + 7)::int as due_week,
      count(*) filter (where status = 'bounced')::int as bounced
    from cheques c where ${scope}`;
  return {
    today, page, per, total: rows.length ? Number(rows[0].total_count) : 0,
    summary: { received_open: Number(sum.received_open), received_count: sum.received_count, issued_open: Number(sum.issued_open), issued_count: sum.issued_count, overdue: sum.overdue, due_week: sum.due_week, bounced: sum.bounced },
    rows: rows.map(({ total_count: _t, ...r }) => { void _t; return { ...r, id: Number(r.id), amount: Number(r.amount), account_id: r.account_id ? Number(r.account_id) : null }; }),
  };
}

// ---------------------------------------------------------------- fixed assets
export interface AssetInput {
  name: string; category: string; purchase_date: string; cost: number; salvage_value?: number; useful_life_months?: number | null; serial_no?: string | null; note?: string | null;
  paid_from_account_id?: number | null;
}

export async function createAsset(ctx: Ctx, input: AssetInput) {
  need(ctx, "assets.manage");
  assertBranchAccess(ctx.user, ctx.branchId);
  await notFuture(input.purchase_date);
  if ((input.salvage_value ?? 0) > input.cost) throw unprocessable("The scrap value cannot be more than the cost.", [{ path: "salvage_value", message: "More than the cost" }]);
  return sql.begin(async (tx) => {
    const [a] = await tx`insert into fixed_assets (name, category, branch_id, purchase_date, cost, salvage_value, useful_life_months, serial_no, note, created_by)
      values (${input.name}, ${input.category}, ${ctx.branchId}, ${input.purchase_date}, ${input.cost}, ${input.salvage_value ?? 0}, ${input.useful_life_months ?? null},
        ${input.serial_no ?? null}, ${input.note ?? null}, ${ctx.user.id}) returning id`;
    let voucher: string | null = null;
    if (input.paid_from_account_id && input.cost > 0) {
      const acc = await usableAccount(tx, ctx, input.paid_from_account_id);
      voucher = (await insertEntry(tx, ctx, { account_id: acc.id, entry_date: input.purchase_date, direction: "out", amount: input.cost, kind: "asset_purchase", asset_id: Number(a.id), party_name: input.name, reference: input.serial_no })).voucher_no;
    }
    await auditCtx(ctx, { action: "asset.create", entity: "fixed_asset", entityId: Number(a.id), after: { ...input, voucher } }, tx);
    return { id: Number(a.id), voucher_no: voucher };
  });
}

export async function disposeAsset(ctx: Ctx, id: number, input: { disposed_on: string; amount: number; account_id?: number | null; note?: string | null }) {
  need(ctx, "assets.manage");
  await notFuture(input.disposed_on);
  return sql.begin(async (tx) => {
    const [a] = await tx`select *, to_char(purchase_date, 'YYYY-MM-DD') as purchased from fixed_assets where id = ${id} for update`;
    if (!a) throw notFound("Asset not found.");
    assertBranchAccess(ctx.user, Number(a.branch_id));
    if (a.status === "disposed") throw conflict("This asset is already sold or written off.");
    if (input.disposed_on < a.purchased) throw unprocessable("The date is before the asset was bought.", [{ path: "disposed_on", message: "Before purchase" }]);
    const bctx = { ...ctx, branchId: Number(a.branch_id) };
    if (input.amount > 0) {
      if (!input.account_id) throw unprocessable("Choose the account that received the money.", [{ path: "account_id", message: "Required" }]);
      const acc = await usableAccount(tx, bctx, input.account_id);
      await insertEntry(tx, bctx, { account_id: acc.id, entry_date: input.disposed_on, direction: "in", amount: input.amount, kind: "asset_sale", asset_id: id, party_name: a.name, note: input.note });
    }
    await tx`update fixed_assets set status = 'disposed', disposed_on = ${input.disposed_on}, disposal_amount = ${input.amount},
      note = case when ${input.note ?? null}::text is null then note else coalesce(note || E'\n', '') || ${input.note ?? ""} end, updated_at = now() where id = ${id}`;
    await auditCtx(ctx, { action: "asset.dispose", entity: "fixed_asset", entityId: id, after: input }, tx);
    return { ok: true };
  });
}

export interface AssetRow {
  id: number; name: string; category: string; branch_name: string; purchase_date: string; cost: number; salvage_value: number; useful_life_months: number | null; serial_no: string | null;
  status: "active" | "disposed"; disposed_on: string | null; disposal_amount: number | null; note: string | null; accumulated: number; book_value: number; monthly: number; gain: number | null;
}

/** Assets with their depreciation and book value on a date. */
export async function listAssets(ctx: Ctx, asOf?: string | null, opts: { includeDisposed?: boolean } = {}): Promise<AssetRow[]> {
  need(ctx, "assets.manage", "accounts.view");
  const day = asOf || businessToday(await getSettings());
  const br = visibleBranches(ctx);
  const rows = await sql`select f.id, f.name, f.category, b.name as branch_name, to_char(f.purchase_date, 'YYYY-MM-DD') as purchase_date, f.cost, f.salvage_value, f.useful_life_months,
      f.serial_no, f.status, to_char(f.disposed_on, 'YYYY-MM-DD') as disposed_on, f.disposal_amount, f.note
    from fixed_assets f join branches b on b.id = f.branch_id
    where f.purchase_date <= ${day}::date ${br ? sql`and f.branch_id in ${sql(br)}` : sql``} ${opts.includeDisposed === false ? sql`and (f.status = 'active' or f.disposed_on > ${day}::date)` : sql``}
    order by f.status, f.purchase_date desc, f.id desc`;
  return rows.map((r) => {
    const a = { purchase_date: r.purchase_date as string, cost: Number(r.cost), salvage_value: Number(r.salvage_value), useful_life_months: r.useful_life_months ? Number(r.useful_life_months) : null, disposed_on: r.disposed_on as string | null };
    const dep = depreciation(a, day);
    const disposed = r.status === "disposed" && !!r.disposed_on && r.disposed_on <= day;
    return { ...(r as unknown as AssetRow), id: Number(r.id), ...a, status: disposed ? "disposed" : "active", disposal_amount: r.disposal_amount === null ? null : Number(r.disposal_amount),
      accumulated: dep.accumulated, monthly: dep.monthly, book_value: disposed ? 0 : dep.bookValue,
      gain: disposed ? Math.round((Number(r.disposal_amount ?? 0) - depreciation(a, r.disposed_on as string).bookValue) * 10000) / 10000 : null };
  });
}
