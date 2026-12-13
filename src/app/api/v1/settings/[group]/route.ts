import { api } from "@/server/request";
import { saveSettings } from "@/server/services/admin";
export const PUT = api({ perm: "settings.manage" }, async ({ ctx, body, params }) => saveSettings(ctx, params.group, body));
