import { api } from "@/server/request";
import { createReminder, listReminders, reminderSchema, systemAlerts } from "@/server/services/reminders";
const PERM = ["dashboard.view", "pos.sell"];
export const GET = api({ perm: PERM }, async ({ ctx, req }) => {
  const done = new URL(req.url).searchParams.get("done") === "1";
  const [reminders, alerts] = await Promise.all([listReminders(ctx, { includeDone: done }), systemAlerts(ctx)]);
  return { reminders, alerts };
});
export const POST = api({ perm: PERM, schema: reminderSchema }, async ({ ctx, body }) => createReminder(ctx, body));
