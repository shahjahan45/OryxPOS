import net from "node:net";
import dns from "node:dns/promises";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { sql } from "../db";
import { forbidden, notFound, unprocessable } from "../errors";
import { type Ctx } from "../auth";
import { auditCtx } from "../audit";

const run = promisify(execFile);
export const MAX_RAW_BYTES = 512 * 1024;

/** Receipt printers may only live on the local network: refuses public addresses (no SSRF through the print relay). */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::1") return true;
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return /^f[cd][0-9a-f]{2}:/.test(v) || /^fe[89ab][0-9a-f]:/.test(v);
  }
  return false;
}

async function resolvePrivate(host: string) {
  const ip = net.isIP(host) ? host : (await dns.lookup(host).catch(() => null))?.address;
  if (!ip) throw unprocessable(`Cannot find the printer address “${host}”. Check the IP address in the printer settings.`);
  if (!isPrivateAddress(ip)) throw unprocessable("Network printers must be on your local network (e.g. 192.168.x.x or 10.x.x.x).");
  return ip;
}

export function sendToNetwork(host: string, port: number, bytes: Uint8Array, timeoutMs = 8000) {
  return new Promise<void>((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    const fail = (msg: string) => { sock.destroy(); reject(unprocessable(msg)); };
    sock.setTimeout(timeoutMs, () => fail(`The printer at ${host}:${port} did not answer. Is it switched on and connected to the network?`));
    sock.once("error", (e: NodeJS.ErrnoException) => fail(`Could not reach the printer at ${host}:${port} (${e.code ?? e.message}).`));
    sock.once("connect", () => sock.end(Buffer.from(bytes)));
    sock.once("close", (hadError) => { if (!hadError) resolve(); });
  });
}

async function sendToWindowsShare(share: string, bytes: Uint8Array) {
  if (process.platform !== "win32") throw unprocessable("Shared Windows printers work only when the POS server runs on Windows. Use a network (LAN) printer or USB from the browser instead.");
  if (!/^\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9 ._$-]+$/.test(share)) throw unprocessable("Invalid printer share name.");
  const file = path.join(os.tmpdir(), `pos-receipt-${process.pid}-${Date.now()}.bin`);
  await fs.writeFile(file, bytes);
  try {
    // execFile: no shell string is built; the share name is validated above.
    await run("cmd.exe", ["/d", "/c", "copy", "/b", file, share], { timeout: 15000, windowsHide: true });
  } catch {
    throw unprocessable(`Windows could not print to ${share}. Check that the printer is shared under that name.`);
  } finally {
    await fs.unlink(file).catch(() => {});
  }
}

export async function getPrinter(ctx: Ctx, id: number) {
  const [p] = await sql`select * from printers where id = ${id} and deleted_at is null`;
  if (!p) throw notFound("Printer not found.");
  if (!ctx.user.allBranches && !ctx.user.branchIds.includes(Number(p.branch_id))) throw forbidden();
  return p;
}

/** Sends ready-made ESC/POS bytes to a network or shared Windows printer. USB/serial printers are driven by the browser. */
export async function printRaw(ctx: Ctx, id: number, bytes: Uint8Array, meta: { saleId?: number | null; test?: boolean } = {}) {
  const p = await getPrinter(ctx, id);
  if (!p.is_active) throw unprocessable("This printer is switched off in the settings.");
  if (bytes.length === 0 || bytes.length > MAX_RAW_BYTES) throw unprocessable("Nothing to print, or the receipt is too large.");
  if (p.connection === "network") {
    const ip = await resolvePrivate(String(p.address ?? ""));
    await sendToNetwork(ip, Number(p.port ?? 9100), bytes);
  } else if (p.connection === "windows_share") {
    await sendToWindowsShare(String(p.address ?? ""), bytes);
  } else {
    throw unprocessable("This printer is connected to the computer by USB or serial cable: it prints from the browser, not through the server.");
  }
  if (meta.test) await auditCtx(ctx, { action: "printer.test", entity: "printer", entityId: id });
  return { printed: true, bytes: bytes.length };
}
