"use client";
import * as React from "react";
import JsBarcode from "jsbarcode";

export function BarcodeSvg({ value, height = 48, width = 1.6, fontSize = 12, displayValue = true, format }: { value: string; height?: number; width?: number; fontSize?: number; displayValue?: boolean; format?: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  React.useEffect(() => {
    if (!ref.current) return;
    try {
      const fmt = format ?? (/^\d{13}$/.test(value) ? "EAN13" : "CODE128");
      JsBarcode(ref.current, value, { format: fmt, height, width, fontSize, margin: 0, displayValue });
    } catch {
      JsBarcode(ref.current, value, { format: "CODE128", height, width, fontSize, margin: 0, displayValue });
    }
  }, [value, height, width, fontSize, displayValue, format]);
  return <svg ref={ref} role="img" aria-label={`Barcode ${value}`} />;
}
