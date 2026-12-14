import { z } from "zod";
import { sql } from "../db";
import { conflict, forbidden, notFound, unprocessable } from "../errors";
import { can, hashPassword, passwordProblems, type Ctx } from "../auth";
import { auditCtx } from "../audit";
import { SETTING_DEFAULTS } from "../settings";
import { settingsSchemas, userSchema, roleSchema } from "@/lib/schemas";

type UserInput = z.infer<typeof userSchema>;

async function roleSlug(roleId: number) {
  const [r] = await sql<{ slug: string }[]>`select slug from roles where id = ${roleId}`;
  if (!r) throw unprocessable("Role not found.");
  return r.slug;
}

/** Admins cannot create or edit super admins; branch managers only cashiers/salespersons in their branches. */
async function assertCanManage(ctx: Ctx, targetRoleSlug: string, branchIds: number[]) {
  if (ctx.user.roleSlug === "super_admin") return;
  if (!can(ctx.user, "users.manage")) throw forbidden();
  if (targetRoleSlug === "super_admin") throw forbidden("Only a Super Administrator can manage Super Administrator accounts.");
  if (!ctx.user.allBranches && branchIds.some((b) => !ctx.user.branchIds.includes(b))) throw forbidden("You can only assign your own branches.");
}

export async function createUser(ctx: Ctx, input: UserInput) {
  const slug = await roleSlug(input.role_id);
  await assertCanManage(ctx, slug, input.branch_ids);
  const problem = passwordProblems(input.password ?? "");
  if (problem) throw unprocessable(problem, [{ path: "password", message: problem }]);
  if (slug === "customer" && !input.customer_id) throw unprocessable("Link the portal user to a customer.", [{ path: "customer_id", message: "Required for the Customer role" }]);
  return sql.begin(async (tx) => {
    const [u] = await tx`insert into users (name, email, username, password_hash, pin_hash, role_id, customer_id, status, must_change_password, discount_limit_pct, commission_pct, created_by, updated_by)
      values (${input.name}, ${input.email.toLowerCase()}, ${input.username}, ${await hashPassword(input.password!)},
        ${input.pin ? await hashPassword(input.pin) : null}, ${input.role_id}, ${input.customer_id ?? null}, ${input.status}, true,
        ${input.discount_limit_pct ?? null}, ${input.commission_pct ?? null}, ${ctx.user.id}, ${ctx.user.id}) returning id`;
    for (const b of input.branch_ids) await tx`insert into user_branches (user_id, branch_id) values (${u.id}, ${b})`;
    await auditCtx(ctx, { action: "user.create", entity: "user", entityId: u.id, after: { ...input, password: undefined, pin: undefined } }, tx);
    return { id: u.id };
  });
}

export async function updateUser(ctx: Ctx, id: number, input: UserInput) {
  const [target] = await sql`select u.*, r.slug as role_slug from users u join roles r on r.id = u.role_id where u.id = ${id} and u.deleted_at is null`;
  if (!target) throw notFound("User not found.");
  const newSlug = await roleSlug(input.role_id);
  await assertCanManage(ctx, target.role_slug, input.branch_ids);
  await assertCanManage(ctx, newSlug, input.branch_ids);
  if (id === ctx.user.id && (input.status !== "active" || input.role_id !== target.role_id)) throw conflict("You cannot deactivate yourself or change your own role.");
  if (target.role_slug === "super_admin" && (newSlug !== "super_admin" || input.status !== "active")) {
    const [{ n }] = await sql`select count(*)::int as n from users u join roles r on r.id = u.role_id where r.slug = 'super_admin' and u.status = 'active' and u.deleted_at is null`;
    if (n <= 1) throw conflict("At least one active Super Administrator is required.");
  }
  if (input.password) {
    const problem = passwordProblems(input.password);
    if (problem) throw unprocessable(problem, [{ path: "password", message: problem }]);
  }
  return sql.begin(async (tx) => {
    await tx`update users set name = ${input.name}, email = ${input.email.toLowerCase()}, username = ${input.username}, role_id = ${input.role_id},
      customer_id = ${input.customer_id ?? null}, status = ${input.status}, discount_limit_pct = ${input.discount_limit_pct ?? null}, commission_pct = ${input.commission_pct ?? null},
      updated_by = ${ctx.user.id} where id = ${id}`;
    if (input.password) await tx`update users set password_hash = ${await hashPassword(input.password)}, must_change_password = true, failed_attempts = 0, locked_until = null where id = ${id}`;
    if (input.pin) await tx`update users set pin_hash = ${await hashPassword(input.pin)} where id = ${id}`;
    await tx`delete from user_branches where user_id = ${id}`;
    for (const b of input.branch_ids) await tx`insert into user_branches (user_id, branch_id) values (${id}, ${b})`;
    // role/status/password change invalidates sessions
    if (input.password || input.role_id !== target.role_id || input.status !== "active") {
      await tx`update sessions set revoked_at = now() where user_id = ${id} and revoked_at is null`;
    }
    await auditCtx(ctx, { action: "user.update", entity: "user", entityId: id,
      before: { name: target.name, email: target.email, role_id: target.role_id, status: target.status },
      after: { ...input, password: input.password ? "(reset)" : undefined, pin: input.pin ? "(changed)" : undefined } }, tx);
    return { id };
  });
}

export async function unlockUser(ctx: Ctx, id: number) {
  if (!can(ctx.user, "users.manage")) throw forbidden();
  await sql`update users set failed_attempts = 0, locked_until = null where id = ${id}`;
  await auditCtx(ctx, { action: "user.unlock", entity: "user", entityId: id });
  return { id };
}

export async function revokeSessions(ctx: Ctx, userId: number) {
  if (!can(ctx.user, "users.manage") && userId !== ctx.user.id) throw forbidden();
  await sql`update sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null and id <> ${ctx.user.sessionId}`;
  await auditCtx(ctx, { action: "user.sessions_revoked", entity: "user", entityId: userId });
  return { ok: true };
}

export async function saveRole(ctx: Ctx, id: number | null, input: z.infer<typeof roleSchema>) {
  if (!can(ctx.user, "roles.manage")) throw forbidden();
  const valid = await sql<{ id: number; key: string }[]>`select id, key from permissions where key in ${sql(input.permissions.length ? input.permissions : [""])}`;
  return sql.begin(async (tx) => {
    let roleId = id;
    if (id) {
      const [r] = await tx`select * from roles where id = ${id}`;
      if (!r) throw notFound("Role not found.");
      if (r.slug === "super_admin") throw conflict("The Super Administrator role always has every permission and cannot be edited.");
      if (r.slug === "customer" && valid.some((v) => v.key !== "portal.access")) throw conflict("The Customer role is limited to the self-service portal.");
      await tx`update roles set name = ${r.is_system ? r.name : input.name}, description = ${input.description ?? null} where id = ${id}`;
      await tx`delete from role_permissions where role_id = ${id}`;
    } else {
      const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") + "_" + Date.now().toString(36);
      const [r] = await tx`insert into roles (name, slug, description) values (${input.name}, ${slug}, ${input.description ?? null}) returning id`;
      roleId = r.id;
    }
    for (const p of valid) await tx`insert into role_permissions (role_id, permission_id) values (${roleId}, ${p.id})`;
    await auditCtx(ctx, { action: id ? "role.update" : "role.create", entity: "role", entityId: roleId, after: input }, tx);
    return { id: roleId };
  });
}

export async function deleteRole(ctx: Ctx, id: number) {
  if (!can(ctx.user, "roles.manage")) throw forbidden();
  const [r] = await sql`select * from roles where id = ${id}`;
  if (!r) throw notFound("Role not found.");
  if (r.is_system) throw conflict("System roles cannot be deleted.");
  const [u] = await sql`select 1 from users where role_id = ${id} and deleted_at is null limit 1`;
  if (u) throw conflict("Users still have this role. Reassign them first.");
  await sql`delete from roles where id = ${id}`;
  await auditCtx(ctx, { action: "role.delete", entity: "role", entityId: id, before: r });
  return { id };
}

export async function saveSettings(ctx: Ctx, group: string, body: unknown) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const schema = settingsSchemas[group as keyof typeof settingsSchemas];
  if (!schema) throw notFound("Unknown settings group.");
  const value = schema.parse(body);
  const [before] = await sql`select value from settings where key = ${group}`;
  // v1.6: messaging providers are Super Admin territory
  if (group === "sms" && !can(ctx.user, "comms.credentials")) throw forbidden("Only a Super Admin can change the SMS settings.");
  if (group === "digital_receipt" && !can(ctx.user, "comms.credentials")) {
    const old = { ...SETTING_DEFAULTS.digital_receipt, ...((before?.value as object) ?? {}) } as unknown as Record<string, unknown>;
    const v = value as Record<string, unknown>;
    const locked = ["whatsapp_mode", "api_phone_number_id", "api_template", "api_language", "api_version", "waba_id"].filter((k) => String(v[k] ?? "") !== String(old[k] ?? ""));
    if (locked.length) throw forbidden("Only a Super Admin can change how WhatsApp messages are sent (Settings > Communications).");
  }
  if (group === "currency") {
    const oldCode = String((before?.value as { code?: string } | undefined)?.code ?? "USD").toUpperCase();
    if ((value as { code: string }).code !== oldCode) {
      throw unprocessable("Change the main currency on Settings > Currencies (\"Make main currency\"), which also converts the exchange rates.", [{ path: "code", message: "Use Settings > Currencies to change it" }]);
    }
  }
  await sql`insert into settings (key, value, updated_by, updated_at) values (${group}, ${sql.json(value as never)}, ${ctx.user.id}, now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  await auditCtx(ctx, { action: "settings.update", entity: "settings", entityId: group, before: before?.value, after: value });
  return value;
}

export async function saveSequence(ctx: Ctx, branchId: number, docType: string, prefix: string, nextNumber: number) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  if (!/^[A-Za-z0-9/_-]{0,20}$/.test(prefix)) throw unprocessable("Prefix may contain letters, numbers, / _ - only.");
  const [cur] = await sql`select next_number from document_sequences where branch_id = ${branchId} and doc_type = ${docType}`;
  if (cur && nextNumber < Number(cur.next_number)) throw unprocessable("The next number cannot go backwards (it would create duplicate numbers).");
  await sql`insert into document_sequences (branch_id, doc_type, prefix, next_number) values (${branchId}, ${docType}, ${prefix}, ${nextNumber})
    on conflict (branch_id, doc_type) do update set prefix = excluded.prefix, next_number = excluded.next_number`;
  await auditCtx(ctx, { action: "settings.sequence", entity: "document_sequence", entityId: `${branchId}:${docType}`, after: { prefix, nextNumber } });
  return { ok: true };
}

export async function switchBranch(ctx: Ctx, branchId: number) {
  if (!ctx.user.allBranches && !ctx.user.branchIds.includes(branchId)) throw forbidden("You do not have access to this branch.");
  const [b] = await sql`select id from branches where id = ${branchId} and deleted_at is null`;
  if (!b) throw notFound("Branch not found.");
  await sql`update sessions set branch_id = ${branchId} where id = ${ctx.user.sessionId}`;
  return { branch_id: branchId };
}
