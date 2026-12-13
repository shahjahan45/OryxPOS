import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { getSettings } from "@/server/settings";
import { formatMoney } from "@/lib/format";
import { LabelSheet } from "./sheet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Barcode labels" };

/** ?items=12:30,15:4 → 30 labels of product 12 and 4 of product 15. ?purchase=ID → one label per unit received. */
export default async function LabelsPage({ searchParams }: { searchParams: Promise<{ items?: string; purchase?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "products.view")) redirect("/forbidden");
  const sp = await searchParams;
  let wanted: { id: number; qty: number }[] = [];
  if (sp.purchase && can(user, "purchases.view")) {
    const rows = await sql`select pi.product_id, sum(pi.qty) as qty from purchase_items pi join purchases p on p.id = pi.purchase_id
      where pi.purchase_id = ${Number(sp.purchase) || 0} and p.branch_id in ${sql(user.branchIds.length ? user.branchIds : [0])} group by pi.product_id`;
    wanted = rows.map((r) => ({ id: Number(r.product_id), qty: Math.ceil(Number(r.qty)) }));
  } else {
    wanted = (sp.items ?? "").split(",").map((x) => x.split(":")).map(([i, q]) => ({ id: Number(i), qty: Math.max(1, Math.min(500, Math.round(Number(q) || 1))) })).filter((x) => Number.isInteger(x.id) && x.id > 0).slice(0, 100);
  }
  const ids = wanted.map((w) => w.id);
  const s = await getSettings();
  const products = ids.length ? await sql`select id, name, sku, barcode, selling_price from products where id in ${sql(ids)} and not has_variants` : [];
  const byId = new Map(products.map((p) => [Number(p.id), p]));
  const items = wanted.filter((w) => byId.has(w.id)).map((w) => {
    const p = byId.get(w.id)!;
    return { id: w.id, name: p.name as string, code: (p.barcode || p.sku) as string, price: formatMoney(Number(p.selling_price), s.currency), qty: Math.min(w.qty, 500) };
  });
  const printers = await sql`select id, name, label_width_mm, label_height_mm, is_default from printers
    where purpose = 'label' and is_active and deleted_at is null and branch_id = ${user.activeBranchId ?? 0} and label_width_mm is not null and label_height_mm is not null order by is_default desc, name`;
  return <LabelSheet items={items} business={s.business.name}
    printers={printers.map((p) => ({ id: Number(p.id), name: String(p.name), width_mm: Number(p.label_width_mm), height_mm: Number(p.label_height_mm), is_default: !!p.is_default }))} />;
}
