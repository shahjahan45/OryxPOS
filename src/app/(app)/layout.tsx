import { AppShell } from "@/components/app/shell";
import { AppProvider } from "@/components/app/app-context";
import { redirect } from "next/navigation";
import { pageUser } from "@/server/request";
import { can } from "@/server/auth";
import { buildAppContext } from "@/server/app-context";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await pageUser();
  // Cashier accounts (no back-office access) work on the cashier screen only.
  if (user.roleSlug !== "super_admin" && !can(user, "backoffice.access")) redirect(can(user, "pos.sell") ? "/pos/home" : "/forbidden");
  const value = await buildAppContext(user);
  return (
    <AppProvider value={value}>
      <AppShell savedTheme={user.preferences.theme ?? null}>{children}</AppShell>
    </AppProvider>
  );
}
