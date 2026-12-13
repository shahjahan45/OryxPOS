import Link from "next/link";
import { FileQuestion } from "lucide-react";
export default function NotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center p-6 text-center">
      <FileQuestion className="h-10 w-10 text-muted" />
      <h1 className="mt-3 text-xl font-semibold">Page not found</h1>
      <p className="mt-1 text-sm text-muted">The page or record you are looking for does not exist or was removed.</p>
      <Link href="/" className="mt-5 inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-foreground">Go to home</Link>
    </div>
  );
}
