import { api } from "@/server/request";
import { getSettings } from "@/server/settings";
import { AppError } from "@/server/errors";
import { checkWhatsappConnection, ProviderError } from "@/server/messaging/whatsapp-cloud";

/** v1.6: connection test: reads the business phone number and the bill template's approval status from Meta. */
export const POST = api({ perm: "settings.manage" }, async () => {
  try {
    return await checkWhatsappConnection((await getSettings()).digital_receipt);
  } catch (e) {
    if (e instanceof ProviderError) throw new AppError(e.code === "NOT_SET_UP" ? 409 : 502, "WHATSAPP_CHECK_FAILED", e.message);
    throw e;
  }
});
