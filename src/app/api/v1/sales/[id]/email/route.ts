import { z } from "zod";
import { api } from "@/server/request";
import { emailReceipt } from "@/server/services/mail-documents";
const schema = z.object({ to: z.string().trim().max(200) });
export const POST = api({ perm: ["sales.view", "sales.view_own", "pos.sell"], schema }, async ({ ctx, body, params }) => emailReceipt(ctx, Number(params.id), body.to));
