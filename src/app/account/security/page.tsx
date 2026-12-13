import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/server/request";
import { sql } from "@/server/db";
import { TwoFactorPanel } from "./panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Two-factor sign-in" };

export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const [u] = await sql`select coalesce(jsonb_array_length(totp_recovery), 0)::int as codes from users where id = ${user.id}`;
  return (
    <div className="flex min-h-dvh items-start justify-center p-6 sm:items-center">
      <div className="w-full max-w-lg rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-sm">
        {!user.mfaSetupRequired && <Link href="/" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" />Back</Link>}
        <h1 className="text-xl font-semibold">Two-factor sign-in</h1>
        <p className="mt-1 text-sm text-muted">
          {user.mfaSetupRequired
            ? "Your business requires administrators to use two-factor sign-in. Set it up to continue."
            : "Protect your account with a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy and others) in addition to your password."}
        </p>
        <TwoFactorPanel enabled={user.totpEnabled} codesLeft={u.codes} required={user.mfaSetupRequired} />
      </div>
    </div>
  );
}
