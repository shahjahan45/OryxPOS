import { redirect } from "next/navigation";
import { MonitorSmartphone } from "lucide-react";
import { getCurrentUser } from "@/server/request";
import { getSettings, getT } from "@/server/settings";
import { BrandLogo } from "@/components/app/brand-mark";
import { AuthPanel } from "@/components/auth/auth-panel";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Back office sign-in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect("/");
  const settings = await getSettings();
  const sp = await searchParams;
  const t = await getT(settings);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <AuthPanel title={t("login.tagline")} sub={t("login.tagline_sub")} businessName={settings.business.name} />
      <div className="flex flex-col p-6">
        <div className="flex justify-end">
          <a href="/cashier" className="press inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-ink hover:border-brand/40 hover:text-brand">
            <MonitorSmartphone className="h-4 w-4" /> Cashier sign-in
          </a>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm animate-page-in">
            <div className="mb-8 lg:hidden"><BrandLogo sub={settings.business.name} /></div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-brand">Admin</span>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight">{t("login.title")}</h1>
            <p className="mt-1 text-sm text-muted">{t("login.subtitle")}</p>
            {sp.expired && <p className="mt-4 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning" role="status">{t("login.expired")}</p>}
            <LoginForm labels={{ identifier: t("login.identifier"), password: t("login.password"), submit: t("login.submit"), forgot: t("login.forgot") }} />
          </div>
        </div>
      </div>
    </div>
  );
}
