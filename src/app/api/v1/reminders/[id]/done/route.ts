import { api } from "@/server/request";
import { completeReminder } from "@/server/services/reminders";
export const POST = api({ perm: ["dashboard.view", "pos.sell"] }, async ({ ctx, params }) => completeReminder(ctx, Number(params.id)));
