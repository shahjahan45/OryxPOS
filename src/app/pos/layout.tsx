import { AppProvider } from "@/components/app/app-context";
import { redirect } from "next/navigation";
import { getCurrentUser, pageUser } from "@/server/request";
import { buildAppContext } from "@/server/app-context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Point of sale" };

export default async function PosLayout({ children }: { children: React.ReactNode }) {
  if (!(await getCurrentUser())) redirect("/cashier");
  const user = await pageUser("pos.sell");
  const value = await buildAppContext(user);
  return <AppProvider value={value}>{children}</AppProvider>;
}
