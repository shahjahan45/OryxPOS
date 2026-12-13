import { z } from "zod";
import { api } from "@/server/request";
import { getSettings } from "@/server/settings";
import { emailLayout, sendMail } from "@/server/email";

const schema = z.object({ to: z.string().trim().max(200) });
export const POST = api({ perm: "settings.manage", schema }, async ({ ctx, body }) => {
  const s = await getSettings();
  await sendMail({ to: body.to, subject: `Test email from ${s.business.name}`, kind: "test", userId: ctx.user.id,
    html: emailLayout(s.business.name, "Email is working", "<p>This test message confirms your POS can send email.</p>"), text: "This test message confirms your POS can send email." });
  return { sent: true };
});
