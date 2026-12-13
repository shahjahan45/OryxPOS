import { describe, it, expect } from "vitest";
import { EscPos, escposReceipt, toAscii, toMonoImage } from "@/lib/receipt/escpos";
import { DESIGN_DEFAULTS, type ReceiptData } from "@/lib/receipt/types";
import { isPrivateAddress } from "@/server/services/printers";

const usd = { code: "USD", symbol: "$", decimals: 2, symbol_position: "before" as const, thousand_separator: ",", decimal_separator: "." };
function sample(): ReceiptData {
  return {
    business: { name: "Test Shop", legal_name: "", address: "1 Main St", phone: "123", email: "", website: "", tax_number: "T-1", logo_url: "" },
    branch: { name: "Main", address: "", phone: "", email: "", tax_number: "", header: "", footer: "" },
    sale: { id: 1, invoice_no: "INV-000001", created_at: "2026-12-01T10:00:00Z", status: "completed", payment_status: "paid", payment_status_label: "Paid",
      cashier: "Cass", salesperson: null, register: "Till 1", offline_receipt_no: null, due_date: null, note: null, tax_inclusive: false,
      customer: { name: "Walk-in", phone: null, address: null, tax_id: null, is_walk_in: true } },
    currency: usd as never, fx: null,
    items: [{ name: "Crème brûlée – large", sku: "CB1", qty: 2, unit_price: 3.5, discount: 0, tax_rate: 10, tax: 0.7, total: 7.7, amount: 7 }],
    taxes: [{ rate: 10, taxable: 7, tax: 0.7 }],
    totals: { subtotal: 7, discount: 0, tax: 0.7, rounding: 0, total: 7.7, paid: 10, change: 2.3, balance: 0, returned: 0, item_count: 2 },
    payments: [{ method: "Cash", amount: 7.7, tendered: 10, currency_code: null, foreign_amount: null }],
    tax_label: "VAT", timezone: "UTC", is_copy: false, amount_in_words: "", labels: {},
  };
}
const ascii = (b: Uint8Array) => Buffer.from(b).toString("latin1");

describe("ESC/POS receipts", () => {
  it("starts with a reset, ends with a cut, and keeps every line inside the paper width", () => {
    for (const cols of [32, 48]) {
      const bytes = escposReceipt(sample(), DESIGN_DEFAULTS, { cols, cut: true, openDrawer: false });
      expect([...bytes.slice(0, 2)]).toEqual([0x1b, 0x40]);
      expect(ascii(bytes)).toContain("\x1dV"); // GS V cut
      const text = ascii(bytes);
      expect(text).toContain("INV-000001");
      expect(text).toContain("Creme brulee - large");
      // item rows ("2 x 3.50 ... 7.00") are exactly one paper width
      const row = text.split("\n").find((l) => l.includes("2 x 3.50"))!;
      expect(row.slice(row.indexOf("  2 x 3.50"))).toHaveLength(cols);
    }
  });
  it("opens the drawer only when asked", () => {
    const pulse = "\x1bp";
    expect(ascii(escposReceipt(sample(), DESIGN_DEFAULTS, { cols: 48, cut: false, openDrawer: true }))).toContain(pulse);
    expect(ascii(escposReceipt(sample(), DESIGN_DEFAULTS, { cols: 48, cut: false, openDrawer: false }))).not.toContain(pulse);
  });
  it("left/right lines pad to the width", () => {
    const p = new EscPos(32);
    p.lr("Total", "$7.70");
    expect(ascii(p.bytes()).replace("\n", "")).toHaveLength(32);
  });
  it("simplifies non-ASCII text and dithers images to 1 bit", () => {
    expect(toAscii("Café “Ω”")).toBe('Cafe "?"');
    const rgba = new Uint8ClampedArray(16 * 2 * 4).fill(0); // all black, opaque
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
    const img = toMonoImage(rgba, 16, 2);
    expect(img.width).toBe(16);
    expect([...img.data]).toEqual([255, 255, 255, 255]);
  });
});

describe("network printer addresses", () => {
  it("allows only local-network addresses", () => {
    for (const ip of ["192.168.1.50", "10.0.0.9", "172.16.4.2", "127.0.0.1", "::1", "fd00::5"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "100.64.0.1", "2001:4860::8888"]) expect(isPrivateAddress(ip)).toBe(false);
  });
});
