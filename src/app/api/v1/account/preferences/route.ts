import { api } from "@/server/request";
import { preferencesSchema, savePreferences } from "@/server/services/profile";

export const PUT = api({ schema: preferencesSchema, allowMustChange: true }, async ({ ctx, body }) => savePreferences(ctx, body));
