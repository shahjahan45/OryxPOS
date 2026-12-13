import { api } from "@/server/request";
import { currencySchema } from "@/lib/schemas";
import { deleteCurrency, saveCurrency } from "@/server/services/currencies";
export const PUT = api({ perm: "settings.manage", schema: currencySchema }, async ({ ctx, body, params }) => saveCurrency(ctx, body, params.code.toUpperCase()));
export const DELETE = api({ perm: "settings.manage" }, async ({ ctx, params }) => deleteCurrency(ctx, params.code.toUpperCase()));
