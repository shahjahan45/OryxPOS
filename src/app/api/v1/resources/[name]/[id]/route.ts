import { api } from "@/server/request";
import { deleteResource, updateResource } from "@/server/services/resources";

export const PUT = api({}, async ({ ctx, params, body }) => updateResource(ctx, params.name, Number(params.id), body));
export const DELETE = api({}, async ({ ctx, params }) => deleteResource(ctx, params.name, Number(params.id)));
