import { api } from "@/server/request";
import { sql } from "@/server/db";
export const GET = api({ public: true }, async () => {
  const t = Date.now();
  const [r] = await sql`select version() as v, (select max(version) from schema_migrations) as schema`;
  return { status: "ok", db: "up", db_latency_ms: Date.now() - t, schema_version: r.schema, time: new Date().toISOString() };
});
