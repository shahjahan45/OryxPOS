import { ArrowDownToLine, ArrowUpFromLine, UserRound } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { businessToday, getSettings } from "@/server/settings";
import { listAccounts, listVouchers } from "@/server/services/finance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/misc";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { EntityForm, type FieldDef } from "@/components/shared/entity-form";
import { M } from "@/components/shared/fmt";
import { VoucherTable, type VoucherRow } from "../voucher-table";

export const metadata = { title: "Owner capital" };

/** v1.7: the owner's money: capital put into the business and drawings taken out. */
export default async function OwnerPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("accounts.view");
  const sp = await searchParams;
  const { page, perPage } = pageParams(sp);
  const today = businessToday(await getSettings());
  const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const kinds = sp.type === "capital" ? ["owner_capital"] : sp.type === "drawing" ? ["owner_drawing"] : ["owner_capital", "owner_drawing"];
  const [r, all, accounts] = await Promise.all([
    listVouchers(ctx, { kinds, from: valid(sp.from), to: valid(sp.to), q: sp.q, page, per: perPage }),
    listVouchers(ctx, { kinds: ["owner_capital", "owner_drawing"], per: 1 }),
    listAccounts(ctx, { activeOnly: true }),
  ]);
  const manage = can(ctx.user, "accounts.manage");
  const options = accounts.filter((a) => a.branch_id === null || a.branch_id === ctx.branchId).map((a) => ({ value: a.id, label: a.name }));
  const fields = (verb: string): FieldDef[] => [
    { name: "account_id", label: verb, type: "select", required: true, options },
    { name: "amount", label: "Amount", type: "number", step: "any", required: true },
    { name: "entry_date", label: "Date", type: "date", required: true },
    { name: "party_name", label: "Owner / partner", placeholder: "Name" },
    { name: "reference", label: "Reference" },
    { name: "note", label: "Note", type: "textarea", full: true },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-3 gap-3 lg:w-[42rem]">
          <Stat label="Capital put in" value={<M v={all.money_in} />} icon={ArrowDownToLine} tone="success" />
          <Stat label="Drawings taken" value={<M v={all.money_out} />} icon={ArrowUpFromLine} tone="warning" />
          <Stat label="Net owner's money" value={<M v={all.money_in - all.money_out} />} icon={UserRound} />
        </div>
        {manage && (
          <div className="flex gap-2">
            <EntityForm title="Owner puts money in" endpoint="/api/v1/finance/vouchers" hidden={{ kind: "owner_capital" }} successMessage="Capital recorded" submitLabel="Save"
              initial={{ entry_date: today, account_id: options[0]?.value }} fields={fields("Paid into")}
              trigger={<Button data-testid="owner-capital"><ArrowDownToLine className="h-4 w-4" />Capital in</Button>} />
            <EntityForm title="Owner takes money out" description="Money the owner takes for personal use. It is not an expense of the shop." endpoint="/api/v1/finance/vouchers" hidden={{ kind: "owner_drawing" }}
              successMessage="Drawings recorded" submitLabel="Save" initial={{ entry_date: today, account_id: options[0]?.value }} fields={fields("Taken from")}
              trigger={<Button variant="outline"><ArrowUpFromLine className="h-4 w-4" />Drawings</Button>} />
          </div>
        )}
      </div>
      <Card>
        <ListControls placeholder="Voucher, name or reference" filters={[
          { name: "type", label: "Type", type: "select", options: [{ value: "capital", label: "Capital in" }, { value: "drawing", label: "Drawings" }] },
          { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
        ]} />
        <VoucherTable rows={r.rows as unknown as VoucherRow[]} canVoid={manage} empty="No capital or drawings recorded" />
        <Pagination page={page} perPage={perPage} total={r.total} basePath="/finance/owner" params={sp} />
      </Card>
    </div>
  );
}
