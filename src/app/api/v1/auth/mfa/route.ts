import { z } from "zod";
import { api } from "@/server/request";
import { SESSION_COOKIE } from "@/server/auth";
import { verifyMfaLogin } from "@/server/services/account-security";

const schema = z.object({ code: z.string().trim().min(6).max(20) });
export const POST = api({ public: true, schema }, async ({ body, req }) => {
  const cookie = req.headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`));
  const meta = { ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null, userAgent: req.headers.get("user-agent") };
  return verifyMfaLogin(m ? decodeURIComponent(m[1]) : null, body.code, meta);
});
