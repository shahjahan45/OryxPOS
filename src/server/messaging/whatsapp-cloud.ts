import type { DigitalReceiptSettings } from "../settings";
import { getSecret } from "./secrets";

/**
 * v1.6: WhatsApp Business Platform (Cloud API) adapter, per Meta's documentation:
 *  - upload media:  POST {graph}/{version}/{phone-number-id}/media   (multipart: messaging_product, type, file)
 *  - send template: POST {graph}/{version}/{phone-number-id}/messages (header document + body text parameters)
 *  - phone number:  GET  {graph}/{version}/{phone-number-id}?fields=display_phone_number,verified_name,quality_rating
 *  - templates:     GET  {graph}/{version}/{waba-id}/message_templates?fields=name,status,language,category
 * WHATSAPP_API_BASE overrides the whole base (tests use a stand-in).
 */
export class ProviderError extends Error {
  constructor(message: string, public code: string, public transient: boolean, public status?: number) { super(message); }
}

export function graphBase(s: Pick<DigitalReceiptSettings, "api_version">) {
  if (process.env.WHATSAPP_API_BASE) return process.env.WHATSAPP_API_BASE.replace(/\/+$/, "");
  return `https://graph.facebook.com/${s.api_version || "v26.0"}`;
}

// Meta error codes that are worth trying again later (rate limits, temporary service problems)
const TRANSIENT = new Set([1, 2, 4, 17, 341, 80007, 130429, 131000, 131016, 131056, 133004]);

async function graph(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new ProviderError((e as Error)?.name === "TimeoutError" ? "WhatsApp did not answer in time." : "Could not reach WhatsApp. Check the internet connection.", "NETWORK", true);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = body.error as { message?: string; error_user_msg?: string; code?: number; error_data?: { details?: string } } | undefined;
    const code = err?.code ?? res.status;
    const msg = err?.error_user_msg || err?.error_data?.details || err?.message || `WhatsApp answered ${res.status}.`;
    throw new ProviderError(msg, String(code), res.status >= 500 || res.status === 429 || TRANSIENT.has(Number(code)), res.status);
  }
  return body;
}

export async function whatsappToken() {
  return getSecret("whatsapp.access_token");
}

export async function whatsappReady(s: DigitalReceiptSettings) {
  return !!(s.api_phone_number_id && s.api_template && (await whatsappToken()));
}

/** Uploads the PDF and sends the approved template with it as the header document. Returns Meta's message id. */
export async function sendDocumentTemplate(s: DigitalReceiptSettings, to: string, pdf: Buffer, filename: string, bodyParams: string[]) {
  const token = await whatsappToken();
  if (!token || !s.api_phone_number_id) throw new ProviderError("WhatsApp is not set up (access token and phone number ID).", "NOT_SET_UP", false);
  const auth = { Authorization: `Bearer ${token}` };
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "application/pdf");
  form.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
  const up = await graph(`${graphBase(s)}/${s.api_phone_number_id}/media`, { method: "POST", headers: auth, body: form });
  const mediaId = String(up.id ?? "");
  if (!mediaId) throw new ProviderError("WhatsApp did not return a media id for the PDF.", "NO_MEDIA_ID", true);
  const sent = await graph(`${graphBase(s)}/${s.api_phone_number_id}/messages`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
      template: {
        name: s.api_template, language: { code: s.api_language || "en" },
        components: [
          { type: "header", parameters: [{ type: "document", document: { id: mediaId, filename } }] },
          { type: "body", parameters: bodyParams.map((text) => ({ type: "text", text })) },
        ],
      },
    }),
  });
  const id = (sent.messages as { id?: string }[] | undefined)?.[0]?.id;
  if (!id) throw new ProviderError("WhatsApp did not return a message id.", "NO_MESSAGE_ID", false);
  return id;
}

/** Connection test: reads the phone number and, when the WABA id is set, the status of the bill template. */
export async function checkWhatsappConnection(s: DigitalReceiptSettings) {
  const token = await whatsappToken();
  if (!token) throw new ProviderError("Enter the access token first.", "NOT_SET_UP", false);
  if (!s.api_phone_number_id) throw new ProviderError("Enter the phone number ID first.", "NOT_SET_UP", false);
  const auth = { Authorization: `Bearer ${token}` };
  const phone = await graph(`${graphBase(s)}/${s.api_phone_number_id}?fields=display_phone_number,verified_name,quality_rating`, { headers: auth });
  let template: { name: string; status: string; language: string } | null = null;
  let templates: { name: string; status: string; language: string }[] = [];
  if (s.waba_id) {
    const t = await graph(`${graphBase(s)}/${s.waba_id}/message_templates?fields=name,status,language,category&limit=100`, { headers: auth });
    templates = ((t.data as { name: string; status: string; language: string }[] | undefined) ?? []).map((x) => ({ name: x.name, status: x.status, language: x.language }));
    template = templates.find((x) => x.name === s.api_template && x.language === (s.api_language || "en")) ?? templates.find((x) => x.name === s.api_template) ?? null;
  }
  return {
    display_phone_number: String(phone.display_phone_number ?? ""), verified_name: String(phone.verified_name ?? ""),
    quality_rating: phone.quality_rating ? String(phone.quality_rating) : null, template, templates_checked: !!s.waba_id,
  };
}
