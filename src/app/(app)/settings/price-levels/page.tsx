import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { ResourceTable } from "@/components/shared/resource-table";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { BulkLevelPrices } from "./bulk-form";

export const metadata = { title: "Price levels" };

/** v1.7: price levels (Default, Family, Wholesale…) and a bulk tool to fill their prices. */
export default async function PriceLevelsPage() {
  const ctx = await pageCtx("settings.view");
  const [levels, cats] = await Promise.all([
    sql`select l.*, (select count(*)::int from product_prices pp where pp.price_level_id = l.id) as products,
      (select count(*)::int from customers c where c.price_level_id = l.id and c.deleted_at is null) as customers
      from price_levels l order by sort_order, id`,
    sql`select c.id, coalesce(p.name || ' › ', '') || c.name as name from categories c left join categories p on p.id = c.parent_id where c.deleted_at is null order by coalesce(p.name, c.name), c.parent_id nulls first, c.name`,
  ]);
  const edit = can(ctx.user, "settings.manage");
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <ResourceTable resource="price_levels" label="Price level" title="Price levels"
        description="The till bills at one level: Default is the normal selling price. Give products a price per level on their page (empty = the selling price), and give customers a level so it is chosen automatically."
        rows={levels.map((l) => ({ ...l, products: Number(l.products), customers: Number(l.customers) }))} canEdit={edit} defaults={{ is_active: true, sort_order: levels.length }}
        columns={[{ key: "name", label: "Name" }, { key: "products", label: "Products with a price", align: "right" }, { key: "customers", label: "Customers", align: "right" },
          { key: "sort_order", label: "Order", align: "right" }, { key: "is_active", label: "Active", type: "bool" }]}
        fields={[{ name: "name", label: "Name", required: true, hint: "e.g. Family, Wholesale, Staff" }, { name: "sort_order", label: "Order on the till", type: "number" }, { name: "is_active", label: "Active", type: "checkbox" }]} />
      <Card>
        <CardHeader title="Fill prices for many products" description="Sets a level's price from the selling price, for example Wholesale = 10 % off. Products keep a price you entered yourself unless you tick Replace." />
        <CardBody>
          {can(ctx.user, "products.manage")
            ? <BulkLevelPrices levels={levels.filter((l) => !l.is_default).map((l) => ({ id: Number(l.id), name: l.name as string }))} categories={cats.map((c) => ({ id: Number(c.id), name: c.name as string }))} />
            : <p className="text-sm text-muted">You need the permission to manage products.</p>}
        </CardBody>
      </Card>
    </div>
  );
}
