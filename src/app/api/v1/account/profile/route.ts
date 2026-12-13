import { api } from "@/server/request";
import { getProfile, profileSchema, updateProfile } from "@/server/services/profile";

export const GET = api({}, async ({ ctx }) => getProfile(ctx));
export const PUT = api({ schema: profileSchema }, async ({ ctx, body }) => updateProfile(ctx, body));
