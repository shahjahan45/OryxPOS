import { z } from "zod";
import { api } from "@/server/request";
import { authorizeRemoval } from "@/server/services/pos";
const schema = z.object({
  action: z.enum(["remove_line", "cancel_bill"]),
  product: z.string().max(200).nullish(),
  qty: z.coerce.number().nullish(),
  amount: z.coerce.number().nullish(),
  approval: z.object({ username: z.string().min(1).max(120), secret: z.string().min(1).max(200) }).nullish(),
});
export const POST = api({ perm: "pos.sell", schema }, async ({ ctx, body }) => authorizeRemoval(ctx, body));
