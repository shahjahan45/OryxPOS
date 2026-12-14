import { randomUUID } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { getSettings, type SmsGateway, type SmsSettings } from "../settings";
import { getSecret } from "./secrets";
import { ProviderError } from "./whatsapp-cloud";

/**
 * v1.6: SMS gateways behind one interface. Each adapter follows the provider's own documentation:
 *  - Text.lk (Sri Lanka), API v3:  POST https://app.text.lk/api/v3/sms/send
 *      Authorization: Bearer <API token>; JSON { recipient: "94710000000", sender_id, type: "plain", message }
 *      answer { status: "success", data: { uid, … } } or { status: "error", message }
 *  - Ooredoo (Qatar), Communication Management API (TMF681 v4, developer.ooredoo.com):
 *      token:  POST https://api.ooredoo.com/tmf-api/oauth/v4/token  (headers client_id, client_secret; grant_type=client_credentials)
 *      send:   POST https://api.ooredoo.com/tmf-api/communicationManagement/v4/communicationMessage
 *              headers Authorization: Bearer, countryCode, transactionId; JSON { content, messageType: "sms", receiver: [{ phoneNumber: "+974…" }], sender: { name } }
 * TEXTLK_API_BASE / OOREDOO_API_BASE override the addresses (tests use stand-ins).
 */
export interface SmsAdapter {
  id: SmsGateway;
  label: string;
  /** Countries this gateway delivers to without international charges. */
  countries: string[];
  ready(s: SmsSettings): Promise<boolean>;
  send(s: SmsSettings, to: string, text: string): Promise<string>;
}

async function call(url: string, init: RequestInit, provider: string) {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new ProviderError((e as Error)?.name === "TimeoutError" ? `${provider} did not answer in time.` : `Could not reach ${provider}. Check the internet connection.`, "NETWORK", true);
  }
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { message: text.slice(0, 200) }; }
  return { res, body };
}

const transientHttp = (status: number) => status === 429 || status >= 500;

export const textlk: SmsAdapter = {
  id: "textlk", label: "Text.lk", countries: ["LK"],
  async ready(s) { return !!(s.textlk_sender_id && (await getSecret("textlk.api_token"))); },
  async send(s, to, text) {
    const token = await getSecret("textlk.api_token");
    if (!token || !s.textlk_sender_id) throw new ProviderError("Text.lk is not set up (API token and sender ID).", "NOT_SET_UP", false);
    const base = (process.env.TEXTLK_API_BASE || "https://app.text.lk/api/v3").replace(/\/+$/, "");
    const { res, body } = await call(`${base}/sms/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ recipient: to, sender_id: s.textlk_sender_id, type: "plain", message: text }),
    }, "Text.lk");
    if (!res.ok || body.status !== "success") {
      throw new ProviderError(String(body.message || `Text.lk answered ${res.status}.`), `HTTP_${res.status}`, transientHttp(res.status), res.status);
    }
    const data = body.data as { uid?: string } | undefined;
    return String(data?.uid ?? "");
  },
};

const ooToken: { value: string; until: number } = { value: "", until: 0 };
export function resetOoredooToken() { ooToken.value = ""; ooToken.until = 0; }

async function ooredooAccessToken(force = false) {
  if (!force && ooToken.value && Date.now() < ooToken.until) return ooToken.value;
  const id = await getSecret("ooredoo.client_id"), secret = await getSecret("ooredoo.client_secret");
  if (!id || !secret) throw new ProviderError("Ooredoo is not set up (client ID and client secret).", "NOT_SET_UP", false);
  const base = (process.env.OOREDOO_API_BASE || "https://api.ooredoo.com").replace(/\/+$/, "");
  const { res, body } = await call(`${base}/tmf-api/oauth/v4/token`, {
    method: "POST",
    headers: { client_id: id, client_secret: secret, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
  }, "Ooredoo");
  if (!res.ok || !body.access_token) {
    throw new ProviderError(`Ooredoo did not issue an access token (${String(body.message || body.error_description || body.error || res.status)}).`, `AUTH_${res.status}`, transientHttp(res.status), res.status);
  }
  ooToken.value = String(body.access_token);
  ooToken.until = Date.now() + Math.max(60, Number(body.expires_in ?? 300) - 60) * 1000;
  return ooToken.value;
}

export const ooredoo: SmsAdapter = {
  id: "ooredoo", label: "Ooredoo", countries: ["QA"],
  async ready(s) { return !!(s.ooredoo_sender_name && (await getSecret("ooredoo.client_id")) && (await getSecret("ooredoo.client_secret"))); },
  async send(s, to, text) {
    if (!s.ooredoo_sender_name) throw new ProviderError("Enter the Ooredoo sender name.", "NOT_SET_UP", false);
    const base = (process.env.OOREDOO_API_BASE || "https://api.ooredoo.com").replace(/\/+$/, "");
    const attempt = async (force: boolean) => call(`${base}/tmf-api/communicationManagement/v4/communicationMessage`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await ooredooAccessToken(force)}`, countryCode: s.ooredoo_country_code || "QA", transactionId: randomUUID(),
        "Content-Type": "application/json", Accept: "application/json",
      },
      body: JSON.stringify({ content: text, messageType: "sms", receiver: [{ phoneNumber: `+${to}` }], sender: { name: s.ooredoo_sender_name } }),
    }, "Ooredoo");
    let { res, body } = await attempt(false);
    if (res.status === 401) ({ res, body } = await attempt(true)); // token expired: get a new one once
    if (!res.ok) throw new ProviderError(String(body.message || body.reason || `Ooredoo answered ${res.status}.`), `HTTP_${res.status}`, transientHttp(res.status), res.status);
    return String(body.id ?? res.headers.get("transactionId") ?? "");
  },
};

export const SMS_ADAPTERS: Record<SmsGateway, SmsAdapter> = { textlk, ooredoo };

/** Country of an international number (digits without +), e.g. 97455123456 -> QA. */
export function numberCountry(digits: string) {
  return parsePhoneNumberFromString(`+${digits}`)?.country ?? null;
}

/**
 * Picks the gateway: the Super Admin override, else the gateway set for the branch's country.
 * The number must belong to a country the gateway serves (when that check is on).
 */
export function routeSms(s: SmsSettings, branchCountry: string, digits: string): { gateway: SmsGateway } | { error: string } {
  const gw = s.override_gateway || s.routes[branchCountry.toUpperCase()];
  if (!gw) return { error: `No SMS gateway is set for ${branchCountry || "this branch's country"}. Set one in Settings > Communications.` };
  const ad = SMS_ADAPTERS[gw];
  const nc = numberCountry(digits);
  if (s.check_number_country && nc && !ad.countries.includes(nc)) {
    return { error: `This number is from ${nc}, but ${ad.label} sends to ${ad.countries.join(", ")} numbers only.` };
  }
  return { gateway: gw };
}

/** The queue's SMS sender (see messages.ts). */
export async function sendSmsMessage(msg: { provider: string; phone: string; body: string | null }) {
  const s = (await getSettings()).sms;
  const ad = SMS_ADAPTERS[msg.provider as SmsGateway];
  if (!ad) throw new ProviderError(`Unknown SMS gateway "${msg.provider}".`, "UNKNOWN_GATEWAY", false);
  if (!msg.body) throw new ProviderError("The message is empty.", "EMPTY", false);
  return ad.send(s, msg.phone, msg.body);
}
