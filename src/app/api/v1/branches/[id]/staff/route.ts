import { z } from "zod";
import { api } from "@/server/request";
import { branchStaff, setBranchStaff } from "@/server/services/branches";
export const GET = api({ perm: ["branches.manage", "users.view"] }, async ({ ctx, params }) => branchStaff(ctx, Number(params.id)));
export const PUT = api({ perm: "users.manage", schema: z.object({ user_ids: z.array(z.coerce.number().int().positive()).max(1000) }) },
  async ({ ctx, params, body }) => setBranchStaff(ctx, Number(params.id), body.user_ids));
