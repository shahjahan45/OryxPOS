import { z } from "zod";
import { api } from "@/server/request";
import { setQuotationStatus } from "@/server/services/quotations";
const schema = z.object({ action: z.enum(["accept", "reopen", "cancel"]) });
export const POST = api({ perm: "quotations.manage", schema }, async ({ ctx, body, params }) => setQuotationStatus(ctx, Number(params.id), body.action));
