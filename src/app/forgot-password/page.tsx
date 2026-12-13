import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { emailConfigured } from "@/server/email";
import { ForgotForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Forgot password" };

export default async function Page() {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Forgot your password?</h1>
        {emailConfigured() ? (
          <>
            <p className="mt-1 text-sm text-muted">Enter the email address on your account. We will send a link to choose a new password.</p>
            <ForgotForm />
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">Password reset by email is not set up for this system. Ask an administrator to reset your password in Settings &gt; Users.</p>
        )}
        <p className="mt-5 text-center text-xs"><a href="/login" className="text-brand hover:underline">Back to sign in</a></p>
      </div>
    </div>
  );
}
