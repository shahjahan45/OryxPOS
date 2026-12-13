import { z } from "zod";
import { api } from "@/server/request";
import { requestPasswordReset } from "@/server/services/account-security";

const schema = z.object({ email: z.email("Enter a valid email").max(160) });
export const POST = api({ public: true, schema }, async ({ body, req }) => {
  const meta = { ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null, userAgent: req.headers.get("user-agent") };
  const base = process.env.APP_URL || new URL(req.url).origin;
  return requestPasswordReset(body.email, base, meta);
});
