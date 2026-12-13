import { Lock, Plus, Users } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { ListControls } from "@/components/shared/list-controls";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { DT } from "@/components/shared/fmt";
import { UserForm } from "./user-form";

export const metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("users.view");
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const [users, roles, branches, customers] = await Promise.all([
    sql`select u.id, u.name, u.email, u.username, u.status, u.role_id, u.customer_id, u.discount_limit_pct, u.commission_pct, u.totp_enabled, u.last_login_at, u.locked_until, u.must_change_password,
          r.name as role_name, r.slug as role_slug, (u.pin_hash is not null) as has_pin,
          coalesce((select array_agg(ub.branch_id order by ub.branch_id) from user_branches ub where ub.user_id = u.id), '{}') as branch_ids
        from users u join roles r on r.id = u.role_id
        where u.deleted_at is null ${q ? sql`and (u.name ilike ${like} or u.email ilike ${like} or u.username ilike ${like})` : sql``}
          ${sp.role ? sql`and u.role_id = ${Number(sp.role)}` : sql``} ${sp.status ? sql`and u.status = ${sp.status}` : sql``}
        order by u.status, r.id, u.name`,
    sql`select r.id, r.name, r.slug, (r.slug = 'super_admin' or exists (select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = r.id and p.key = 'branches.all')) as all_branches from roles r order by r.id`,
    sql`select id, name, code from branches where deleted_at is null order by id`,
    sql`select id, name, code from customers where deleted_at is null and not is_walk_in order by name limit 500`,
  ]);
  const edit = can(ctx.user, "users.manage");
  const isSuper = ctx.user.roleSlug === "super_admin";
  const assignableRoles = roles.filter((r) => isSuper || r.slug !== "super_admin").map((r) => ({ id: r.id as number, name: r.name as string, slug: r.slug as string, all: !!r.all_branches }));
  const branchName = Object.fromEntries(branches.map((b) => [b.id as number, b.code as string]));
  const formProps = { roles: assignableRoles, branches: branches.map((b) => ({ id: b.id as number, name: b.name as string })), customers: customers.map((c) => ({ id: c.id as number, name: `${c.name} (${c.code})` })) };
  return (
    <Card>
      <ListControls placeholder="Name, email or username" filters={[
        { name: "role", label: "Role", type: "select", options: roles.map((r) => ({ value: String(r.id), label: r.name as string })) },
        { name: "status", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
      ]}>
        {edit && <UserForm {...formProps} trigger={<Button size="sm"><Plus className="h-4 w-4" />Add user</Button>} />}
      </ListControls>
      {users.length === 0 ? <EmptyState icon={Users} title="No users match" /> : (
        <Table>
          <thead><tr><Th>Name</Th><Th>Username</Th><Th>Role</Th><Th>Branches</Th><Th>Last sign-in</Th><Th>Status</Th>{edit && <Th align="right"><span className="sr-only">Actions</span></Th>}</tr></thead>
          <tbody>
            {users.map((u) => {
              const locked = u.locked_until && new Date(u.locked_until as string) > new Date();
              const editable = edit && (isSuper || u.role_slug !== "super_admin");
              return (
                <tr key={u.id as number} className="hover:bg-surface-2/60">
                  <Td><p className="font-medium text-ink">{u.name as string}</p><p className="text-xs text-muted">{u.email as string}</p></Td>
                  <Td className="font-mono text-[13px]">{u.username as string}</Td>
                  <Td>{u.role_name as string}</Td>
                  <Td className="text-[13px]">{roles.find((r) => r.id === u.role_id)?.all_branches ? <span className="text-muted">All</span> : (u.branch_ids as number[]).map((b) => branchName[b]).join(", ") || <span className="text-danger">None</span>}</Td>
                  <Td className="text-muted">{u.last_login_at ? <DT v={u.last_login_at as string} /> : "Never"}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={u.status === "active" ? "success" : "neutral"}>{u.status === "active" ? "Active" : "Inactive"}</Badge>
                      {locked && <Badge tone="danger"><Lock className="mr-0.5 h-3 w-3" />Locked</Badge>}
                      {u.must_change_password && <Badge tone="warning">Must change password</Badge>}
                      {u.totp_enabled && <Badge tone="brand" icon={false}>2FA</Badge>}
                    </div>
                  </Td>
                  {edit && (
                    <Td align="right">
                      {editable && (
                        <div className="flex justify-end gap-1">
                          {locked && <ConfirmAction title="Unlock account" message={<>Unlock <strong>{u.name as string}</strong> so they can sign in again?</>} endpoint={`/api/v1/users/${u.id}/unlock`} confirmLabel="Unlock" successMessage="Account unlocked" trigger={<Button variant="outline" size="sm">Unlock</Button>} />}
                          {u.totp_enabled && u.id !== ctx.user.id && <ConfirmAction title="Reset two-factor sign-in" message={<>Remove two-factor sign-in from <strong>{u.name as string}</strong> (for a lost phone)? They are signed out and can set it up again. This is recorded in the audit log.</>} endpoint={`/api/v1/users/${u.id}/two-factor`} method="DELETE" confirmLabel="Reset 2FA" successMessage="Two-factor sign-in removed" trigger={<Button variant="ghost" size="sm">Reset 2FA</Button>} />}
                          {u.id !== ctx.user.id && <ConfirmAction title="Sign out everywhere" message={<>End all of <strong>{u.name as string}</strong>’s active sessions? They will need to sign in again.</>} endpoint={`/api/v1/users/${u.id}/revoke-sessions`} confirmLabel="Sign out" successMessage="Sessions ended" trigger={<Button variant="ghost" size="sm">Sign out</Button>} />}
                          <UserForm {...formProps} user={{
                            id: u.id as number, name: u.name as string, email: u.email as string, username: u.username as string, role_id: u.role_id as number,
                            branch_ids: u.branch_ids as number[], status: u.status as string, discount_limit_pct: u.discount_limit_pct as number | null, commission_pct: u.commission_pct == null ? null : Number(u.commission_pct),
                            customer_id: u.customer_id as number | null, has_pin: !!u.has_pin,
                          }} trigger={<Button variant="outline" size="sm">Edit</Button>} />
                        </div>
                      )}
                    </Td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
