/**
 * Shared POS calculation engine. Used by the POS screen (client) and
 * re-run by the server on checkout, so client totals are never trusted.
 *
 * All money is handled as integer minor units (e.g. cents) to avoid binary
 * floating-point errors. Quantities may be decimals (up to 4 places).
 *
 * Order: line subtotal → line discount → cart discount (prorated) → tax → rounding → total.
 */

export type DiscountType = "percent" | "fixed";

export interface CartLineInput {
  qty: number;
  /** unit price in major units as entered/stored (e.g. 12.5) */
  unitPrice: number;
  taxRate: number; // percent, e.g. 10
  discountType?: DiscountType | null;
  /** percent (0-100) or fixed amount in major units for the whole line */
  discountValue?: number;
}

export interface CartInput {
  lines: CartLineInput[];
  cartDiscountType?: DiscountType | null;
  cartDiscountValue?: number;
  pricesIncludeTax: boolean;
  decimals: number; // currency decimals
  /** cash rounding increment in major units, e.g. 0.05; 0 = none */
  roundingIncrement?: number;
}

export interface CartLineResult {
  gross: number; // qty × unit price (minor)
  lineDiscount: number; // minor
  cartDiscountShare: number; // minor
  net: number; // after discounts, excluding tax (minor)
  tax: number; // minor
  total: number; // what the customer pays for this line (minor)
}

export interface CartResult {
  lines: CartLineResult[];
  subtotal: number; // sum of gross (minor)
  discountTotal: number; // line + cart discounts (minor)
  taxTotal: number; // minor
  beforeRounding: number;
  rounding: number; // minor, may be negative
  grandTotal: number; // minor
  /** tax summary by rate */
  taxByRate: { rate: number; taxable: number; tax: number }[];
}

export const toMinor = (major: number, decimals: number) =>
  Math.round(Number((major * 10 ** decimals).toFixed(6)));
export const toMajor = (minor: number, decimals: number) =>
  Number((minor / 10 ** decimals).toFixed(decimals));

/** Round half away from zero (commercial rounding). */
export function roundHalfUp(n: number) {
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

/** Split `amount` across `weights` proportionally, making the parts sum exactly to amount. */
export function prorate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (amount === 0 || total === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (amount * w) / total);
  const floored = raw.map((r) => Math.floor(r));
  let remainder = amount - floored.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (const o of order) {
    if (remainder <= 0) break;
    floored[o.i] += 1;
    remainder -= 1;
  }
  return floored;
}

export function calculateCart(input: CartInput): CartResult {
  const d = input.decimals;
  const lines = input.lines.map((l) => {
    const qty = Number(l.qty);
    const gross = roundHalfUp(qty * toMinor(Number(l.unitPrice), d));
    let lineDiscount = 0;
    const dv = Number(l.discountValue ?? 0);
    if (l.discountType === "percent" && dv > 0) {
      lineDiscount = roundHalfUp((gross * Math.min(dv, 100)) / 100);
    } else if (l.discountType === "fixed" && dv > 0) {
      lineDiscount = Math.min(toMinor(dv, d), gross);
    }
    return { gross, lineDiscount, afterLine: gross - lineDiscount, taxRate: Number(l.taxRate) || 0 };
  });

  const afterLineTotal = lines.reduce((a, l) => a + l.afterLine, 0);
  let cartDiscount = 0;
  const cdv = Number(input.cartDiscountValue ?? 0);
  if (input.cartDiscountType === "percent" && cdv > 0) {
    cartDiscount = roundHalfUp((afterLineTotal * Math.min(cdv, 100)) / 100);
  } else if (input.cartDiscountType === "fixed" && cdv > 0) {
    cartDiscount = Math.min(toMinor(cdv, d), afterLineTotal);
  }
  const shares = prorate(cartDiscount, lines.map((l) => l.afterLine));

  const results: CartLineResult[] = lines.map((l, i) => {
    const discounted = l.afterLine - shares[i];
    let net: number, tax: number, total: number;
    if (input.pricesIncludeTax) {
      total = discounted;
      net = roundHalfUp((discounted * 100) / (100 + l.taxRate));
      tax = total - net;
    } else {
      net = discounted;
      tax = roundHalfUp((net * l.taxRate) / 100);
      total = net + tax;
    }
    return { gross: l.gross, lineDiscount: l.lineDiscount, cartDiscountShare: shares[i], net, tax, total };
  });

  const subtotal = results.reduce((a, r) => a + r.gross, 0);
  const discountTotal = results.reduce((a, r) => a + r.lineDiscount + r.cartDiscountShare, 0);
  const taxTotal = results.reduce((a, r) => a + r.tax, 0);
  const beforeRounding = results.reduce((a, r) => a + r.total, 0);

  let rounding = 0;
  const inc = toMinor(Number(input.roundingIncrement ?? 0), d);
  if (inc > 0) {
    const rounded = roundHalfUp(beforeRounding / inc) * inc;
    rounding = rounded - beforeRounding;
  }

  const byRate = new Map<number, { taxable: number; tax: number }>();
  results.forEach((r, i) => {
    const rate = lines[i].taxRate;
    const cur = byRate.get(rate) ?? { taxable: 0, tax: 0 };
    cur.taxable += r.net;
    cur.tax += r.tax;
    byRate.set(rate, cur);
  });

  return {
    lines: results,
    subtotal,
    discountTotal,
    taxTotal,
    beforeRounding,
    rounding,
    grandTotal: beforeRounding + rounding,
    taxByRate: [...byRate.entries()].map(([rate, v]) => ({ rate, ...v })).sort((a, b) => a.rate - b.rate),
  };
}

export interface PaymentInput {
  methodType: string; // cash | card | ...
  amount: number; // minor
}

/**
 * Settle payments against a total. Only cash may exceed the amount due
 * (the excess becomes change). Returns applied amounts, change and balance.
 */
export function settlePayments(totalMinor: number, payments: PaymentInput[]) {
  const nonCash = payments.filter((p) => p.methodType !== "cash").reduce((a, p) => a + p.amount, 0);
  const cash = payments.filter((p) => p.methodType === "cash").reduce((a, p) => a + p.amount, 0);
  if (nonCash > totalMinor) {
    return { ok: false as const, error: "Non-cash payments cannot exceed the amount due" };
  }
  const tendered = nonCash + cash;
  const change = Math.max(0, tendered - totalMinor);
  const paid = Math.min(tendered, totalMinor);
  const balance = totalMinor - paid;
  return { ok: true as const, tendered, paid, change, balance, cashApplied: cash - change };
}

/** Weighted-average cost after receiving stock. */
export function weightedAverageCost(
  currentQty: number,
  currentCost: number,
  receivedQty: number,
  receivedCost: number,
) {
  const q = Math.max(0, currentQty);
  const total = q + receivedQty;
  if (total <= 0) return receivedCost;
  return Number(((q * currentCost + receivedQty * receivedCost) / total).toFixed(4));
}

export function paymentStatus(grandTotal: number, paid: number): "paid" | "partial" | "unpaid" {
  if (grandTotal <= 0 || paid >= grandTotal) return "paid";
  if (paid > 0) return "partial";
  return "unpaid";
}
