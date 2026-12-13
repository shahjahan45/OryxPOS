import { api } from "@/server/request";
import { receiveCustomerPayment } from "@/server/services/sales";
import { customerPaymentSchema } from "@/lib/schemas";
export const POST = api({ perm: "customers.payment", schema: customerPaymentSchema }, async ({ ctx, body, params }) => receiveCustomerPayment(ctx, Number(params.id), body));
