import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { PageHeader } from "@/components/ui/misc";
import { ResourceTable } from "@/components/shared/resource-table";

export const metadata = { title: "Categories, brands & units" };

export default async function CatalogPage() {
  const ctx = await pageCtx("products.view");
  const canEdit = can(ctx.user, "products.manage");
  const [cats, brands, units] = await Promise.all([
    sql`select c.id, c.name, c.parent_id, c.sort_order, (select count(*)::int from products p where p.category_id = c.id and p.deleted_at is null) as products
        from categories c where c.deleted_at is null order by coalesce(c.parent_id, c.id), c.parent_id nulls first, c.sort_order, c.name`,
    sql`select b.id, b.name, (select count(*)::int from products p where p.brand_id = b.id and p.deleted_at is null) as products from brands b where b.deleted_at is null order by name`,
    sql`select id, name, short_name, allow_decimal from units order by name`,
  ]);
  const parents = cats.filter((c) => !c.parent_id);
  const lookup = Object.fromEntries(cats.map((c) => [String(c.id), c.name as string]));
  return (
    <>
      <PageHeader title="Categories, brands & units" crumbs={[{ label: "Products", href: "/products" }, { label: "Catalogue setup" }]} />
      <div className="grid gap-5 xl:grid-cols-2">
        <ResourceTable resource="categories" label="Category" title="Categories" description="Use a parent to create subcategories." rows={[...cats]} canEdit={canEdit}
          columns={[{ key: "name", label: "Name" }, { key: "parent_id", label: "Parent", type: "lookup", lookup }, { key: "products", label: "Products", align: "right" }]}
          fields={[{ name: "name", label: "Name", required: true }, { name: "parent_id", label: "Parent category", type: "select", emptyOption: "— Top level —", options: parents.map((p) => ({ value: p.id, label: p.name })) }, { name: "sort_order", label: "Sort order", type: "number" }]} />
        <div className="space-y-5">
          <ResourceTable resource="brands" label="Brand" title="Brands" rows={[...brands]} canEdit={canEdit}
            columns={[{ key: "name", label: "Name" }, { key: "products", label: "Products", align: "right" }]} fields={[{ name: "name", label: "Name", required: true, full: true }]} />
          <ResourceTable resource="units" label="Unit" title="Units" description="Decimal units allow quantities like 0.75 kg." rows={[...units]} canEdit={canEdit}
            columns={[{ key: "name", label: "Name" }, { key: "short_name", label: "Short" }, { key: "allow_decimal", label: "Decimals", type: "bool" }]}
            fields={[{ name: "name", label: "Name", required: true }, { name: "short_name", label: "Short name", required: true }, { name: "allow_decimal", label: "Allow decimal quantities", type: "checkbox" }]} defaults={{ allow_decimal: false }} />
        </div>
      </div>
    </>
  );
}
