import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { publicBase } from "@/server/services/digital-receipts";
import { secretStatus } from "@/server/messaging/secrets";
import { whatsappReady } from "@/server/messaging/whatsapp-cloud";
import { SMS_ADAPTERS } from "@/server/messaging/sms";
import { SettingsForm } from "../settings-form";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { WhatsappTest } from "../digital-bills/whatsapp-test";
import { CredentialRow, SmsSettingsForm, SmsTest, WhatsappCheck } from "./comm-clients";

export const metadata = { title: "Communications" };

export default async function CommunicationsPage() {
  const ctx = await pageCtx("settings.view");
  const all = await getSettings();
  const s = all.digital_receipt;
  const superAdmin = can(ctx.user, "comms.credentials");
  const edit = can(ctx.user, "settings.manage") && superAdmin;
  const secrets = superAdmin ? await secretStatus() : [];
  const sec = (k: string) => secrets.find((x) => x.key === k)!;
  const base = publicBase(s);
  const waReady = await whatsappReady(s);
  const gateways = await Promise.all((["textlk", "ooredoo"] as const).map(async (id) => ({ id, label: SMS_ADAPTERS[id].label, ready: await SMS_ADAPTERS[id].ready(all.sms) })));
  return (
    <div className="grid gap-5">
      <Card>
        <CardHeader title="Customer messages" description="Bills and notices go to customers on WhatsApp or by SMS. Every message is sent from the server in the background, so a sale never waits for it, and every message is logged." action={<LinkButton href="/sales/messages" size="sm" variant="outline">Communication log</LinkButton>} />
        <CardBody className="grid gap-3 text-[13.5px] sm:grid-cols-3">
          <div className="rounded-xl border border-line p-3">
            <p className="flex items-center gap-2 font-semibold">WhatsApp <Badge tone={s.whatsapp_mode === "api" ? (waReady ? "success" : "warning") : "neutral"} icon={false}>{s.whatsapp_mode === "api" ? (waReady ? "Automatic" : "Not ready") : "Click-to-send"}</Badge></p>
            <p className="mt-1 text-muted">{s.whatsapp_mode === "api" ? "Bills go out automatically as PDF through the WhatsApp Business Platform." : "The till opens WhatsApp and the cashier presses Send. Switch to automatic below."}</p>
          </div>
          {gateways.map((g) => (
            <div key={g.id} className="rounded-xl border border-line p-3">
              <p className="flex items-center gap-2 font-semibold">{g.label} SMS <Badge tone={all.sms.enabled && g.ready ? "success" : g.ready ? "info" : "neutral"} icon={false}>{g.ready ? (all.sms.enabled ? "In use" : "Ready, SMS off") : "Needs set-up"}</Badge></p>
              <p className="mt-1 text-muted">{g.id === "textlk" ? "Sri Lanka. Text.lk API v3 with your API token and approved sender ID." : "Qatar. Ooredoo Communication Management API with the client ID and secret from Ooredoo."}</p>
            </div>
          ))}
        </CardBody>
      </Card>

      {superAdmin && (process.env.APP_SECRET ?? "").length < 16 && (
        <Card className="border-warning/40"><CardBody><p className="text-sm text-warning">APP_SECRET is missing in the server&apos;s .env file (at least 16 random characters). Credentials cannot be saved until it is set and OryxPOS is restarted. Keep the same APP_SECRET afterwards: changing it makes saved credentials unreadable.</p></CardBody></Card>
      )}
      {!superAdmin && (
        <Card><CardBody><p className="text-sm text-muted">Only a Super Admin can see and change WhatsApp and SMS credentials and gateways.</p></CardBody></Card>
      )}

      {superAdmin && (
        <>
          <Card>
            <CardHeader title="WhatsApp Business Platform (Cloud API)" description="From Meta for Developers > your app > WhatsApp > API Setup. Credentials are stored encrypted and never shown again; only the last 4 characters are displayed." />
            <CardBody className="grid gap-3">
              <CredentialRow info={sec("whatsapp.access_token")} canEdit={edit} help="A permanent System User access token with whatsapp_business_messaging permission." />
              <CredentialRow info={sec("whatsapp.app_secret")} canEdit={edit} help="App settings > Basic > App secret. Used to check that delivery updates really come from Meta." />
              <CredentialRow info={sec("whatsapp.verify_token")} canEdit={edit} generate help="Any long random text you also enter in the Meta app's webhook settings." />
              <div className="rounded-xl border border-line p-3 text-[13px]">
                <p className="font-medium">Webhook (delivery updates)</p>
                {base
                  ? <p className="mt-1 text-muted">Callback URL: <code className="select-all text-ink">{base}/api/v1/webhooks/whatsapp</code> · subscribe to the <b>messages</b> field.</p>
                  : <p className="mt-1 text-muted">Meta can only send delivery updates (delivered, read, failed) to a public https address. Set the public address in Settings &gt; Digital bills. Without it, messages still send and show &ldquo;Sent&rdquo;.</p>}
              </div>
            </CardBody>
          </Card>
          <SettingsForm group="digital_receipt" title="WhatsApp sending" canEdit={edit} initial={s as never}
            fields={[
              { name: "whatsapp_mode", label: "How bills are sent", type: "select", options: [{ value: "click", label: "Click-to-send: WhatsApp opens, the cashier presses Send" }, { value: "api", label: "Automatic: WhatsApp Business Platform" }] },
              { name: "require_consent", label: "Record the customer's agreement before the first message to a number", type: "checkbox", hint: "The cashier ticks “The customer agrees” once per number; choosing WhatsApp on the payment screen counts as agreement." },
              { name: "api_phone_number_id", label: "Phone number ID", hint: "API Setup > Phone number ID (digits)." },
              { name: "waba_id", label: "WhatsApp Business Account ID", hint: "Used by Test connection to check the template's approval." },
              { name: "api_template", label: "Bill template name", hint: "Approved template with a DOCUMENT header and body variables {{1}} store, {{2}} invoice, {{3}} total." },
              { name: "api_language", label: "Template language", hint: "e.g. en, en_US, ar" },
              { name: "api_version", label: "Graph API version", hint: "e.g. v26.0. Meta retires old versions about two years after release." },
            ]} />
          <Card>
            <CardHeader title="Check WhatsApp" description="Test connection reads your business number and template status from Meta. Send a test delivers a sample bill." />
            <CardBody className="grid gap-4"><WhatsappCheck /><WhatsappTest /></CardBody>
          </Card>

          <Card>
            <CardHeader title="SMS credentials" description="Stored encrypted. Text.lk: Account > API token. Ooredoo: the client ID and client secret of your Ooredoo developer app." />
            <CardBody className="grid gap-3">
              <CredentialRow info={sec("textlk.api_token")} canEdit={edit} />
              <CredentialRow info={sec("ooredoo.client_id")} canEdit={edit} />
              <CredentialRow info={sec("ooredoo.client_secret")} canEdit={edit} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="SMS gateways and templates" />
            <CardBody><SmsSettingsForm initial={all.sms as never} canEdit={edit} /></CardBody>
          </Card>
          <Card>
            <CardHeader title="Test SMS" description="Sends a short test text through the chosen gateway and shows the provider's answer." />
            <CardBody><SmsTest gateways={gateways} /></CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
