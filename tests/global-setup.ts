/**
 * Integration tests run against a throw-away database (TEST_DATABASE_URL, default pos_test).
 * The schema is dropped and re-installed from database/install.sql before every run.
 * NEVER point TEST_DATABASE_URL at a real database.
 */
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://pos:pos@localhost:5432/pos_test";
  if (!/test/i.test(new URL(url).pathname)) throw new Error(`Refusing to reset "${url}": the test database name must contain "test".`);
  const sql = postgres(url, { onnotice: () => {} });
  try {
    await sql`drop schema if exists public cascade`;
    await sql`create schema public`;
    await sql.file(path.resolve(process.cwd(), "database/install.sql"));
    const dir = path.resolve(process.cwd(), "database/upgrades");
    for (const f of fs.readdirSync(dir).filter((x) => /^upgrade_.*\.sql$/.test(x)).sort()) {
      const version = f.replace(/^upgrade_.*_to_/, "").replace(/\.sql$/, "");
      const [done] = await sql`select 1 from schema_migrations where version = ${version}`;
      if (!done) await sql.file(path.join(dir, f));
    }
  } finally {
    await sql.end();
  }
}
