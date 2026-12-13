import { z } from "zod";
import { api } from "@/server/request";
import { getSale, recordReceiptPrint } from "@/server/services/sales";
export const POST = api({ schema: z.object({ format: z.enum(["thermal", "a4", "a5", "escpos", "pdf"]) }) }, async ({ ctx, body, params }) => {
  await getSale(ctx, Number(params.id)); // access check
  return recordReceiptPrint(ctx, Number(params.id), body.format);
});
