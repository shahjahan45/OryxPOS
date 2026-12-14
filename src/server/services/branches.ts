import { sql } from "../db";
import { conflict, forbidden, notFound } from "../errors";
import { can, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { getSettings } from "../settings";

const scope = (ctx: Ctx) => (ctx.user.allBranches ? sql`true` : sql`b.id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])}`);

/** Every branch the user may see, with staff, registers and today's / this month's figures (main currency). */
export async function branchOverview(ctx: Ctx) {
  const s = await getSettings();
  const tz = s.business.timezone || "UTC";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const monthStart = today.slice(0, 8) + "01";
  // inactive branches are hidden from non-admin users' branch lists, so admins see them via allBranches
  const rows = await sql`
    select b.id, b.code, b.name, b.address, b.phone, b.email, b.is_active, b.manager_name, b.tax_number, b.default_currency, b.country,
      b.receipt_header, b.receipt_footer,
      (select count(*)::int from user_branches ub join users u on u.id = ub.user_id where ub.branch_id = b.id and u.deleted_at is null and u.status = 'active') as staff,
      (select count(*)::int from registers r where r.branch_id = b.id and r.deleted_at is null and r.is_active) as registers,
      (select count(*)::int from register_sessions rs where rs.branch_id = b.id and rs.status = 'open') as open_registers,
      (select count(*)::int from printers p where p.branch_id = b.id and p.deleted_at is null and p.is_active) as printers,
      coalesce(t.today_sales, 0) as today_sales, coalesce(t.today_bills, 0) as today_bills,
      coalesce(t.month_sales, 0) as month_sales, coalesce(t.month_bills, 0) as month_bills,
      (select coalesce(sum(amount),0) from expenses e where e.branch_id = b.id and e.status = 'active' and e.expense_date between ${monthStart}::date and ${today}::date) as month_expenses,
      (select count(*)::int from products pr left join stock_levels sl on sl.product_id = pr.id and sl.branch_id = b.id
        where pr.deleted_at is null and pr.is_active and pr.track_stock and coalesce(sl.quantity,0) <= coalesce(sl.min_quantity, pr.min_stock)) as low_stock
    from branches b
    left join lateral (
      select sum(grand_total) filter (where (created_at at time zone ${tz})::date = ${today}::date) as today_sales,
        count(*) filter (where (created_at at time zone ${tz})::date = ${today}::date)::int as today_bills,
        sum(grand_total) as month_sales, count(*)::int as month_bills
      from sales where branch_id = b.id and status = 'completed' and (created_at at time zone ${tz})::date between ${monthStart}::date and ${today}::date
    ) t on true
    where b.deleted_at is null and ${scope(ctx)}
    order by b.is_active desc, b.id`;
  const trend = await sql`
    select b.id as branch_id, to_char(d, 'YYYY-MM-DD') as date, coalesce(sum(s.grand_total), 0) as total
    from branches b cross join generate_series(${today}::date - 13, ${today}::date, interval '1 day') d
    left join sales s on s.branch_id = b.id and s.status = 'completed' and (s.created_at at time zone ${tz})::date = d::date
    where b.deleted_at is null and ${scope(ctx)}
    group by b.id, d order by d`;
  return { branches: rows, trend, today, monthStart };
}

export async function setBranchActive(ctx: Ctx, id: number, active: boolean) {
  if (!can(ctx.user, "branches.manage")) throw forbidden();
  if (!ctx.user.allBranches && !ctx.user.branchIds.includes(id)) throw forbidden();
  return sql.begin(async (tx) => {
    const [b] = await tx`select id, name, is_active from branches where id = ${id} and deleted_at is null for update`;
    if (!b) throw notFound("Branch not found.");
    if (!active) {
      const [{ n }] = await tx`select count(*)::int as n from branches where deleted_at is null and is_active and id <> ${id}`;
      if (n === 0) throw conflict("At least one branch must stay active.");
      const [open] = await tx`select count(*)::int as n from register_sessions where branch_id = ${id} and status = 'open'`;
      if (open.n > 0) throw conflict(`Close the ${open.n} open register(s) of ${b.name} first.`);
      // nobody keeps working in a deactivated branch: move sessions to another branch on next request
      await tx`update sessions set branch_id = null where branch_id = ${id}`;
    }
    await tx`update branches set is_active = ${active} where id = ${id}`;
    await auditCtx(ctx, { action: active ? "branches.activate" : "branches.deactivate", entity: "branches", entityId: id, before: { is_active: b.is_active }, after: { is_active: active } }, tx);
    return { id, is_active: active };
  });
}

/** Staff who can be assigned to a branch, with whether they are. */
export async function branchStaff(ctx: Ctx, id: number) {
  if (!can(ctx.user, "branches.manage") && !can(ctx.user, "users.view")) throw forbidden();
  if (!ctx.user.allBranches && !ctx.user.branchIds.includes(id)) throw forbidden();
  return sql`
    select u.id, u.name, u.username, r.name as role, r.slug as role_slug, u.status,
      exists (select 1 from user_branches ub where ub.user_id = u.id and ub.branch_id = ${id}) as assigned,
      (r.slug = 'super_admin' or exists (select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = r.id and p.key = 'branches.all')) as all_branches
    from users u join roles r on r.id = u.role_id
    where u.deleted_at is null and u.customer_id is null and r.slug <> 'customer'
    order by assigned desc, r.slug, u.name`;
}

export async function setBranchStaff(ctx: Ctx, id: number, userIds: number[]) {
  if (!can(ctx.user, "users.manage")) throw forbidden();
  if (!ctx.user.allBranches && !ctx.user.branchIds.includes(id)) throw forbidden();
  return sql.begin(async (tx) => {
    const [b] = await tx`select id from branches where id = ${id} and deleted_at is null`;
    if (!b) throw notFound("Branch not found.");
    const before = (await tx`select user_id from user_branches where branch_id = ${id}`).map((r) => Number(r.user_id));
    const want = new Set(userIds);
    const changed = [...new Set([...before, ...userIds])].filter((u) => before.includes(u) !== want.has(u));
    if (changed.length) {
      const targets = await tx`select u.id, r.slug from users u join roles r on r.id = u.role_id where u.id in ${tx(changed)} and u.deleted_at is null`;
      if (targets.length !== changed.length) throw notFound("User not found.");
      for (const t of targets) {
        if (t.slug === "super_admin" && ctx.user.roleSlug !== "super_admin") throw forbidden("Only a Super Administrator can change Super Administrator accounts.");
        if (ctx.user.roleSlug !== "super_admin" && !ctx.user.allBranches && !["cashier", "salesperson"].includes(t.slug)) throw forbidden("Branch managers can only assign cashiers and salespersons.");
      }
    }
    for (const u of changed) {
      if (want.has(u)) await tx`insert into user_branches (user_id, branch_id) values (${u}, ${id}) on conflict do nothing`;
      else await tx`delete from user_branches where user_id = ${u} and branch_id = ${id}`;
    }
    await auditCtx(ctx, { action: "branches.staff", entity: "branches", entityId: id, before: { users: before }, after: { users: [...want] } }, tx);
    return { id, changed: changed.length };
  });
}
