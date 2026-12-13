import { sql } from "../db";
import { forbidden, notFound, unprocessable } from "../errors";
import { can, type Ctx } from "../auth";
import { auditCtx } from "../audit";

const MAX = 1024 * 1024;
const MAGIC: [string, (b: Buffer) => boolean][] = [
  ["image/png", (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/gif", (b) => b.subarray(0, 4).toString("ascii") === "GIF8"],
  ["image/webp", (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP"],
];

/** Detects the real image type from the bytes (the declared type is not trusted). SVG is not accepted. */
export function sniffImage(bytes: Buffer) {
  return MAGIC.find(([, ok]) => bytes.length > 12 && ok(bytes))?.[0] ?? null;
}

export function parseDataUrl(dataUrl: string) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) throw unprocessable("Upload a PNG, JPG, GIF or WebP image.");
  return Buffer.from(m[2], "base64");
}

export async function saveImage(ctx: Ctx, kind: string, bytes: Buffer) {
  if (bytes.length > MAX) throw unprocessable("The image is larger than 1 MB. Use a smaller image (a logo of 600 px wide is plenty).");
  const mime = sniffImage(bytes);
  if (!mime) throw unprocessable("Upload a PNG, JPG, GIF or WebP image.");
  const [f] = await sql`insert into app_files (kind, mime, size_bytes, data, uploaded_by) values (${kind}, ${mime}, ${bytes.length}, ${bytes}, ${ctx.user.id}) returning id`;
  return { id: Number(f.id), url: `/files/${f.id}`, mime };
}

export async function getFile(id: number) {
  const [f] = await sql<{ mime: string; data: Buffer; created_at: Date }[]>`select mime, data, created_at from app_files where id = ${id}`;
  return f ?? null;
}

/** Reads an uploaded file referenced as "/files/<id>" (used to embed the logo in PDFs). */
export async function fileFromUrl(url: string | null | undefined) {
  const m = /^\/files\/(\d+)$/.exec(url ?? "");
  if (!m) return null;
  return (await getFile(Number(m[1])))?.data ?? null;
}

export async function setLogo(ctx: Ctx, dataUrl: string | null) {
  if (!can(ctx.user, "settings.manage")) throw forbidden();
  const [row] = await sql`select value from settings where key = 'business'`;
  if (!row) throw notFound();
  let url = "";
  if (dataUrl) url = (await saveImage(ctx, "logo", parseDataUrl(dataUrl))).url;
  await sql`update settings set value = value || ${sql.json({ logo_url: url })}, updated_by = ${ctx.user.id}, updated_at = now() where key = 'business'`;
  await auditCtx(ctx, { action: url ? "settings.logo_upload" : "settings.logo_remove", entity: "settings", entityId: "business", after: { logo_url: url } });
  return { logo_url: url };
}
