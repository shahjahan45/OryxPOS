import { sql } from "../db";
import { can, type Ctx } from "../auth";
import { forbidden, unprocessable } from "../errors";
import { auditCtx } from "../audit";
import { decryptSecret, encryptSecret } from "../totp";

/**
 * v1.6: provider credentials, encrypted at rest (AES-256-GCM, key derived from APP_SECRET).
 * Values are only ever read on the server; the browser sees whether a value is set and its last 4 characters.
 * Only users with comms.credentials (Super Admin) can change them; every change is audited (without the value).
 */
export const SECRET_KEYS = {
  "whatsapp.access_token": { label: "WhatsApp access token", env: "WHATSAPP_TOKEN" },
  "whatsapp.app_secret": { label: "Meta app secret (webhook signatures)", env: "WHATSAPP_APP_SECRET" },
  "whatsapp.verify_token": { label: "Webhook verify token", env: "WHATSAPP_VERIFY_TOKEN" },
  "textlk.api_token": { label: "Text.lk API token", env: "TEXTLK_API_TOKEN" },
  "ooredoo.client_id": { label: "Ooredoo client ID", env: "OOREDOO_CLIENT_ID" },
  "ooredoo.client_secret": { label: "Ooredoo client secret", env: "OOREDOO_CLIENT_SECRET" },
} as const;
export type SecretKey = keyof typeof SECRET_KEYS;

const cache = new Map<string, { v: string | null; at: number }>();

/** The credential, from the encrypted store, else from the server's .env (older set-ups). */
export async function getSecret(key: SecretKey): Promise<string | null> {
  let hit = cache.get(key);
  if (!hit || Date.now() - hit.at > 30_000) {
    const [row] = await sql<{ value_enc: string }[]>`select value_enc from app_secrets where key = ${key}`;
    let v: string | null = null;
    if (row) {
      try { v = decryptSecret(row.value_enc); } catch { v = null; } // APP_SECRET changed: the value must be entered again
    }
    hit = { v, at: Date.now() };
    cache.set(key, hit);
  }
  return hit.v || process.env[SECRET_KEYS[key].env] || null;
}

export function clearSecretCache() { cache.clear(); }

export async function secretStatus() {
  const rows = await sql<{ key: string; hint: string | null; updated_at: string; value_enc: string; user_name: string | null }[]>`
    select s.key, s.hint, s.updated_at, s.value_enc, u.name as user_name from app_secrets s left join users u on u.id = s.updated_by`;
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return Object.entries(SECRET_KEYS).map(([key, def]) => {
    const r = byKey.get(key);
    let readable = !!r;
    if (r) { try { decryptSecret(r.value_enc); } catch { readable = false; } }
    return {
      key, label: def.label,
      set: !!r && readable, hint: r && readable ? r.hint : null, updated_at: r?.updated_at ?? null, updated_by: r?.user_name ?? null,
      from_env: !r && !!process.env[def.env], unreadable: !!r && !readable,
    };
  });
}

/** Saves (value) or removes (null) one credential. */
export async function setSecret(ctx: Ctx, key: string, value: string | null) {
  if (!can(ctx.user, "comms.credentials")) throw forbidden("Only a Super Admin can change provider credentials.");
  if (!(key in SECRET_KEYS)) throw unprocessable("Unknown credential.");
  const v = value?.trim() ?? "";
  if (value !== null && (v.length < 4 || v.length > 4000)) throw unprocessable("Enter the full value.", [{ path: "value", message: "Too short" }]);
  if (value === null || !v) {
    await sql`delete from app_secrets where key = ${key}`;
  } else {
    await sql`insert into app_secrets (key, value_enc, hint, updated_by, updated_at) values (${key}, ${encryptSecret(v)}, ${"…" + v.slice(-4)}, ${ctx.user.id}, now())
      on conflict (key) do update set value_enc = excluded.value_enc, hint = excluded.hint, updated_by = excluded.updated_by, updated_at = now()`;
  }
  clearSecretCache();
  await auditCtx(ctx, { action: value ? "comms.credential_set" : "comms.credential_removed", entity: "credential", entityId: key, after: value ? { hint: "…" + v.slice(-4) } : null });
  return { key, set: !!v };
}
