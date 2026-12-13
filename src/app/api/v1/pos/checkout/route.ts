import { api } from "@/server/request";
import { checkout } from "@/server/services/sales";
import { checkoutSchema } from "@/lib/schemas";
import { badRequest } from "@/server/errors";
export const POST = api({ perm: ["pos.sell", "sales.payment"], schema: checkoutSchema }, async ({ ctx, body, req }) => {
  const key = req.headers.get("idempotency-key");
  if (!key) throw badRequest("Idempotency-Key header is required.");
  if (key !== body.client_uuid) throw badRequest("Idempotency-Key must equal client_uuid.");
  return checkout(ctx, body);
});
