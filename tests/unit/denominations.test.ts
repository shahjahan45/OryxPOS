import { describe, it, expect } from "vitest";
import { breakDown, countRows, denominationsFor } from "@/lib/denominations";

describe("v1.7 cash denominations", () => {
  it("knows the notes of the currencies in use", () => {
    expect(denominationsFor("QAR")).toContain(500);
    expect(denominationsFor("lkr")[0]).toBe(5000);
    expect(denominationsFor("XYZ")).toContain(1000);
  });
  it("splits an amount into notes and coins, largest first", () => {
    expect(breakDown(786.75, denominationsFor("QAR"))).toEqual({ "500": 1, "200": 1, "50": 1, "10": 3, "5": 1, "1": 1, "0.5": 1, "0.25": 1 });
    const rows = countRows(breakDown(12345.67, denominationsFor("USD")));
    expect(rows[0].value).toBe(100);
    expect(Math.round(rows.reduce((t, r) => t + r.amount, 0) * 100) / 100).toBe(12345.67);
  });
  it("ignores empty or broken counts", () => {
    expect(countRows({ "100": 0, abc: 3, "0.5": 2 })).toEqual([{ value: 0.5, count: 2, amount: 1 }]);
    expect(countRows(null)).toEqual([]);
  });
});
