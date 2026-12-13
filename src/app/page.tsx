import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";

export const dynamic = "force-dynamic";

export default async function Root() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const has = (p: string) => user.permissions.includes(p);
  if (has("portal.access") && !has("dashboard.view") && !has("pos.sell")) redirect("/portal");
  if (has("pos.sell") && !has("backoffice.access") && user.roleSlug !== "super_admin") redirect("/pos/home");
  const start = user.preferences.start_page;
  if (start === "pos" && has("pos.sell")) redirect("/pos/home");
  if (start === "dashboard" && has("dashboard.view")) redirect("/dashboard");
  if (has("dashboard.view") || has("pos.sell")) redirect("/home");
  if (has("portal.access")) redirect("/portal");
  redirect("/forbidden");
}
