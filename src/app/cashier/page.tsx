import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { getSettings } from "@/server/settings";
import { CashierLogin } from "./cashier-login";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cashier sign-in" };

export default async function CashierPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const user = await getCurrentUser();
  if (user?.permissions.includes("pos.sell")) redirect("/pos/home");
  const s = await getSettings();
  const sp = await searchParams;
  return <CashierLogin businessName={s.business.name} pinAllowed={s.pos.allow_pin_login ?? true} expired={!!sp.expired} timezone={s.business.timezone || "UTC"} />;
}
