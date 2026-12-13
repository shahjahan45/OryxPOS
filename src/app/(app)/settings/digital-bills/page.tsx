import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { publicBase, whatsappApiReady } from "@/server/services/digital-receipts";
import { SettingsForm } from "../settings-form";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { WhatsappTest } from "./whatsapp-test";

export const metadata = { title: "Digital bills" };

const COUNTRIES: [string, string][] = [
  ["QA", "Qatar (+974)"], ["SA", "Saudi Arabia (+966)"], ["AE", "United Arab Emirates (+971)"], ["KW", "Kuwait (+965)"], ["BH", "Bahrain (+973)"],
  ["OM", "Oman (+968)"], ["LK", "Sri Lanka (+94)"], ["IN", "India (+91)"], ["PK", "Pakistan (+92)"], ["BD", "Bangladesh (+880)"], ["NP", "Nepal (+977)"],
  ["PH", "Philippines (+63)"], ["EG", "Egypt (+20)"], ["JO", "Jordan (+962)"], ["GB", "United Kingdom (+44)"], ["US", "United States (+1)"],
];

export default async function DigitalBillsSettingsPage() {
  const ctx = await pageCtx("settings.view");
  const s = (await getSettings()).digital_receipt;
  const edit = can(ctx.user, "settings.manage");
  const base = publicBase(s);
  const apiReady = whatsappApiReady(s);
  const tokenSet = !!process.env.WHATSAPP_TOKEN;
  return (
    <div className="grid gap-5">
      <Card>
        <CardHeader title="Paperless bills on WhatsApp" description="After a sale the cashier types the customer's mobile number and the bill goes to their WhatsApp. Customers who choose it get no paper receipt." action={<LinkButton href="/sales/digital-bills" size="sm" variant="outline">Sent digital bills</LinkButton>} />
        <CardBody className="grid gap-3 text-[13.5px] sm:grid-cols-2">
          <div className="rounded-xl border border-line p-3">
            <p className="flex items-center gap-2 font-semibold">Click-to-send <Badge tone={s.whatsapp_mode === "click" ? "success" : "neutral"} icon={false}>{s.whatsapp_mode === "click" ? "In use" : "Available"}</Badge></p>
            <p className="mt-1 text-muted">Works today with the shop&apos;s own WhatsApp or WhatsApp Business on the till PC. OryxPOS opens WhatsApp with the customer&apos;s number and the bill typed in; the cashier presses <b>Send</b>. No contract or cost.</p>
          </div>
          <div className="rounded-xl border border-line p-3">
            <p className="flex items-center gap-2 font-semibold">Automatic (WhatsApp Business API) <Badge tone={s.whatsapp_mode === "api" ? (apiReady ? "success" : "warning") : "neutral"} icon={false}>{s.whatsapp_mode === "api" ? (apiReady ? "In use" : "Not ready") : apiReady ? "Ready" : "Needs set-up"}</Badge></p>
            <p className="mt-1 text-muted">Sends the bill as a PDF without any click, from the shop&apos;s verified business number. Needs a Meta business account, an approved message template and an access token (<code>WHATSAPP_TOKEN</code> in <code>.env</code>{tokenSet ? ", found" : ", not set yet"}). Meta charges per message. See the user guide.</p>
          </div>
          <div className="rounded-xl border border-line p-3 sm:col-span-2">
            <p className="font-semibold">Bill link</p>
            <p className="mt-1 text-muted">{base
              ? <>Messages include a private link to view and download the bill: <code>{base}/bill/…</code>. Each link works for {s.link_days} days.</>
              : <>No link is added, because this OryxPOS runs on a local address that customers&apos; phones cannot open. The bill is sent as text (and as a PDF in automatic mode). To add links, put OryxPOS on a public https address and enter it below.</>}</p>
          </div>
        </CardBody>
      </Card>
      <SettingsForm group="digital_receipt" title="Digital bill settings" canEdit={edit} initial={s as never}
        fields={[
          { name: "enabled", label: "Offer digital bills on WhatsApp", type: "checkbox" },
          { name: "ask_after_sale", label: "Show “Send digital bill” after every sale", type: "checkbox", hint: "On the Standard POS in the sale-completed window; on the Supermarket POS in the last-sale panel (Alt+W)." },
          { name: "default_receipt", label: "Bill preselected on the payment screen", type: "select", options: [{ value: "paper", label: "Paper" }, { value: "digital", label: "WhatsApp only (no paper)" }, { value: "both", label: "Paper and WhatsApp" }] },
          { name: "country", label: "Country of local mobile numbers", type: "select", options: COUNTRIES.map(([value, label]) => ({ value, label })), hint: "Numbers typed without +country code are read as this country." },
          { name: "whatsapp_mode", label: "How bills are sent", type: "select", options: [{ value: "click", label: "Click-to-send: WhatsApp opens, the cashier presses Send" }, { value: "api", label: "Automatic: WhatsApp Business API (set up below)" }] },
          { name: "whatsapp_open", label: "Click-to-send opens", type: "select", options: [{ value: "auto", label: "WhatsApp (app if installed, else WhatsApp Web)" }, { value: "app", label: "WhatsApp desktop app" }, { value: "web", label: "WhatsApp Web in the browser" }] },
          { name: "message", label: "Message", type: "textarea", maxLength: 1500, hint: "Placeholders: {store} {branch} {invoice} {date} {items} {total} {payments} {link} {customer}. *text* shows in bold on WhatsApp." },
          { name: "include_items", label: "List the items in the message", type: "checkbox" },
          { name: "save_phone", label: "Save the number on the customer's account when it has none", type: "checkbox", hint: "Never on the walk-in customer." },
          { name: "public_url", label: "Public address of OryxPOS (optional)", hint: "e.g. https://pos.myshop.com. Only when customers' phones can open it from the internet. Leave empty on a local install." },
          { name: "link_days", label: "Bill links work for (days)", type: "number", step: "1" },
          { name: "api_phone_number_id", label: "WhatsApp Business API: phone number ID", hint: "From WhatsApp Manager > API setup. Only for automatic sending." },
          { name: "api_template", label: "WhatsApp Business API: template name", hint: "An approved Utility template with a Document header and 3 body variables: store, invoice number, total." },
          { name: "api_language", label: "WhatsApp Business API: template language", hint: "Language code of the approved template, e.g. en, en_US, ar." },
        ]} />
      {edit && s.enabled && (
        <Card>
          <CardHeader title="Try it" description={s.whatsapp_mode === "api" ? "Sends the template with a sample bill PDF to this number." : "Opens WhatsApp with a sample bill for this number."} />
          <CardBody><WhatsappTest /></CardBody>
        </Card>
      )}
    </div>
  );
}
