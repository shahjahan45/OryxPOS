import { z } from "zod";
import { api } from "@/server/request";
import { resetPassword } from "@/server/services/account-security";

const schema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1, "Enter a new password").max(200) });
export const POST = api({ public: true, schema }, async ({ body, req }) => {
  const meta = { ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null, userAgent: req.headers.get("user-agent") };
  return resetPassword(body.token, body.password, meta);
});
