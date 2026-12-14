"use client";
/**
 * Receipt printing from the browser.
 *  - browser:        the receipt page is printed through the normal print dialog (any printer, any driver)
 *  - usb / serial:   ESC/POS bytes go straight to the printer with WebUSB / Web Serial (Chrome, Edge)
 *  - network / windows_share: the browser builds the ESC/POS bytes and the POS server delivers them
 * The printer chosen on this computer and the auto-print switch are kept per device (localStorage).
 */
import { api } from "@/lib/api-client";
import { escposReceipt, toMonoImage, type MonoImage } from "@/lib/receipt/escpos";
import type { ReceiptData, ReceiptDesign } from "@/lib/receipt/types";

export interface PrinterConfig {
  id: number; branch_id: number; name: string; connection: "browser" | "network" | "windows_share" | "usb" | "serial";
  address?: string | null; port?: number | null; paper: "58mm" | "80mm" | "a4" | "a5" | "label"; chars_per_line: number;
  cut: boolean; open_drawer: boolean; print_logo: boolean; baud_rate?: number | null; is_default?: boolean; is_active?: boolean;
  /** v1.4: what the printer is for, how many copies, its own auto-print switch and receipt layout (null = as in the bill design). */
  purpose?: "receipt" | "invoice" | "label"; copies?: number | null; auto_print?: boolean | null; template?: string | null;
}

/** Thermal paper widths; A4/A5 printers print invoices through the print dialog. */
export const isThermal = (p: Pick<PrinterConfig, "paper"> | null | undefined) => !p || p.paper === "58mm" || p.paper === "80mm";

/**
 * Should this sale print by itself? This computer's switch wins, then the printer's own setting, then the bill design.
 * (Without a printer driver set as default and Chrome/Edge started with --kiosk-printing, the browser still shows its print dialog.)
 */
export function shouldAutoPrint(printer: Pick<PrinterConfig, "auto_print"> | null, designAutoPrint: boolean | undefined) {
  const device = deviceAutoPrint();
  if (device !== null) return device;
  if (printer?.auto_print != null) return printer.auto_print;
  return !!designAutoPrint;
}

const DEVICE_KEY = "pos.printer";
const AUTO_KEY = "pos.autoprint";

/** The printer this computer uses for a branch (falls back to the register's / branch default printer). */
export function devicePrinterId(branchId: number): number | null {
  try { const v = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "{}")[branchId]; return typeof v === "number" ? v : v === null ? null : null; } catch { return null; }
}
export function setDevicePrinterId(branchId: number, id: number | null) {
  try {
    const all = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "{}");
    all[branchId] = id;
    localStorage.setItem(DEVICE_KEY, JSON.stringify(all));
  } catch { /* storage full or blocked */ }
}
/** null = follow the bill design setting */
export function deviceAutoPrint(): boolean | null {
  const v = typeof localStorage === "undefined" ? null : localStorage.getItem(AUTO_KEY);
  return v === "1" ? true : v === "0" ? false : null;
}
export function setDeviceAutoPrint(v: boolean | null) {
  if (v === null) localStorage.removeItem(AUTO_KEY); else localStorage.setItem(AUTO_KEY, v ? "1" : "0");
}

export const supportsUsb = () => typeof navigator !== "undefined" && "usb" in navigator;
export const supportsSerial = () => typeof navigator !== "undefined" && "serial" in navigator;

// ---------------------------------------------------------------- logo
const logoCache = new Map<string, Promise<MonoImage | null>>();
/** Draws the logo on a canvas and turns it into a 1-bit printer image. */
export function rasterLogo(url: string, widthDots: number): Promise<MonoImage | null> {
  const key = `${url}@${widthDots}`;
  if (!logoCache.has(key)) {
    logoCache.set(key, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const w = Math.max(8, Math.min(widthDots, img.naturalWidth * 2)) & ~7;
        const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
        const c = document.createElement("canvas");
        c.width = w; c.height = Math.min(h, 400);
        const g = c.getContext("2d");
        if (!g) return resolve(null);
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, w, h);
        resolve(toMonoImage(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    }));
  }
  return logoCache.get(key)!;
}

export async function buildEscpos(data: ReceiptData, baseDesign: ReceiptDesign, p: PrinterConfig): Promise<Uint8Array> {
  const dots = p.paper === "58mm" ? 384 : 576;
  const design = withPrinter(baseDesign, p);
  const logo = p.print_logo && design.show_logo && data.business.logo_url
    ? await rasterLogo(data.business.logo_url, Math.round((dots * Math.min(100, Math.max(20, design.logo_width_pct))) / 100))
    : null;
  return escposReceipt(data, design, { cols: p.chars_per_line, cut: p.cut, openDrawer: p.open_drawer, logo });
}

// ---------------------------------------------------------------- transports
interface UsbEndpoint { direction: "in" | "out"; type: string; endpointNumber: number }
interface UsbDevice {
  opened: boolean; configuration: { interfaces: { interfaceNumber: number; alternate: { interfaceClass: number; endpoints: UsbEndpoint[] } }[] } | null;
  open(): Promise<void>; selectConfiguration(n: number): Promise<void>; claimInterface(n: number): Promise<void>;
  transferOut(ep: number, data: Uint8Array): Promise<unknown>; close(): Promise<void>;
}
interface UsbApi { getDevices(): Promise<UsbDevice[]>; requestDevice(o: { filters: object[] }): Promise<UsbDevice> }
interface SerialPortLike { readable: unknown; writable: WritableStream<Uint8Array> | null; open(o: { baudRate: number }): Promise<void>; close(): Promise<void> }
interface SerialApi { getPorts(): Promise<SerialPortLike[]>; requestPort(): Promise<SerialPortLike> }

async function usbSend(bytes: Uint8Array) {
  const usb = (navigator as unknown as { usb?: UsbApi }).usb;
  if (!usb) throw new Error("This browser cannot talk to USB printers. Use Chrome or Edge, or set the printer up as a browser printer.");
  let dev = (await usb.getDevices())[0];
  if (!dev) dev = await usb.requestDevice({ filters: [{ classCode: 7 }, {}] }).catch(() => { throw new Error("No USB printer was chosen."); });
  if (!dev.opened) await dev.open();
  if (!dev.configuration) await dev.selectConfiguration(1);
  const iface = dev.configuration!.interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === "out" && e.type === "bulk"));
  if (!iface) throw new Error("This USB device has no printer output.");
  try { await dev.claimInterface(iface.interfaceNumber); } catch {
    throw new Error("Windows is holding this USB printer. Either set the printer up as a browser printer, or install the WinUSB driver for it (see the user guide, “USB receipt printers”).");
  }
  const ep = iface.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk")!;
  for (let i = 0; i < bytes.length; i += 16384) await dev.transferOut(ep.endpointNumber, bytes.slice(i, i + 16384));
  await dev.close().catch(() => {});
}

async function serialSend(bytes: Uint8Array, baud: number) {
  const serial = (navigator as unknown as { serial?: SerialApi }).serial;
  if (!serial) throw new Error("This browser cannot talk to serial/Bluetooth printers. Use Chrome or Edge.");
  let port = (await serial.getPorts())[0];
  if (!port) port = await serial.requestPort().catch(() => { throw new Error("No printer port was chosen."); });
  await port.open({ baudRate: baud || 9600 }).catch((e: Error) => { if (!/already open/i.test(e.message)) throw e; });
  const w = port.writable!.getWriter();
  try { await w.write(bytes); } finally { w.releaseLock(); await port.close().catch(() => {}); }
}

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Prints through the browser's print dialog using a hidden frame (no pop-up needed). */
export function browserPrint(url: string) {
  return new Promise<void>((resolve) => {
    const f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0";
    f.src = url;
    f.onload = () => {
      setTimeout(() => {
        // Printing needs the frame focused; give focus back afterwards so Enter still starts the next sale.
        const prev = document.activeElement as HTMLElement | null;
        try { f.contentWindow?.focus(); f.contentWindow?.print(); } finally {
          window.focus();
          if (prev && document.contains(prev)) prev.focus();
          setTimeout(() => f.remove(), 60_000); resolve();
        }
      }, 250);
    };
    document.body.appendChild(f);
  });
}

export async function sendBytes(p: PrinterConfig, bytes: Uint8Array, saleId: number | null, test = false) {
  if (p.connection === "usb") return usbSend(bytes);
  if (p.connection === "serial") return serialSend(bytes, p.baud_rate ?? 9600);
  await api("POST", `/api/v1/printers/${p.id}/raw`, { data: toBase64(bytes), sale_id: saleId, test });
}

/** The bill design as this printer prints it: its paper width and, when set, its own receipt layout. */
export function withPrinter(design: ReceiptDesign, p: Pick<PrinterConfig, "paper" | "template"> | null): ReceiptDesign {
  if (!p) return design;
  const paper = p.paper === "58mm" || p.paper === "80mm" ? p.paper : design.paper;
  const tpl = p.template && ["classic", "compact", "modern", "elegant", "market"].includes(p.template) ? (p.template as ReceiptDesign["thermal_template"]) : design.thermal_template;
  return { ...design, paper, thermal_template: tpl };
}

/** URL of the printable receipt, sized for the printer (paper, layout and number of copies). */
export function receiptUrl(saleId: number, format: "thermal" | "a5" | "a4", printer: PrinterConfig | null, embed = true, template?: string | null) {
  const q = new URLSearchParams({ format });
  if (embed) q.set("embed", "1");
  if (printer && format === "thermal" && isThermal(printer)) {
    q.set("paper", printer.paper);
    if (printer.template) q.set("template", printer.template);
  }
  // v1.7: the layout chosen in the bill preview wins over the printer's own layout
  if (template && format === "thermal") q.set("template", template);
  const copies = Math.min(5, Math.max(1, Number(printer?.copies ?? 1)));
  if (copies > 1) q.set("copies", String(copies));
  return `/print/sales/${saleId}?${q}`;
}

/** Prints a sale on the given printer (null = browser print dialog). A4/A5 printers always print the invoice layout. */
export async function printSale(saleId: number, printer: PrinterConfig | null, format: "thermal" | "a5" | "a4" = "thermal", template?: string | null) {
  if (printer && !isThermal(printer) && format === "thermal") format = printer.paper === "a5" ? "a5" : "a4";
  if (template && printer && format === "thermal") printer = { ...printer, template };
  if (!printer || printer.connection === "browser" || format !== "thermal") {
    await browserPrint(receiptUrl(saleId, format, printer, true, template));
    await api("POST", `/api/v1/sales/${saleId}/prints`, { format }).catch(() => {});
    return;
  }
  const { data, design } = await api<{ data: ReceiptData; design: ReceiptDesign }>("GET", `/api/v1/sales/${saleId}/receipt`);
  const copies = Math.min(5, Math.max(1, Number(printer.copies ?? 1)));
  for (let i = 0; i < copies; i++) {
    const bytes = await buildEscpos(i === 0 ? data : { ...data, is_copy: true }, design, printer);
    await sendBytes(printer, bytes, saleId);
  }
  await api("POST", `/api/v1/sales/${saleId}/prints`, { format: "escpos" }).catch(() => {});
}

/** A short test page: checks the connection, paper width, logo, barcode and cutter. */
export async function testPrint(printer: PrinterConfig, sample: { data: ReceiptData; design: ReceiptDesign }) {
  const bytes = await buildEscpos(sample.data, sample.design, printer);
  await sendBytes(printer, bytes, null, true);
}

/**
 * Which printer a till uses. Receipts: the printer chosen on this computer, then the register's printer,
 * then the branch's default receipt printer. A4/A5: the register's invoice printer, then the branch default
 * invoice printer (null = the normal print dialog).
 */
export function resolvePrinter<P extends { id: number; is_default?: boolean; purpose?: string | null }>(
  printers: P[], o: { deviceId?: number | null; register?: { printer_id?: number | null; invoice_printer_id?: number | null } | null; kind?: "receipt" | "invoice" },
): P | null {
  const kind = o.kind ?? "receipt";
  const of = (p: P) => (p.purpose ?? "receipt") === kind;
  if (kind === "receipt") {
    return printers.find((p) => p.id === o.deviceId)
      ?? printers.find((p) => p.id === o.register?.printer_id)
      ?? printers.find((p) => of(p) && p.is_default) ?? null;
  }
  return printers.find((p) => p.id === o.register?.invoice_printer_id) ?? printers.find((p) => of(p) && p.is_default) ?? null;
}
