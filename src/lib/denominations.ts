/**
 * v1.7: notes and coins in the cash drawer, per currency, largest first (used to count cash at closing).
 * Coins below the smallest unit people still use are left out. Unknown currencies get a general list.
 */
const LISTS: Record<string, number[]> = {
  QAR: [500, 200, 100, 50, 10, 5, 1, 0.5, 0.25],
  SAR: [500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25],
  AED: [1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.5, 0.25],
  LKR: [5000, 2000, 1000, 500, 100, 50, 20, 10, 5, 2, 1],
  USD: [100, 50, 20, 10, 5, 2, 1, 0.25, 0.1, 0.05, 0.01],
  EUR: [500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01],
  GBP: [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01],
  INR: [500, 200, 100, 50, 20, 10, 5, 2, 1],
  KWD: [20, 10, 5, 1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01],
  BHD: [20, 10, 5, 1, 0.5, 0.1, 0.05, 0.025, 0.01],
  OMR: [50, 20, 10, 5, 1, 0.5, 0.1, 0.05, 0.025, 0.01],
};
const GENERAL = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1, 0.05, 0.01];

export function denominationsFor(code: string | null | undefined): number[] {
  return LISTS[(code ?? "").toUpperCase()] ?? GENERAL;
}

/** A saved count ({"100": 3, "0.5": 4}) as rows, largest note first. */
export function countRows(counts: Record<string, number> | null | undefined) {
  return Object.entries(counts ?? {}).map(([d, n]) => ({ value: Number(d), count: Number(n), amount: Math.round(Number(d) * Number(n) * 10000) / 10000 }))
    .filter((r) => Number.isFinite(r.value) && r.count > 0).sort((a, b) => b.value - a.value);
}

/** Splits an amount into notes and coins, largest first (demo data and "suggest a count"). Any remainder below the smallest coin is dropped. */
export function breakDown(amount: number, denoms: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.round(amount * 100);
  for (const d of denoms) {
    const cents = Math.round(d * 100);
    if (cents <= 0) continue;
    const n = Math.floor(left / cents);
    if (n > 0) { out[String(d)] = n; left -= n * cents; }
  }
  return out;
}
