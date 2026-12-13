import { describe, it, expect } from "vitest";
import { calculateCart, prorate, settlePayments, weightedAverageCost, paymentStatus, toMinor, toMajor } from "@/lib/domain/cart";

const base = { pricesIncludeTax: false, decimals: 2 };

describe("money helpers", () => {
  it("converts without floating point drift", () => {
    expect(toMinor(0.1 + 0.2, 2)).toBe(30);
    expect(toMinor(19.99, 2)).toBe(1999);
    expect(toMinor(1.005, 2)).toBe(101);
    expect(toMajor(1999, 2)).toBe(19.99);
    expect(toMinor(1234, 0)).toBe(1234);
    expect(toMinor(1.2345, 3)).toBe(1235);
  });
});

describe("prorate", () => {
  it("always sums exactly to the amount", () => {
    expect(prorate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    const parts = prorate(1001, [333, 333, 334, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1001);
  });
  it("handles zero amount and zero weights", () => {
    expect(prorate(0, [5, 5])).toEqual([0, 0]);
    expect(prorate(10, [0, 0])).toEqual([0, 0]);
  });
});

describe("calculateCart", () => {
  it("adds exclusive tax per line", () => {
    const r = calculateCart({ ...base, lines: [{ qty: 2, unitPrice: 10, taxRate: 10 }, { qty: 1, unitPrice: 5, taxRate: 0 }] });
    expect(r.subtotal).toBe(2500);
    expect(r.taxTotal).toBe(200);
    expect(r.grandTotal).toBe(2700);
    expect(r.taxByRate).toEqual([{ rate: 0, taxable: 500, tax: 0 }, { rate: 10, taxable: 2000, tax: 200 }]);
  });

  it("extracts inclusive tax without changing the total", () => {
    const r = calculateCart({ ...base, pricesIncludeTax: true, lines: [{ qty: 1, unitPrice: 11, taxRate: 10 }] });
    expect(r.grandTotal).toBe(1100);
    expect(r.lines[0].net).toBe(1000);
    expect(r.taxTotal).toBe(100);
  });

  it("applies line discounts before the cart discount, then tax", () => {
    const r = calculateCart({
      ...base,
      lines: [{ qty: 1, unitPrice: 100, taxRate: 10, discountType: "percent", discountValue: 10 }, { qty: 1, unitPrice: 50, taxRate: 10, discountType: "fixed", discountValue: 5 }],
      cartDiscountType: "fixed", cartDiscountValue: 13.5,
    });
    // after line discounts: 90 + 45 = 135; cart discount 13.50 prorated 9.00 / 4.50
    expect(r.lines.map((l) => l.cartDiscountShare)).toEqual([900, 450]);
    expect(r.discountTotal).toBe(1000 + 500 + 1350);
    expect(r.taxTotal).toBe(810 + 405);
    expect(r.grandTotal).toBe(12150 + 1215);
  });

  it("never discounts below zero", () => {
    const r = calculateCart({ ...base, lines: [{ qty: 1, unitPrice: 10, taxRate: 0, discountType: "fixed", discountValue: 50 }], cartDiscountType: "percent", cartDiscountValue: 150 });
    expect(r.grandTotal).toBe(0);
  });

  it("supports decimal quantities (weighed items)", () => {
    const r = calculateCart({ ...base, lines: [{ qty: 0.375, unitPrice: 12.99, taxRate: 0 }] });
    expect(r.grandTotal).toBe(487); // 4.87125 -> 4.87
  });

  it("applies cash rounding to the nearest increment", () => {
    const r = calculateCart({ ...base, roundingIncrement: 0.05, lines: [{ qty: 1, unitPrice: 9.97, taxRate: 0 }] });
    expect(r.beforeRounding).toBe(997);
    expect(r.rounding).toBe(-2);
    expect(r.grandTotal).toBe(995);
  });

  it("works with zero-decimal currencies", () => {
    const r = calculateCart({ pricesIncludeTax: false, decimals: 0, lines: [{ qty: 3, unitPrice: 1500, taxRate: 8 }] });
    expect(r.grandTotal).toBe(4860);
  });
});

describe("settlePayments", () => {
  it("gives change only from cash", () => {
    expect(settlePayments(1250, [{ methodType: "cash", amount: 2000 }])).toMatchObject({ ok: true, paid: 1250, change: 750, balance: 0 });
  });
  it("rejects card over-payment", () => {
    expect(settlePayments(1000, [{ methodType: "card", amount: 1500 }]).ok).toBe(false);
  });
  it("supports split payments and partial (credit) balances", () => {
    expect(settlePayments(1000, [{ methodType: "card", amount: 400 }, { methodType: "cash", amount: 300 }])).toMatchObject({ ok: true, paid: 700, balance: 300, change: 0 });
  });
});

describe("weightedAverageCost / paymentStatus", () => {
  it("blends existing and received cost", () => {
    expect(weightedAverageCost(10, 5, 10, 7)).toBe(6);
    expect(weightedAverageCost(-3, 5, 10, 7)).toBe(7); // negative stock is ignored
    expect(weightedAverageCost(0, 0, 0, 4)).toBe(4);
  });
  it("derives payment status", () => {
    expect(paymentStatus(100, 100)).toBe("paid");
    expect(paymentStatus(100, 40)).toBe("partial");
    expect(paymentStatus(100, 0)).toBe("unpaid");
  });
});
