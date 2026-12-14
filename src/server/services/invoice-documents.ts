import { createHash } from "node:crypto";
import { sql } from "../db";
import type { Ctx } from "../auth";
import { getReceiptData } from "./receipts";
import { getSale } from "./sales";
import { fileFromUrl } from "./files";
import { invoicePdf } from "../pdf/invoice-pdf";

export type InvoiceFormat = "a4" | "a5";
export type InvoiceReason = "sale" | "updated" | "backfill";

export interface InvoiceDocument {
  id: number; sale_id: number; version: number; format: InvoiceFormat; sha256: string; size_bytes: number;
  reason: InvoiceReason; created_at: string; invoice_no: string; pdf: Buffer;
}

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

/**
 * The saved PDF invoice of a sale. A sale's PDF is made once, right after the sale, and kept, so every
 * later download, print or message sends the same file. A new version is saved only when the invoice
 * itself changed (a payment, a return, a void, or a new bill design); older versions are kept.
 * `ctx` null = trusted caller (background job); otherwise the caller's access to the sale is checked.
 */
export async function ensureInvoicePdf(ctx: Ctx | null, saleId: number, format: InvoiceFormat = "a4", reason: InvoiceReason = "sale"): Promise<InvoiceDocument> {
  const { data, design } = await getReceiptData(ctx, saleId);
  // the "copy" mark depends on how often it was printed, not on the invoice itself
  const doc = { ...data, is_copy: false };
  const dataHash = sha(JSON.stringify({ doc, design, format }));
  const [latest] = await sql<(InvoiceDocument & { data_hash: string })[]>`
    select id, sale_id, version, format, data_hash, sha256, size_bytes, reason, created_at, pdf
    from invoice_documents where sale_id = ${saleId} and format = ${format} order by version desc limit 1`;
  if (latest && latest.data_hash === dataHash) {
    const { data_hash: _h, ...kept } = latest; void _h;
    return { ...kept, invoice_no: data.sale.invoice_no };
  }
  const logo = design.show_logo ? await fileFromUrl(data.business.logo_url) : null;
  const pdf = await invoicePdf(doc, design, format, logo);
  const version = (latest?.version ?? 0) + 1;
  const [row] = await sql<InvoiceDocument[]>`
    insert into invoice_documents (sale_id, version, format, data_hash, sha256, size_bytes, pdf, reason)
    values (${saleId}, ${version}, ${format}, ${dataHash}, ${sha(pdf)}, ${pdf.length}, ${pdf}, ${latest ? (reason === "sale" ? "updated" : reason) : (reason === "updated" ? "backfill" : reason)})
    on conflict (sale_id, format, version) do nothing
    returning id, sale_id, version, format, sha256, size_bytes, reason, created_at, pdf`;
  if (row) return { ...row, invoice_no: data.sale.invoice_no };
  // another request saved the same version at the same moment: use theirs
  const [other] = await sql<InvoiceDocument[]>`
    select id, sale_id, version, format, sha256, size_bytes, reason, created_at, pdf
    from invoice_documents where sale_id = ${saleId} and format = ${format} order by version desc limit 1`;
  return { ...other, invoice_no: data.sale.invoice_no };
}

/** Saved versions of a sale's invoice (without the file). */
export async function invoiceVersions(ctx: Ctx, saleId: number) {
  await getSale(ctx, saleId); // access check
  return sql<{ id: number; version: number; format: InvoiceFormat; sha256: string; size_bytes: number; reason: InvoiceReason; created_at: string }[]>`
    select id, version, format, sha256, size_bytes, reason, created_at from invoice_documents
    where sale_id = ${saleId} order by format, version desc`;
}

export function invoiceFileName(invoiceNo: string) {
  return `${invoiceNo.replace(/[^\w.-]/g, "_")}.pdf`;
}
