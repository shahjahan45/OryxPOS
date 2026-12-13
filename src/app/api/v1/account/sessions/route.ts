import { api } from "@/server/request";
import { signOutOtherSessions } from "@/server/services/profile";

export const DELETE = api({}, async ({ ctx }) => signOutOtherSessions(ctx));
