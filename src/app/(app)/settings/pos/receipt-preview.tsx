"use client";
import { useApp, useMoney } from "@/components/app/app-context";
import type { BusinessSettings } from "@/server/settings";

export function ReceiptPreview({ receipt, business }: { receipt: Record<string, unknown>; business: BusinessSettings }) {
  const money = useMoney();
  const { taxLabel } = useApp();
  const w = receipt.paper === "58mm" ? "w-[220px]" : "w-[290px]";
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Preview</p>
      <div className={`mx-auto ${w} rounded-sm border border-line bg-white p-3 font-mono text-[11px] leading-snug text-black shadow-md`}>
        {!!receipt.show_logo && business.logo_url && /^https?:\/\//.test(business.logo_url) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={business.logo_url} alt="" className="mx-auto mb-1 max-h-10" />
        )}
        <p className="text-center text-[13px] font-bold">{business.name}</p>
        {business.address && <p className="whitespace-pre-line text-center">{business.address}</p>}
        {!!receipt.header_text && <p className="mt-1 whitespace-pre-line text-center">{String(receipt.header_text)}</p>}
        <div className="my-1.5 border-t border-dashed border-black" />
        <p>INV-000123 · 06/12/2026 14:05</p>
        <div className="my-1.5 border-t border-dashed border-black" />
        <div className="flex justify-between"><span>2 × Sample item</span><span>{money(9)}</span></div>
        <div className="flex justify-between"><span>1 × Another item</span><span>{money(3.5)}</span></div>
        <div className="my-1.5 border-t border-dashed border-black" />
        {!!receipt.show_tax_breakdown && <div className="flex justify-between"><span>{taxLabel} 10%</span><span>{money(1.25)}</span></div>}
        <div className="flex justify-between font-bold"><span>TOTAL</span><span>{money(13.75)}</span></div>
        <div className="flex justify-between"><span>Cash</span><span>{money(20)}</span></div>
        <div className="flex justify-between"><span>Change</span><span>{money(6.25)}</span></div>
        {!!receipt.show_barcode && <div className="mx-auto mt-2 h-8 w-3/4 bg-[repeating-linear-gradient(90deg,#000_0_2px,#fff_2px_3px,#000_3px_4px,#fff_4px_6px)]" aria-label="Barcode" />}
        {!!receipt.footer_text && <p className="mt-2 whitespace-pre-line text-center">{String(receipt.footer_text)}</p>}
      </div>
    </div>
  );
}
