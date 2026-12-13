"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, LogOut, ShieldCheck, ShieldAlert, Building2, Clock } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ThemeSegmented, type ThemePref } from "@/components/app/theme";
import { api, ApiError } from "@/lib/api-client";

interface Profile {
  name: string; email: string; username: string; phone: string; role: string; totp: boolean; lastLogin: string; sessions: number;
  branches: string[]; preferences: { theme?: string; start_page?: string };
}

export function ProfileView({ profile, canPos, canDashboard }: { profile: Profile; canPos: boolean; canDashboard: boolean }) {
  const router = useRouter();
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const initials = profile.name.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setSaving(true); setErrors({});
    try {
      await api("PUT", "/api/v1/account/profile", { name: fd.get("name"), email: fd.get("email"), phone: fd.get("phone") });
      toast.success("Profile saved");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) { setErrors(err.fieldErrors()); toast.error(err.message); }
    } finally { setSaving(false); }
  }
  const pref = (body: Record<string, unknown>) => api("PUT", "/api/v1/account/preferences", body).then(() => toast.success("Preference saved")).catch((e) => toast.error((e as Error).message));
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="grid gap-5">
        <Card>
          <CardHeader title="Personal details" description="Shown on receipts (cashier name) and in the activity log." />
          <form onSubmit={save} className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Full name" htmlFor="name" error={errors.name} required><Input id="name" name="name" defaultValue={profile.name} required /></Field>
            <Field label="Username" htmlFor="username" hint="Ask an administrator to change it."><Input id="username" value={profile.username} disabled readOnly /></Field>
            <Field label="Email" htmlFor="email" error={errors.email} required><Input id="email" name="email" type="email" defaultValue={profile.email} required /></Field>
            <Field label="Phone" htmlFor="phone" error={errors.phone}><Input id="phone" name="phone" type="tel" defaultValue={profile.phone} /></Field>
            <div className="sm:col-span-2 flex justify-end"><Button type="submit" loading={saving}>Save details</Button></div>
          </form>
        </Card>
        <Card>
          <CardHeader title="Appearance" description="Saved on this device and on your account." />
          <div className="grid gap-5 p-5">
            <div>
              <p className="mb-2 text-sm font-medium">Theme</p>
              <ThemeSegmented onChange={(t: ThemePref) => pref({ theme: t })} />
            </div>
            <Field label="Start page after sign-in" htmlFor="start_page" hint="Home shows quick-access tiles for every task.">
              <Select id="start_page" defaultValue={profile.preferences.start_page ?? "home"} onChange={(e) => pref({ start_page: e.target.value })} className="max-w-xs">
                <option value="home">Home (quick access)</option>
                {canDashboard && <option value="dashboard">Dashboard</option>}
                {canPos && <option value="pos">POS billing</option>}
              </Select>
            </Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Sign-in & security" />
          <div className="divide-y divide-line">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex items-center gap-3"><KeyRound className="h-5 w-5 text-muted" /><div><p className="text-sm font-medium">Password</p><p className="text-[13px] text-muted">Changing it signs you out on other devices.</p></div></div>
              <LinkButton href="/change-password" variant="outline" size="sm">Change password</LinkButton>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex items-center gap-3">
                {profile.totp ? <ShieldCheck className="h-5 w-5 text-success" /> : <ShieldAlert className="h-5 w-5 text-warning" />}
                <div><p className="text-sm font-medium">Two-factor sign-in {profile.totp ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}</p><p className="text-[13px] text-muted">A code from your phone after the password.</p></div>
              </div>
              <LinkButton href="/account/security" variant="outline" size="sm">{profile.totp ? "Manage" : "Turn on"}</LinkButton>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex items-center gap-3"><LogOut className="h-5 w-5 text-muted" /><div><p className="text-sm font-medium">Signed-in devices</p><p className="text-[13px] text-muted">{profile.sessions} active session{profile.sessions === 1 ? "" : "s"}, including this one.</p></div></div>
              <Button variant="outline" size="sm" disabled={profile.sessions <= 1} onClick={async () => {
                try { const r = await api<{ revoked: number }>("DELETE", "/api/v1/account/sessions"); toast.success(`Signed out ${r.revoked} other device(s)`); router.refresh(); }
                catch (e) { toast.error((e as Error).message); }
              }}>Sign out other devices</Button>
            </div>
          </div>
        </Card>
      </div>
      <Card className="h-fit">
        <div className="flex flex-col items-center gap-2 border-b border-line p-6 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-orange-400 to-orange-700 text-xl font-semibold text-white">{initials}</span>
          <p className="font-semibold">{profile.name}</p>
          <Badge tone="info">{profile.role}</Badge>
        </div>
        <dl className="space-y-3 p-5 text-[13px]">
          <div className="flex items-start gap-2"><Building2 className="mt-0.5 h-4 w-4 text-muted" /><div><dt className="text-muted">Branches</dt><dd>{profile.branches.join(", ") || "—"}</dd></div></div>
          <div className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 text-muted" /><div><dt className="text-muted">Last sign-in</dt><dd>{profile.lastLogin}</dd></div></div>
        </dl>
        <div className="border-t border-line p-4 text-center"><Link href="/home" className="text-[13px] text-brand hover:underline">Back to Home</Link></div>
      </Card>
    </div>
  );
}
