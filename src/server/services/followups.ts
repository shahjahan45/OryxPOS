import { sql } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { businessToday, getSettings } from "../settings";
import type { FollowupInput } from "@/lib/schemas";

/**
 * v1.7: customer follow-ups and visit history. One table holds both: a planned follow-up is "open" with a due date;
 * a logged call or visit is "done" straight away. Marking a follow-up done can plan the next one.
 */
export interface FollowupRow {
  id: number; customer_id: number; customer_name: string; customer_phone: string | null; kind: string; subject: string; note: string | null;
  due_date: string | null; status: "open" | "done" | "cancelled"; outcome: string | null; assigned_to: number | null; assigned_name: string | null;
  created_name: string | null; done_name: string | null; created_at: string; done_at: string | null; branch_name: string | null; overdue: boolean;
}

const need = (ctx: Ctx) => { if (!can(ctx.user, "customers.followup")) throw forbidden(); };

async function checkAssignee(id: number | null | undefined) {
  if (!id) return null;
  const [u] = await sql`select id from users where id = ${id} and deleted_at is null and status = 'active'`;
  if (!u) throw unprocessable("That user cannot be assigned.", [{ path: "assigned_to", message: "Not found" }]);
  return Number(u.id);
}

export async function createFollowup(ctx: Ctx, customerId: number, input: FollowupInput) {
  need(ctx);
  const [c] = await sql`select id, name, is_walk_in from customers where id = ${customerId} and deleted_at is null`;
  if (!c || c.is_walk_in) throw notFound("Customer not found.");
  const assignee = await checkAssignee(input.assigned_to);
  const log = input.mode === "log";
  const today = businessToday(await getSettings());
  if (log && input.due_date && input.due_date > today) throw unprocessable("A logged call or visit cannot be in the future.", [{ path: "due_date", message: "Choose today or an earlier day" }]);
  const doneAt = log ? (input.due_date && input.due_date < today ? sql`${input.due_date}::date + time '12:00'` : sql`now()`) : null;
  const [row] = await sql`insert into customer_followups (customer_id, branch_id, kind, subject, note, due_date, status, assigned_to, created_by, done_at, done_by)
    values (${customerId}, ${ctx.branchId || null}, ${input.kind}, ${input.subject}, ${input.note ?? null},
      ${log ? input.due_date || today : input.due_date!}, ${log ? "done" : "open"},
      ${log ? null : assignee ?? ctx.user.id}, ${ctx.user.id}, ${doneAt}, ${log ? ctx.user.id : null})
    returning id`;
  await auditCtx(ctx, { action: log ? "customer.contact_logged" : "customer.followup_planned", entity: "customer", entityId: customerId, after: { followup_id: row.id, kind: input.kind, subject: input.subject } });
  return { id: Number(row.id) };
}

export async function followupAction(ctx: Ctx, id: number, input: { action: "done" | "cancel" | "reopen"; outcome?: string | null; next_date?: string | null; next_subject?: string | null }) {
  need(ctx);
  return sql.begin(async (tx) => {
    const [f] = await tx`select * from customer_followups where id = ${id} for update`;
    if (!f) throw notFound("Follow-up not found.");
    if (input.action === "reopen") {
      if (f.status === "open") throw conflict("This follow-up is already open.");
      if (!f.due_date) throw conflict("A logged visit cannot be reopened.");
      await tx`update customer_followups set status = 'open', done_at = null, done_by = null where id = ${id}`;
    } else {
      if (f.status !== "open") throw conflict("This follow-up is already closed.");
      await tx`update customer_followups set status = ${input.action === "done" ? "done" : "cancelled"}, outcome = ${input.outcome ?? null}, done_at = now(), done_by = ${ctx.user.id} where id = ${id}`;
    }
    let next: number | null = null;
    if (input.action === "done" && input.next_date) {
      const [n] = await tx`insert into customer_followups (customer_id, branch_id, kind, subject, due_date, status, assigned_to, created_by)
        values (${f.customer_id}, ${f.branch_id}, ${f.kind}, ${input.next_subject || f.subject}, ${input.next_date}, 'open', ${f.assigned_to ?? ctx.user.id}, ${ctx.user.id}) returning id`;
      next = Number(n.id);
    }
    await auditCtx(ctx, { action: `customer.followup_${input.action}`, entity: "customer", entityId: Number(f.customer_id), after: { followup_id: id, outcome: input.outcome ?? null, next_id: next } }, tx);
    return { id, next_id: next };
  });
}

export async function listFollowups(ctx: Ctx, f: { customerId?: number; status?: string; scope?: string; per?: number }) {
  if (!can(ctx.user, "customers.followup") && !(f.customerId && can(ctx.user, "customers.view"))) throw forbidden();
  const today = businessToday(await getSettings());
  const status = f.status === "done" ? sql`f.status <> 'open'` : f.status === "all" ? sql`true` : sql`f.status = 'open'`;
  const scope = f.scope === "overdue" ? sql`and f.due_date < ${today}::date` : f.scope === "today" ? sql`and f.due_date <= ${today}::date`
    : f.scope === "week" ? sql`and f.due_date <= ${today}::date + 7` : f.scope === "mine" ? sql`and f.assigned_to = ${ctx.user.id}` : sql``;
  const rows = await sql`
    select f.id, f.customer_id, c.name as customer_name, c.phone as customer_phone, f.kind, f.subject, f.note, to_char(f.due_date, 'YYYY-MM-DD') as due_date,
      f.status, f.outcome, f.assigned_to, a.name as assigned_name, cu.name as created_name, du.name as done_name, f.created_at, f.done_at,
      b.name as branch_name, (f.status = 'open' and f.due_date < ${today}::date) as overdue
    from customer_followups f join customers c on c.id = f.customer_id left join users a on a.id = f.assigned_to
    left join users cu on cu.id = f.created_by left join users du on du.id = f.done_by left join branches b on b.id = f.branch_id
    where ${status} ${f.customerId ? sql`and f.customer_id = ${f.customerId}` : sql``} ${scope} and c.deleted_at is null
    order by ${f.status === "open" || !f.status ? sql`f.due_date, f.id` : sql`coalesce(f.done_at, f.created_at) desc, f.id desc`}
    limit ${Math.min(500, f.per ?? 200)}`;
  return rows.map((r) => ({ ...r, id: Number(r.id), customer_id: Number(r.customer_id), assigned_to: r.assigned_to ? Number(r.assigned_to) : null })) as unknown as FollowupRow[];
}

export async function followupSummary(ctx: Ctx) {
  const today = businessToday(await getSettings());
  const [r] = await sql`select count(*) filter (where due_date < ${today}::date)::int as overdue, count(*) filter (where due_date = ${today}::date)::int as today,
      count(*) filter (where due_date > ${today}::date and due_date <= ${today}::date + 7)::int as week, count(*) filter (where assigned_to = ${ctx.user.id})::int as mine
    from customer_followups f join customers c on c.id = f.customer_id where f.status = 'open' and c.deleted_at is null`;
  return r as unknown as { overdue: number; today: number; week: number; mine: number };
}

/** Visit history: contacts, follow-ups and purchases of one customer, newest first. */
export async function customerTimeline(ctx: Ctx, customerId: number, limit = 40) {
  if (!can(ctx.user, "customers.view")) throw forbidden();
  const own = !can(ctx.user, "sales.view") ? sql`and (s.cashier_id = ${ctx.user.id} or s.salesperson_id = ${ctx.user.id})` : sql``;
  const rows = await sql`
    (select 'sale'::text as type, s.id, s.created_at as at, s.invoice_no as title, b.name as detail, s.grand_total as amount, s.status, null::text as kind, u.name as by_name
       from sales s join branches b on b.id = s.branch_id join users u on u.id = s.cashier_id where s.customer_id = ${customerId} ${own})
    union all
    (select 'contact', f.id, coalesce(f.done_at, f.created_at), f.subject, coalesce(f.outcome, f.note), null, f.status, f.kind, coalesce(du.name, cu.name)
       from customer_followups f left join users du on du.id = f.done_by left join users cu on cu.id = f.created_by where f.customer_id = ${customerId} and f.status <> 'open')
    order by at desc limit ${limit}`;
  return rows.map((r) => ({ ...r, id: Number(r.id), amount: r.amount == null ? null : Number(r.amount) })) as unknown as
    { type: "sale" | "contact"; id: number; at: string; title: string; detail: string | null; amount: number | null; status: string; kind: string | null; by_name: string | null }[];
}
