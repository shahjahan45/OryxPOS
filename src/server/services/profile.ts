import { z } from "zod";
import { sql } from "../db";
import { AppError } from "../errors";
import { auditCtx } from "../audit";
import type { Ctx, UserPreferences } from "../auth";

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(200),
  phone: z.string().trim().max(40).optional().nullable().transform((v) => v || null),
});
export const preferencesSchema = z.object({
  theme: z.enum(["light", "dark", "system"]).optional(),
  start_page: z.enum(["home", "dashboard", "pos"]).optional(),
  sidebar_collapsed: z.boolean().optional(),
});

export async function getProfile(ctx: Ctx) {
  const [u] = await sql`
    select u.id, u.name, u.email, u.username, u.phone, u.preferences, u.totp_enabled, u.last_login_at, u.created_at, r.name as role_name,
      (select count(*)::int from sessions s where s.user_id = u.id and s.revoked_at is null and s.expires_at > now()) as active_sessions
    from users u join roles r on r.id = u.role_id where u.id = ${ctx.user.id}`;
  const branches = await sql`select b.name, b.code from branches b where b.id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])} order by b.id`;
  return Object.assign(u, { branches: [...branches] });
}

export async function updateProfile(ctx: Ctx, input: z.infer<typeof profileSchema>) {
  const [clash] = await sql`select 1 from users where lower(email) = ${input.email} and id <> ${ctx.user.id} and deleted_at is null`;
  if (clash) throw new AppError(422, "VALIDATION_ERROR", "Another account already uses this email address.", [{ path: "email", message: "Already in use." }]);
  const [before] = await sql`select name, email, phone from users where id = ${ctx.user.id}`;
  await sql`update users set name = ${input.name}, email = ${input.email}, phone = ${input.phone}, updated_at = now(), updated_by = ${ctx.user.id} where id = ${ctx.user.id}`;
  await auditCtx(ctx, { action: "user.profile_update", entity: "user", entityId: ctx.user.id, before: { ...before }, after: input });
  return { ok: true };
}

export async function savePreferences(ctx: Ctx, prefs: UserPreferences) {
  await sql`update users set preferences = preferences || ${sql.json(prefs as Record<string, unknown>)} where id = ${ctx.user.id}`;
  return { ok: true };
}

/** Sign out every other device of this user (keeps the current session). */
export async function signOutOtherSessions(ctx: Ctx) {
  const r = await sql`update sessions set revoked_at = now() where user_id = ${ctx.user.id} and id <> ${ctx.user.sessionId} and revoked_at is null`;
  await auditCtx(ctx, { action: "user.sessions_revoked_self", entity: "user", entityId: ctx.user.id, after: { count: r.count } });
  return { revoked: r.count };
}
