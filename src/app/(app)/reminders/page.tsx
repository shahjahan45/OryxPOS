import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { listReminders, systemAlerts } from "@/server/services/reminders";
import { PageHeader } from "@/components/ui/misc";
import { RemindersView } from "./reminders-view";

export const metadata = { title: "Reminders" };

export default async function RemindersPage() {
  const ctx = await pageCtx("dashboard.view", "pos.sell");
  const [reminders, alerts, users] = await Promise.all([
    listReminders(ctx, { includeDone: true }),
    systemAlerts(ctx),
    can(ctx.user, "users.view")
      ? sql<{ id: number; name: string }[]>`select u.id, u.name from users u join roles r on r.id = u.role_id where u.deleted_at is null and u.status = 'active' and r.slug <> 'customer' order by u.name`
      : Promise.resolve([{ id: ctx.user.id, name: ctx.user.name }]),
  ]);
  return (
    <>
      <PageHeader title="Reminders" description="Your to-dos with due dates, and live alerts for stock, expiry, credit bills and registers." />
      <RemindersView initial={JSON.parse(JSON.stringify(reminders))} alerts={alerts} users={users} me={ctx.user.id}
        canAllBranches={ctx.user.roleSlug === "super_admin" || can(ctx.user, "branches.all")} />
    </>
  );
}
