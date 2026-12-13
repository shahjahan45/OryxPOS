import { api } from "@/server/request";
import { createResource, listResource } from "@/server/services/resources";

export const GET = api({}, async ({ ctx, params, req }) => listResource(ctx, params.name, new URL(req.url).searchParams.get("q")));
export const POST = api({}, async ({ ctx, params, body }) => createResource(ctx, params.name, body));
