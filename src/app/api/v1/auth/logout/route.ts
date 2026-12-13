import { NextResponse } from "next/server";
import { api } from "@/server/request";
import { logout, SESSION_COOKIE } from "@/server/auth";
import { auditCtx } from "@/server/audit";

export const POST = api({ allowMustChange: true }, async ({ req, ctx }) => {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`));
  await auditCtx(ctx, { action: "auth.logout", entity: "user", entityId: ctx.user.id });
  await logout(m ? decodeURIComponent(m[1]) : null);
  const res = NextResponse.json({ success: true, data: { ok: true } });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
