// Simple in-memory fixed-window limiter. For multi-instance deployments use a
// shared store (Redis); documented in DEPLOYMENT.md.
const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  b.count++;
  if (b.count > limit) return { ok: false, retryAfter: Math.ceil((b.reset - now) / 1000) };
  return { ok: true, retryAfter: 0 };
}

export function resetRateLimits() {
  buckets.clear();
}

/** Failure-only limiter: `blocked` checks without counting, `recordFailure` counts one failure. */
export function blocked(key: string, limit: number) {
  const b = buckets.get(key);
  return !!b && b.reset >= Date.now() && b.count >= limit;
}
export function recordFailure(key: string, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) buckets.set(key, { count: 1, reset: now + windowMs });
  else b.count++;
}
