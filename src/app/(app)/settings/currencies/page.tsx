import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { listCurrencies } from "@/server/services/currencies";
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
  const [rows, history, [txn]] = await Promise.all([
    listCurrencies(),
    sql`select h.code, h.rate, h.changed_at, u.name as user_name from currency_rate_history h left join users u on u.id = h.changed_by order by h.changed_at desc limit 30`,
    sql`select (select count(*) from sales) + (select count(*) from purchases) + (select count(*) from expenses) + (select count(*) from register_sessions) as n`,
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
      <Card>
        <CardHeader title="Rate history" description="Every rate change, newest first. Each payment also stores the rate it used." />
        {history.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No rates recorded yet.</p> : (
          <Table>
            <thead><tr><Th>When</Th><Th>Currency</Th><Th align="right">Rate</Th><Th>Changed by</Th></tr></thead>
            <tbody>{history.map((h, i) => <tr key={i}><Td><DT v={h.changed_at} /></Td><Td className="font-mono">{h.code}</Td><Td align="right" className="num">{Number(h.rate)}</Td><Td>{h.user_name ?? "—"}</Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
