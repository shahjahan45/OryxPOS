import { z } from "zod";
import { api } from "@/server/request";
import { saveSequence } from "@/server/services/admin";
export const PUT = api({ perm: "settings.manage", schema: z.object({ branch_id: z.coerce.number().int().positive(), doc_type: z.string().max(30), prefix: z.string().max(20), next_number: z.coerce.number().int().positive() }) },
  async ({ ctx, body }) => saveSequence(ctx, body.branch_id, body.doc_type, body.prefix, body.next_number));
