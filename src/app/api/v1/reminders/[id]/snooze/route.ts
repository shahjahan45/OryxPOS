import { z } from "zod";
import { api } from "@/server/request";
import { snoozeReminder } from "@/server/services/reminders";
export const POST = api({ perm: ["dashboard.view", "pos.sell"], schema: z.object({ minutes: z.coerce.number().int().min(5).max(60 * 24 * 7) }) },
  async ({ ctx, params, body }) => snoozeReminder(ctx, Number(params.id), body.minutes));
