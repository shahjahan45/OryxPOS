import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sampleReceiptData } from "@/server/services/receipts";
import { PrintersView } from "./printers-view";

export const metadata = { title: "Printers" };

export default async function PrintersPage() {
  const ctx = await pageCtx("branches.manage", "settings.view");
  const scope = ctx.user.allBranches ? sql`true` : sql`id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])}`;
  const [branches, printers, sample] = await Promise.all([
    sql`select id, name from branches where deleted_at is null and ${scope} order by id`,
    sql`select p.*, b.name as branch_name from printers p join branches b on b.id = p.branch_id
      where p.deleted_at is null and ${ctx.user.allBranches ? sql`true` : sql`p.branch_id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])}`} order by p.branch_id, p.name`,
    sampleReceiptData(ctx.branchId, ctx.user.name),
  ]);
  return (
    <PrintersView
      rows={printers.map((p) => ({ ...p }))}
      branches={branches.map((b) => ({ id: Number(b.id), name: String(b.name) }))}
      activeBranchId={ctx.branchId}
      canEdit={can(ctx.user, "branches.manage") || can(ctx.user, "settings.manage")}
      sample={sample}
    />
  );
}
