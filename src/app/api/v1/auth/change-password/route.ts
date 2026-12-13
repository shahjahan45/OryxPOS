import { api } from "@/server/request";
import { changePassword } from "@/server/auth";
import { changePasswordSchema } from "@/lib/schemas";

export const POST = api({ schema: changePasswordSchema, allowMustChange: true }, async ({ ctx, body }) => {
  await changePassword(ctx.user, body.current_password, body.new_password, ctx);
  return { ok: true };
});
