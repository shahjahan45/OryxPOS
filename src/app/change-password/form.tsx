"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function ChangePasswordForm({ forced }: { forced: boolean }) {
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get("new_password") !== fd.get("confirm")) { setErrors({ confirm: "Passwords do not match." }); return; }
    setErrors({});
    setLoading(true);
    try {
      await api("POST", "/api/v1/auth/change-password", { current_password: fd.get("current_password"), new_password: fd.get("new_password") });
      toast.success("Password changed");
      window.location.href = "/";
    } catch (err) {
      if (err instanceof ApiError) { setErrors(err.fieldErrors()); if (!Object.keys(err.fieldErrors()).length) toast.error(err.message); }
      setLoading(false);
    }
  }
  return (
    <form onSubmit={onSubmit} className="mt-5 space-y-4">
      <Field label="Current password" htmlFor="current_password" error={errors.current_password} required>
        <Input id="current_password" name="current_password" type="password" autoComplete="current-password" required aria-invalid={!!errors.current_password} className="text-left" />
      </Field>
      <Field label="New password" htmlFor="new_password" error={errors.new_password} hint="At least 8 characters with letters and numbers." required>
        <Input id="new_password" name="new_password" type="password" autoComplete="new-password" required aria-invalid={!!errors.new_password} className="text-left" />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm} required>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required aria-invalid={!!errors.confirm} className="text-left" />
      </Field>
      <div className="flex gap-2">
        {!forced && <Link href="/" className="inline-flex h-10 flex-1 items-center justify-center rounded-[var(--radius-ctl)] border border-line-strong text-sm font-medium hover:bg-surface-2">Cancel</Link>}
        <Button type="submit" className="flex-1" loading={loading}>Update password</Button>
      </div>
      {forced && <button type="button" className="w-full text-center text-xs text-muted hover:underline" onClick={async () => { await api("POST", "/api/v1/auth/logout").catch(() => {}); window.location.href = "/login"; }}>Sign out</button>}
    </form>
  );
}
