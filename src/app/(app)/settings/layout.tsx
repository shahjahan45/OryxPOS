import { pageUser } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader } from "@/components/ui/misc";
import { TabsNav } from "@/components/shared/tabs-nav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const u = await pageUser("settings.view", "users.view", "roles.manage", "branches.manage", "system.manage");
  const tabs = [
    can(u, "settings.view") && { href: "/settings", label: "Business" },
    can(u, "settings.view") && { href: "/settings/pos", label: "POS" },
    can(u, "settings.view") && { href: "/settings/bill-designer", label: "Bill designer" },
    (can(u, "branches.manage") || can(u, "settings.view")) && { href: "/settings/printers", label: "Printers" },
    can(u, "settings.view") && { href: "/settings/digital-bills", label: "Digital bills" },
    can(u, "settings.view") && { href: "/settings/communications", label: "Communications" },
    can(u, "settings.view") && { href: "/settings/payments", label: "Tax & payments" },
    can(u, "settings.view") && { href: "/settings/price-levels", label: "Price levels" },
    (can(u, "branches.manage") || can(u, "settings.view")) && { href: "/settings/branches", label: "Branches & registers" },
    can(u, "settings.view") && { href: "/settings/numbering", label: "Numbering" },
    can(u, "settings.view") && { href: "/settings/currencies", label: "Currencies" },
    can(u, "settings.view") && { href: "/settings/commissions", label: "Commissions" },
    can(u, "settings.view") && { href: "/settings/language", label: "Language" },
    can(u, "settings.view") && { href: "/settings/security", label: "Security & email" },
    can(u, "users.view") && { href: "/settings/users", label: "Users" },
    can(u, "roles.manage") && { href: "/settings/roles", label: "Roles & permissions" },
    (can(u, "system.manage") || can(u, "settings.view")) && { href: "/settings/system", label: "System & backup" },
  ].filter(Boolean) as { href: string; label: string }[];
  return (
    <>
      <PageHeader title="Settings" description="Configure the business, selling rules, staff access and system." />
      <TabsNav tabs={tabs} />
      {children}
    </>
  );
}
