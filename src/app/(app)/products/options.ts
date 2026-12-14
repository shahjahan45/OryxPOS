import { sql } from "@/server/db";
import type { FieldDef } from "@/components/shared/entity-form";
import { listPriceLevels } from "@/server/services/price-levels";

export async function productFormFields(canCost: boolean, isNew: boolean, kind: "product" | "parent" | "variant" = "product"): Promise<FieldDef[]> {
  const [cats, brands, units, taxes] = await Promise.all([
    sql`select c.id, coalesce(p.name || ' › ', '') || c.name as name from categories c left join categories p on p.id = c.parent_id where c.deleted_at is null order by coalesce(p.name, c.name), c.parent_id nulls first, c.name`,
    sql`select id, name from brands where deleted_at is null order by name`,
    sql`select id, name, short_name from units order by name`,
    sql`select id, name, rate from tax_rates where is_active order by rate`,
  ]);
  const levels = kind === "parent" ? [] : (await listPriceLevels(true)).filter((l) => !l.is_default);
  const f: FieldDef[] = [
    kind === "variant"
      ? { name: "variant_label", label: "Variant", required: true, full: true, hint: "e.g. Red / L. The name becomes “Parent - Variant”." }
      : { name: "name", label: "Product name", required: true, full: true },
    { name: "sku", label: "SKU", hint: isNew ? "Leave blank to auto-generate" : undefined },
    { name: "barcode", label: "Barcode", hint: "EAN-13, UPC or Code-128" },
    { name: "category_id", label: "Category", type: "select", emptyOption: "— None —", options: cats.map((c) => ({ value: c.id, label: c.name })) },
    { name: "brand_id", label: "Brand", type: "select", emptyOption: "— None —", options: brands.map((b) => ({ value: b.id, label: b.name })) },
    { name: "unit_id", label: "Unit", type: "select", emptyOption: "— None —", options: units.map((u) => ({ value: u.id, label: `${u.name} (${u.short_name})` })) },
    { name: "tax_rate_id", label: "Tax rate", type: "select", emptyOption: "— No tax —", options: taxes.map((t) => ({ value: t.id, label: `${t.name} (${Number(t.rate)}%)` })) },
  ];
  if (canCost) f.push({ name: "cost_price", label: "Cost price", type: "number", required: true, hint: "Updated automatically from purchases (weighted average)" });
  f.push({ name: "selling_price", label: "Selling price", type: "number", required: true, hint: levels.length ? "The Default price level" : undefined });
  // v1.7: a price per price level (Family, Wholesale…); empty = the selling price
  for (const l of levels) f.push({ name: `price_level_${l.id}`, label: `${l.name} price`, type: "number", hint: "Empty = the selling price" });
  f.push({ name: "min_stock", label: "Minimum stock (alert level)", type: "number" });
  if (kind === "parent") {
    // a parent is a grouping; prices above are defaults copied to new variants
    f.push({ name: "description", label: "Description", type: "textarea" });
    f.push({ name: "is_active", label: "Active", type: "checkbox" });
    return f.filter((x) => x.name !== "barcode" && x.name !== "min_stock");
  }
  if (isNew) {
    f.push({ name: "opening_stock", label: "Opening stock (current branch)", type: "number" });
    f.push({ name: "opening_batch_no", label: "Opening batch / lot no.", hint: "Batch-tracked products only" });
    f.push({ name: "opening_expiry_date", label: "Opening batch expiry date", type: "date", hint: "Batch-tracked products only" });
  }
  f.push({ name: "description", label: "Description", type: "textarea" });
  f.push({ name: "track_stock", label: "Track stock for this product", type: "checkbox" });
  f.push({ name: "track_batches", label: "Track batches and expiry dates", type: "checkbox", hint: "Stock is sold first-expiry-first-out; expired stock cannot be sold. Purchases ask for batch and expiry." });
  if (isNew && kind === "product") f.push({ name: "has_variants", label: "This product comes in variants (size, colour…)", type: "checkbox", hint: "Creates a parent product; add the variants on its page. Each variant has its own SKU, barcode, price and stock." });
  f.push({ name: "is_active", label: "Active (available for sale)", type: "checkbox" });
  return f;
}
