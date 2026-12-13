import { api } from "@/server/request";
import { voidSale } from "@/server/services/sales";
import { voidSchema } from "@/lib/schemas";
export const POST = api({ perm: "sales.void", schema: voidSchema }, async ({ ctx, body, params }) => voidSale(ctx, Number(params.id), body.reason));
