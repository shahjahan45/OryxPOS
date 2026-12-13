import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { RoleEditor } from "./role-editor";

export const metadata = { title: "Roles & permissions" };

export default async function RolesPage() {
  await pageCtx("roles.manage");
  const [roles, perms, grants] = await Promise.all([
    sql`select r.id, r.name, r.slug, r.description, r.is_system, (select count(*)::int from users u where u.role_id = r.id and u.deleted_at is null) as users from roles r order by r.is_system desc, r.id`,
    sql`select key, module, description from permissions order by module, key`,
    sql`select rp.role_id, p.key from role_permissions rp join permissions p on p.id = rp.permission_id`,
  ]);
  const byRole: Record<number, string[]> = {};
  for (const g of grants) (byRole[g.role_id as number] ??= []).push(g.key as string);
  return (
    <RoleEditor
      roles={roles.map((r) => ({ id: r.id as number, name: r.name as string, slug: r.slug as string, description: (r.description as string) ?? "", isSystem: !!r.is_system, users: r.users as number, permissions: r.slug === "super_admin" ? perms.map((p) => p.key as string).filter((k) => k !== "portal.access") : byRole[r.id as number] ?? [] }))}
      permissions={perms.map((p) => ({ key: p.key as string, module: p.module as string, description: p.description as string }))} />
  );
}
