import { z } from "zod";
import { api } from "@/server/request";
import { sendSaleSms } from "@/server/services/sms-notifications";

const schema = z.object({
  phone: z.string().trim().min(1, "Enter the customer's mobile number").max(40),
  purpose: z.enum(["invoice", "payment", "order", "transaction"]).optional(),
  consent: z.boolean().optional(), resend: z.boolean().optional(),
});
/** v1.6: text the customer about this sale (sent in the background through the branch's SMS gateway). */
export const POST = api({ perm: ["pos.sell", "sales.view", "sales.view_own"], schema }, async ({ ctx, body, params }) => sendSaleSms(ctx, Number(params.id), body));
