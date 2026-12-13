import crypto from "node:crypto";
import QRCode from "qrcode";
import { sql } from "../db";
import { AppError, forbidden, notFound, tooMany, unprocessable } from "../errors";
import { can, hashPassword, hashToken, passwordProblems, verifyPassword, type Ctx, type CurrentUser } from "../auth";
import { audit, auditCtx } from "../audit";
import { blocked, recordFailure, rateLimit } from "../rate-limit";
import { getSettings } from "../settings";
import { decryptSecret, encryptSecret, newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from "../totp";
import { emailConfigured, emailLayout, esc, sendMail } from "../email";

type Meta = { ip?: string | null; userAgent?: string | null };
const actor = (u: CurrentUser) => ({ id: u.id, name: u.name, roleName: u.roleName, branchId: u.activeBranchId });
const hashCode = (c: string) => crypto.createHash("sha256").update(c.replace(/[\s-]/g, "").toUpperCase()).digest("hex");

// ------------------------------------------------------------------ sign-in second step
/** Completes a sign-in that is waiting for the authenticator code (or a one-time recovery code). */
export async function verifyMfaLogin(token: string | undefined | null, code: string, meta: Meta) {
  if (!token) throw new AppError(401, "UNAUTHENTICATED", "Your sign-in expired. Please sign in again.");
  const sid = hashToken(token);
  const [row] = await sql`select s.id, s.created_at, u.id as user_id, u.name, u.totp_secret, u.totp_last_step, u.totp_recovery, r.name as role_name, s.branch_id
    from sessions s join users u on u.id = s.user_id join roles r on r.id = u.role_id
    where s.id = ${sid} and s.mfa_pending and s.revoked_at is null and s.expires_at > now() and u.status = 'active' and u.deleted_at is null`;
  if (!row || Date.now() - new Date(row.created_at).getTime() > 10 * 60_000) {
    throw new AppError(401, "UNAUTHENTICATED", "Your sign-in expired. Please sign in again.");
  }
  const who = { id: row.user_id, name: row.name, roleName: row.role_name, branchId: row.branch_id };
  const key = `mfa:${sid}`;
  if (blocked(key, 5)) {
    await sql`update sessions set revoked_at = now() where id = ${sid}`;
    throw tooMany("Too many wrong codes. Please sign in again.");
  }
  const clean = code.trim();
  let ok = false, usedRecovery = false;
  if (/^\d{6}$/.test(clean.replace(/\s/g, ""))) {
    const step = verifyTotp(decryptSecret(row.totp_secret), clean, row.totp_last_step == null ? null : Number(row.totp_last_step));
    if (step != null) { ok = true; await sql`update users set totp_last_step = ${step} where id = ${row.user_id}`; }
  } else {
    const codes: string[] = row.totp_recovery ?? [];
    const h = hashCode(clean);
    if (codes.includes(h)) {
      ok = true; usedRecovery = true;
      await sql`update users set totp_recovery = ${sql.json(codes.filter((c) => c !== h))} where id = ${row.user_id}`;
    }
  }
  if (!ok) {
    recordFailure(key, 10 * 60_000);
    await audit(who, { action: "auth.mfa_failed", entity: "user", entityId: row.user_id }, meta);
    throw new AppError(401, "INVALID_CODE", "That code is not correct. Check your authenticator app and try again.");
  }
  await sql`update sessions set mfa_pending = false where id = ${sid}`;
  await sql`update users set last_login_at = now() where id = ${row.user_id}`;
  await audit(who, { action: usedRecovery ? "auth.login_recovery_code" : "auth.login", entity: "user", entityId: row.user_id }, meta);
  return { ok: true, recovery_codes_left: usedRecovery ? ((row.totp_recovery ?? []).length - 1) : undefined };
}

// ------------------------------------------------------------------ set-up / turn off (own account)
export async function startTotpSetup(user: CurrentUser) {
  if (user.totpEnabled) throw new AppError(409, "CONFLICT", "Two-factor sign-in is already on. Turn it off first to set up a new device.");
  const secret = newTotpSecret();
  await sql`update users set totp_secret = ${encryptSecret(secret)}, totp_enabled = false, totp_last_step = null where id = ${user.id}`;
  const s = await getSettings();
  const url = otpauthUrl(secret, user.username, s.business.name || "OryxPOS");
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
  return { secret, otpauth_url: url, qr_data_url: qr };
}

export async function confirmTotpSetup(user: CurrentUser, code: string, meta: Meta) {
  const [u] = await sql`select totp_secret, totp_enabled from users where id = ${user.id}`;
  if (u.totp_enabled) throw new AppError(409, "CONFLICT", "Two-factor sign-in is already on.");
  if (!u.totp_secret) throw unprocessable("Start the set-up first.");
  const rl = rateLimit(`mfa-setup:${user.id}`, 10, 10 * 60_000);
  if (!rl.ok) throw tooMany();
  const step = verifyTotp(decryptSecret(u.totp_secret), code, null);
  if (step == null) throw unprocessable("That code is not correct. Make sure the time on your phone is set automatically.", [{ path: "code", message: "Incorrect code" }]);
  const codes = newRecoveryCodes();
  await sql`update users set totp_enabled = true, totp_last_step = ${step}, totp_recovery = ${sql.json(codes.map(hashCode))} where id = ${user.id}`;
  await audit(actor(user), { action: "auth.mfa_enabled", entity: "user", entityId: user.id }, meta);
  return { recovery_codes: codes };
}

export async function regenerateRecoveryCodes(user: CurrentUser, password: string, meta: Meta) {
  const [u] = await sql`select password_hash, totp_enabled from users where id = ${user.id}`;
  if (!u.totp_enabled) throw unprocessable("Two-factor sign-in is not on.");
  if (!(await verifyPassword(password, u.password_hash))) throw unprocessable("Password is incorrect.", [{ path: "password", message: "Password is incorrect." }]);
  const codes = newRecoveryCodes();
  await sql`update users set totp_recovery = ${sql.json(codes.map(hashCode))} where id = ${user.id}`;
  await audit(actor(user), { action: "auth.mfa_recovery_regenerated", entity: "user", entityId: user.id }, meta);
  return { recovery_codes: codes };
}

export async function disableTotp(user: CurrentUser, password: string, meta: Meta) {
  const [u] = await sql`select password_hash from users where id = ${user.id}`;
  if (!(await verifyPassword(password, u.password_hash))) throw unprocessable("Password is incorrect.", [{ path: "password", message: "Password is incorrect." }]);
  const s = await getSettings();
  if (s.security.require_2fa_for_admins && (user.roleSlug === "super_admin" || user.roleSlug === "admin")) {
    throw forbidden("Two-factor sign-in is required for administrators (Settings > Security).");
  }
  await sql`update users set totp_enabled = false, totp_secret = null, totp_recovery = null, totp_last_step = null where id = ${user.id}`;
  await audit(actor(user), { action: "auth.mfa_disabled", entity: "user", entityId: user.id }, meta);
  return { ok: true };
}

/** An administrator removes two-factor sign-in from a user who lost their phone and recovery codes. */
export async function adminResetTotp(ctx: Ctx, userId: number) {
  if (!can(ctx.user, "users.manage")) throw forbidden();
  const [u] = await sql`select u.id, r.slug from users u join roles r on r.id = u.role_id where u.id = ${userId} and u.deleted_at is null`;
  if (!u) throw notFound("User not found.");
  if (u.slug === "super_admin" && ctx.user.roleSlug !== "super_admin") throw forbidden("Only a Super Administrator can change another Super Administrator.");
  await sql`update users set totp_enabled = false, totp_secret = null, totp_recovery = null, totp_last_step = null where id = ${userId}`;
  await sql`update sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
  await auditCtx(ctx, { action: "user.mfa_reset", entity: "user", entityId: userId });
  return { ok: true };
}

// ------------------------------------------------------------------ forgotten password
const RESET_MINUTES = 30;

/** Always answers the same way whether or not the address exists (no account discovery). */
export async function requestPasswordReset(email: string, baseUrl: string, meta: Meta) {
  if (!emailConfigured()) throw new AppError(503, "EMAIL_NOT_CONFIGURED", "Password reset by email is not available. Ask an administrator to reset your password.");
  const rl = rateLimit(`pwreset:${meta.ip ?? "?"}`, 5, 15 * 60_000);
  if (!rl.ok) throw tooMany();
  const addr = email.trim().toLowerCase();
  const [u] = await sql`select id, name, email from users where lower(email) = ${addr} and status = 'active' and deleted_at is null`;
  if (!u) { await audit(null, { action: "auth.password_reset_unknown", entity: "user", after: { email: addr } }, meta); return { ok: true }; }
  const token = crypto.randomBytes(32).toString("base64url");
  await sql`insert into password_resets (token_hash, user_id, expires_at) values (${hashToken(token)}, ${u.id}, now() + make_interval(mins => ${RESET_MINUTES}))`;
  const s = await getSettings();
  const link = `${baseUrl.replace(/\/$/, "")}/reset-password?token=${token}`;
  try {
    await sendMail({
      to: u.email, subject: `Reset your ${s.business.name} password`, kind: "password_reset", refId: u.id, userId: u.id,
      html: emailLayout(s.business.name, "Reset your password", `<p>Hello ${esc(u.name)},</p><p>Someone asked to reset the password for your account. The link works once, for ${RESET_MINUTES} minutes.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Choose a new password</a></p>
<p style="color:#475569;font-size:12px">If you did not ask for this, ignore this email; your password stays the same.</p>`),
      text: `Reset your password (valid ${RESET_MINUTES} minutes): ${link}`,
    });
  } catch { /* logged in email_log; same answer to the requester */ }
  await audit({ id: u.id, name: u.name, roleName: "", branchId: null }, { action: "auth.password_reset_requested", entity: "user", entityId: u.id }, meta);
  return { ok: true };
}

export async function resetPassword(token: string, password: string, meta: Meta) {
  const problem = passwordProblems(password);
  if (problem) throw unprocessable(problem, [{ path: "password", message: problem }]);
  return sql.begin(async (tx) => {
    const [r] = await tx`select pr.user_id, u.name from password_resets pr join users u on u.id = pr.user_id
      where pr.token_hash = ${hashToken(token)} and pr.used_at is null and pr.expires_at > now() and u.status = 'active' and u.deleted_at is null for update of pr`;
    if (!r) throw new AppError(400, "INVALID_TOKEN", "This reset link is invalid or has expired. Ask for a new one.");
    await tx`update password_resets set used_at = now() where token_hash = ${hashToken(token)}`;
    await tx`update password_resets set used_at = now() where user_id = ${r.user_id} and used_at is null`;
    await tx`update users set password_hash = ${await hashPassword(password)}, must_change_password = false, failed_attempts = 0, locked_until = null where id = ${r.user_id}`;
    await tx`update sessions set revoked_at = now() where user_id = ${r.user_id} and revoked_at is null`;
    await audit({ id: r.user_id, name: r.name, roleName: "", branchId: null }, { action: "auth.password_reset", entity: "user", entityId: r.user_id }, meta, tx);
    return { ok: true };
  });
}
