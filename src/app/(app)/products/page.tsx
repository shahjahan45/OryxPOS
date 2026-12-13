import Link from "next/link";
import { Package, Plus, Tags } from "lucide-react";
import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader, EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ListControls } from "@/components/shared/list-controls";
import { Pagination, pageParams } from "@/components/shared/pagination";
import { EntityForm } from "@/components/shared/entity-form";
import { M } from "@/components/shared/fmt";
import { formatQty } from "@/lib/format";
import { productFormFields } from "./options";

export const metadata = { title: "Products" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageCtx("products.view");
  const sp = await searchParams;
  const { page, perPage, offset } = pageParams(sp);
  const canCost = can(ctx.user, "products.view_cost");
  const canManage = can(ctx.user, "products.manage");
  const q = sp.q?.trim() ?? "";
  const like = `%${q}%`;
  const status = sp.status ?? "";
  const where = sql`
    ${status === "deleted" ? sql`p.deleted_at is not null` : sql`p.deleted_at is null`}
    ${status === "active" ? sql`and p.is_active` : status === "inactive" ? sql`and not p.is_active` : sql``}
    ${q ? sql`and (p.name ilike ${like} or p.sku ilike ${like} or p.barcode = ${q})` : sql``}
    ${sp.category ? sql`and (p.category_id = ${Number(sp.category)} or p.category_id in (select id from categories where parent_id = ${Number(sp.category)}))` : sql``}
    ${sp.brand ? sql`and p.brand_id = ${Number(sp.brand)}` : sql``}
    ${sp.stock === "low" ? sql`and p.track_stock and coalesce(sl.quantity,0) > 0 and coalesce(sl.quantity,0) <= p.min_stock` : sp.stock === "out" ? sql`and p.track_stock and coalesce(sl.quantity,0) <= 0` : sql``}`;
  const [rows, [{ total }], cats, brands, fields] = await Promise.all([
    sql`select p.id, p.name, p.sku, p.barcode, p.selling_price, p.cost_price, p.is_active, p.track_stock, p.min_stock, p.deleted_at,
          c.name as category, b.name as brand, u.short_name as unit, p.has_variants, p.track_batches,
          case when p.has_variants then (select coalesce(sum(vl.quantity),0) from products v join stock_levels vl on vl.product_id = v.id and vl.branch_id = ${ctx.branchId} where v.parent_id = p.id and v.deleted_at is null)
            else coalesce(sl.quantity,0) end as stock,
          (select count(*)::int from products v where v.parent_id = p.id and v.deleted_at is null) as variant_count
        from products p left join categories c on c.id = p.category_id left join brands b on b.id = p.brand_id left join units u on u.id = p.unit_id
        left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId}
        where ${where} order by p.name limit ${perPage} offset ${offset}`,
    sql`select count(*)::int as total from products p left join stock_levels sl on sl.product_id = p.id and sl.branch_id = ${ctx.branchId} where ${where}`,
    sql`select id, name from categories where deleted_at is null order by name`,
    sql`select id, name from brands where deleted_at is null order by name`,
    canManage ? productFormFields(canCost, true) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title="Products" description="Catalogue, prices and stock in the current branch."
        actions={<>
          <LinkButton href="/products/catalog" variant="outline"><Tags className="h-4 w-4" />Categories, brands & units</LinkButton>
          {canManage && <EntityForm title="New product" endpoint="/api/v1/products" fields={fields} size="lg" initial={{ track_stock: true, is_active: true }}
            trigger={<Button><Plus className="h-4 w-4" />New product</Button>} successMessage="Product created" />}
        </>} />
      <Card>
        <ListControls placeholder="Search name, SKU or scan barcode" filters={[
          { name: "category", label: "Category", type: "select", options: cats.map((c) => ({ value: String(c.id), label: c.name })) },
          { name: "brand", label: "Brand", type: "select", options: brands.map((c) => ({ value: String(c.id), label: c.name })) },
          { name: "stock", label: "Stock", type: "select", options: [{ value: "low", label: "Low stock" }, { value: "out", label: "Out of stock" }] },
          { name: "status", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "deleted", label: "Deleted" }] },
        ]} />
        {rows.length === 0 ? (
          <EmptyState icon={Package} title={q || Object.keys(sp).length ? "No products match these filters" : "No products yet"} description="Add products to start selling." />
        ) : (
          <Table>
            <thead><tr><Th>Product</Th><Th>Category</Th><Th>Barcode</Th>{canCost && <Th align="right">Cost</Th>}<Th align="right">Price</Th><Th align="right">Stock</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const low = !p.has_variants && p.track_stock && Number(p.stock) > 0 && Number(p.stock) <= Number(p.min_stock);
                const out = !p.has_variants && p.track_stock && Number(p.stock) <= 0;
                return (
                  <tr key={p.id} className="hover:bg-surface-2/60">
                    <Td><Link href={`/products/${p.id}`} className="font-medium text-ink hover:text-brand hover:underline">{p.name}</Link><div className="text-xs text-muted">{p.sku}{p.brand ? ` · ${p.brand}` : ""}{p.has_variants ? ` · ${p.variant_count} variants` : ""}{p.track_batches ? " · batches" : ""}</div></Td>
                    <Td className="text-muted">{p.category ?? "—"}</Td>
                    <Td className="font-mono text-xs text-muted">{p.barcode ?? "—"}</Td>
                    {canCost && <Td align="right"><M v={p.cost_price} /></Td>}
                    <Td align="right" className="font-medium"><M v={p.selling_price} /></Td>
                    <Td align="right">{p.has_variants ? <span className="num">{formatQty(p.stock)} <span className="text-xs text-muted">total</span></span> : p.track_stock ? <span className={out ? "text-danger font-medium" : low ? "text-warning font-medium" : ""}>{formatQty(p.stock)} {p.unit}</span> : <span className="text-muted">n/a</span>}</Td>
                    <Td>{p.deleted_at ? <Badge tone="neutral">Deleted</Badge> : !p.is_active ? <Badge tone="neutral">Inactive</Badge> : out ? <Badge tone="danger">Out of stock</Badge> : low ? <Badge tone="warning">Low stock</Badge> : <Badge tone="success">Active</Badge>}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <Pagination page={page} perPage={perPage} total={total} basePath="/products" params={sp} />
      </Card>
    </>
  );
}
