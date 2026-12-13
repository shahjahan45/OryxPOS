import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { ChangePasswordForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Change password" };

export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Change password</h1>
        <p className="mt-1 text-sm text-muted">
          {user.mustChangePassword ? "For your security, set a new password before continuing." : `Signed in as ${user.name}.`}
        </p>
        <ChangePasswordForm forced={user.mustChangePassword} />
      </div>
    </div>
  );
}
