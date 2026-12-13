import { z } from "zod";
import { api } from "@/server/request";
import { MAX_RAW_BYTES, printRaw } from "@/server/services/printers";

const schema = z.object({
  data: z.string().min(4).max(Math.ceil(MAX_RAW_BYTES / 3) * 4 + 4).regex(/^[A-Za-z0-9+/=]+$/, "Base64 expected"),
  sale_id: z.coerce.number().int().positive().nullable().optional(),
  test: z.boolean().optional(),
});

/** Relay for network (LAN) and shared Windows receipt printers: the browser builds the ESC/POS bytes, the server delivers them. */
export const POST = api({ perm: ["pos.sell", "sales.view", "branches.manage", "settings.manage"], schema }, async ({ ctx, params, body }) =>
  printRaw(ctx, Number(params.id), new Uint8Array(Buffer.from(body.data, "base64")), { saleId: body.sale_id ?? null, test: body.test }));
