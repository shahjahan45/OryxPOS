"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function ResetForm({ token }: { token: string }) {
  const [pw, setPw] = React.useState("");
  const [pw2, setPw2] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = React.useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) { setError("The two passwords do not match."); return; }
    setError(null); setState("busy");
    try { await api("POST", "/api/v1/auth/reset-password", { token, password: pw }); setState("done"); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Could not reset the password."); setState("idle"); }
  }
  if (state === "done") return <p className="mt-4 rounded-lg bg-success-soft px-3 py-2 text-[13px] text-success" role="status">Your password was changed and you were signed out everywhere. <a href="/login" className="font-medium underline">Sign in</a> with the new password.</p>;
  return (
    <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
      {error && <div className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</div>}
      <Field label="New password" htmlFor="rp-1" hint="At least 8 characters, with letters and numbers" required><Input id="rp-1" type="password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} className="h-11 text-left" /></Field>
      <Field label="Repeat new password" htmlFor="rp-2" required><Input id="rp-2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className="h-11 text-left" /></Field>
      <Button type="submit" size="lg" className="w-full" loading={state === "busy"} disabled={!pw || !pw2}>Save new password</Button>
    </form>
  );
}
