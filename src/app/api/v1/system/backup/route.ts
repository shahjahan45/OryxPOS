import { spawn } from "node:child_process";
import { api } from "@/server/request";
import { AppError } from "@/server/errors";
import { auditCtx } from "@/server/audit";

/** Streams a plain-SQL pg_dump of the database. Requires the pg_dump client on the server (included in the Docker image). */
export const GET = api({ perm: "system.manage" }, async ({ ctx }) => {
  const url = process.env.DATABASE_URL!;
  const bin = process.env.PG_DUMP_PATH || "pg_dump";
  const child = spawn(bin, ["--no-owner", "--no-privileges", "--dbname", url], { stdio: ["ignore", "pipe", "pipe"] });
  const started = await new Promise<boolean>((resolve) => {
    child.once("spawn", () => resolve(true));
    child.once("error", () => resolve(false));
  });
  if (!started) throw new AppError(503, "BACKUP_UNAVAILABLE", "pg_dump is not installed on the server. See BACKUP_AND_RESTORE.md.");
  await auditCtx(ctx, { action: "system.backup", entity: "system" });
  const stream = new ReadableStream({
    start(controller) {
      child.stdout.on("data", (c) => controller.enqueue(new Uint8Array(c)));
      child.stdout.on("end", () => controller.close());
      child.on("error", (e) => controller.error(e));
    },
    cancel() { child.kill(); },
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return new Response(stream, { headers: { "Content-Type": "application/sql", "Content-Disposition": `attachment; filename="pos-backup-${stamp}.sql"` } });
});
