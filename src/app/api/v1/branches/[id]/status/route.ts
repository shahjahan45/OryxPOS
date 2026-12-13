import { z } from "zod";
import { api } from "@/server/request";
import { setBranchActive } from "@/server/services/branches";
export const POST = api({ perm: "branches.manage", schema: z.object({ active: z.boolean() }) }, async ({ ctx, params, body }) => setBranchActive(ctx, Number(params.id), body.active));
