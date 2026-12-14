import { z } from "zod";
import { api } from "@/server/request";
import { saleDigitalReceipts, sendDigitalReceipt } from "@/server/services/digital-receipts";

const schema = z.object({ phone: z.string().trim().min(1, "Enter the customer's mobile number").max(40), save_to_customer: z.boolean().optional(), consent: z.boolean().optional(), resend: z.boolean().optional() });

/** v1.5: send the bill to the customer's WhatsApp (click-to-send link, or automatic through the WhatsApp Business API). */
export const POST = api({ perm: ["pos.sell", "sales.view", "sales.view_own"], schema }, async ({ ctx, body, params }) => sendDigitalReceipt(ctx, Number(params.id), body));
/** Digital bills already sent for this sale. */
export const GET = api({ perm: ["pos.sell", "sales.view", "sales.view_own"] }, async ({ ctx, params }) => saleDigitalReceipts(ctx, Number(params.id)));
