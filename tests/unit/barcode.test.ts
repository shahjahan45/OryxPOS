import { describe, it, expect } from "vitest";
import { eanCheckDigit, isValidEan, parseScaleBarcode, parseScanInput } from "@/lib/domain/barcode";

const scale = { scale_enabled: true, scale_prefixes: "20,21,22,23,24,25,26,27,28,29", scale_item_digits: 5, scale_value: "weight" as const, scale_decimals: 3 };
const withCheck = (body: string) => body + eanCheckDigit(body);

describe("barcodes", () => {
  it("computes and checks EAN-13 / EAN-8 check digits", () => {
    expect(eanCheckDigit("400638133393")).toBe(1);
    expect(isValidEan("4006381333931")).toBe(true);
    expect(isValidEan("4006381333932")).toBe(false);
    expect(isValidEan("96385074")).toBe(true);
    expect(isValidEan("12AB")).toBe(false);
  });

  it("reads weight from a scale label: prefix 21, item 00042, 1.250 kg", () => {
    const code = withCheck("210004201250");
    expect(parseScaleBarcode(code, scale)).toEqual({ prefix: "21", item_code: "00042", kind: "weight", value: 1.25 });
  });

  it("reads a price label with 2 decimals", () => {
    const code = withCheck("220123400599");
    expect(parseScaleBarcode(code, { ...scale, scale_value: "price", scale_decimals: 2 })).toMatchObject({ item_code: "01234", kind: "price", value: 5.99 });
  });

  it("ignores codes that are not scale labels", () => {
    expect(parseScaleBarcode(withCheck("400638133393"), scale)).toBeNull();          // normal EAN-13
    expect(parseScaleBarcode("2100042012500", scale)).toBeNull();                    // wrong check digit
    expect(parseScaleBarcode(withCheck("210004201250"), { ...scale, scale_enabled: false })).toBeNull();
    expect(parseScaleBarcode(withCheck("210004200000"), scale)).toBeNull();          // zero weight
    expect(parseScaleBarcode("12345", scale)).toBeNull();
  });

  it("reads a quantity typed before the code", () => {
    expect(parseScanInput("3*4006381333931")).toEqual({ qty: 3, code: "4006381333931" });
    expect(parseScanInput("1.5x APPLE")).toEqual({ qty: 1.5, code: "APPLE" });
    expect(parseScanInput("2,25 × 123")).toEqual({ qty: 2.25, code: "123" });
    expect(parseScanInput(" 4006381333931\r")).toEqual({ qty: null, code: "4006381333931" });
    expect(parseScanInput("0*123")).toEqual({ qty: null, code: "0*123" });
  });
});
