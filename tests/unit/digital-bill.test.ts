import { describe, it, expect } from "vitest";
import { billMessage, displayMobile, isPublicBase, normalizeMobile, whatsappUrl } from "@/lib/digital-bill";
import type { ReceiptData } from "@/lib/receipt/types";

const cur = { code: "QAR", symbol: "QR", decimals: 2, symbol_position: "before" as const, thousand_separator: ",", decimal_separator: "." };
const data = {
  business: { name: "Oryx Mart", legal_name: "", address: "", phone: "", email: "", website: "", tax_number: "", logo_url: "" },
  branch: { name: "Doha", address: "", phone: "", email: "", tax_number: "", header: "", footer: "" },
  sale: { id: 1, invoice_no: "INV-000042", created_at: "2026-12-13T08:30:00Z", status: "completed", payment_status: "paid", payment_status_label: "Paid", cashier: "Casey", salesperson: null,
    register: null, offline_receipt_no: null, due_date: null, note: null, tax_inclusive: false, customer: { name: "Walk-in", phone: null, address: null, tax_id: null, is_walk_in: true } },
  currency: cur, fx: null,
  items: [{ name: "Milk 1L", sku: "M1", qty: 2, unit_price: 6.5, discount: 0, tax_rate: 0, tax: 0, total: 13, amount: 13 }],
  taxes: [], totals: { subtotal: 13, discount: 0, tax: 0, rounding: 0, total: 13, paid: 20, change: 7, balance: 0, returned: 0, item_count: 2 },
  payments: [{ method: "Cash", amount: 20, tendered: 20, currency_code: null, foreign_amount: null }],
  tax_label: "VAT", timezone: "Asia/Qatar", is_copy: false, amount_in_words: "", labels: {},
} as unknown as ReceiptData;
const TEMPLATE = "Thank you for shopping at {store}!\nBill {invoice} · {date}\n\n{items}\n\n*Total {total}*\n{payments}\n{link}\nThanks";

describe("digital bills", () => {
  it("reads local and international mobile numbers", () => {
    expect(normalizeMobile("5512 3456", "QA")).toMatchObject({ ok: true, digits: "97455123456" });
    expect(normalizeMobile("+974 5512-3456", "QA")).toMatchObject({ ok: true, digits: "97455123456" });
    expect(normalizeMobile("0094 77 123 4567", "QA")).toMatchObject({ ok: true, digits: "94771234567" });
    expect(normalizeMobile("077 123 4567", "LK")).toMatchObject({ ok: true, digits: "94771234567" });
    expect(normalizeMobile("12", "QA").ok).toBe(false);
    expect(normalizeMobile("", "QA").ok).toBe(false);
    expect(normalizeMobile("55x12", "QA").ok).toBe(false);
    expect(displayMobile("97455123456")).toBe("+974 5512 3456");
  });
  it("writes the bill as WhatsApp text, with items, totals, change and the link", () => {
    const m = billMessage(data, TEMPLATE, { link: "https://pos.example.com/bill/abc", includeItems: true });
    expect(m).toContain("Oryx Mart");
    expect(m).toContain("INV-000042");
    expect(m).toContain("Milk 1L\n   2 x QR 6.50 = QR 13.00");
    expect(m).toContain("*Total QR 13.00*");
    expect(m).toContain("Change: QR 7.00");
    expect(m).toContain("https://pos.example.com/bill/abc");
    const noLink = billMessage(data, TEMPLATE, { link: null, includeItems: false });
    expect(noLink).not.toContain("View or download");
    expect(noLink).not.toContain("Milk");
    expect(noLink).not.toMatch(/\n{3,}/);
  });
  it("builds WhatsApp links and recognises public addresses", () => {
    expect(whatsappUrl("97455123456", "Hi & bye")).toBe("https://wa.me/97455123456?text=Hi%20%26%20bye");
    expect(whatsappUrl("97455123456", "x", "app")).toBe("whatsapp://send?phone=97455123456&text=x");
    expect(whatsappUrl("97455123456", "x", "web")).toContain("web.whatsapp.com/send?phone=97455123456");
    for (const u of ["http://localhost:3000", "http://192.168.1.20:3000", "http://10.0.0.5", "http://172.20.1.1", "http://shop.local"]) expect(isPublicBase(u)).toBe(false);
    expect(isPublicBase("https://pos.example.com")).toBe(true);
    expect(isPublicBase("not a url")).toBe(false);
  });
});
