import { api } from "@/server/request";
import { fxRuns, updateRatesFromService } from "@/server/services/currencies";

/** v1.6: recent automatic rate updates. */
export const GET = api({ perm: "settings.view" }, async () => fxRuns(20));
/** v1.6: fetch today's rates from the rates service now (Settings > Currencies > Update now). */
export const POST = api({ perm: "settings.manage" }, async ({ ctx }) => updateRatesFromService(ctx));
