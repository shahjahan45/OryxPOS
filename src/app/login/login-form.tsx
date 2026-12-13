"use client";
import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function LoginForm({ labels = { identifier: "Username or email", password: "Password", submit: "Sign in", forgot: "Forgot your password?" } }: { labels?: { identifier: string; password: string; submit: string; forgot: string } }) {
  const [error, setError] = React.useState<React.ReactNode>(null);
  const [loading, setLoading] = React.useState(false);
  const [show, setShow] = React.useState(false);
  const [step, setStep] = React.useState<"password" | "code">("password");
  const [code, setCode] = React.useState("");
  const [useRecovery, setUseRecovery] = React.useState(false);
  const next = (r: { must_change_password?: boolean; mfa_setup_required?: boolean }) => {
    window.location.href = r.must_change_password ? "/change-password" : r.mfa_setup_required ? "/account/security" : "/";
  };
  const showError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.code === "USE_CASHIER_LOGIN") {
      setError(<>{err.message} <a href="/cashier" className="font-semibold underline">Open the cashier sign-in</a></>);
    } else setError(err instanceof ApiError ? err.message : fallback);
  };
  async function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("POST", "/api/v1/auth/mfa", { code });
      const me = await api<{ mustChangePassword: boolean; mfaSetupRequired: boolean }>("GET", "/api/v1/auth/me");
      next({ must_change_password: me.mustChangePassword, mfa_setup_required: me.mfaSetupRequired });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 && err.code === "UNAUTHENTICATED" || err.status === 429)) { setStep("password"); setCode(""); }
      showError(err, "Could not verify the code.");
      setLoading(false);
    }
  }
  if (step === "code") {
    return (
      <form onSubmit={onCode} className="mt-6 space-y-4" noValidate>
        {error && <div className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</div>}
        <p className="text-sm text-muted">{useRecovery ? "Enter one of the recovery codes you saved when you set up two-factor sign-in. Each code works once." : "Open your authenticator app and enter the 6-digit code for this account."}</p>
        <Field label={useRecovery ? "Recovery code" : "Authentication code"} htmlFor="code" required>
          <Input id="code" name="code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus required className="h-11 text-center font-mono text-lg tracking-[0.3em]"
            inputMode={useRecovery ? "text" : "numeric"} autoComplete="one-time-code" maxLength={useRecovery ? 12 : 6} placeholder={useRecovery ? "XXXX-XXXX" : "000000"} />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={loading} disabled={code.trim().length < 6}>Verify</Button>
        <div className="flex justify-between text-xs">
          <button type="button" className="text-brand hover:underline" onClick={() => { setUseRecovery((v) => !v); setCode(""); setError(null); }}>{useRecovery ? "Use authenticator code" : "Use a recovery code"}</button>
          <button type="button" className="text-muted hover:underline" onClick={() => { setStep("password"); setCode(""); setError(null); }}>Back to sign in</button>
        </div>
      </form>
    );
  }
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const fd = new FormData(e.currentTarget);
    try {
      const r = await api<{ must_change_password: boolean; mfa_required: boolean; mfa_setup_required: boolean }>("POST", "/api/v1/auth/login", { identifier: fd.get("identifier"), password: fd.get("password"), mode: "backoffice" });
      if (r.mfa_required) { setStep("code"); setLoading(false); return; }
      next(r);
    } catch (err) {
      showError(err, "Could not sign in.");
      setLoading(false);
    }
  }
  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
      {error && <div className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</div>}
      <Field label={labels.identifier} htmlFor="identifier" required>
        <Input id="identifier" name="identifier" autoComplete="username" autoFocus required className="h-11" />
      </Field>
      <Field label={labels.password} htmlFor="password" required>
        <div className="relative">
          <Input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required className="h-11 pr-11 text-left" />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted hover:text-ink" aria-label={show ? "Hide password" : "Show password"}>
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>
      <Button type="submit" size="lg" className="h-11 w-full text-[15px]" loading={loading}>{labels.submit}</Button>
      <p className="text-center text-xs text-muted"><a href="/forgot-password" className="text-brand hover:underline">{labels.forgot}</a></p>
    </form>
  );
}
