import QRCode from "qrcode";

/** QR code drawn as plain SVG (synchronous, so it works in server and client rendering and in print). */
export function QrSvg({ value, size = 96 }: { value: string; size?: number }) {
  let qr: ReturnType<typeof QRCode.create>;
  try { qr = QRCode.create(value, { errorCorrectionLevel: "M" }); } catch { return null; }
  const n = qr.modules.size;
  const quiet = 2;
  const cells: string[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) cells.push(`M${x + quiet} ${y + quiet}h1v1h-1z`);
  }
  const dim = n + quiet * 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${dim} ${dim}`} role="img" aria-label="QR code" shapeRendering="crispEdges">
      <rect width={dim} height={dim} fill="#fff" />
      <path d={cells.join("")} fill="#000" />
    </svg>
  );
}
