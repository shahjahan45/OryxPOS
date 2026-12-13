"use client";
import { AlertTriangle } from "lucide-react";
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center p-6 text-center">
      <AlertTriangle className="h-10 w-10 text-warning" />
      <h1 className="mt-3 text-xl font-semibold">Something went wrong</h1>
      <p className="mt-1 text-sm text-muted">Please try again. If it keeps happening, share this reference with support: <span className="font-mono">{error.digest ?? "n/a"}</span></p>
      <button onClick={reset} className="mt-5 inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-foreground">Try again</button>
    </div>
  );
}
