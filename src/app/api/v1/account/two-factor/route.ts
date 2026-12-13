import { z } from "zod";
import { api } from "@/server/request";
import { confirmTotpSetup, disableTotp, regenerateRecoveryCodes, startTotpSetup } from "@/server/services/account-security";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("confirm"), code: z.string().trim().min(6).max(10) }),
  z.object({ action: z.literal("disable"), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal("recovery_codes"), password: z.string().min(1).max(200) }),
]);

export const POST = api({ schema, allowMustChange: true }, async ({ ctx, body }) => {
  const meta = { ip: ctx.ip, userAgent: ctx.userAgent };
  switch (body.action) {
    case "start": return startTotpSetup(ctx.user);
    case "confirm": return confirmTotpSetup(ctx.user, body.code, meta);
    case "disable": return disableTotp(ctx.user, body.password, meta);
    case "recovery_codes": return regenerateRecoveryCodes(ctx.user, body.password, meta);
  }
});
