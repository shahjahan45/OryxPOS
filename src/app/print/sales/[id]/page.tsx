import { notFound, redirect } from "next/navigation";
import { getCurrentUser, requestMeta } from "@/server/request";
import { getReceiptData } from "@/server/services/receipts";
import { AppError } from "@/server/errors";
import { ReceiptDocument, type ReceiptFormat } from "@/components/receipt/receipt-document";
import { PrintTrigger } from "./print-trigger";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipt" };

export default async function PrintSale({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string; auto?: string; embed?: string; paper?: string; template?: string; copies?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = Number((await params).id);
  const sp = await searchParams;
  const format: ReceiptFormat = sp.format === "a4" ? "a4" : sp.format === "a5" ? "a5" : "thermal";
  const ctx = { user, branchId: user.activeBranchId ?? 0, ...(await requestMeta()) };
  let r;
  try { r = await getReceiptData(ctx, id); } catch (e) { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; }
  const embed = sp.embed === "1";
  // the printer of this till may use another paper width or layout than the bill design (Settings > Printers)
  const design = {
    ...r.design,
    paper: sp.paper === "58mm" || sp.paper === "80mm" ? sp.paper : r.design.paper,
    thermal_template: ["classic", "compact", "modern", "elegant", "market"].includes(sp.template ?? "") ? (sp.template as typeof r.design.thermal_template) : r.design.thermal_template,
  };
  const copies = Math.min(5, Math.max(1, Number(sp.copies) || 1));
  const page = format === "thermal" ? `${design.paper} auto` : format === "a5" ? "A5" : "A4";
  return (
    <div className={embed ? "bg-white" : "min-h-dvh bg-surface-2 py-6 print:bg-white print:p-0"}>
      <style>{`@media print { @page { size: ${page}; margin: 0; } html, body { background: #fff !important; } }${embed ? " @media screen { html { scrollbar-gutter: auto; overflow: hidden; } }" : ""}`}</style>
      {!embed && <PrintTrigger saleId={id} format={format} auto={sp.auto === "1"} canPdf={format !== "thermal"} />}
      <div className={embed ? "" : "mx-auto w-fit shadow-pop print:shadow-none"}>
        {Array.from({ length: copies }, (_, i) => (
          <div key={i} style={i > 0 ? { breakBefore: "page" } : undefined}>
            <ReceiptDocument data={i === 0 ? r.data : { ...r.data, is_copy: true }} design={design} format={format} />
          </div>
        ))}
      </div>
    </div>
  );
}
