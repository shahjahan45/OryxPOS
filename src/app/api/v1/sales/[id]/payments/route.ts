import { api } from "@/server/request";
import { addSalePayment } from "@/server/services/sales";
import { salePaymentSchema } from "@/lib/schemas";
export const POST = api({ perm: "sales.payment", schema: salePaymentSchema }, async ({ ctx, body, params }) => addSalePayment(ctx, Number(params.id), body));
