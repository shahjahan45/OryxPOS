/**
 * Applies database/install.sql to an empty database, then any
 * database/upgrades/upgrade_*.sql files not yet recorded in schema_migrations.
 * Usage: npm run db:migrate
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

async function main() {
  const sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {} });
  try {
    const [{ exists }] = await sql`select to_regclass('public.schema_migrations') is not null as exists`;
    if (!exists) {
      console.log("Empty database: running install.sql …");
      await sql.file(path.join("database", "install.sql"));
      const [iv] = await sql`select max(version) as v from schema_migrations`;
      console.log(`✓ Schema installed (version ${iv.v})`);
    }
    const dir = path.join("database", "upgrades");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^upgrade_.*\.sql$/.test(f)).sort() : [];
    for (const f of files) {
      const version = f.replace(/^upgrade_.*_to_/, "").replace(/\.sql$/, "");
      const [done] = await sql`select 1 from schema_migrations where version = ${version}`;
      if (done) continue;
      console.log(`Applying ${f} …`);
      await sql.file(path.join(dir, f));
      console.log(`✓ ${f}`);
    }
    const [v] = await sql`select max(version) as v from schema_migrations`;
    console.log(`Database is at schema version ${v.v}.`);
  } finally {
    await sql.end();
  }
}
main().catch((e) => { console.error("Migration failed:", e.message); process.exit(1); });
