import { z } from "zod";
import { api } from "@/server/request";
import { notFound } from "@/server/errors";
import { emailStatement } from "@/server/services/mail-documents";
const day = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()]).optional().transform((v) => v || null);
const schema = z.object({ to: z.string().trim().max(200), from: day, until: day });
export const POST = api({ perm: ["customers.view", "suppliers.view"], schema }, async ({ ctx, body, params }) => {
  if (params.kind !== "customer" && params.kind !== "supplier") throw notFound();
  return emailStatement(ctx, params.kind, Number(params.id), body.to, body.from, body.until);
});
