import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import crypto from "node:crypto";
import { loadSession, SESSION_COOKIE, type CurrentUser, type Ctx, can } from "./auth";
import { AppError, forbidden, unauthorized, tooMany } from "./errors";
import { rateLimit } from "./rate-limit";

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const c = await cookies();
  return loadSession(c.get(SESSION_COOKIE)?.value);
});

export async function requestMeta() {
  const h = await headers();
  return {
    ip: h.get("x-forwarded-for")?.split(",")[0].trim() ?? h.get("x-real-ip") ?? null,
    userAgent: h.get("user-agent"),
  };
}

/** For server-component pages. Redirects to login / password change / 403. */
export async function pageUser(...anyOf: string[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (user.mfaSetupRequired) redirect("/account/security");
  if (user.roleSlug === "customer" || (user.permissions.includes("portal.access") && !user.permissions.includes("dashboard.view"))) {
    redirect("/portal");
  }
  if (anyOf.length && !anyOf.some((p) => can(user, p))) redirect("/forbidden");
  return user;
}

export async function pageCtx(...anyOf: string[]): Promise<Ctx> {
  const user = await pageUser(...anyOf);
  const meta = await requestMeta();
  return { user, branchId: user.activeBranchId ?? 0, ...meta };
}

type Handler<T> = (args: { ctx: Ctx; req: Request; params: Record<string, string>; body: T }) => Promise<unknown>;

interface Opts<T> {
  perm?: string | string[];
  schema?: ZodType<T>;
  public?: boolean;
  allowMustChange?: boolean;
}

export function ok(data: unknown, meta?: unknown, status = 200) {
  return NextResponse.json({ success: true, data, ...(meta ? { meta } : {}) }, { status });
}

export function errorResponse(e: unknown) {
  const requestId = crypto.randomUUID().slice(0, 8);
  if (e instanceof ZodError) {
    const details = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: details[0]?.message ?? "Invalid input", details, request_id: requestId } },
      { status: 422 },
    );
  }
  if (e instanceof AppError) {
    const res = NextResponse.json(
      { success: false, error: { code: e.code, message: e.message, details: e.details, request_id: requestId } },
      { status: e.status },
    );
    return res;
  }
  // Postgres errors
  const pg = e as { code?: string; constraint_name?: string; message?: string };
  if (pg?.code === "23505") {
    return NextResponse.json({ success: false, error: { code: "CONFLICT", message: "A record with the same unique value already exists.", details: { constraint: pg.constraint_name }, request_id: requestId } }, { status: 409 });
  }
  if (pg?.code === "23503") {
    return NextResponse.json({ success: false, error: { code: "CONFLICT", message: "This record is linked to other records and cannot be changed this way.", request_id: requestId } }, { status: 409 });
  }
  if (pg?.code === "23514") {
    return NextResponse.json({ success: false, error: { code: "VALIDATION_ERROR", message: "A value is out of the allowed range.", details: { constraint: pg.constraint_name }, request_id: requestId } }, { status: 422 });
  }
  console.error(JSON.stringify({ level: "error", request_id: requestId, message: (e as Error)?.message, stack: (e as Error)?.stack }));
  return NextResponse.json(
    { success: false, error: { code: "SERVER_ERROR", message: `Something went wrong. Reference: ${requestId}`, request_id: requestId } },
    { status: 500 },
  );
}

function checkOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients (no cookies sent cross-site because SameSite=Lax)
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw forbidden("Cross-site request blocked.");
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw forbidden("Cross-site request blocked.");
  }
}

export function api<T = unknown>(opts: Opts<T>, handler: Handler<T>) {
  return async (req: Request, routeCtx: { params: Promise<Record<string, string>> }) => {
    try {
      checkOrigin(req);
      const meta = {
        ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null,
        userAgent: req.headers.get("user-agent"),
      };
      const rl = rateLimit(`api:${meta.ip ?? "local"}`, Number(process.env.API_RATE_LIMIT ?? 3000), 60_000);
      if (!rl.ok) {
        const r = errorResponse(tooMany());
        r.headers.set("Retry-After", String(rl.retryAfter));
        return r;
      }
      const params = (await routeCtx?.params) ?? {};
      let body: unknown = undefined;
      if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "DELETE") {
        const text = await req.text();
        body = text ? JSON.parse(text) : {};
      }
      if (opts.schema) body = opts.schema.parse(body ?? {});
      let ctx = null as unknown as Ctx;
      if (!opts.public) {
        const cookie = req.headers.get("cookie") ?? "";
        const m = cookie.match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`));
        const user = await loadSession(m ? decodeURIComponent(m[1]) : null);
        if (!user) throw unauthorized();
        if (user.mustChangePassword && !opts.allowMustChange) throw forbidden("You must change your password first.");
        if (user.mfaSetupRequired && !opts.allowMustChange) throw forbidden("Set up two-factor sign-in first (Account > Security).");
        const perms = opts.perm ? (Array.isArray(opts.perm) ? opts.perm : [opts.perm]) : [];
        if (perms.length && !perms.some((p) => can(user, p))) throw forbidden();
        ctx = { user, branchId: user.activeBranchId ?? 0, ...meta };
      }
      const data = await handler({ ctx, req, params, body: body as T });
      if (data instanceof Response) return data;
      return ok(data, undefined, req.method === "POST" ? 201 : 200);
    } catch (e) {
      if (e instanceof SyntaxError) return errorResponse(new AppError(400, "BAD_REQUEST", "Malformed JSON body."));
      return errorResponse(e);
    }
  };
}
