import { describe, it, expect } from "vitest";
import { depreciation, depreciationForPeriod, monthsBetween } from "@/lib/domain/depreciation";
describe("v1.7 depreciation (straight line, whole months)", () => {
  const a = { purchase_date: "2026-01-15", cost: 1200, salvage_value: 0, useful_life_months: 12 };
  it("counts whole months", () => {
    expect(monthsBetween("2026-01-15", "2026-01-31")).toBe(0);
    expect(monthsBetween("2026-01-15", "2026-04-01")).toBe(3);
  });
  it("depreciates monthly down to the salvage value", () => {
    expect(depreciation(a, "2026-01-31").accumulated).toBe(0);
    expect(depreciation(a, "2026-07-01")).toMatchObject({ months: 6, monthly: 100, accumulated: 600, bookValue: 600 });
    expect(depreciation(a, "2030-01-01").bookValue).toBe(0);
    expect(depreciation({ ...a, salvage_value: 200 }, "2030-01-01").bookValue).toBe(200);
  });
  it("does not depreciate land and stops at disposal", () => {
    expect(depreciation({ ...a, useful_life_months: null }, "2030-01-01").bookValue).toBe(1200);
    expect(depreciation({ ...a, disposed_on: "2026-04-10" }, "2030-01-01").accumulated).toBe(300);
  });
  it("gives the depreciation of a period", () => {
    expect(depreciationForPeriod(a, "2026-03-01", "2026-05-31")).toBe(300);
  });
});
