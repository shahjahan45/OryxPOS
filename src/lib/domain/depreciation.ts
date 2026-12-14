/**
 * v1.7: straight-line depreciation by whole months. An asset bought on 15 March starts losing value from April;
 * it never goes below its salvage (scrap) value. No useful life = not depreciated (e.g. land).
 */
export interface AssetForDep { purchase_date: string; cost: number; salvage_value: number; useful_life_months: number | null; disposed_on?: string | null }

export function monthsBetween(from: string, to: string) {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return Math.max(0, (ty - fy) * 12 + (tm - fm));
}

export function depreciation(a: AssetForDep, asOf: string) {
  const end = a.disposed_on && a.disposed_on < asOf ? a.disposed_on : asOf;
  const base = Math.max(0, a.cost - a.salvage_value);
  if (!a.useful_life_months || end < a.purchase_date) return { months: 0, monthly: 0, accumulated: 0, bookValue: end < a.purchase_date ? 0 : a.cost };
  const months = Math.min(a.useful_life_months, monthsBetween(a.purchase_date, end));
  const monthly = base / a.useful_life_months;
  const accumulated = Math.round(Math.min(base, monthly * months) * 10000) / 10000;
  return { months, monthly: Math.round(monthly * 10000) / 10000, accumulated, bookValue: Math.round((a.cost - accumulated) * 10000) / 10000 };
}

/** Depreciation for a period (from, to inclusive months): the accumulated amount at the end minus at the start. */
export function depreciationForPeriod(a: AssetForDep, from: string, to: string) {
  const dayBefore = new Date(`${from}T00:00:00Z`);
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
  const start = depreciation(a, dayBefore.toISOString().slice(0, 10)).accumulated;
  return Math.max(0, depreciation(a, to).accumulated - start);
}
