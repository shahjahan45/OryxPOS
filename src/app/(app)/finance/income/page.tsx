import { Plus, HandCoins } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { businessToday, getSettings } from "@/server/settings";
import { listAccounts, listVouchers } from "@/server/services/finance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/misc";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { EntityForm } from "@/components/shared/entity-form";
import { ResourceTable } from "@/components/shared/resource-table";
import { M } from "@/components/shared/fmt";
import { VoucherTable, type VoucherRow } from "../voucher-table";

export const metadata = { title: "Other income" };

/** v1.7: income that is not a sale: commission, rent, discounts received, interest, scrap sales. */
export default async function IncomePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("accounts.view");
  const sp = await searchParams;
  const { page, perPage } = pageParams(sp);
  const today = businessToday(await getSettings());
  const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const [r, month, accounts, cats] = await Promise.all([
    listVouchers(ctx, { kinds: ["other_income"], from: valid(sp.from), to: valid(sp.to), q: sp.q, page, per: perPage }),
    listVouchers(ctx, { kinds: ["other_income"], from: today.slice(0, 8) + "01", to: today, per: 1 }),
    listAccounts(ctx, { activeOnly: true }),
    sql`select id, name, is_active, (select count(*)::int from account_entries e where e.income_category_id = c.id and e.voided_at is null) as used from income_categories c order by name`,
  ]);
  const manage = can(ctx.user, "accounts.manage");
  const options = accounts.filter((a) => a.branch_id === null || a.branch_id === ctx.branchId).map((a) => ({ value: a.id, label: a.name }));
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid grid-cols-2 gap-3 sm:w-[28rem]">
            <Stat label="This month" value={<M v={month.money_in} />} icon={HandCoins} tone="success" />
            <Stat label="In this list" value={<M v={r.money_in} />} />
          </div>
          {manage && (
            <EntityForm title="Record other income" description="Money in that is not a sale, for example commission or rent received." endpoint="/api/v1/finance/vouchers" hidden={{ kind: "other_income" }}
              successMessage="Income recorded" submitLabel="Save" initial={{ entry_date: today, account_id: options[0]?.value }}
              fields={[
                { name: "income_category_id", label: "Type of income", type: "select", required: true, options: cats.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name })) },
                { name: "account_id", label: "Received into", type: "select", required: true, options },
                { name: "amount", label: "Amount", type: "number", step: "any", required: true },
                { name: "entry_date", label: "Date", type: "date", required: true },
                { name: "party_name", label: "Received from", placeholder: "e.g. Coca-Cola distributor" },
                { name: "reference", label: "Reference" },
                { name: "note", label: "Note", type: "textarea", full: true },
              ]} trigger={<Button data-testid="income-add"><Plus className="h-4 w-4" />Record income</Button>} />
          )}
        </div>
        <Card>
          <ListControls placeholder="Voucher, name or reference" filters={[{ name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" }]} />
          <VoucherTable rows={r.rows as unknown as VoucherRow[]} canVoid={manage} showCategory empty="No other income recorded" />
          <Pagination page={page} perPage={perPage} total={r.total} basePath="/finance/income" params={sp} />
        </Card>
      </div>
      <ResourceTable resource="income_categories" label="Income type" title="Types of income" rows={cats.map((c) => ({ ...c, used: Number(c.used) }))} canEdit={manage} defaults={{ is_active: true }}
        columns={[{ key: "name", label: "Name" }, { key: "used", label: "Used", align: "right" }, { key: "is_active", label: "Active", type: "bool" }]}
        fields={[{ name: "name", label: "Name", required: true }, { name: "is_active", label: "Active", type: "checkbox" }]} />
    </div>
  );
}
