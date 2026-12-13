/**
 * Backs up the POS database to backups/pos-<date>-<time>.sql with pg_dump (plain SQL, restorable with psql).
 * Finds pg_dump on the PATH or in the usual Windows install folders (C:\Program Files\PostgreSQL\<version>\bin).
 * Usage: npm run db:backup
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

function candidates(): string[] {
  const exe = process.platform === "win32" ? "pg_dump.exe" : "pg_dump";
  const out: string[] = [];
  if (process.env.PG_DUMP) out.push(process.env.PG_DUMP);
  if (process.platform === "win32") {
    for (const base of [process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], "C:\\Program Files"].filter(Boolean) as string[]) {
      const dir = path.join(base, "PostgreSQL");
      if (!fs.existsSync(dir)) continue;
      const versions = fs.readdirSync(dir).filter((v) => /^\d+(\.\d+)?$/.test(v)).sort((a, b) => Number(b) - Number(a));
      for (const v of versions) out.push(path.join(dir, v, "bin", exe));
    }
  } else {
    for (const v of ["18", "17", "16", "15"]) out.push(`/usr/lib/postgresql/${v}/bin/pg_dump`);
  }
  out.push(exe); // on the PATH
  return out;
}

async function findPgDump() {
  for (const c of candidates()) {
    if (path.isAbsolute(c) && !fs.existsSync(c)) continue;
    try { await run(c, ["--version"]); return c; } catch { /* try next */ }
  }
  return null;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Check the .env file.");
  const pgDump = await findPgDump();
  if (!pgDump) {
    throw new Error("pg_dump was not found. It comes with PostgreSQL: install PostgreSQL's command line tools, or set PG_DUMP in .env to the full path of pg_dump.exe.");
  }
  const dir = path.resolve("backups");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  const file = path.join(dir, `pos-${stamp}.sql`);
  const u = new URL(url);
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(u.password) };
  const args = ["--no-owner", "--no-privileges", "--encoding=UTF8", "-h", u.hostname, "-p", u.port || "5432", "-U", decodeURIComponent(u.username), "-f", file, decodeURIComponent(u.pathname.slice(1))];
  await run(pgDump, args, { env, maxBuffer: 64 * 1024 * 1024 });
  const size = fs.statSync(file).size;
  if (size < 100) throw new Error("The backup file is empty. Nothing was changed.");
  console.log(`✓ Backup saved: ${file} (${(size / 1024 / 1024).toFixed(1)} MB)`);
  console.log("  To restore it into an empty database: psql -U <user> -d <database> -f \"" + file + "\"");
}

main().catch((e) => { console.error("Backup failed:", (e as Error).message); process.exit(1); });
