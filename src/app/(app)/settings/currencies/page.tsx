import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { FX_ATTRIBUTION, fxRuns, listCurrencies } from "@/server/services/currencies";
import { Badge } from "@/components/ui/badge";
import { SettingsForm } from "../settings-form";
import { UpdateRatesButton } from "./update-rates";
import { ResourceTable } from "@/components/shared/resource-table";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Th, Td } from "@/components/ui/misc";
import { DT } from "@/components/shared/fmt";
import { MainCurrencyCard } from "./main-currency";

export const metadata = { title: "Currencies" };

export default async function CurrenciesPage() {
  const ctx = await pageCtx("settings.view");
  const s = await getSettings();
  const edit = can(ctx.user, "settings.manage");
  const [rows, history, [txn], runs, conversions] = await Promise.all([
    listCurrencies(),
    sql`select h.code, h.rate, h.changed_at, h.source, u.name as user_name from currency_rate_history h left join users u on u.id = h.changed_by order by h.changed_at desc, h.id desc limit 30`,
    sql`select (select count(*) from sales) + (select count(*) from purchases) + (select count(*) from expenses) + (select count(*) from register_sessions) as n`,
    fxRuns(5),
    // every amount converted between currencies, with the rate stored at the time (never recalculated)
    sql`select * from (
        select 'Sale' as kind, s.invoice_no as ref, s.currency_code as code, s.doc_grand_total as foreign_amount, s.fx_rate as rate, s.grand_total as main_amount, s.created_at as at, b.name as branch
          from sales s join branches b on b.id = s.branch_id where s.currency_code is not null
        union all
        select 'Payment', s.invoice_no, p.currency_code, p.foreign_amount, p.fx_rate, p.amount, p.created_at, b.name
          from sale_payments p join sales s on s.id = p.sale_id join branches b on b.id = s.branch_id
          where p.currency_code is not null and p.currency_code is distinct from s.currency_code
        union all
        select 'Expense', e.ref_no, e.currency_code, e.foreign_amount, e.fx_rate, e.amount, e.created_at, b.name
          from expenses e join branches b on b.id = e.branch_id where e.currency_code is not null
      ) x order by at desc limit 15`,
  ]);
  const main = s.currency.code.toUpperCase();
  return (
    <div className="grid gap-5">
      <MainCurrencyCard main={main} mainFmt={s.currency} canEdit={edit} locked={Number(txn.n) > 0}
        currencies={rows.map((r) => ({ code: r.code, name: r.name, symbol: r.symbol, decimals: Number(r.decimals), rate: Number(r.rate), symbol_position: r.symbol_position, is_active: r.is_active }))} />
      <ResourceTable resource="currencies" endpointBase="/api/v1/currencies" idKey="code" label="Currency" title="Accepted currencies"
        description={`Active currencies can be chosen as the bill currency at the POS and accepted as payment. Everything is also booked in ${main}; the rate is how many ${main} one unit is worth. Update rates as they change.`}
        rows={rows.map((r) => ({ ...r, id: r.code, rate: Number(r.rate), decimals: Number(r.decimals), per_main: Number(r.rate) > 0 ? Number((1 / Number(r.rate)).toFixed(4)) : 0 }))} canEdit={edit}
        columns={[
          { key: "code", label: "Code" }, { key: "name", label: "Name" }, { key: "symbol", label: "Symbol" },
          { key: "rate", label: `Rate (${main} per unit)`, align: "right" }, { key: "per_main", label: `Per 1 ${main}`, align: "right" }, { key: "is_active", label: "Active", type: "bool" },
        ]}
        fields={[
          { name: "code", label: "ISO code", required: true, placeholder: "EUR", hint: "Cannot be changed later" },
          { name: "name", label: "Name", required: true, placeholder: "Euro" },
          { name: "symbol", label: "Symbol", required: true, placeholder: "€" },
          { name: "decimals", label: "Decimal places", type: "select", options: [0, 1, 2, 3].map((n) => ({ value: n, label: String(n) })) },
          { name: "symbol_position", label: "Symbol position", type: "select", options: [{ value: "before", label: "Before amount (Rs 100)" }, { value: "after", label: "After amount (100 AED)" }] },
          { name: "rate", label: `Rate: ${main} for 1 unit`, type: "number", step: "any", required: true, hint: `e.g. 1.08 means 1 unit = 1.08 ${main}` },
          { name: "is_active", label: "Accept at the POS", type: "checkbox" },
        ]}
        defaults={{ decimals: 2, is_active: true, symbol_position: "before" }} />
      <SettingsForm group="exchange_rates" title="Automatic exchange rates"
        description="Optional. Once a day OryxPOS can fetch the latest rates for your currencies from ExchangeRate-API (free, no account needed; the computer needs internet). Rates you type by hand always work. Past sales and expenses keep the rate they used."
        canEdit={edit} initial={s.exchange_rates as never}
        fields={[
          { name: "auto_update", label: "Update rates automatically", type: "checkbox", hint: "Runs in the background while the POS or dashboard is in use; nobody has to wait for it." },
          { name: "interval_hours", label: "Update every (hours)", type: "number", step: "1", hint: "The service publishes new rates once a day." },
          { name: "max_change_percent", label: "Safety limit: do not apply a change bigger than (%)", type: "number", step: "0.1", hint: "A bigger jump is reported instead, so you can check it and set it by hand. 0 = no limit." },
        ]} />
      <Card>
        <CardHeader title="Rate updates" description={<>Latest runs of the rates service. <a href={FX_ATTRIBUTION.url} target="_blank" rel="noopener noreferrer" className="text-brand underline-offset-2 hover:underline">{FX_ATTRIBUTION.text}</a>.</>}
          action={edit ? <UpdateRatesButton disabled={rows.length === 0} /> : undefined} />
        {runs.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No automatic updates yet.</p> : (
          <Table>
            <thead><tr><Th>When</Th><Th>Result</Th><Th>Details</Th><Th>Started by</Th></tr></thead>
            <tbody>{runs.map((r) => {
              const up = (r.updated as { code: string }[]) ?? [];
              const sk = ((r.skipped as { code: string; reason: string }[]) ?? []).filter((x) => !x.reason.startsWith("Not offered"));
              return (
                <tr key={r.id}>
                  <Td><DT v={r.started_at} /></Td>
                  <Td><Badge tone={r.status === "success" ? "success" : r.status === "failed" ? "danger" : "warning"}>{r.status === "success" ? "Updated" : r.status === "failed" ? "Failed" : r.status === "running" ? "Running" : "Partly updated"}</Badge></Td>
                  <Td className="max-w-md text-[13px]">{r.error ?? ([up.length ? `Changed: ${up.map((u) => u.code).join(", ")}` : "No change", ...sk.map((x) => `${x.code}: ${x.reason}`)].join(" · "))}</Td>
                  <Td>{r.user_name ?? "Automatic"}</Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Rate history" description="Every rate change, newest first. Each sale, payment and expense also stores the rate it used." />
        {history.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No rates recorded yet.</p> : (
          <Table>
            <thead><tr><Th>When</Th><Th>Currency</Th><Th align="right">Rate</Th><Th>Source</Th><Th>Changed by</Th></tr></thead>
            <tbody>{history.map((h, i) => <tr key={i}><Td><DT v={h.changed_at} /></Td><Td className="font-mono">{h.code}</Td><Td align="right" className="num">{Number(h.rate)}</Td><Td className="text-muted">{h.source === "auto" ? "Rates service" : h.source === "main_change" ? "Main currency change" : "Typed by hand"}</Td><Td>{h.user_name ?? (h.source === "auto" ? "Automatic" : "—")}</Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Recent conversions" description={`Amounts received or paid in another currency and the ${main} amount booked, at the rate stored with each one.`} />
        {conversions.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No foreign-currency sales, payments or expenses yet.</p> : (
          <Table>
            <thead><tr><Th>When</Th><Th>Type</Th><Th>Reference</Th><Th>Branch</Th><Th align="right">Amount</Th><Th align="right">Rate</Th><Th align="right">Booked ({main})</Th></tr></thead>
            <tbody>{conversions.map((c, i) => (
              <tr key={i}><Td><DT v={c.at} /></Td><Td>{c.kind}</Td><Td className="font-mono text-[13px]">{c.ref}</Td><Td className="text-muted">{c.branch}</Td>
                <Td align="right" className="num">{c.code} {Number(c.foreign_amount ?? 0).toFixed(2)}</Td><Td align="right" className="num text-muted">{Number(c.rate ?? 0)}</Td>
                <Td align="right" className="num font-medium">{Number(c.main_amount).toFixed(s.currency.decimals)}</Td></tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
