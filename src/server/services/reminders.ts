import { z } from "zod";
import { sql } from "@/server/db";
import { can, type Ctx } from "@/server/auth";
import { auditCtx } from "@/server/audit";
import { forbidden, notFound } from "@/server/errors";
import { getSettings, businessToday } from "@/server/settings";

export const reminderSchema = z.object({
  title: z.string().trim().min(2, "Enter a title").max(160),
  note: z.string().trim().max(2000).optional().nullable(),
  due_at: z.coerce.date(),
  repeat: z.enum(["none", "daily", "weekly", "monthly"]).default("none"),
  assigned_to: z.coerce.number().int().positive().optional().nullable(),
  all_branches: z.coerce.boolean().optional(),
});
export type ReminderInput = z.infer<typeof reminderSchema>;

export interface Alert { key: string; level: "danger" | "warning" | "info"; title: string; detail: string; href: string; count: number }

/** Things that need attention right now, worked out live from the data (nothing to set up). */
export async function systemAlerts(ctx: Ctx): Promise<Alert[]> {
  const u = ctx.user;
  const b = ctx.branchId;
  const s = await getSettings();
  const today = businessToday(s);
  const days = s.inventory.near_expiry_days ?? 30;
  const out: Alert[] = [];
  const stockPerm = can(u, "inventory.view") || can(u, "products.view");
  const chequePerm = can(u, "cheques.manage") || can(u, "accounts.view");
  const [row] = await sql<Record<string, number>[]>`
    select
      ${stockPerm ? sql`(select count(*) from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${b}
         where p.deleted_at is null and p.is_active and p.track_stock and coalesce(sl.quantity,0) <= 0)` : sql`0`}::int as out_of_stock,
      ${stockPerm ? sql`(select count(*) from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${b}
         where p.deleted_at is null and p.is_active and p.track_stock and coalesce(sl.quantity,0) > 0 and coalesce(sl.quantity,0) <= coalesce(sl.min_quantity, p.min_stock))` : sql`0`}::int as low_stock,
      ${stockPerm ? sql`(select count(*) from product_batches where branch_id = ${b} and quantity > 0 and expiry_date < ${today}::date)` : sql`0`}::int as expired,
      ${stockPerm ? sql`(select count(*) from product_batches where branch_id = ${b} and quantity > 0 and expiry_date >= ${today}::date and expiry_date <= ${today}::date + ${days}::int)` : sql`0`}::int as expiring,
      ${can(u, "inventory.view") ? sql`(select count(*) from stock_transfers where status = 'sent' and to_branch_id = ${b})` : sql`0`}::int as transfers,
      ${can(u, "sales.view") ? sql`(select count(*) from sales where branch_id = ${b} and status = 'completed' and balance_due > 0 and due_date < ${today}::date)` : sql`0`}::int as overdue_sales,
      ${can(u, "purchases.view") ? sql`(select count(*) from purchases where branch_id = ${b} and status = 'received' and balance_due > 0 and due_date <= ${today}::date + 3)` : sql`0`}::int as bills_due,
      ${can(u, "purchases.view") ? sql`(select count(*) from purchase_orders where branch_id = ${b} and status in ('ordered','partial') and expected_date < ${today}::date)` : sql`0`}::int as late_po,
      ${can(u, "registers.view") ? sql`(select count(*) from register_sessions where branch_id = ${b} and status = 'open' and opened_at < now() - interval '14 hours')` : sql`0`}::int as long_registers,
      ${chequePerm ? sql`(select count(*) from cheques where branch_id = ${b} and status in ('pending','deposited') and due_date <= ${today}::date + 3)` : sql`0`}::int as cheques_due,
      ${chequePerm ? sql`(select count(*) from cheques where branch_id = ${b} and status = 'bounced' and bounced_on >= ${today}::date - 7)` : sql`0`}::int as cheques_bounced,
      ${can(u, "customers.followup") ? sql`(select count(*) from customer_followups where status = 'open' and due_date <= ${today}::date and (assigned_to is null or assigned_to = ${u.id}))` : sql`0`}::int as followups`;
  const add = (n: number, a: Omit<Alert, "count">) => { if (n > 0) out.push({ ...a, count: n }); };
  add(row.out_of_stock, { key: "out_of_stock", level: "danger", title: "Out of stock", detail: `${row.out_of_stock} product${row.out_of_stock === 1 ? " has" : "s have"} no stock in this branch`, href: "/reports/out-of-stock" });
  add(row.expired, { key: "expired", level: "danger", title: "Expired batches", detail: `${row.expired} batch${row.expired === 1 ? "" : "es"} past expiry still in stock`, href: "/reports/expiry" });
  add(row.overdue_sales, { key: "overdue_sales", level: "danger", title: "Overdue customer bills", detail: `${row.overdue_sales} credit bill${row.overdue_sales === 1 ? " is" : "s are"} past the due date`, href: "/reports/receivables" });
  add(row.cheques_bounced, { key: "cheques_bounced", level: "danger", title: "Bounced cheques", detail: `${row.cheques_bounced} cheque${row.cheques_bounced === 1 ? "" : "s"} bounced in the last 7 days`, href: "/finance/cheques?status=bounced" });
  add(row.cheques_due, { key: "cheques_due", level: "warning", title: "Cheques due", detail: `${row.cheques_due} cheque${row.cheques_due === 1 ? " is" : "s are"} due within 3 days or past the date`, href: "/finance/cheques?status=open" });
  add(row.followups, { key: "followups", level: "warning", title: "Customer follow-ups", detail: `${row.followups} follow-up${row.followups === 1 ? " is" : "s are"} due today or overdue`, href: "/customers/follow-ups?scope=today" });
  add(row.low_stock, { key: "low_stock", level: "warning", title: "Low stock", detail: `${row.low_stock} product${row.low_stock === 1 ? " is" : "s are"} at or below the reorder level`, href: "/reports/low-stock" });
  add(row.expiring, { key: "expiring", level: "warning", title: "Expiring soon", detail: `${row.expiring} batch${row.expiring === 1 ? "" : "es"} expire within ${days} days`, href: "/reports/expiry" });
  add(row.bills_due, { key: "bills_due", level: "warning", title: "Supplier bills due", detail: `${row.bills_due} supplier bill${row.bills_due === 1 ? " is" : "s are"} due within 3 days or overdue`, href: "/reports/payables" });
  add(row.long_registers, { key: "long_registers", level: "warning", title: "Register left open", detail: `${row.long_registers} register${row.long_registers === 1 ? " has" : "s have"} been open for more than 14 hours`, href: "/registers" });
  add(row.transfers, { key: "transfers", level: "info", title: "Stock to receive", detail: `${row.transfers} transfer${row.transfers === 1 ? " is" : "s are"} on the way to this branch`, href: "/inventory/transfers" });
  add(row.late_po, { key: "late_po", level: "info", title: "Late purchase orders", detail: `${row.late_po} order${row.late_po === 1 ? " is" : "s are"} past the expected delivery date`, href: "/reports/open-purchase-orders" });
  return out;
}

const visible = (ctx: Ctx) => sql`r.deleted_at is null and (r.branch_id is null or r.branch_id = ${ctx.branchId}) and (r.assigned_to is null or r.assigned_to = ${ctx.user.id} or r.created_by = ${ctx.user.id})`;

export async function listReminders(ctx: Ctx, opts: { includeDone?: boolean } = {}) {
  return sql`
    select r.id, r.title, r.note, r.due_at, r.repeat, r.done_at, r.last_done_at, r.branch_id, r.assigned_to, r.created_by,
      a.name as assigned_name, c.name as created_name, d.name as done_name, (r.done_at is null and r.due_at <= now()) as is_due
    from reminders r left join users a on a.id = r.assigned_to left join users c on c.id = r.created_by left join users d on d.id = r.done_by
    where ${visible(ctx)} ${opts.includeDone ? sql`` : sql`and r.done_at is null`}
    order by (r.done_at is not null), r.due_at
    limit 300`;
}

/** Bell summary: live alerts plus reminders that are due. */
export async function reminderSummary(ctx: Ctx) {
  const [alerts, due] = await Promise.all([
    systemAlerts(ctx),
    sql`select r.id, r.title, r.due_at, r.repeat from reminders r where ${visible(ctx)} and r.done_at is null and r.due_at <= now() order by r.due_at limit 20`,
  ]);
  return { alerts, reminders: due, count: alerts.filter((a) => a.level !== "info").length + due.length };
}

async function load(ctx: Ctx, id: number) {
  const [r] = await sql<{ id: number; created_by: number | null; repeat: string; due_at: Date; done_at: Date | null; branch_id: number | null; assigned_to: number | null }[]>`
    select r.id, r.created_by, r.repeat, r.due_at, r.done_at, r.branch_id, r.assigned_to from reminders r where r.id = ${id} and ${visible(ctx)}`;
  if (!r) throw notFound("Reminder not found.");
  return r;
}
const canManage = (ctx: Ctx, r: { created_by: number | null }) => r.created_by === ctx.user.id || can(ctx.user, "users.manage") || ctx.user.roleSlug === "super_admin";

export async function createReminder(ctx: Ctx, input: ReminderInput) {
  if (input.assigned_to && input.assigned_to !== ctx.user.id && !can(ctx.user, "users.view")) throw forbidden("You can only set reminders for yourself.");
  const branch = input.all_branches && (can(ctx.user, "branches.all") || ctx.user.roleSlug === "super_admin") ? null : ctx.branchId || null;
  const [r] = await sql`insert into reminders (branch_id, title, note, due_at, repeat, assigned_to, created_by)
    values (${branch}, ${input.title}, ${input.note || null}, ${input.due_at}, ${input.repeat}, ${input.assigned_to ?? null}, ${ctx.user.id}) returning id`;
  await auditCtx(ctx, { action: "reminder.create", entity: "reminders", entityId: r.id, after: input });
  return { id: r.id as number };
}

export async function updateReminder(ctx: Ctx, id: number, input: ReminderInput) {
  const r = await load(ctx, id);
  if (!canManage(ctx, r)) throw forbidden("Only the person who created this reminder can change it.");
  await sql`update reminders set title = ${input.title}, note = ${input.note || null}, due_at = ${input.due_at}, repeat = ${input.repeat},
    assigned_to = ${input.assigned_to ?? null}, updated_at = now() where id = ${id}`;
  await auditCtx(ctx, { action: "reminder.update", entity: "reminders", entityId: id, after: input });
  return { id };
}

/** Marks a reminder done. A repeating reminder moves to its next date instead. */
export async function completeReminder(ctx: Ctx, id: number) {
  const r = await load(ctx, id);
  if (r.done_at) return { id, done: true };
  if (r.repeat !== "none") {
    const step = r.repeat === "daily" ? "1 day" : r.repeat === "weekly" ? "7 days" : "1 month";
    // Skip past dates so a reminder that was ignored for a while lands on its next future date.
    await sql`update reminders set last_done_at = now(), done_by = ${ctx.user.id}, updated_at = now(),
      due_at = (select min(d) from generate_series(due_at + ${step}::interval, now() + interval '400 days', ${step}::interval) d where d > now())
      where id = ${id}`;
  } else {
    await sql`update reminders set done_at = now(), done_by = ${ctx.user.id}, last_done_at = now(), updated_at = now() where id = ${id}`;
  }
  await auditCtx(ctx, { action: "reminder.done", entity: "reminders", entityId: id });
  return { id, done: r.repeat === "none" };
}

export async function snoozeReminder(ctx: Ctx, id: number, minutes: number) {
  await load(ctx, id);
  await sql`update reminders set due_at = now() + make_interval(mins => ${minutes}), updated_at = now() where id = ${id}`;
  return { id };
}

export async function deleteReminder(ctx: Ctx, id: number) {
  const r = await load(ctx, id);
  if (!canManage(ctx, r)) throw forbidden("Only the person who created this reminder can delete it.");
  await sql`update reminders set deleted_at = now() where id = ${id}`;
  await auditCtx(ctx, { action: "reminder.delete", entity: "reminders", entityId: id });
  return { id };
}
