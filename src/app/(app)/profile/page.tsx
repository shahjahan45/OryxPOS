import { pageCtx } from "@/server/request";
import { getProfile } from "@/server/services/profile";
import { getSettings } from "@/server/settings";
import { PageHeader } from "@/components/ui/misc";
import { formatDateTime } from "@/lib/format";
import { ProfileView } from "./profile-view";

export const metadata = { title: "Profile & account" };

export default async function ProfilePage() {
  const ctx = await pageCtx();
  const [p, s] = await Promise.all([getProfile(ctx), getSettings()]);
  const tz = s.business.timezone || "UTC";
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Profile & account" description="Your personal details, appearance and sign-in security." />
      <ProfileView
        profile={{
          name: p.name, email: p.email, username: p.username, phone: p.phone ?? "", role: p.role_name, totp: !!p.totp_enabled,
          lastLogin: p.last_login_at ? formatDateTime(p.last_login_at, tz) : "—", sessions: p.active_sessions,
          branches: (p.branches as { name: string; code: string }[]).map((b) => b.name), preferences: p.preferences ?? {},
        }}
        canPos={ctx.user.permissions.includes("pos.sell")} canDashboard={ctx.user.permissions.includes("dashboard.view")}
      />
    </div>
  );
}
