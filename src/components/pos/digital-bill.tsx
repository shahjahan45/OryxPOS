"use client";
import * as React from "react";
import { AlertTriangle, Check, CheckCheck, Leaf, MessageSquare, Printer, RefreshCw, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/lib/api-client";
import { normalizeMobile } from "@/lib/digital-bill";
import type { DigitalReceiptCfg, ReceiptChoice } from "./types";

/** WhatsApp's mark, drawn plainly (no brand colours other than the usual green). */
export function WhatsappIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.17-1.5A9.93 9.93 0 1 0 12.04 2Zm0 18.13a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.07.89.9-2.99-.2-.31a8.22 8.22 0 1 1 6.86 3.74Zm4.5-6.15c-.25-.12-1.46-.72-1.69-.8-.22-.08-.39-.12-.55.13-.17.24-.64.8-.78.96-.14.17-.29.19-.53.06a6.74 6.74 0 0 1-3.32-2.9c-.25-.43.25-.4.72-1.33.08-.16.04-.3-.02-.43-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47a.9.9 0 0 0-.65.3 2.74 2.74 0 0 0-.86 2.04 4.77 4.77 0 0 0 1 2.53 10.9 10.9 0 0 0 4.18 3.69c1.56.67 2.17.73 2.95.61.47-.07 1.46-.6 1.67-1.18.2-.58.2-1.07.14-1.18-.06-.1-.22-.16-.47-.28Z" />
    </svg>
  );
}

interface SendResult { method: "click" | "api"; status: string; wa_url: string | null; phone_display: string; link: string | null; saved_to_customer: boolean; message_id?: number; duplicate?: boolean }
interface SmsResult { message_id: number; status: string; duplicate: boolean; gateway: string; phone_display: string }
interface Sent { channel: "whatsapp" | "sms"; method: "click" | "api"; phone_display: string; message_id: number | null; wa_url: string | null; status: string }

function openWhatsapp(url: string) {
  // whatsapp:// opens the desktop app without leaving the till; https links open WhatsApp (app or web) in a new window
  if (url.startsWith("whatsapp:")) { window.location.href = url; return true; }
  // (window.open with "noopener" always returns null, so the opener is cut off by hand to tell a blocked pop-up apart)
  const w = window.open(url, "_blank");
  if (w) w.opener = null;
  return !!w;
}

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Queued", tone: "text-muted" }, sending: { label: "Sending…", tone: "text-muted" },
  sent: { label: "Sent", tone: "text-info" }, delivered: { label: "Delivered", tone: "text-success" }, read: { label: "Read", tone: "text-success" },
  failed: { label: "Failed", tone: "text-danger" }, handed_off: { label: "Opened in WhatsApp", tone: "text-muted" },
};

/** v1.6: live status of a message, refreshed every few seconds until it is delivered, read or failed (at most 3 minutes). */
export function MessageStatusLine({ id, initial = "pending", className }: { id: number; initial?: string; className?: string }) {
  const [st, setSt] = React.useState<{ status: string; error: string | null }>({ status: initial, error: null });
  React.useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + 180_000;
    const tick = async () => {
      try {
        const m = await api<{ status: string; error: string | null }>("GET", `/api/v1/messages/${id}`);
        if (stop) return;
        setSt({ status: m.status, error: m.error });
        if (["delivered", "read", "failed", "handed_off", "cancelled"].includes(m.status)) return;
      } catch { /* keep trying while the screen is open */ }
      if (!stop && Date.now() < until) timer = setTimeout(tick, 2500);
    };
    timer = setTimeout(tick, 600);
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [id]);
  const v = STATUS[st.status] ?? { label: st.status, tone: "text-muted" };
  const busy = st.status === "pending" || st.status === "sending";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-medium", v.tone, className)} data-testid="message-status" data-status={st.status} aria-live="polite">
      {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : st.status === "failed" ? <AlertTriangle className="h-3.5 w-3.5" /> : st.status === "read" ? <CheckCheck className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
      {v.label}{st.status === "failed" && st.error ? <span className="font-normal">: {st.error}</span> : null}
    </span>
  );
}

/**
 * Digital bill box after a sale. WhatsApp: click-to-send opens WhatsApp with the bill typed in (the cashier presses Send);
 * with the WhatsApp Business API it is sent automatically as a PDF, in the background. v1.6: SMS through the branch's gateway,
 * the customer's consent, and the live delivery status.
 */
export function DigitalBillPanel({ saleId, cfg, initialPhone = "", autoSend = false, compact = false, inputRef, className, focusSend = true, onDone }: {
  saleId: number | null; cfg: DigitalReceiptCfg; initialPhone?: string | null; autoSend?: boolean; compact?: boolean;
  /** Put the focus on the WhatsApp button when a number was given (not on the Supermarket POS, where the scan field keeps it). */
  focusSend?: boolean;
  /** Called after sending or when the cashier leaves the number field with Esc (the Supermarket POS puts the focus back on the scan field). */
  onDone?: () => void;
  inputRef?: React.Ref<HTMLInputElement>; className?: string;
}) {
  const [phone, setPhone] = React.useState(initialPhone ?? "");
  // the customer chose a digital bill on the payment screen: that choice is their agreement
  const [consent, setConsent] = React.useState(autoSend && !!initialPhone);
  const [busy, setBusy] = React.useState<"whatsapp" | "sms" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState<Sent[]>([]);
  const sendBtn = React.useRef<HTMLButtonElement>(null);
  const consentRef = React.useRef<HTMLInputElement>(null);
  const started = React.useRef(false);
  const smsOn = !!cfg.sms?.enabled && !!cfg.sms.ready;

  const send = React.useCallback(async (channel: "whatsapp" | "sms", value?: string, agreed?: boolean) => {
    if (!saleId) return;
    const v = value ?? phone;
    const m = normalizeMobile(v, cfg.country);
    if (!m.ok) { setError(m.message); return; }
    setError(null);
    setBusy(channel);
    try {
      const body = { phone: v, consent: agreed ?? consent };
      if (channel === "whatsapp") {
        const r = await api<SendResult>("POST", `/api/v1/sales/${saleId}/digital-receipt`, body);
        setSent((x) => [{ channel, method: r.method, phone_display: r.phone_display, message_id: r.message_id ?? null, wa_url: r.wa_url, status: r.status }, ...x]);
        if (r.method === "click" && r.wa_url) {
          if (!openWhatsapp(r.wa_url)) toast.error("The browser blocked the WhatsApp window. Allow pop-ups for OryxPOS, or press “Open WhatsApp” again.");
        } else if (r.duplicate) toast.message(`This bill is already on its way to ${r.phone_display}`);
        if (r.saved_to_customer) toast.message("Number saved on the customer's account");
      } else {
        const r = await api<SmsResult>("POST", `/api/v1/sales/${saleId}/sms`, body);
        setSent((x) => [{ channel, method: "api", phone_display: r.phone_display, message_id: r.message_id, wa_url: null, status: r.status }, ...x]);
        if (r.duplicate) toast.message(`This text is already on its way to ${r.phone_display}`);
      }
      onDone?.();
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONSENT_REQUIRED") setTimeout(() => consentRef.current?.focus(), 30);
      setError(e instanceof ApiError ? e.message : "Could not send the bill. Check the connection.");
    } finally {
      setBusy(null);
    }
  }, [saleId, phone, cfg.country, consent, onDone]);

  React.useEffect(() => {
    if (!autoSend || started.current || !saleId) return;
    started.current = true;
    // automatic sending needs no click; click-to-send must be started by a key or click (pop-up rules), so the button gets the focus
    if (cfg.whatsapp_mode === "api" && initialPhone) void send("whatsapp", initialPhone, true);
    else if (focusSend) setTimeout(() => (initialPhone ? sendBtn.current?.focus() : null), 80);
  }, [autoSend, saleId, cfg.whatsapp_mode, initialPhone, send, focusSend]);

  if (!cfg.enabled && !smsOn) return null;
  if (!saleId) {
    return <p className={cn("rounded-xl border border-dashed border-line px-3 py-2 text-[12.5px] text-muted", className)}>The digital bill can be sent once this offline sale has synced (Sales &gt; the sale).</p>;
  }
  const waOn = cfg.enabled;
  return (
    <div className={cn("rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3", className)} data-testid="digital-bill">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#25D366] text-white">{waOn ? <WhatsappIcon className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}</span>
        <p className="text-[13px] font-semibold">{waOn && smsOn ? "Digital bill: WhatsApp or SMS" : waOn ? "Digital bill on WhatsApp" : "Digital bill by SMS"}</p>
        <Leaf className="ml-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
      </div>
      {sent.length > 0 && (
        <ul className="mt-2 animate-fade-in space-y-1.5" data-testid="digital-bill-sent">
          {sent.map((x, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
              {x.channel === "whatsapp" ? <WhatsappIcon className="h-3.5 w-3.5 text-[#1faa55]" /> : <MessageSquare className="h-3.5 w-3.5 text-info" />}
              <b className="num">{x.phone_display}</b>
              {x.method === "click"
                ? <span className="text-muted">WhatsApp opened: press <b>Send</b> there.</span>
                : x.message_id ? <MessageStatusLine id={x.message_id} initial={x.status} /> : null}
              {x.method === "click" && x.wa_url && <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => openWhatsapp(x.wa_url!)}>Open again</Button>}
            </li>
          ))}
        </ul>
      )}
      <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void send(waOn ? "whatsapp" : "sms"); }}>
        <div className="relative min-w-40 flex-1">
          <Smartphone className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input ref={inputRef} type="tel" inputMode="tel" autoComplete="off" aria-label="Customer's mobile number" placeholder={sent.length ? "Another number" : "Mobile number"} value={phone}
            aria-invalid={!!error} data-testid="digital-bill-phone"
            onKeyDown={(e) => { if (e.key === "Enter") e.stopPropagation(); if (e.key === "Escape" && onDone) { e.preventDefault(); e.stopPropagation(); onDone(); } }}
            onChange={(e) => { setPhone(e.target.value); setError(null); }} className={cn("pl-8", compact ? "h-9" : "h-10")} />
        </div>
        {waOn && (
          <Button ref={sendBtn} type="submit" loading={busy === "whatsapp"} disabled={!!busy} className={cn("shrink-0 bg-[#1faa55] text-white hover:bg-[#198f47]", compact && "h-9")} data-testid="digital-bill-send">
            <WhatsappIcon className="h-4 w-4" />{cfg.whatsapp_mode === "api" ? "Send" : "WhatsApp"}
            {!focusSend && <kbd className="ml-1 rounded bg-black/15 px-1 text-[10px]">Alt+W</kbd>}
          </Button>
        )}
        {smsOn && (
          <Button type={waOn ? "button" : "submit"} variant="outline" loading={busy === "sms"} disabled={!!busy} className={cn("shrink-0", compact && "h-9")} onClick={waOn ? () => void send("sms") : undefined} data-testid="digital-bill-sms">
            <MessageSquare className="h-4 w-4" />SMS
          </Button>
        )}
        {cfg.require_consent && (
          <label className="flex w-full cursor-pointer items-center gap-2 text-[12.5px] text-muted">
            <input ref={consentRef} type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setError(null); }} className="h-4 w-4 accent-[#1faa55]" data-testid="digital-bill-consent" />
            The customer agrees to get bills and notices on this number
          </label>
        )}
      </form>
      {error && <p className="mt-1.5 text-[12.5px] text-danger" role="alert">{error}</p>}
    </div>
  );
}

/** v1.5: Paper / Digital / Both on the payment screen, with the mobile number for a digital bill. */
export function ReceiptChoiceBar({ value, onChange, cfg, error }: {
  value: ReceiptChoice; onChange: (v: ReceiptChoice) => void; cfg: DigitalReceiptCfg; error?: string | null;
}) {
  const opts = [
    { v: "paper" as const, label: "Paper", icon: Printer },
    { v: "digital" as const, label: "WhatsApp", icon: WhatsappIcon },
    { v: "both" as const, label: "Both", icon: Leaf },
  ];
  return (
    <div className="mt-4 rounded-xl border border-line p-3" data-testid="receipt-choice">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[12px] font-medium text-muted">Bill</p>
        <div role="radiogroup" aria-label="Bill" className="flex gap-1 rounded-lg bg-surface-2 p-1">
          {opts.map((o) => (
            <button key={o.v} type="button" role="radio" aria-checked={value.mode === o.v} onClick={() => onChange({ ...value, mode: o.v })}
              className={cn("press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors",
                value.mode === o.v ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}>
              <o.icon className={cn("h-3.5 w-3.5", o.v === "digital" && value.mode === o.v && "text-[#1faa55]")} />{o.label}
            </button>
          ))}
        </div>
        {value.mode !== "paper" && (
          <Input type="tel" inputMode="tel" autoComplete="off" aria-label="Customer's mobile number for the digital bill" placeholder="Customer's mobile number" value={value.phone}
            data-testid="receipt-choice-phone" aria-invalid={!!error}
            onChange={(e) => onChange({ ...value, phone: e.target.value })} className="h-9 min-w-44 flex-1 animate-fade-in" />
        )}
      </div>
      {value.mode === "digital" && <p className="mt-1.5 text-[12px] text-emerald-700 dark:text-emerald-400">No paper receipt is printed. {cfg.whatsapp_mode === "api" ? "The bill is sent automatically." : "WhatsApp opens after the sale: press Send there."}</p>}
      {value.mode !== "paper" && cfg.require_consent && <p className="mt-1 text-[11.5px] text-muted">Choosing WhatsApp records that the customer agreed to get their bill on this number.</p>}
      {error && <p className="mt-1.5 text-[12.5px] text-danger" role="alert">{error}</p>}
    </div>
  );
}

/** Checks a receipt choice before the sale is completed. */
export function receiptChoiceError(v: ReceiptChoice, cfg?: DigitalReceiptCfg | null) {
  if (!cfg?.enabled || v.mode === "paper") return null;
  const m = normalizeMobile(v.phone, cfg.country);
  return m.ok ? null : m.message;
}
