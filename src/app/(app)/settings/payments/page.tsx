import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { ResourceTable } from "@/components/shared/resource-table";

export const metadata = { title: "Tax & payment settings" };

export default async function PaymentSettingsPage() {
  const ctx = await pageCtx("settings.view");
  const [taxes, methods] = await Promise.all([
    sql`select * from tax_rates order by rate, name`,
    sql`select * from payment_methods order by sort_order, name`,
  ]);
  const edit = can(ctx.user, "settings.manage");
  const types = { cash: "Cash", card: "Card", wallet: "Mobile wallet", bank: "Bank transfer", credit: "Customer credit (on account)", other: "Other" };
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <ResourceTable resource="tax_rates" label="Tax rate" title="Tax rates" description="Assign a rate to each product. Rates in use cannot be deleted; deactivate them instead."
        rows={taxes} canEdit={edit} defaults={{ is_active: true }}
        columns={[{ key: "name", label: "Name" }, { key: "rate", label: "Rate", type: "percent", align: "right" }, { key: "is_active", label: "Active", type: "bool" }]}
        fields={[{ name: "name", label: "Name", required: true }, { name: "rate", label: "Rate (%)", type: "number", required: true, step: "0.0001" }, { name: "is_active", label: "Active", type: "checkbox" }]} />
      <ResourceTable resource="payment_methods" label="Payment method" title="Payment methods" description="The type controls behaviour: cash counts in the drawer, credit charges the customer's account."
        rows={methods} canEdit={edit} defaults={{ is_active: true, type: "card", sort_order: 10 }}
        columns={[{ key: "name", label: "Name" }, { key: "type", label: "Type", type: "lookup", lookup: types }, { key: "sort_order", label: "Order", align: "right" }, { key: "is_active", label: "Active", type: "bool" }]}
        fields={[
          { name: "name", label: "Name", required: true }, { name: "code", label: "Code", required: true, hint: "Lowercase, e.g. visa_card" },
          { name: "type", label: "Type", type: "select", required: true, options: Object.entries(types).map(([value, label]) => ({ value, label })) },
          { name: "sort_order", label: "Display order", type: "number" }, { name: "is_active", label: "Active", type: "checkbox" },
        ]} />
    </div>
  );
}
