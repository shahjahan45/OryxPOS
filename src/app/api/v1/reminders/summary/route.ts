import { api } from "@/server/request";
import { reminderSummary } from "@/server/services/reminders";
export const GET = api({ perm: ["dashboard.view", "pos.sell"] }, async ({ ctx }) => reminderSummary(ctx));
