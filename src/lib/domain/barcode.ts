/**
 * Barcode helpers shared by the server lookup and the supermarket till (pure, no I/O).
 *
 * Weighing scales print EAN-13 labels that start with an in-store prefix (usually 20–29):
 *   PP IIIII VVVVV C   prefix · item code (PLU) · weight or price · check digit
 * The item code is matched to the product's SKU or barcode; the value becomes the quantity
 * (weight, e.g. 01250 with 3 decimals = 1.250 kg) or the line price.
 */

export interface ScaleSettings {
  scale_enabled: boolean; scale_prefixes: string; scale_item_digits: number; scale_value: "weight" | "price"; scale_decimals: number;
}

export interface ScaleCode { prefix: string; item_code: string; kind: "weight" | "price"; value: number }

/** EAN-13 / EAN-8 / UPC-A check digit. */
export function eanCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidEan(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  return eanCheckDigit(code.slice(0, -1)) === Number(code.at(-1));
}

/** Reads a scale label, or returns null when the code is not one (or scale labels are switched off). */
export function parseScaleBarcode(code: string, s: ScaleSettings): ScaleCode | null {
  if (!s.scale_enabled || !/^\d{13}$/.test(code)) return null;
  const prefixes = s.scale_prefixes.split(",").map((p) => p.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const prefix = prefixes.find((p) => code.startsWith(p));
  if (!prefix) return null;
  if (!isValidEan(code)) return null;
  const itemEnd = prefix.length + s.scale_item_digits;
  const valueDigits = code.slice(itemEnd, 12);
  if (valueDigits.length < 3) return null;
  const value = Number(valueDigits) / 10 ** s.scale_decimals;
  if (!(value > 0)) return null;
  return { prefix, item_code: code.slice(prefix.length, itemEnd), kind: s.scale_value, value };
}

/**
 * What the cashier typed or scanned: "12345", or a quantity first: "3*12345" / "3x12345" / "1.5*apple".
 * Scanners send the code followed by Enter; stray control characters are removed.
 */
export function parseScanInput(raw: string): { qty: number | null; code: string } {
  const clean = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  const m = /^(\d+(?:[.,]\d{1,3})?)\s*[*xX×]\s*(.+)$/.exec(clean);
  if (m) {
    const qty = Number(m[1].replace(",", "."));
    if (qty > 0 && qty <= 100000) return { qty, code: m[2].trim() };
  }
  return { qty: null, code: clean };
}
