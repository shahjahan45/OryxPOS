import { z } from "zod";
import { api } from "@/server/request";
import { setMainCurrency } from "@/server/services/currencies";

const schema = z.object({ convert_prices: z.coerce.boolean().default(false) });
export const POST = api({ perm: "settings.manage", schema }, async ({ ctx, body, params }) => setMainCurrency(ctx, params.code, body.convert_prices));
