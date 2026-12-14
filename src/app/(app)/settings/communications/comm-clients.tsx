"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, PlugZap, Send, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { api, ApiError } from "@/lib/api-client";
import { smsParts } from "@/lib/digital-bill";

export interface SecretInfo { key: string; label: string; set: boolean; hint: string | null; updated_at: string | null; updated_by: string | null; from_env: boolean; unreadable: boolean }

/** One encrypted credential: shows only whether it is set (and its last 4 characters); a new value replaces it. */
export function CredentialRow({ info, canEdit, generate = false, help }: { info: SecretInfo; canEdit: boolean; generate?: boolean; help?: React.ReactNode }) {
  const router = useRouter();
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  async function save(v: string | null) {
    setBusy(true);
    try {
      await api("PUT", "/api/v1/settings/credentials", { key: info.key, value: v });
      toast.success(v ? `${info.label} saved (encrypted)` : `${info.label} removed`);
      setValue("");
      router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  function makeToken() {
    const b = new Uint8Array(24); crypto.getRandomValues(b);
    setValue(Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));
  }
  const id = `cred-${info.key}`;
  return (
    <div className="rounded-xl border border-line p-3" data-testid={id}>
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound className="h-4 w-4 text-muted" />
        <label htmlFor={id} className="text-[13.5px] font-medium">{info.label}</label>
        {info.set ? <Badge tone="success">Saved {info.hint}</Badge> : info.from_env ? <Badge tone="info">From .env</Badge> : info.unreadable ? <Badge tone="danger">Enter again (APP_SECRET changed)</Badge> : <Badge tone="neutral" icon={false}>Not set</Badge>}
        {info.updated_at && <span className="text-xs text-muted">{new Date(info.updated_at).toLocaleString()}{info.updated_by ? ` · ${info.updated_by}` : ""}</span>}
      </div>
      {help && <p className="mt-1 text-[12.5px] text-muted">{help}</p>}
      {canEdit && (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) void save(value); }}>
          <Input id={id} type={generate ? "text" : "password"} autoComplete="new-password" spellCheck={false} placeholder={info.set ? "Enter a new value to replace it" : "Paste the value"} value={value} onChange={(e) => setValue(e.target.value)} className="min-w-56 flex-1 font-mono text-[13px]" />
          {generate && <Button type="button" variant="outline" onClick={makeToken}><Wand2 className="h-4 w-4" />Generate</Button>}
          <Button type="submit" disabled={!value.trim()} loading={busy}>Save</Button>
          {info.set && <Button type="button" variant="ghost" aria-label={`Remove ${info.label}`} onClick={() => void save(null)} disabled={busy}><Trash2 className="h-4 w-4 text-danger" /></Button>}
        </form>
      )}
      {generate && value && <p className="mt-1.5 text-[12.5px] text-muted">Copy this into the Meta app&apos;s webhook settings as the <b>Verify token</b>, then press Save.</p>}
    </div>
  );
}

/** Connection test against Meta: phone number and template approval. */
export function WhatsappCheck() {
  const [busy, setBusy] = React.useState(false);
  const [r, setR] = React.useState<{ display_phone_number: string; verified_name: string; quality_rating: string | null; template: { name: string; status: string; language: string } | null; templates_checked: boolean } | null>(null);
  async function run() {
    setBusy(true); setR(null);
    try { setR(await api("POST", "/api/v1/settings/whatsapp-check", {})); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not reach WhatsApp."); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-2">
      <Button variant="outline" onClick={() => void run()} loading={busy}><PlugZap className="h-4 w-4" />Test connection</Button>
      {r && (
        <div className="rounded-xl bg-surface-2 p-3 text-[13px]" data-testid="whatsapp-check">
          <p>Connected to <b>{r.verified_name || "WhatsApp Business"}</b> · <span className="num">{r.display_phone_number}</span>{r.quality_rating ? ` · quality ${r.quality_rating}` : ""}</p>
          {r.templates_checked
            ? r.template
              ? <p className="mt-1">Template <code>{r.template.name}</code> ({r.template.language}): <Badge tone={r.template.status === "APPROVED" ? "success" : "warning"}>{r.template.status}</Badge></p>
              : <p className="mt-1 text-danger">The bill template was not found in this WhatsApp Business Account. Create it in WhatsApp Manager (see the user guide).</p>
            : <p className="mt-1 text-muted">Enter the WhatsApp Business Account ID to also check the template.</p>}
        </div>
      )}
    </div>
  );
}

type Templates = { invoice: string; payment: string; order: string; transaction: string };
interface SmsValues {
  enabled: boolean; routes: Record<string, "textlk" | "ooredoo">; override_gateway: "" | "textlk" | "ooredoo"; check_number_country: boolean;
  textlk_sender_id: string; ooredoo_sender_name: string; ooredoo_country_code: string; max_attempts: number; templates: Templates;
}
const COUNTRIES: [string, string][] = [["LK", "Sri Lanka"], ["QA", "Qatar"], ["SA", "Saudi Arabia"], ["AE", "United Arab Emirates"], ["KW", "Kuwait"], ["BH", "Bahrain"], ["OM", "Oman"]];

/** SMS settings: routing by branch country, sender IDs, templates, retries. */
export function SmsSettingsForm({ initial, canEdit }: { initial: SmsValues; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = React.useState<SmsValues>(initial);
  const [saving, setSaving] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const set = <K extends keyof SmsValues>(k: K, x: SmsValues[K]) => setV((s) => ({ ...s, [k]: x }));
  const setRoute = (c: string, g: string) => setV((s) => {
    const routes = { ...s.routes };
    if (g) routes[c] = g as "textlk" | "ooredoo"; else delete routes[c];
    return { ...s, routes };
  });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setErrors({});
    try { await api("PUT", "/api/v1/settings/sms", v); toast.success("SMS settings saved"); router.refresh(); }
    catch (err) { if (err instanceof ApiError) { setErrors(err.fieldErrors()); toast.error(err.message); } else toast.error("Could not save."); }
    finally { setSaving(false); }
  }
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  return (
    <form onSubmit={save} noValidate>
      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Checkbox label="Offer SMS (Send SMS on the sale-completed screen)" checked={v.enabled} onChange={(e) => set("enabled", e.target.checked)} /></div>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-[13px] font-medium">Gateway by branch country</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {COUNTRIES.map(([c, name]) => (
              <label key={c} className="flex items-center gap-2 text-[13px]">
                <span className="w-40 text-muted">{name} ({c})</span>
                <Select aria-label={`SMS gateway for ${name}`} value={v.routes[c] ?? ""} onChange={(e) => setRoute(c, e.target.value)} className="h-9 flex-1">
                  <option value="">No SMS</option><option value="textlk">Text.lk</option><option value="ooredoo">Ooredoo</option>
                </Select>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">Each branch&apos;s country is set in Settings &gt; Branches &amp; registers.</p>
        </div>
        <Field label="Override (Super Admin)" htmlFor="sms-ovr" hint="Send every SMS through one gateway, whatever the branch country.">
          <Select id="sms-ovr" value={v.override_gateway} onChange={(e) => set("override_gateway", e.target.value as SmsValues["override_gateway"])}>
            <option value="">No override: by branch country</option><option value="textlk">Always Text.lk</option><option value="ooredoo">Always Ooredoo</option>
          </Select>
        </Field>
        <Field label="Tries for temporary errors" htmlFor="sms-max" hint="Network or provider busy: tried again after 1, 5 and 15 minutes." error={errors.max_attempts}>
          <Input id="sms-max" type="number" min={1} max={5} value={v.max_attempts} onChange={(e) => set("max_attempts", Number(e.target.value))} className="text-right" />
        </Field>
        <div className="sm:col-span-2"><Checkbox label="Only send to numbers of the gateway's own country" checked={v.check_number_country} onChange={(e) => set("check_number_country", e.target.checked)} />
          <p className="ml-6 text-xs text-muted">Text.lk sends to Sri Lankan numbers, Ooredoo to Qatari numbers. Prevents costly international texts by mistake.</p></div>
        <Field label="Text.lk sender ID" htmlFor="sms-tl" hint="As approved on your Text.lk account (up to 11 letters, or a number)." error={errors.textlk_sender_id}>
          <Input id="sms-tl" value={v.textlk_sender_id} maxLength={15} onChange={(e) => set("textlk_sender_id", e.target.value)} />
        </Field>
        <Field label="Ooredoo sender name" htmlFor="sms-oo" hint="As registered with Ooredoo (up to 11 letters or digits)." error={errors.ooredoo_sender_name}>
          <Input id="sms-oo" value={v.ooredoo_sender_name} maxLength={11} onChange={(e) => set("ooredoo_sender_name", e.target.value)} />
        </Field>
        <Field label="Ooredoo country code header" htmlFor="sms-occ" hint="Sent as countryCode to Ooredoo's API (QA for Qatar)." error={errors.ooredoo_country_code}>
          <Input id="sms-occ" value={v.ooredoo_country_code} maxLength={2} onChange={(e) => set("ooredoo_country_code", e.target.value.toUpperCase())} />
        </Field>
        <div className="sm:col-span-2 grid gap-3">
          <p className="text-[13px] font-medium">Message templates <span className="font-normal text-muted">· {"{store} {branch} {invoice} {date} {total} {amount} {balance} {customer} {link}"}</span></p>
          {(["invoice", "payment", "order", "transaction"] as const).map((k) => {
            const p = smsParts(v.templates[k]);
            return (
              <Field key={k} label={{ invoice: "Bill / invoice", payment: "Payment received", order: "Order confirmation", transaction: "Transaction notice" }[k]} htmlFor={`sms-t-${k}`}
                hint={`${p.length} characters · about ${p.parts} SMS${p.unicode ? " (Unicode: 70 per SMS)" : ""} before the placeholders are filled in`} error={errors[`templates.${k}`]}>
                <Textarea id={`sms-t-${k}`} rows={2} maxLength={480} value={v.templates[k]} onChange={(e) => set("templates", { ...v.templates, [k]: e.target.value })} />
              </Field>
            );
          })}
        </div>
      </fieldset>
      {canEdit && <div className="mt-4 flex justify-end"><Button type="submit" loading={saving} disabled={!dirty}>Save SMS settings</Button></div>}
    </form>
  );
}

export function SmsTest({ gateways }: { gateways: { id: "textlk" | "ooredoo"; label: string; ready: boolean }[] }) {
  const [gw, setGw] = React.useState(gateways.find((g) => g.ready)?.id ?? gateways[0].id);
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  async function run() {
    setBusy(true);
    try { await api("POST", "/api/v1/settings/sms-test", { gateway: gw, phone }); toast.success("The gateway accepted the test SMS."); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not send."); } finally { setBusy(false); }
  }
  return (
    <form className="flex max-w-xl flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(); }}>
      <Select aria-label="Gateway" value={gw} onChange={(e) => setGw(e.target.value as typeof gw)} className="w-40">
        {gateways.map((g) => <option key={g.id} value={g.id}>{g.label}{g.ready ? "" : " (not set up)"}</option>)}
      </Select>
      <Input type="tel" inputMode="tel" placeholder="Mobile number" aria-label="Mobile number for the test SMS" value={phone} onChange={(e) => setPhone(e.target.value)} className="min-w-44 flex-1" />
      <Button type="submit" loading={busy} disabled={!phone.trim()}><Send className="h-4 w-4" />Send test SMS</Button>
    </form>
  );
}
