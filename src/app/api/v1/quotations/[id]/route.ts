import { api } from "@/server/request";
import { getQuotation } from "@/server/services/quotations";
export const GET = api({ perm: ["quotations.manage", "sales.view"] }, async ({ ctx, params }) => getQuotation(ctx, Number(params.id)));
