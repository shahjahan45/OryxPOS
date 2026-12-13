import { pageCtx } from "@/server/request";
import { sampleReceiptData } from "@/server/services/receipts";
import { ReceiptDocument } from "@/components/receipt/receipt-document";

export const metadata = { title: "Printer test" };

const TEMPLATES = ["classic", "compact", "modern", "elegant", "market"] as const;

/**
 * Test page / print preview for printers set up through the browser print dialog.
 * ?paper=58mm|80mm|a4|a5  &template=<thermal layout>  &preview=1 (shows the page on screen without printing chrome)
 */
export default async function PrintTest({ searchParams }: { searchParams: Promise<{ paper?: string; template?: string; preview?: string }> }) {
  const ctx = await pageCtx("branches.manage", "settings.view", "pos.sell");
  const sp = await searchParams;
  const r = await sampleReceiptData(ctx.branchId, ctx.user.name);
  const sheet = sp.paper === "a4" || sp.paper === "a5" ? sp.paper : null;
  const design = {
    ...r.design,
    paper: sp.paper === "58mm" ? "58mm" as const : sp.paper === "80mm" ? "80mm" as const : r.design.paper,
    thermal_template: (TEMPLATES as readonly string[]).includes(sp.template ?? "") ? sp.template as (typeof TEMPLATES)[number] : r.design.thermal_template,
  };
  const page = sheet ? sheet.toUpperCase() : `${design.paper} auto`;
  return (
    <div className={sp.preview === "1" ? "flex min-h-dvh justify-center bg-surface-2 py-4" : "bg-white"}>
      <style>{`@page { size: ${page}; margin: 0 }`}</style>
      <div className={sp.preview === "1" ? "h-fit bg-white shadow-pop" : ""}>
        <ReceiptDocument data={r.data} design={design} format={sheet ?? "thermal"} />
      </div>
    </div>
  );
}
