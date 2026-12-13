import { api } from "@/server/request";
import { currencySchema } from "@/lib/schemas";
import { listCurrencies, saveCurrency } from "@/server/services/currencies";
export const GET = api({ perm: ["settings.view", "pos.sell"] }, async () => listCurrencies());
export const POST = api({ perm: "settings.manage", schema: currencySchema }, async ({ ctx, body }) => saveCurrency(ctx, body));
