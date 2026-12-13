import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { emailConfigured } from "@/server/email";
import { SettingsForm } from "../settings-form";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Table, Th, Td } from "@/components/ui/misc";
import { DT } from "@/components/shared/fmt";
import { EmailDocButton } from "@/components/shared/email-doc-button";

export const metadata = { title: "Security & email" };

export default async function SecuritySettingsPage() {
  const ctx = await pageCtx("settings.view");
  const s = await getSettings();
  const edit = can(ctx.user, "settings.manage");
  const smtp = emailConfigured();
  const [log, [mfa]] = await Promise.all([
    sql`select e.*, u.name as user_name from email_log e left join users u on u.id = e.user_id order by e.id desc limit 25`,
    sql`select count(*) filter (where totp_enabled)::int as on, count(*)::int as total from users where deleted_at is null and status = 'active' and customer_id is null`,
  ]);
  return (
    <div className="grid gap-5">
      <div className="grid gap-5 xl:grid-cols-2">
        <SettingsForm group="security" title="Sign-in security" canEdit={edit} initial={s.security as never}
          description={`${mfa.on} of ${mfa.total} staff accounts use two-factor sign-in. Each person turns it on from their own menu (Two-factor sign-in).`}
          fields={[
            { name: "require_2fa_for_admins", label: "Require two-factor sign-in for administrators", type: "checkbox", hint: "Administrators without it are sent to set it up at their next page load. Ask them to have a phone with an authenticator app ready." },
          ]} />
        <Card>
          <CardHeader title="Email delivery" description="Receipts, statements, purchase orders and password-reset links are sent by email." />
          <CardBody className="space-y-3 text-sm">
            <p className="flex items-center gap-2">SMTP server: {smtp ? <Badge tone="success">Configured</Badge> : <Badge tone="warning">Not configured</Badge>}</p>
            {!smtp && <p className="text-muted">Add SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS to the server&apos;s .env file and restart (see the installation guide). Until then, email buttons show a clear message and nothing is sent.</p>}
            {smtp && edit && <EmailDocButton endpoint="/api/v1/settings/email-test" defaultTo={ctx.user.email} label="Send a test email" />}
          </CardBody>
        </Card>
      </div>
      <SettingsForm group="email" title="Sender" description="Who emails come from. Leave blank to use the business name and email." canEdit={edit} initial={s.email as never}
        fields={[
          { name: "from_name", label: "Sender name", maxLength: 120 },
          { name: "from_email", label: "Sender email", type: "email", maxLength: 160, hint: "Must be allowed by your email provider." },
          { name: "send_receipts", label: "Offer “Email receipt” on the POS after each sale", type: "checkbox" },
        ]} />
      <Card>
        <CardHeader title="Email log" description="The last 25 emails sent or attempted." />
        {log.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No emails yet.</p> : (
          <Table>
            <thead><tr><Th>When</Th><Th>To</Th><Th>Subject</Th><Th>Kind</Th><Th>Status</Th></tr></thead>
            <tbody>{log.map((e) => (
              <tr key={e.id}><Td><DT v={e.created_at} /></Td><Td>{e.to_address}</Td><Td className="max-w-xs truncate">{e.subject}</Td><Td>{String(e.kind).replace(/_/g, " ")}</Td>
                <Td>{e.status === "sent" ? <StatusBadge status="completed" /> : <span title={e.error ?? ""}><Badge tone="danger">Failed</Badge></span>}</Td></tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
