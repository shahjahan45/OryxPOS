import { z } from "zod";
import { api } from "@/server/request";
import { secretStatus, setSecret, SECRET_KEYS } from "@/server/messaging/secrets";

const schema = z.object({ key: z.enum(Object.keys(SECRET_KEYS) as [string, ...string[]]), value: z.string().max(4000).nullable() });

/** v1.6: which provider credentials are set (never their values). Super Admin only. */
export const GET = api({ perm: "comms.credentials" }, async () => secretStatus());
/** v1.6: save (value) or remove (null) one credential. Encrypted at rest and audited. */
export const PUT = api({ perm: "comms.credentials", schema }, async ({ ctx, body }) => setSecret(ctx, body.key, body.value));
