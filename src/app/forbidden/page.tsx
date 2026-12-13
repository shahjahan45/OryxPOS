import Link from "next/link";
import { ShieldAlert } from "lucide-react";
export const metadata = { title: "Access denied" };
export default function Forbidden() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center p-6 text-center">
      <ShieldAlert className="h-10 w-10 text-danger" />
      <h1 className="mt-3 text-xl font-semibold">You don&apos;t have access to this page</h1>
      <p className="mt-1 max-w-sm text-sm text-muted">Your role does not include this permission. Ask an administrator if you need access.</p>
      <Link href="/" className="mt-5 inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-foreground">Go to home</Link>
    </div>
  );
}
