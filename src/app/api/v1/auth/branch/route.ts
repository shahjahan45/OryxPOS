import { z } from "zod";
import { api } from "@/server/request";
import { switchBranch } from "@/server/services/admin";
export const POST = api({ schema: z.object({ branch_id: z.coerce.number().int().positive() }) }, async ({ ctx, body }) => switchBranch(ctx, body.branch_id));
