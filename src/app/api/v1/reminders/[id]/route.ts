import { api } from "@/server/request";
import { deleteReminder, reminderSchema, updateReminder } from "@/server/services/reminders";
const PERM = ["dashboard.view", "pos.sell"];
export const PUT = api({ perm: PERM, schema: reminderSchema }, async ({ ctx, params, body }) => updateReminder(ctx, Number(params.id), body));
export const DELETE = api({ perm: PERM }, async ({ ctx, params }) => deleteReminder(ctx, Number(params.id)));
