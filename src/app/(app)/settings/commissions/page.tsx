import Link from "next/link";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { SettingsForm } from "../settings-form";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Th, Td } from "@/components/ui/misc";
import { CategoryRates } from "./category-rates";

export const metadata = { title: "Commissions" };

export default async function CommissionSettingsPage() {
  const ctx = await pageCtx("settings.view");
  const s = await getSettings();
  const edit = can(ctx.user, "settings.manage");
  const [cats, staff] = await Promise.all([
    sql`select id, name, commission_pct from categories where deleted_at is null order by sort_order, name`,
    sql`select u.id, u.name, r.name as role, u.commission_pct from users u join roles r on r.id = u.role_id where u.deleted_at is null and u.commission_pct is not null order by u.name`,
  ]);
  return (
    <div className="grid gap-5">
      <SettingsForm group="commission" title="Commission rules" canEdit={edit} initial={s.commission as never}
        description="Commission goes to the salesperson chosen on the sale, or to the cashier when none was chosen. Rate per line: the category's rate if set, otherwise the person's own rate, otherwise the default. Returns reduce commission."
        fields={[
          { name: "enabled", label: "Show commissions in reports", type: "checkbox" },
          { name: "default_pct", label: "Default rate (%)", type: "number", step: "0.01" },
          { name: "basis", label: "Calculated on", type: "select", options: [{ value: "net_sales", label: "Net sales (excluding tax)" }, { value: "gross_profit", label: "Gross profit (sales minus cost)" }] },
        ]} />
      <div className="grid gap-5 xl:grid-cols-2">
        <CategoryRates canEdit={edit} rows={cats.map((c) => ({ id: c.id, name: c.name, pct: c.commission_pct == null ? "" : String(Number(c.commission_pct)) }))} />
        <Card>
          <CardHeader title="Personal rates" description={<>Set per person in <Link href="/settings/users" className="text-brand hover:underline">Users</Link> (Commission %).</>} />
          {staff.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No personal rates set; the default applies.</p> : (
            <Table><thead><tr><Th>Staff member</Th><Th>Role</Th><Th align="right">Rate</Th></tr></thead>
              <tbody>{staff.map((u) => <tr key={u.id}><Td>{u.name}</Td><Td>{u.role}</Td><Td align="right" className="num">{Number(u.commission_pct)}%</Td></tr>)}</tbody></Table>
          )}
        </Card>
      </div>
      <p className="text-sm text-muted">See the figures in <Link href="/reports/commissions" className="text-brand hover:underline">Reports &gt; Staff commissions</Link>.</p>
    </div>
  );
}
