import Link from "next/link";
import { redirect } from "next/navigation";
import { Banknote, Landmark, Smartphone, ArrowLeftRight, Plus, Pencil, BookOpen, AlertTriangle, FileCheck2 } from "lucide-react";
import { sql } from "@/server/db";
import { pageUser, pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { businessToday, getSettings } from "@/server/settings";
import { listAccounts, listCheques, methodAccounts } from "@/server/services/finance";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Stat } from "@/components/ui/misc";
import { EntityForm, type FieldDef } from "@/components/shared/entity-form";
import { M, D } from "@/components/shared/fmt";
import { MethodAccounts } from "./method-accounts";

export const metadata = { title: "Cash & bank" };

const ICON = { cash: Banknote, bank: Landmark, wallet: Smartphone } as const;

export default async function AccountsPage() {
  const u = await pageUser("accounts.view", "cheques.manage", "assets.manage");
  if (!can(u, "accounts.view")) redirect(can(u, "cheques.manage") ? "/finance/cheques" : "/finance/assets");
  const ctx = await pageCtx("accounts.view");
  const s = await getSettings();
  const today = businessToday(s);
  const [accounts, mapping, cheques, branches] = await Promise.all([
    listAccounts(ctx), methodAccounts(ctx), listCheques(ctx, { status: "open", per: 1 }),
    sql`select id, name from branches where deleted_at is null and is_active order by name`,
  ]);
  const manage = can(ctx.user, "accounts.manage");
  const active = accounts.filter((a) => a.is_active);
  const total = (t: string) => active.filter((a) => a.type === t).reduce((x, a) => x + a.balance, 0);
  const unlinked = mapping.methods.filter((m) => m.is_active && !m.account_id);
  const accountFields = (isNew: boolean): FieldDef[] => [
    { name: "name", label: "Name", required: true, placeholder: "e.g. QNB current account" },
    { name: "type", label: "Type", type: "select", required: true, options: [{ value: "cash", label: "Cash" }, { value: "bank", label: "Bank" }, { value: "wallet", label: "Mobile wallet" }] },
    { name: "bank_name", label: "Bank", placeholder: "Bank accounts only" },
    { name: "account_no", label: "Account number" },
    { name: "branch_id", label: "Branch", type: "select", emptyOption: "All branches (shared)", options: branches.map((b) => ({ value: b.id, label: b.name })) },
    { name: "opening_balance", label: "Opening balance", type: "number", step: "any", hint: "The money in the account on the start date." },
    { name: "opening_date", label: "Start date", type: "date", hint: isNew ? "Leave empty to count every payment already recorded." : "Movements before this date are not counted." },
    { name: "is_active", label: "Active", type: "checkbox" },
    { name: "note", label: "Note", type: "textarea", full: true },
  ];
  const options = active.map((a) => ({ value: a.id, label: `${a.name}${a.branch_name ? ` · ${a.branch_name}` : ""}` }));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cash in hand" value={<M v={total("cash")} />} icon={Banknote} tone="success" />
        <Stat label="In the bank" value={<M v={total("bank")} />} icon={Landmark} tone="info" />
        <Stat label="Mobile wallets" value={<M v={total("wallet")} />} icon={Smartphone} tone="brand" />
        <Stat label="Cheques to collect" value={<M v={cheques.summary.received_open} />} icon={FileCheck2} tone={cheques.summary.overdue ? "warning" : "brand"} href="/finance/cheques?status=open&direction=received"
          sub={cheques.summary.overdue ? `${cheques.summary.overdue} past due date` : `${cheques.summary.received_count} not cleared yet`} />
      </div>

      {unlinked.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <p><span className="font-medium">Not in any cash book: </span>{unlinked.map((m) => m.name).join(", ")}. Choose an account for {unlinked.length === 1 ? "it" : "them"} under Where payments go.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Accounts</h2>
        {manage && (
          <div className="flex flex-wrap gap-2">
            <EntityForm title="Move money between accounts" description="For example, bank the day's cash, or take change from the bank." endpoint="/api/v1/finance/transfers" successMessage="Money moved"
              initial={{ entry_date: today, from_account_id: active.find((a) => a.type === "cash")?.id, to_account_id: active.find((a) => a.type === "bank")?.id }}
              fields={[
                { name: "from_account_id", label: "From", type: "select", required: true, options },
                { name: "to_account_id", label: "To", type: "select", required: true, options },
                { name: "amount", label: "Amount", type: "number", step: "any", required: true },
                { name: "entry_date", label: "Date", type: "date", required: true },
                { name: "reference", label: "Reference", placeholder: "Deposit slip no." },
                { name: "note", label: "Note", type: "textarea", full: true },
              ]} trigger={<Button variant="outline" data-testid="finance-transfer"><ArrowLeftRight className="h-4 w-4" />Move money</Button>} />
            <EntityForm title="Add account" endpoint="/api/v1/resources/money_accounts" successMessage="Account added" initial={{ type: "bank", is_active: true, opening_balance: 0 }}
              fields={accountFields(true)} trigger={<Button><Plus className="h-4 w-4" />Add account</Button>} />
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="finance-accounts">
        {accounts.map((a) => {
          const Icon = ICON[a.type];
          return (
            <Card key={a.id} className={a.is_active ? "" : "opacity-60"}>
              <CardBody className="space-y-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted"><Icon className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{a.name}</p>
                    <p className="truncate text-xs text-muted">{[a.type === "bank" ? a.bank_name || "Bank" : a.type === "cash" ? "Cash" : "Mobile wallet", a.account_no, a.branch_name ?? "All branches"].filter(Boolean).join(" · ")}</p>
                  </div>
                  {!a.is_active && <Badge icon={false}>Off</Badge>}
                  {manage && (
                    <EntityForm title={`Edit ${a.name}`} endpoint="/api/v1/resources/money_accounts" id={a.id} successMessage="Account saved" fields={accountFields(false)}
                      initial={{ ...a, branch_id: a.branch_id ?? "", opening_date: a.opening_date ?? "" }}
                      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${a.name}`}><Pencil className="h-4 w-4" /></Button>} />
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted">Balance</p>
                  <p className={`num text-2xl font-bold tracking-tight ${a.balance < 0 ? "text-danger" : ""}`}><M v={a.balance} /></p>
                </div>
                <div className="flex items-center justify-between border-t border-line pt-3 text-xs text-muted">
                  <span>{a.last_date ? <>Last movement <D v={a.last_date} /></> : "No movements yet"}</span>
                  <Link href={`/finance/cash-book?account=${a.id}`} className="inline-flex items-center gap-1 font-medium text-brand hover:underline"><BookOpen className="h-3.5 w-3.5" />Cash book</Link>
                </div>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader title="Where payments go" description="Each way of paying puts its money into one account. Sales, payments on account, refunds, supplier payments and expenses then appear in that account's cash book by themselves. Customer credit (on account) is not money and is left out." />
        <CardBody>
          <MethodAccounts canEdit={manage} methods={mapping.methods} overrides={mapping.overrides} accounts={accounts.map((a) => ({ id: a.id, name: a.name, is_active: a.is_active, branch_id: a.branch_id }))}
            branches={branches.map((b) => ({ id: Number(b.id), name: b.name as string }))} />
        </CardBody>
      </Card>
    </div>
  );
}
