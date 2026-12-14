import { pageUser } from "@/server/request";
import { can } from "@/server/auth";
import { PageHeader } from "@/components/ui/misc";
import { TabsNav } from "@/components/shared/tabs-nav";

/** v1.7: cash and bank: accounts, cash book, cheques, other income, owner capital and fixed assets. */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const u = await pageUser("accounts.view", "cheques.manage", "assets.manage");
  const view = can(u, "accounts.view");
  const tabs = [
    view && { href: "/finance", label: "Accounts" },
    view && { href: "/finance/cash-book", label: "Cash book" },
    (view || can(u, "cheques.manage")) && { href: "/finance/cheques", label: "Cheques" },
    view && { href: "/finance/income", label: "Other income" },
    view && { href: "/finance/owner", label: "Owner capital" },
    (view || can(u, "assets.manage")) && { href: "/finance/assets", label: "Fixed assets" },
  ].filter(Boolean) as { href: string; label: string }[];
  return (
    <>
      <PageHeader title="Cash & bank" description="Where the money is: cash and bank balances, cheques, other income, the owner's money and the shop's assets." />
      <TabsNav tabs={tabs} />
      {children}
    </>
  );
}
