/*
 * ESC/POS command builder for 58 mm (32 columns / 384 dots) and 80 mm (48 columns / 576 dots)
 * thermal printers (Epson TM, Xprinter, Rongta, Sunmi, Bixolon and other ESC/POS compatibles).
 * Produces raw bytes; the transport (USB, network, Bluetooth/serial, Windows shared printer) only
 * moves them. Text is sent in code page PC437 with accents simplified, which every ESC/POS
 * printer supports.
 */
import { formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { label, rateVars, type ReceiptData, type ReceiptDesign } from "./types";

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

export interface MonoImage { width: number; height: number; /** 1 bit per dot, rows padded to whole bytes, 1 = black */ data: Uint8Array }

/** Plain ASCII so it prints the same on every code page. */
export function toAscii(s: string) {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, "-").replace(/…/g, "...")
    .replace(/×/g, "x").replace(/[  ]/g, " ").replace(/€/g, "EUR").replace(/£/g, "GBP").replace(/₨/g, "Rs")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e\n]/g, "?");
}

export class EscPos {
  private out: number[] = [];
  constructor(public cols = 48) {}
  raw(...b: number[]) { this.out.push(...b); return this; }
  init() { return this.raw(ESC, 0x40, ESC, 0x74, 0x00); } // reset, code page PC437
  align(a: "left" | "center" | "right") { return this.raw(ESC, 0x61, a === "left" ? 0 : a === "center" ? 1 : 2); }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  invert(on: boolean) { return this.raw(GS, 0x42, on ? 1 : 0); }
  /** Character size multiplier 1–8 in each direction. */
  size(w = 1, h = 1) { return this.raw(GS, 0x21, ((Math.min(8, w) - 1) << 4) | (Math.min(8, h) - 1)); }
  text(s: string) { for (const ch of toAscii(s)) this.out.push(ch.charCodeAt(0)); return this; }
  line(s = "") { return this.text(s).raw(LF); }
  feed(n = 1) { return this.raw(ESC, 0x64, Math.max(0, Math.min(255, n))); }
  rule(ch = "-") { return this.line(ch.repeat(this.cols)); }
  /** Left and right text on one line (right side wins when space is short). */
  lr(l: string, r: string, cols = this.cols) {
    l = toAscii(l); r = toAscii(r);
    const space = cols - r.length - 1;
    if (space < 1) return this.line(r.slice(-cols));
    if (l.length > space) { this.line(l); return this.line(" ".repeat(cols - r.length) + r); }
    return this.line(l + " ".repeat(cols - l.length - r.length) + r);
  }
  /** Wraps long text on word boundaries. */
  wrap(s: string, indent = 0) {
    const width = this.cols - indent;
    for (const para of toAscii(s).split("\n")) {
      let cur = "";
      for (const word of para.split(/\s+/)) {
        if (!word) continue;
        if ((cur + " " + word).trim().length > width) { if (cur) this.line(" ".repeat(indent) + cur); cur = word.length > width ? word.slice(0, width) : word; }
        else cur = (cur + " " + word).trim();
      }
      this.line(" ".repeat(indent) + cur);
    }
    return this;
  }
  barcode128(data: string, height = 60) {
    const bytes = [...toAscii(data)].map((c) => c.charCodeAt(0));
    const payload = [0x7b, 0x42, ...bytes]; // {B code set B
    return this.raw(GS, 0x68, height, GS, 0x77, 2, GS, 0x48, 2, GS, 0x6b, 73, payload.length, ...payload);
  }
  qr(data: string, moduleSize = 6) {
    const bytes = [...toAscii(data)].map((c) => c.charCodeAt(0));
    const len = bytes.length + 3;
    return this.raw(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0x00) // model 2
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, Math.max(1, Math.min(16, moduleSize)))
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31) // error correction M
      .raw(GS, 0x28, 0x6b, len & 0xff, len >> 8, 0x31, 0x50, 0x30, ...bytes)
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30);
  }
  /** Raster bit image (GS v 0). */
  image(img: MonoImage) {
    const wb = Math.ceil(img.width / 8);
    this.raw(GS, 0x76, 0x30, 0, wb & 0xff, wb >> 8, img.height & 0xff, img.height >> 8);
    for (const b of img.data) this.out.push(b);
    return this;
  }
  cut(partial = true) { return this.feed(4).raw(GS, 0x56, partial ? 1 : 0); }
  /** Opens a cash drawer on connector pin 2. */
  drawer() { return this.raw(ESC, 0x70, 0, 25, 250); }
  bytes() { return new Uint8Array(this.out); }
}

export interface EscposOptions { cols: number; cut: boolean; openDrawer: boolean; logo?: MonoImage | null }

/** Turns a receipt into ESC/POS bytes, following the bill designer's choices. */
export function escposReceipt(d: ReceiptData, s: ReceiptDesign, o: EscposOptions) {
  const p = new EscPos(o.cols);
  const L = (k: string, v?: Record<string, string | number>) => label(d, k, v);
  const num = (n: number) => formatMoney(n, d.currency, { symbol: false });
  const money = (n: number) => formatMoney(n, d.currency);
  const narrow = o.cols < 40;
  const head = s.header_align === "center" ? "center" : "left";
  p.init();
  if (o.openDrawer) p.drawer();
  p.align(head);
  if (s.show_logo && o.logo) p.align("center").image(o.logo).align(head);
  if (s.show_business_name) p.bold(true).size(narrow ? 1 : 2, 2).wrap(d.business.name).size(1, 1).bold(false);
  if (s.show_branch && d.branch.name) p.bold(true).wrap(d.branch.name).bold(false);
  const address = d.branch.address || d.business.address;
  const phone = d.branch.phone || d.business.phone;
  const taxNo = d.branch.tax_number || d.business.tax_number;
  if (s.show_address && address) p.wrap(address);
  if (s.show_phone && phone) p.line(`${L("receipt.tel")}: ${phone}`);
  if (s.show_email && (d.branch.email || d.business.email)) p.line(d.branch.email || d.business.email);
  if (s.show_tax_number && taxNo) p.wrap(`${L("receipt.tax_reg_no")}: ${taxNo}`);
  if (s.header_text) p.wrap(s.header_text);
  if (d.branch.header) p.wrap(d.branch.header);
  const inverted = s.thermal_template === "modern" || s.thermal_template === "elegant" || s.thermal_template === "market";
  if (s.title || inverted) {
    p.feed(1).align("center").bold(true);
    if (inverted) p.invert(true).line(` ${s.title || L("receipt.receipt_title")} `).invert(false);
    else p.line(s.title || L("receipt.receipt_title"));
    p.bold(false);
  }
  if (d.is_copy) p.align("center").bold(true).line(L("receipt.reprint")).bold(false);
  if (d.sale.status === "voided") p.align("center").bold(true).line(`*** ${L("receipt.voided")} ***`).bold(false);
  p.align("left").rule();
  p.lr(L("receipt.invoice"), d.sale.invoice_no);
  p.lr(L("receipt.date"), formatDateTime(d.sale.created_at, d.timezone));
  if (s.show_cashier) p.lr(L("receipt.cashier"), d.sale.cashier);
  if (s.show_register && d.sale.register) p.lr(L("receipt.register"), d.sale.register);
  if (s.show_salesperson && d.sale.salesperson) p.lr(L("receipt.salesperson"), d.sale.salesperson);
  if (s.show_customer && !d.sale.customer.is_walk_in) p.lr(L("receipt.customer"), d.sale.customer.name);
  if (d.sale.offline_receipt_no) p.lr(L("receipt.offline_ref"), d.sale.offline_receipt_no);
  p.rule();
  const market = s.thermal_template === "market";
  if (market) {
    p.bold(true).lr(`${L("receipt.item")} / ${L("receipt.code")}`, narrow ? L("receipt.amount") : `${L("receipt.qty")} x ${L("receipt.price")}   ${L("receipt.amount")}`).bold(false).rule();
  }
  for (const it of d.items) {
    if (market) {
      p.bold(true).wrap(it.name).bold(false);
      const code = toAscii(it.barcode || it.sku || "");
      const right = `${formatQty(it.qty)} x ${num(it.unit_price)}  ${num(it.amount).padStart(narrow ? 0 : 9)}`;
      if (code.length + right.length + 1 <= o.cols) p.lr(code, right);
      else { if (code) p.line(code); p.lr("", right); }
    } else if (s.thermal_template === "compact") {
      const right = narrow ? num(it.amount) : `${formatQty(it.qty).padStart(4)} ${num(it.amount).padStart(10)}`;
      const name = narrow ? `${formatQty(it.qty)}x ${it.name}` : it.name;
      p.lr(toAscii(name).slice(0, o.cols - right.length - 1), right);
    } else {
      p.bold(inverted).wrap(it.name + (s.show_sku && it.sku ? ` ${it.sku}` : "")).bold(false);
      p.lr(`  ${formatQty(it.qty)} x ${num(it.unit_price)}`, num(it.amount));
    }
    if (s.show_item_discount && it.discount > 0) p.lr(`  ${L("receipt.discount")}`, `-${num(it.discount)}`);
  }
  p.rule();
  p.lr(`${L("receipt.subtotal")}${s.show_item_count ? ` (${formatQty(d.totals.item_count)})` : ""}`, num(d.totals.subtotal));
  if (d.totals.discount > 0) p.lr(L("receipt.discount"), `-${num(d.totals.discount)}`);
  if (s.show_tax_breakdown) for (const t of d.taxes.filter((x) => x.rate > 0)) p.lr(`${d.tax_label} ${t.rate}%${d.sale.tax_inclusive ? ` (${L("receipt.incl")})` : ""}`, num(t.tax));
  else if (d.totals.tax > 0) p.lr(d.tax_label, num(d.totals.tax));
  if (d.totals.rounding !== 0) p.lr(L("receipt.rounding"), num(d.totals.rounding));
  p.rule("=");
  const totalText = money(d.totals.total);
  if (inverted) p.invert(true);
  p.bold(true).size(1, 2).lr(L("receipt.total_caps"), totalText).size(1, 1).bold(false);
  if (inverted) p.invert(false);
  p.rule("=");
  for (const pay of d.payments) {
    p.lr(pay.method, num(pay.tendered));
    if (pay.currency_code && pay.foreign_amount != null) p.line(`  ${pay.foreign_amount} ${pay.currency_code}`);
  }
  if (d.totals.change > 0) p.bold(true).lr(L("receipt.change"), num(d.totals.change)).bold(false);
  if (d.totals.balance > 0) p.bold(true).lr(L("receipt.balance_due"), money(d.totals.balance)).bold(false);
  if (d.fx) {
    p.wrap(L("receipt.exchange_rate", rateVars(d.fx)));
    p.lr(L("receipt.main_total", { code: d.fx.main.code }), formatMoney(d.fx.main_total, d.fx.main));
  }
  if (s.show_savings && d.totals.discount > 0) p.align("center").bold(true).line(`${L("receipt.you_saved")} ${money(d.totals.discount)}`).bold(false).align("left");
  if (s.show_barcode) p.feed(1).align("center").barcode128(d.sale.invoice_no, narrow ? 48 : 60).raw(LF);
  if (s.show_qr) {
    const v = (s.qr_text || "{invoice}").replaceAll("{invoice}", d.sale.invoice_no).replaceAll("{total}", d.totals.total.toFixed(d.currency.decimals)).replaceAll("{date}", d.sale.created_at.slice(0, 10));
    p.align("center").qr(v, narrow ? 4 : 6).raw(LF);
  }
  if (s.show_promo && (s.promo_title || s.promo_text)) {
    p.feed(1).align("center");
    const cut = " 8< ";
    if (s.promo_style === "coupon") p.line(cut + "-".repeat(Math.max(0, o.cols - cut.length)));
    else if (s.promo_style === "plain") p.rule();
    if (s.promo_title) {
      p.bold(true);
      if (s.promo_style === "inverted") p.invert(true).line(` ${toAscii(s.promo_title).toUpperCase()} `).invert(false);
      else p.size(1, 2).wrap(s.promo_title.toUpperCase()).size(1, 1);
      p.bold(false);
    }
    if (s.promo_text) p.wrap(s.promo_text);
    if (s.promo_style !== "inverted") p.rule(s.promo_style === "coupon" ? "-" : "-");
  }
  p.align("center");
  if (s.notes) p.wrap(s.notes);
  if (s.return_policy) p.bold(true).wrap(L("receipt.return_policy").toUpperCase()).bold(false).wrap(s.return_policy);
  if (d.branch.footer) p.wrap(d.branch.footer);
  if (s.footer_text) p.bold(true).wrap(s.footer_text).bold(false);
  if (s.social_text) p.wrap(s.social_text);
  p.align("left");
  if (o.cut) p.cut(); else p.feed(4);
  return p.bytes();
}

/** Converts canvas pixels to a 1-bit image (Floyd–Steinberg dithering) for printing a logo. */
export function toMonoImage(rgba: Uint8ClampedArray, width: number, height: number): MonoImage {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = rgba[i * 4 + 3] / 255;
    gray[i] = 255 - a * (255 - (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]));
  }
  const wb = Math.ceil(width / 8);
  const data = new Uint8Array(wb * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = gray[i];
      const black = old < 128;
      const err = old - (black ? 0 : 255);
      if (black) data[y * wb + (x >> 3)] |= 0x80 >> (x & 7);
      if (x + 1 < width) gray[i + 1] += (err * 7) / 16;
      if (y + 1 < height) {
        if (x > 0) gray[i + width - 1] += (err * 3) / 16;
        gray[i + width] += (err * 5) / 16;
        if (x + 1 < width) gray[i + width + 1] += err / 16;
      }
    }
  }
  return { width, height, data };
}
