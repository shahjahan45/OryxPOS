import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { sql } from "./db";
import { AppError, forbidden, tooMany, unauthorized } from "./errors";
import { rateLimit, blocked, recordFailure } from "./rate-limit";
import { audit } from "./audit";

export const SESSION_COOKIE = "pos_session";
export const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS ?? 12);
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  username: string;
  roleId: number;
  roleName: string;
  roleSlug: string;
  permissions: string[];
  branchIds: number[];
  allBranches: boolean;
  activeBranchId: number | null;
  mustChangePassword: boolean;
  customerId: number | null;
  discountLimitPct: number | null;
  sessionId: string;
  totpEnabled: boolean;
  /** Settings > Security requires two-factor sign-in for administrators and this one has not set it up yet. */
  mfaSetupRequired: boolean;
  /** Personal UI preferences (theme, start page, sidebar). */
  preferences: UserPreferences;
}
export interface UserPreferences { theme?: "light" | "dark" | "system"; start_page?: "home" | "dashboard" | "pos"; sidebar_collapsed?: boolean }

export interface Ctx {
  user: CurrentUser;
  branchId: number; // active branch for operations
  ip?: string | null;
  userAgent?: string | null;
}

export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);

export function passwordProblems(p: string): string | null {
  if (p.length < 8) return "Password must be at least 8 characters.";
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return "Password must contain letters and numbers.";
  return null;
}

export function can(user: Pick<CurrentUser, "permissions">, perm: string) {
  return user.permissions.includes(perm);
}

export function requirePerm(user: CurrentUser, ...perms: string[]) {
  if (!perms.some((p) => can(user, p))) throw forbidden();
}

export function assertBranchAccess(user: CurrentUser, branchId: number) {
  if (user.allBranches) return;
  if (!user.branchIds.includes(branchId)) throw forbidden("You do not have access to this branch.");
}

/**
 * Two sign-in doors:
 *  - "backoffice" (/login): needs the backoffice.access permission; cashier accounts are sent to the cashier sign-in.
 *  - "pos" (/cashier): needs pos.sell; cashiers may use their PIN instead of the password when Settings > POS allows it
 *    (never for roles that can manage users or settings).
 */
export async function login(identifier: string, password: string, meta: { ip?: string | null; userAgent?: string | null }, mode: "backoffice" | "pos" = "backoffice") {
  // Only failed attempts count towards the per-IP limit, so a busy shop behind one IP is never blocked.
  const ipKey = `login:${meta.ip ?? "?"}`;
  if (blocked(ipKey, 20)) throw tooMany();
  const fail = () => recordFailure(ipKey, 15 * 60_000);
  const ident = identifier.trim().toLowerCase();
  const [u] = await sql<{ id: number; name: string; password_hash: string; pin_hash: string | null; status: string; failed_attempts: number; locked_until: Date | null; role_name: string; role_slug: string; totp_enabled: boolean; perms: string[] }[]>`
    select u.id, u.name, u.password_hash, u.pin_hash, u.status, u.failed_attempts, u.locked_until, r.name as role_name, r.slug as role_slug, u.totp_enabled,
      array(select p.key from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = r.id)::text[] as perms
    from users u join roles r on r.id = u.role_id
    where u.deleted_at is null and (lower(u.email) = ${ident} or lower(u.username) = ${ident})
    limit 1`;
  const genericError = new AppError(401, "INVALID_CREDENTIALS", "Incorrect username/email or password.");
  if (!u) {
    fail();
    await audit(null, { action: "auth.login_failed", entity: "user", after: { identifier: ident } }, meta);
    throw genericError;
  }
  if (u.locked_until && u.locked_until > new Date()) {
    throw new AppError(423, "ACCOUNT_LOCKED", "This account is temporarily locked after repeated failed sign-ins. Try again later or ask an administrator.");
  }
  const isAdminLevel = u.role_slug === "super_admin" || u.perms.includes("users.manage") || u.perms.includes("settings.manage");
  let ok = await verifyPassword(password, u.password_hash);
  if (!ok && mode === "pos" && u.pin_hash && /^\d{4,8}$/.test(password) && !isAdminLevel) {
    const [pos] = await sql<{ allow: boolean | null }[]>`select (value->>'allow_pin_login')::boolean as allow from settings where key = 'pos'`;
    if (pos?.allow ?? true) ok = await verifyPassword(password, u.pin_hash);
  }
  if (!ok) {
    fail();
    const attempts = u.failed_attempts + 1;
    const lock = attempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
    await sql`update users set failed_attempts = ${lock ? 0 : attempts}, locked_until = ${lock} where id = ${u.id}`;
    await audit(null, { action: lock ? "auth.account_locked" : "auth.login_failed", entity: "user", entityId: u.id }, meta);
    throw genericError;
  }
  if (u.status !== "active") throw new AppError(403, "ACCOUNT_INACTIVE", "This account is deactivated. Contact an administrator.");
  if (mode === "pos" && !u.perms.includes("pos.sell")) {
    throw new AppError(403, "NOT_A_CASHIER", "This account cannot use the cashier screen. Sign in to the back office instead.");
  }
  if (mode === "backoffice" && !u.perms.includes("backoffice.access") && u.role_slug !== "super_admin") {
    if (u.perms.includes("pos.sell")) throw new AppError(403, "USE_CASHIER_LOGIN", "This is a cashier account. Please sign in on the cashier screen.");
    if (!u.perms.includes("portal.access")) throw new AppError(403, "NO_BACKOFFICE", "This account has no back-office access. Ask an administrator.");
  }

  const token = crypto.randomBytes(32).toString("base64url");
  const [branch] = await sql<{ branch_id: number }[]>`
    select ub.branch_id from user_branches ub join branches b on b.id = ub.branch_id
    where ub.user_id = ${u.id} and b.deleted_at is null and b.is_active order by b.id limit 1`;
  let branchId = branch?.branch_id ?? null;
  if (!branchId) {
    const [b] = await sql<{ id: number }[]>`select id from branches where deleted_at is null and is_active order by id limit 1`;
    branchId = b?.id ?? null;
  }
  // With two-factor sign-in the session stays unusable (mfa_pending) until the code is verified.
  await sql`insert into sessions (id, user_id, branch_id, ip, user_agent, expires_at, mfa_pending)
    values (${hashToken(token)}, ${u.id}, ${branchId}, ${meta.ip ?? null}, ${meta.userAgent ?? null},
      now() + make_interval(hours => ${SESSION_TTL_HOURS}), ${u.totp_enabled})`;
  await sql`update users set failed_attempts = 0, locked_until = null ${u.totp_enabled ? sql`` : sql`, last_login_at = now()`} where id = ${u.id}`;
  await audit({ id: u.id, name: u.name, roleName: u.role_name, branchId }, { action: u.totp_enabled ? "auth.mfa_challenge" : "auth.login", entity: "user", entityId: u.id }, meta);
  return { token, userId: u.id, mfaRequired: u.totp_enabled };
}

export async function loadSession(token: string | undefined | null): Promise<CurrentUser | null> {
  if (!token) return null;
  const id = hashToken(token);
  const [row] = await sql<{
    session_id: string; user_id: number; branch_id: number | null; last_seen_at: Date; name: string; email: string;
    username: string; role_id: number; role_name: string; role_slug: string; must_change_password: boolean;
    customer_id: number | null; discount_limit_pct: number | null; idle: number | null; totp_enabled: boolean; require_2fa: boolean | null;
    preferences: UserPreferences | null;
  }[]>`
    select s.id as session_id, s.user_id, s.branch_id, s.last_seen_at, u.name, u.email, u.username, u.role_id,
      r.name as role_name, r.slug as role_slug, u.must_change_password, u.customer_id, u.discount_limit_pct,
      (select (value->>'session_idle_minutes')::int from settings where key = 'pos') as idle,
      u.totp_enabled, (select (value->>'require_2fa_for_admins')::boolean from settings where key = 'security') as require_2fa,
      u.preferences
    from sessions s join users u on u.id = s.user_id join roles r on r.id = u.role_id
    where s.id = ${id} and s.revoked_at is null and s.expires_at > now() and not s.mfa_pending
      and u.deleted_at is null and u.status = 'active'`;
  if (!row) return null;
  const idleMin = row.idle ?? 480;
  if (Date.now() - new Date(row.last_seen_at).getTime() > idleMin * 60_000) {
    await sql`update sessions set revoked_at = now() where id = ${id}`;
    return null;
  }
  if (Date.now() - new Date(row.last_seen_at).getTime() > 60_000) {
    await sql`update sessions set last_seen_at = now() where id = ${id}`;
  }
  const perms = await sql<{ key: string }[]>`
    select p.key from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = ${row.role_id}`;
  const permissions = perms.map((p) => p.key);
  const allBranches = row.role_slug === "super_admin" || permissions.includes("branches.all");
  const branchRows = allBranches
    ? await sql<{ id: number }[]>`select id from branches where deleted_at is null order by id`
    : await sql<{ id: number }[]>`select ub.branch_id as id from user_branches ub join branches b on b.id = ub.branch_id where ub.user_id = ${row.user_id} and b.deleted_at is null and b.is_active order by 1`;
  const branchIds = branchRows.map((b) => b.id);
  let active = row.branch_id;
  if (!active || !branchIds.includes(active)) active = branchIds[0] ?? null;
  return {
    id: row.user_id, name: row.name, email: row.email, username: row.username, roleId: row.role_id,
    roleName: row.role_name, roleSlug: row.role_slug, permissions, branchIds, allBranches, activeBranchId: active,
    mustChangePassword: row.must_change_password, customerId: row.customer_id,
    discountLimitPct: row.discount_limit_pct, sessionId: id, totpEnabled: row.totp_enabled,
    mfaSetupRequired: !row.totp_enabled && !!row.require_2fa && (row.role_slug === "super_admin" || row.role_slug === "admin"),
    preferences: row.preferences ?? {},
  };
}

export async function logout(token: string | undefined | null) {
  if (!token) return;
  await sql`update sessions set revoked_at = now() where id = ${hashToken(token)}`;
}

export async function changePassword(user: CurrentUser, current: string, next: string, meta: { ip?: string | null; userAgent?: string | null }) {
  const [u] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${user.id}`;
  if (!(await verifyPassword(current, u.password_hash))) throw new AppError(422, "VALIDATION_ERROR", "Current password is incorrect.", [{ path: "current_password", message: "Current password is incorrect." }]);
  const problem = passwordProblems(next);
  if (problem) throw new AppError(422, "VALIDATION_ERROR", problem, [{ path: "new_password", message: problem }]);
  if (current === next) throw new AppError(422, "VALIDATION_ERROR", "Choose a password different from the current one.", [{ path: "new_password", message: "Must differ from current password." }]);
  await sql`update users set password_hash = ${await hashPassword(next)}, must_change_password = false where id = ${user.id}`;
  // invalidate other sessions
  await sql`update sessions set revoked_at = now() where user_id = ${user.id} and id <> ${user.sessionId} and revoked_at is null`;
  await audit({ id: user.id, name: user.name, roleName: user.roleName, branchId: user.activeBranchId }, { action: "auth.password_changed", entity: "user", entityId: user.id }, meta);
}

/** Verify a manager's credentials for an override. Returns the approving user id. */
export async function verifyOverride(username: string, secret: string, perm: string, branchId: number) {
  const rl = rateLimit(`override:${username.toLowerCase()}`, 10, 10 * 60_000);
  if (!rl.ok) throw tooMany();
  const [u] = await sql<{ id: number; password_hash: string; pin_hash: string | null; role_id: number; role_slug: string }[]>`
    select u.id, u.password_hash, u.pin_hash, u.role_id, r.slug as role_slug from users u join roles r on r.id = u.role_id
    where (lower(u.username) = ${username.toLowerCase()} or lower(u.email) = ${username.toLowerCase()})
      and u.deleted_at is null and u.status = 'active'`;
  if (!u) throw forbidden("Manager approval failed: invalid credentials.");
  const ok = (await verifyPassword(secret, u.password_hash)) || (u.pin_hash ? await verifyPassword(secret, u.pin_hash) : false);
  if (!ok) throw forbidden("Manager approval failed: invalid credentials.");
  const [has] = await sql`select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = ${u.role_id} and p.key = ${perm}`;
  if (!has) throw forbidden("Manager approval failed: this user cannot approve this action.");
  if (u.role_slug !== "super_admin") {
    const [all] = await sql`select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = ${u.role_id} and p.key = 'branches.all'`;
    if (!all) {
      const [b] = await sql`select 1 from user_branches where user_id = ${u.id} and branch_id = ${branchId}`;
      if (!b) throw forbidden("Manager approval failed: approver is not assigned to this branch.");
    }
  }
  return u.id;
}

export function ensureAuth(user: CurrentUser | null): CurrentUser {
  if (!user) throw unauthorized();
  return user;
}
