import { z } from "zod";
import { api } from "@/server/request";
import { testSms } from "@/server/services/sms-notifications";

const schema = z.object({ gateway: z.enum(["textlk", "ooredoo"]), phone: z.string().trim().min(1).max(40) });
/** v1.6: send a test SMS through one gateway. */
export const POST = api({ perm: "settings.manage", schema }, async ({ ctx, body }) => testSms(ctx, body.gateway, body.phone));
