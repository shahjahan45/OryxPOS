/**
 * Work that must never delay or fail the request that started it (PDF invoices, messages).
 * Errors are logged, never thrown. Tests can wait for the queue with `drainBackground()`.
 */
const pending = new Set<Promise<unknown>>();

export function runInBackground(name: string, fn: () => Promise<unknown>) {
  const p: Promise<unknown> = new Promise((r) => setImmediate(r))
    .then(fn)
    .catch((e) => console.error(`[background:${name}]`, e instanceof Error ? e.message : e))
    .finally(() => pending.delete(p));
  pending.add(p);
}

export async function drainBackground() {
  while (pending.size) await Promise.allSettled([...pending]);
}
