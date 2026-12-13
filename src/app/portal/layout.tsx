import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings, getT } from "@/server/settings";
import { buildAppContext } from "@/server/app-context";
import { AppProvider } from "@/components/app/app-context";
import { PortalSignOut } from "./sign-out";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (!can(user, "portal.access") || !user.customerId) redirect("/");
  const [s, appCtx] = await Promise.all([getSettings(), buildAppContext(user)]);
  const t = await getT(s);
  return (
    <AppProvider value={appCtx}>
      <div className="min-h-dvh bg-bg">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-sm font-bold text-brand-foreground">{s.business.name.slice(0, 1).toUpperCase()}</div>
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{s.business.name}</p><p className="text-xs text-muted">{t("portal.customer_account")}</p></div>
            </div>
            <div className="flex items-center gap-3"><span className="hidden text-[13px] text-muted sm:inline">{user.name}</span><PortalSignOut label={t("portal.sign_out")} /></div>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-6">{children}</main>
      </div>
    </AppProvider>
  );
}
