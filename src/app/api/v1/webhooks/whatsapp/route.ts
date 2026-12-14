import { createHmac, timingSafeEqual } from "node:crypto";
import { getSecret } from "@/server/messaging/secrets";
import { applyProviderStatus } from "@/server/services/messages";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * v1.6: WhatsApp Business webhook (Meta). Enter https://<your public address>/api/v1/webhooks/whatsapp
 * as the callback URL in the Meta app, with the verify token from Settings > Communications, and
 * subscribe to the "messages" field.
 *  - GET: verification request (hub.mode=subscribe, hub.verify_token, hub.challenge) -> echo the challenge.
 *  - POST: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret). Unsigned or wrongly
 *    signed requests are refused. Message statuses (sent, delivered, read, failed) update the log.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = await getSecret("whatsapp.verify_token");
  if (q.get("hub.mode") === "subscribe" && token && safeEqual(q.get("hub.verify_token") ?? "", token)) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`wa-hook:${ip}`, 600, 60_000).ok) return new Response("Too many requests", { status: 429 });
  const raw = Buffer.from(await req.arrayBuffer());
  const secret = await getSecret("whatsapp.app_secret");
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  if (!secret) return new Response("Webhook not configured", { status: 403 });
  const expected = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  if (!safeEqual(sig, expected)) return new Response("Invalid signature", { status: 401 });
  let body: { object?: string; entry?: { changes?: { field?: string; value?: { statuses?: WaStatus[] } }[] }[] };
  try { body = JSON.parse(raw.toString("utf8")); } catch { return new Response("Bad request", { status: 400 }); }
  let n = 0;
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      if (ch.field !== "messages") continue;
      for (const st of ch.value?.statuses ?? []) {
        if (!st.id || !st.status) continue;
        const err = st.errors?.[0];
        const detail = err ? [err.title || err.message, err.error_data?.details, err.code ? `(code ${err.code})` : ""].filter(Boolean).join(" ") : null;
        const at = st.timestamp ? new Date(Number(st.timestamp) * 1000) : null;
        if (await applyProviderStatus("meta", st.id, st.status, at, detail, { status: st.status, timestamp: st.timestamp, recipient_id: st.recipient_id, errors: st.errors ?? undefined })) n++;
      }
    }
  }
  // always 200 for a correctly signed request, so Meta does not keep re-sending it
  return Response.json({ ok: true, updated: n });
}

interface WaStatus {
  id?: string; status?: string; timestamp?: string; recipient_id?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
