export interface CurrencyFmt {
  code: string; symbol: string; decimals: number; symbol_position: "before" | "after";
  thousand_separator: string; decimal_separator: string;
}

export function formatNumber(n: number, decimals: number, th = ",", dec = ".") {
  const neg = n < 0;
  const fixed = Math.abs(n).toFixed(decimals);
  const [i, f] = fixed.split(".");
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, th);
  return (neg ? "-" : "") + int + (f ? dec + f : "");
}

export function formatMoney(n: number | string | null | undefined, c: CurrencyFmt, opts: { symbol?: boolean } = {}) {
  const v = Number(n ?? 0);
  const s = formatNumber(v, c.decimals, c.thousand_separator, c.decimal_separator);
  if (opts.symbol === false) return s;
  const neg = s.startsWith("-");
  const abs = neg ? s.slice(1) : s;
  // Letter symbols (Rs, QR, AED…) read better with a space: "Rs 1,250.00"; signs stay tight: "$12.50".
  const gap = /[A-Za-z.]$/.test(c.symbol) ? " " : "";
  const out = c.symbol_position === "after" ? `${abs} ${c.symbol}` : `${c.symbol}${gap}${abs}`;
  return neg ? `-${out}` : out;
}

export function formatQty(n: number | string | null | undefined) {
  const v = Number(n ?? 0);
  return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

export function formatDate(d: string | Date | null | undefined, tz?: string) {
  if (!d) return "—";
  const date = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T00:00:00") : new Date(d);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", ...(tz && !(typeof d === "string" && d.length === 10) ? { timeZone: tz } : {}) });
}

export function formatDateTime(d: string | Date | null | undefined, tz?: string) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) });
}

export function toISODate(d: Date, tz = "UTC") {
  return d.toLocaleDateString("en-CA", { timeZone: tz });
}

export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Spells out an amount for A4 invoices, e.g. 1234.5 -> "One thousand two hundred thirty-four and 50/100". */
export function amountInWords(n: number, decimals = 2) {
  const ones = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const chunk = (x: number): string => {
    const h = Math.floor(x / 100), r = x % 100;
    const parts: string[] = [];
    if (h) parts.push(`${ones[h]} hundred`);
    if (r) parts.push(r < 20 ? ones[r] : tens[Math.floor(r / 10)] + (r % 10 ? "-" + ones[r % 10] : ""));
    return parts.join(" ");
  };
  const whole = Math.floor(Math.abs(n));
  const frac = Math.round((Math.abs(n) - whole) * 10 ** decimals);
  const scales = ["", " thousand", " million", " billion"];
  let i = 0, w = whole;
  const words: string[] = [];
  if (w === 0) words.push("zero");
  while (w > 0 && i < scales.length) {
    const c = w % 1000;
    if (c) words.unshift(chunk(c) + scales[i]);
    w = Math.floor(w / 1000);
    i++;
  }
  const s = words.join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1) + (decimals ? ` and ${String(frac).padStart(decimals, "0")}/${10 ** decimals}` : "");
}
