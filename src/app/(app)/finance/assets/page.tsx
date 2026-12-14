import { Plus, Boxes, TrendingDown, Archive } from "lucide-react";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { businessToday, getSettings } from "@/server/settings";
import { listAccounts, listAssets } from "@/server/services/finance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Stat, Table, Th, Td } from "@/components/ui/misc";
import { EntityForm } from "@/components/shared/entity-form";
import { M, D } from "@/components/shared/fmt";

export const metadata = { title: "Fixed assets" };

const CATEGORIES = ["Equipment", "Furniture & fittings", "Computers & POS hardware", "Vehicles", "Refrigeration", "Building & improvements", "Land", "Other"];

/** v1.7: things the shop owns and uses for years (fridges, shelves, computers, vans), with straight-line depreciation. */
export default async function AssetsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("assets.manage", "accounts.view");
  const sp = await searchParams;
  const today = businessToday(await getSettings());
  const asOf = sp.as_of && /^\d{4}-\d{2}-\d{2}$/.test(sp.as_of) ? sp.as_of : today;
  const [assets, accounts] = await Promise.all([listAssets(ctx, asOf), listAccounts(ctx, { activeOnly: true })]);
  const manage = can(ctx.user, "assets.manage");
  const options = accounts.filter((a) => a.branch_id === null || a.branch_id === ctx.branchId).map((a) => ({ value: a.id, label: a.name }));
  const active = assets.filter((a) => a.status === "active");
  const sum = (k: "cost" | "accumulated" | "book_value") => active.reduce((x, a) => x + a[k], 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-3 gap-3 lg:w-[42rem]">
          <Stat label="Cost of assets in use" value={<M v={sum("cost")} />} icon={Boxes} sub={`${active.length} asset${active.length === 1 ? "" : "s"}`} />
          <Stat label="Depreciation so far" value={<M v={sum("accumulated")} />} icon={TrendingDown} tone="warning" />
          <Stat label="Book value" value={<M v={sum("book_value")} />} tone="success" sub={<>on <D v={asOf} /></>} />
        </div>
        {manage && (
          <EntityForm title="Add fixed asset" description="Something the shop uses for more than a year. Its cost is spread over its useful life (straight line, by month)." endpoint="/api/v1/finance/assets"
            successMessage="Asset added" submitLabel="Save" initial={{ purchase_date: today, category: "Equipment", salvage_value: 0, useful_life_months: 60 }}
            fields={[
              { name: "name", label: "Name", required: true, placeholder: "e.g. 2-door chiller", full: true },
              { name: "category", label: "Category", type: "select", required: true, options: CATEGORIES.map((c) => ({ value: c, label: c })) },
              { name: "serial_no", label: "Serial / tag no." },
              { name: "purchase_date", label: "Bought on", type: "date", required: true },
              { name: "cost", label: "Cost", type: "number", step: "any", required: true },
              { name: "useful_life_months", label: "Useful life (months)", type: "number", hint: "60 = 5 years. Empty = not depreciated (land)." },
              { name: "salvage_value", label: "Scrap value at the end", type: "number", step: "any" },
              { name: "paid_from_account_id", label: "Paid from", type: "select", emptyOption: "Not paid from an account here", options, hint: "Takes the cost out of that account's cash book.", full: true },
              { name: "note", label: "Note", type: "textarea", full: true },
            ]} trigger={<Button data-testid="asset-add"><Plus className="h-4 w-4" />Add asset</Button>} />
        )}
      </div>
      <Card>
        {assets.length === 0 ? <EmptyState icon={Boxes} title="No fixed assets yet" description="Add fridges, shelves, computers, scales or vehicles the shop owns." /> : (
          <Table>
            <thead><tr><Th>Asset</Th><Th>Bought</Th><Th align="right">Cost</Th><Th align="right">Per month</Th><Th align="right">Depreciation</Th><Th align="right">Book value</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.id} className={a.status === "disposed" ? "opacity-70" : "hover:bg-surface-2/60"}>
                  <Td><span className="font-medium">{a.name}</span><span className="block text-xs text-muted">{[a.category, a.serial_no, a.branch_name].filter(Boolean).join(" · ")}</span></Td>
                  <Td className="whitespace-nowrap"><D v={a.purchase_date} /><span className="block text-xs text-muted">{a.useful_life_months ? `${a.useful_life_months} months` : "Not depreciated"}</span></Td>
                  <Td align="right"><M v={a.cost} /></Td>
                  <Td align="right" className="text-muted">{a.monthly ? <M v={a.monthly} /> : "—"}</Td>
                  <Td align="right"><M v={a.accumulated} /></Td>
                  <Td align="right" className="font-semibold">{a.status === "disposed" ? "—" : <M v={a.book_value} />}</Td>
                  <Td>{a.status === "disposed" ? (
                    <span><Badge icon={false}>Sold / written off</Badge><span className="block text-xs text-muted"><D v={a.disposed_on} /> for <M v={a.disposal_amount ?? 0} /></span>
                      {a.gain !== null && <span className={`block text-xs ${a.gain >= 0 ? "text-success" : "text-danger"}`}>{a.gain >= 0 ? "Gain" : "Loss"} <M v={Math.abs(a.gain)} /></span>}</span>
                  ) : <Badge tone="success" icon={false}>In use</Badge>}</Td>
                  <Td align="right">{manage && a.status === "active" && (
                    <EntityForm title={`Sell or write off ${a.name}`} description={`Book value today: ${a.book_value.toFixed(2)}. Enter 0 to write it off.`} endpoint={`/api/v1/finance/assets/${a.id}/dispose`}
                      successMessage="Asset closed" submitLabel="Save" size="sm" initial={{ disposed_on: today, amount: 0, account_id: options[0]?.value }}
                      fields={[
                        { name: "amount", label: "Sold for", type: "number", step: "any", required: true, full: true },
                        { name: "account_id", label: "Money received into", type: "select", emptyOption: "Nothing received", options, full: true },
                        { name: "disposed_on", label: "Date", type: "date", required: true, full: true },
                        { name: "note", label: "Note", type: "textarea", full: true },
                      ]} trigger={<Button variant="ghost" size="sm"><Archive className="h-4 w-4" />Sell / write off</Button>} />
                  )}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
