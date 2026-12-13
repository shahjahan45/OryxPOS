import { ResetForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Choose a new password" };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Choose a new password</h1>
        {token ? <ResetForm token={token} /> : <p className="mt-2 text-sm text-muted">This link is incomplete. Open the link from the email again, or ask for a new one.</p>}
        <p className="mt-5 text-center text-xs"><a href="/login" className="text-brand hover:underline">Back to sign in</a></p>
      </div>
    </div>
  );
}
