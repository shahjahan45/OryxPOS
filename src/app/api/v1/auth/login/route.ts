import { NextResponse } from "next/server";
import { api } from "@/server/request";
import { login, SESSION_COOKIE, SESSION_TTL_HOURS, loadSession } from "@/server/auth";
import { loginSchema } from "@/lib/schemas";

export const POST = api({ public: true, schema: loginSchema }, async ({ body, ctx: _c, req }) => {
  const meta = { ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null, userAgent: req.headers.get("user-agent") };
  const { token, mfaRequired } = await login(body.identifier, body.password, meta, body.mode);
  const user = mfaRequired ? null : await loadSession(token);
  const res = NextResponse.json({ success: true, data: { mfa_required: mfaRequired, must_change_password: user?.mustChangePassword ?? false, mfa_setup_required: user?.mfaSetupRequired ?? false, name: user?.name } });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", secure: process.env.COOKIE_SECURE === "true" || (process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false"),
    maxAge: SESSION_TTL_HOURS * 3600,
  });
  return res;
});
