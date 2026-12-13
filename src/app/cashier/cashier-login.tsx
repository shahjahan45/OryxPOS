"use client";
import * as React from "react";
import { Delete, Eye, EyeOff, LogIn, ShieldCheck, UserRound, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/lib/api-client";
import { BrandLogo } from "@/components/app/brand-mark";

const LAST_USER = "pos.cashier.last";

/** Cashier sign-in: big touch-friendly keypad, username + PIN (or password). Goes straight to the POS. */
export function CashierLogin({ businessName, pinAllowed, expired, timezone }: { businessName: string; pinAllowed: boolean; expired: boolean; timezone: string }) {
  const [user, setUser] = React.useState("");
  const [secret, setSecret] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<React.ReactNode>(expired ? "Your session ended. Please sign in again." : null);
  const [shake, setShake] = React.useState(false);
  const [mfa, setMfa] = React.useState(false);
  const [now, setNow] = React.useState<Date | null>(null);
  const secretRef = React.useRef<HTMLInputElement>(null);
  const userRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const last = localStorage.getItem(LAST_USER);
    if (last) { setUser(last); setTimeout(() => secretRef.current?.focus(), 0); } else userRef.current?.focus();
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const fail = (msg: React.ReactNode) => { setError(msg); setShake(true); setTimeout(() => setShake(false), 450); setBusy(false); };
  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!user.trim() || !secret) return fail(pinAllowed ? "Enter your username and PIN or password." : "Enter your username and password.");
    setBusy(true); setError(null);
    try {
      if (mfa) {
        await api("POST", "/api/v1/auth/mfa", { code: secret });
      } else {
        const r = await api<{ mfa_required: boolean; must_change_password: boolean }>("POST", "/api/v1/auth/login", { identifier: user.trim(), password: secret, mode: "pos" });
        localStorage.setItem(LAST_USER, user.trim());
        if (r.mfa_required) { setMfa(true); setSecret(""); setBusy(false); return; }
        if (r.must_change_password) { window.location.href = "/change-password"; return; }
      }
      window.location.href = "/pos/home";
    } catch (err) {
      setSecret("");
      if (err instanceof ApiError && err.code === "NOT_A_CASHIER") return fail(<>{err.message} <a className="font-semibold underline" href="/login">Back office sign-in</a></>);
      fail(err instanceof ApiError ? err.message : navigator.onLine ? "Could not sign in." : "You are offline. Sign in needs the POS server; sales already open keep working offline.");
    }
  }
  const press = (k: string) => {
    setError(null);
    if (k === "del") setSecret((s) => s.slice(0, -1));
    else if (k === "clr") setSecret("");
    else setSecret((s) => (s.length < 64 ? s + k : s));
    secretRef.current?.focus();
  };
  const time = now?.toLocaleTimeString(undefined, { timeZone: timezone, hour: "2-digit", minute: "2-digit" }) ?? "";
  const date = now?.toLocaleDateString(undefined, { timeZone: timezone, weekday: "long", day: "numeric", month: "long" }) ?? "";

  return (
    <div className="dark relative flex min-h-dvh flex-col overflow-hidden bg-[#07090e] text-slate-100" style={{ colorScheme: "dark" }}>
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-orange-600/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" />
      <header className="relative flex items-center justify-between px-6 py-5">
        <BrandLogo tone="light" sub={businessName} />
        <a href="/login" className="press inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[13px] font-medium text-slate-200 hover:border-orange-500/50 hover:text-white">
          <ShieldCheck className="h-4 w-4 text-orange-400" /> Admin sign-in
        </a>
      </header>
      <main className="relative flex flex-1 items-center justify-center px-4 pb-10">
        <div className="grid w-full max-w-4xl items-center gap-10 lg:grid-cols-[1fr_400px]">
          <div className="hidden animate-page-in lg:block">
            <p className="text-[13px] font-semibold uppercase tracking-[0.2em] text-orange-400">Cashier terminal</p>
            <p className="mt-3 text-7xl font-semibold tabular-nums tracking-tight">{time}</p>
            <p className="mt-2 text-lg text-slate-400">{date}</p>
            <ul className="mt-10 space-y-2 text-sm text-slate-400">
              <li>• {pinAllowed ? "Use your username and PIN, or your password." : "Use your username and password."}</li>
              <li>• You go straight to the billing screen.</li>
              <li className="flex items-center gap-1.5"><WifiOff className="h-3.5 w-3.5" /> Billing keeps working if the internet drops.</li>
            </ul>
          </div>
          <form onSubmit={submit} className={cn("animate-pop-in rounded-3xl border border-white/10 bg-white/[0.035] p-6 shadow-2xl shadow-black/60 backdrop-blur-xl", shake && "animate-[shake_0.4s_ease]")} noValidate>
            <h1 className="text-xl font-semibold">{mfa ? "Two-factor code" : "Cashier sign-in"}</h1>
            <p className="mt-1 text-[13px] text-slate-400">{mfa ? "Enter the 6-digit code from your authenticator app." : "Start your shift on this till."}</p>
            {error && <div role="alert" className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-[13px] text-red-300">{error}</div>}
            {!mfa && (
              <label className="mt-5 block">
                <span className="mb-1.5 block text-[12px] font-medium text-slate-400">Username</span>
                <span className="relative block">
                  <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
                  <input ref={userRef} value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false}
                    className="h-12 w-full rounded-xl border border-white/10 bg-black/30 pl-11 pr-3 text-[15px] text-white outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15" />
                </span>
              </label>
            )}
            <label className="mt-3 block">
              <span className="mb-1.5 block text-[12px] font-medium text-slate-400">{mfa ? "Code" : pinAllowed ? "PIN or password" : "Password"}</span>
              <span className="relative block">
                <input ref={secretRef} value={secret} onChange={(e) => { setSecret(e.target.value); setError(null); }} type={show ? "text" : "password"} autoComplete={mfa ? "one-time-code" : "current-password"}
                  className="h-12 w-full rounded-xl border border-white/10 bg-black/30 px-4 pr-12 text-center font-mono text-xl tracking-[0.35em] text-white outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-500/15" />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide" : "Show"} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:text-white">
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>
            <div className="mt-4 grid grid-cols-3 gap-2" aria-label="Number pad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "clr", "0", "del"].map((k) => (
                <button key={k} type="button" onClick={() => press(k)} aria-label={k === "del" ? "Delete" : k === "clr" ? "Clear" : k}
                  className="press flex h-14 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.05] text-xl font-semibold text-white transition-colors hover:bg-white/[0.1] active:bg-orange-500/30">
                  {k === "del" ? <Delete className="h-5 w-5" /> : k === "clr" ? <span className="text-[13px] font-medium text-slate-400">Clear</span> : k}
                </button>
              ))}
            </div>
            <button type="submit" disabled={busy}
              className="press mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-orange-900/40 transition hover:from-orange-400 hover:to-orange-600 disabled:opacity-60">
              {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <LogIn className="h-5 w-5" />}
              {mfa ? "Verify" : "Start selling"}
            </button>
            {mfa && <button type="button" onClick={() => { setMfa(false); setSecret(""); setError(null); }} className="mt-3 w-full text-center text-xs text-slate-400 hover:text-white">Back</button>}
          </form>
        </div>
      </main>
    </div>
  );
}
