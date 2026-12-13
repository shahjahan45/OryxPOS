import { z } from "zod";
import { api } from "@/server/request";
import { setLogo } from "@/server/services/files";

const schema = z.object({ data_url: z.string().max(1_500_000, "The image is larger than 1 MB.") });
export const POST = api({ perm: "settings.manage", schema }, async ({ ctx, body }) => setLogo(ctx, body.data_url));
export const DELETE = api({ perm: "settings.manage" }, async ({ ctx }) => setLogo(ctx, null));
