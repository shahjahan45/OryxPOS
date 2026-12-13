"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function ForgotForm() {
  const [email, setEmail] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = React.useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setState("busy");
    try { await api("POST", "/api/v1/auth/forgot-password", { email }); setState("sent"); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Could not send the link."); setState("idle"); }
  }
  if (state === "sent") return <p className="mt-4 rounded-lg bg-success-soft px-3 py-2 text-[13px] text-success" role="status">If an active account uses {email}, a reset link is on its way. It works once, for 30 minutes.</p>;
  return (
    <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
      {error && <div className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</div>}
      <Field label="Email" htmlFor="fp-email" required><Input id="fp-email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" /></Field>
      <Button type="submit" size="lg" className="w-full" loading={state === "busy"} disabled={!email.includes("@")}>Send reset link</Button>
    </form>
  );
}
