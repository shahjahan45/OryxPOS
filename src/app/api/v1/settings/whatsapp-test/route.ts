import { z } from "zod";
import { api } from "@/server/request";
import { testWhatsapp } from "@/server/services/digital-receipts";

const schema = z.object({ phone: z.string().trim().min(1).max(40) });
/** v1.5: check the WhatsApp set-up with a sample bill. */
export const POST = api({ perm: "settings.manage", schema }, async ({ ctx, body }) => testWhatsapp(ctx, body.phone));
