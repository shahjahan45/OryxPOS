import { notFound } from "next/navigation";
import Link from "next/link";
import { Pencil, Trash2, RotateCcw, Tag } from "lucide-react";
import { getSettings, businessToday } from "@/server/settings";
import { LinkButton } from "@/components/ui/button";
import { VariantGenerator } from "./variant-generator";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, Table, Th, Td } from "@/components/ui/misc";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EntityForm } from "@/components/shared/entity-form";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { M, DT } from "@/components/shared/fmt";
import { formatQty, titleCase } from "@/lib/format";
import { productFormFields } from "../options";
import { BarcodeSvg } from "@/components/shared/barcode";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageCtx("products.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const canCost = can(ctx.user, "products.view_cost");
  const canManage = can(ctx.user, "products.manage");
  const [p] = await sql`select p.*, pp.name as parent_name, c.name as category, b.name as brand, u.name as unit_name, u.short_name as unit, t.name as tax_name, t.rate as tax_rate
    from products p left join categories c on c.id = p.category_id left join brands b on b.id = p.brand_id left join units u on u.id = p.unit_id
    left join tax_rates t on t.id = p.tax_rate_id left join products pp on pp.id = p.parent_id where p.id = ${id}`;
  if (!p) notFound();
  // v1.7: prices at the other price levels (Family, Wholesale…)
  const levelPrices = await sql<{ id: number; name: string; price: number | null }[]>`select l.id, l.name, pp.price from price_levels l
    left join product_prices pp on pp.price_level_id = l.id and pp.product_id = ${id} where l.is_active and not l.is_default order by l.sort_order, l.id`;
  for (const l of levelPrices) p[`price_level_${l.id}`] = l.price === null ? "" : Number(l.price);
  const kind = p.has_variants ? "parent" : p.parent_id ? "variant" : "product";
  const settings = await getSettings();
  const today = businessToday(settings);
  const branchList = sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0]);
  const [variants, batches] = await Promise.all([
    p.has_variants ? sql`select v.id, v.name, v.variant_label, v.sku, v.barcode, v.selling_price, v.is_active, v.deleted_at,
        (select coalesce(sum(quantity),0) from stock_levels where product_id = v.id and branch_id in ${branchList}) as stock
      from products v where v.parent_id = ${id} and v.deleted_at is null order by v.id` : Promise.resolve([]),
    p.track_batches ? sql`select pb.id, pb.batch_no, to_char(pb.mfg_date, 'YYYY-MM-DD') as mfg, to_char(pb.expiry_date, 'YYYY-MM-DD') as expiry, pb.quantity, b.name as branch,
        (pb.expiry_date - ${today}::date) as days_left
      from product_batches pb join branches b on b.id = pb.branch_id where pb.product_id = ${id} and pb.branch_id in ${branchList} and pb.quantity <> 0
      order by pb.expiry_date nulls last, pb.id` : Promise.resolve([]),
  ]);
  const nearDays = settings.inventory.near_expiry_days ?? 30;
  const [stock, history, moves, fields] = await Promise.all([
    sql`select b.name, coalesce(sl.quantity,0) as qty from branches b left join stock_levels sl on sl.branch_id = b.id and sl.product_id = ${id}
        where b.deleted_at is null and b.id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])} order by b.id`,
    sql`select h.*, u.name as user_name from price_history h left join users u on u.id = h.changed_by where product_id = ${id} order by h.created_at desc limit 20`,
    sql`select m.*, b.name as branch, u.name as user_name from stock_movements m join branches b on b.id = m.branch_id left join users u on u.id = m.user_id
        where m.product_id = ${id} and m.branch_id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])} order by m.created_at desc, m.id desc limit 30`,
    canManage ? productFormFields(canCost, false, kind) : Promise.resolve([]),
  ]);
  const margin = Number(p.selling_price) > 0 ? ((Number(p.selling_price) - Number(p.cost_price)) / Number(p.selling_price)) * 100 : 0;

  return (
    <>
      <PageHeader title={p.name} crumbs={[{ label: "Products", href: "/products" }, { label: p.sku }]}
        description={<span className="flex flex-wrap items-center gap-2">{p.deleted_at ? <Badge tone="neutral">Deleted</Badge> : p.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}<span>{p.category ?? "Uncategorised"}{p.brand ? ` · ${p.brand}` : ""}</span>{p.parent_id && <span>· Variant of <Link href={`/products/${p.parent_id}`} className="text-brand hover:underline">{p.parent_name}</Link></span>}{p.has_variants && <Badge tone="brand" icon={false}>{variants.length} variants</Badge>}{p.track_batches && <Badge tone="info" icon={false}>Batches &amp; expiry</Badge>}</span>}
        actions={canManage && (p.deleted_at ? (
          <ConfirmAction trigger={<Button variant="outline"><RotateCcw className="h-4 w-4" />Restore</Button>} title="Restore product" message="The product becomes available again." endpoint={`/api/v1/products/${id}/restore`} destructive={false} confirmLabel="Restore" successMessage="Product restored" />
        ) : (<>
          <ConfirmAction trigger={<Button variant="outline"><Trash2 className="h-4 w-4" />Delete</Button>} title="Delete product" message="The product is hidden from the catalogue and POS. Its sales and stock history are kept, and it can be restored." endpoint={`/api/v1/products/${id}`} method="DELETE" confirmLabel="Delete" successMessage="Product deleted" redirectTo="/products" />
          {!p.has_variants && <LinkButton variant="outline" href={`/print/labels?items=${id}:${p.track_stock ? Math.max(1, Math.min(200, Math.round(Number(stock.reduce((a, s) => a + Number(s.qty), 0)) || 1))) : 1}`} target="_blank"><Tag className="h-4 w-4" />Print labels</LinkButton>}
          <EntityForm title={kind === "variant" ? "Edit variant" : kind === "parent" ? "Edit product (with variants)" : "Edit product"} endpoint="/api/v1/products" id={id} fields={fields} size="lg" initial={p}
            hidden={kind === "variant" ? { name: p.name, parent_id: p.parent_id } : kind === "parent" ? { has_variants: true, track_stock: false } : undefined} trigger={<Button><Pencil className="h-4 w-4" />Edit</Button>} />
        </>))} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Details" />
          <CardBody>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              {[
                ["SKU", p.sku], ["Barcode", p.barcode ?? "—"], ["Unit", p.unit_name ? `${p.unit_name} (${p.unit})` : "—"],
                ["Selling price", <M key="sp" v={p.selling_price} className="font-semibold" />],
                ...levelPrices.map((l) => [`${l.name} price`, l.price === null ? <span key={l.id} className="text-muted">Same as selling price</span> : <M key={l.id} v={l.price} />]),
                ...(canCost ? [["Cost price", <M key="cp" v={p.cost_price} />], ["Margin", `${margin.toFixed(1)}%`]] : []),
                ["Tax", p.tax_name ? `${p.tax_name} (${Number(p.tax_rate)}%)` : "No tax"], ["Minimum stock", formatQty(p.min_stock)], ["Stock tracking", p.track_stock ? "Yes" : "No"],
              ].map(([k, v], i) => (
                <div key={i}><dt className="text-xs text-muted">{k}</dt><dd className="mt-0.5 text-sm">{v}</dd></div>
              ))}
            </dl>
            {p.description && <p className="mt-5 border-t border-line pt-4 text-sm text-muted">{p.description}</p>}
            {p.barcode && <div className="mt-5 border-t border-line pt-4"><BarcodeSvg value={p.barcode} /></div>}
          </CardBody>
        </Card>
        {p.has_variants && (
          <Card className="lg:col-span-3">
            <CardHeader title="Variants" description="Each variant is sold, stocked and priced on its own. This parent is not sold." action={canManage && !p.deleted_at && <VariantGenerator productId={id} defaultPrice={Number(p.selling_price)} />} />
            {variants.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No variants yet. Use “Add variants” to create them.</p> : (
              <Table>
                <thead><tr><Th>Variant</Th><Th>SKU</Th><Th>Barcode</Th><Th align="right">Price</Th><Th align="right">Stock (your branches)</Th><Th>Status</Th></tr></thead>
                <tbody>{variants.map((v) => (
                  <tr key={v.id} className="hover:bg-surface-2/60">
                    <Td><Link href={`/products/${v.id}`} className="font-medium hover:text-brand hover:underline">{v.variant_label}</Link></Td>
                    <Td className="font-mono text-xs">{v.sku}</Td><Td className="font-mono text-xs text-muted">{v.barcode ?? "—"}</Td>
                    <Td align="right"><M v={v.selling_price} /></Td><Td align="right" className="num">{formatQty(v.stock)}</Td>
                    <Td>{v.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}</Td>
                  </tr>
                ))}</tbody>
              </Table>
            )}
          </Card>
        )}
        {p.track_batches && (
          <Card className="lg:col-span-3">
            <CardHeader title="Batches" description={`Sold first-expiry-first-out. Expired batches cannot be sold; write them off with a stock adjustment (reason: Expired). Warning ${nearDays} days before expiry.`} />
            {batches.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No batch stock in your branches.</p> : (
              <Table>
                <thead><tr><Th>Batch</Th><Th>Branch</Th><Th>Manufactured</Th><Th>Expires</Th><Th align="right">Qty</Th><Th>Status</Th></tr></thead>
                <tbody>{batches.map((b) => {
                  const d = b.days_left == null ? null : Number(b.days_left);
                  return (
                    <tr key={b.id}><Td className="font-mono text-xs">{b.batch_no}</Td><Td>{b.branch}</Td><Td>{b.mfg ?? "—"}</Td><Td>{b.expiry ?? "—"}</Td>
                      <Td align="right" className="num">{formatQty(b.quantity)}</Td>
                      <Td>{d == null ? <Badge tone="neutral" icon={false}>No expiry</Badge> : d < 0 ? <Badge tone="danger">Expired {-d} d ago</Badge> : d <= nearDays ? <Badge tone="warning">{d === 0 ? "Expires today" : `${d} days left`}</Badge> : <Badge tone="success">{d} days left</Badge>}</Td></tr>
                  );
                })}</tbody>
              </Table>
            )}
          </Card>
        )}
        <Card>
          <CardHeader title="Stock by branch" />
          <ul className="divide-y divide-line">
            {stock.map((s) => (
              <li key={s.name} className="flex items-center justify-between px-5 py-3 text-sm"><span>{s.name}</span><span className="num font-medium">{p.track_stock ? `${formatQty(s.qty)} ${p.unit ?? ""}` : "n/a"}</span></li>
            ))}
          </ul>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Stock movements" description="Latest 30 entries from the inventory ledger" />
          <Table>
            <thead><tr><Th>Date</Th><Th>Branch</Th><Th>Type</Th><Th align="right">Change</Th><Th align="right">After</Th><Th>User</Th></tr></thead>
            <tbody>
              {moves.length === 0 && <tr><Td colSpan={6} className="py-8 text-center text-muted">No stock movements yet.</Td></tr>}
              {moves.map((m) => (
                <tr key={m.id}><Td><DT v={m.created_at} /></Td><Td>{m.branch}</Td><Td><Badge tone={Number(m.qty_change) > 0 ? "success" : "neutral"} icon={false}>{titleCase(m.type)}</Badge></Td>
                  <Td align="right" className={Number(m.qty_change) > 0 ? "text-success" : "text-danger"}>{Number(m.qty_change) > 0 ? "+" : ""}{formatQty(m.qty_change)}</Td><Td align="right">{formatQty(m.qty_after)}</Td><Td className="text-muted">{m.user_name ?? "—"}</Td></tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title="Price history" />
          <ul className="divide-y divide-line text-sm">
            {history.map((h) => (
              <li key={h.id} className="px-5 py-3">
                <div className="flex justify-between"><span className="text-muted"><DT v={h.created_at} /></span><Badge tone="neutral" icon={false}>{h.source}</Badge></div>
                <div className="mt-1">Price: {h.old_price != null && <><M v={h.old_price} /> → </>}<M v={h.new_price} className="font-medium" /></div>
                {canCost && <div className="text-muted">Cost: {h.old_cost != null && <><M v={h.old_cost} /> → </>}<M v={h.new_cost} /></div>}
                {h.user_name && <div className="text-xs text-muted">by {h.user_name}</div>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
