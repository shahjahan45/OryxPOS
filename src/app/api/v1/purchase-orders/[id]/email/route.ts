import { z } from "zod";
import { api } from "@/server/request";
import { emailPurchaseOrder } from "@/server/services/mail-documents";
const schema = z.object({ to: z.string().trim().max(200) });
export const POST = api({ perm: "purchases.view", schema }, async ({ ctx, body, params }) => emailPurchaseOrder(ctx, Number(params.id), body.to));
