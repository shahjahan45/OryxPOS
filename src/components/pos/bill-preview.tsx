"use client";
/**
 * v1.7: bill preview after a sale. The receipt is shown as a paper slip; the cashier flips through the receipt
 * styles (Classic, Compact, Modern, Elegant, Supermarket) with the arrows or ← →, and prints (Enter), shares,
 * or closes (Esc). Options: keep a style for this till, A5/A4 invoice, PDF, and whether the preview opens after
 * every sale on this till. Typing on the keyboard (a barcode scan) closes it and hands the keys to the till.
 */
import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import * as DM from "@radix-ui/react-dropdown-menu";
import { ChevronLeft, ChevronRight, Check, Expand, FileDown, FileText, Printer, Share2, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { previewInvoicePdf, downloadInvoicePdf, shareInvoicePdf } from "./invoice-actions";

export const BILL_STYLES = [
  { v: "classic", l: "Classic" }, { v: "compact", l: "Compact" }, { v: "modern", l: "Modern" },
  { v: "elegant", l: "Elegant" }, { v: "market", l: "Supermarket" },
] as const;
export type BillStyle = (typeof BILL_STYLES)[number]["v"];
const isStyle = (v: unknown): v is BillStyle => BILL_STYLES.some((s) => s.v === v);

const STYLE_KEY = "pos.bill.style";
const PREVIEW_KEY = "pos.bill.preview";

/** The receipt style kept on this till (null = the printer's or the bill design's). */
export function deviceBillStyle(): BillStyle | null {
  try { const v = localStorage.getItem(STYLE_KEY); return isStyle(v) ? v : null; } catch { return null; }
}
export function setDeviceBillStyle(v: BillStyle | null) {
  try { if (v) localStorage.setItem(STYLE_KEY, v); else localStorage.removeItem(STYLE_KEY); } catch { /* blocked */ }
}
/** Should the preview open after every sale on this till? This till's choice wins, then Settings > POS. */
export function showPreviewAfterSale(settingDefault: boolean | undefined) {
  try { const v = localStorage.getItem(PREVIEW_KEY); if (v === "1") return true; if (v === "0") return false; } catch { /* blocked */ }
  return settingDefault ?? true;
}
function setDevicePreview(v: boolean) { try { localStorage.setItem(PREVIEW_KEY, v ? "1" : "0"); } catch { /* blocked */ } }

export interface BillPreviewSale { id: number; invoice_no: string }

interface BodyProps {
  sale: BillPreviewSale; onClose: () => void;
  /** Prints with the style shown (thermal), or the A5/A4 invoice. */
  onPrint: (id: number, format: "thermal" | "a5" | "a4", style?: BillStyle) => void | Promise<void>;
  /** The style the till prints with when nothing was chosen here (printer layout, else the bill design). */
  defaultStyle?: string | null; paper?: "58mm" | "80mm"; printerName?: string | null;
  /** Settings > POS: show the preview after every sale (this till can change it under Options). */
  settingDefault?: boolean;
  /** Typing while the preview is open (a barcode scan): the preview closes and the till receives the text; submit = Enter ended it. */
  onTypeAhead?: (text: string, submit: boolean) => void;
  /** Close after printing (the popup on the Supermarket POS). */
  closeOnPrint?: boolean;
  /** "panel": inside the sale-completed window, no Close button and no Enter (Enter starts the next sale there). */
  variant?: "dialog" | "panel";
  closeLabel?: string;
}

/** The slip, the style switcher and the actions; used in the popup and in the Standard POS sale-completed window. */
export function BillPreview({ sale, onClose, onPrint, defaultStyle, paper = "80mm", printerName, settingDefault, onTypeAhead, closeOnPrint, variant = "dialog", closeLabel = "Close" }: BodyProps) {
  const initial = React.useCallback((): BillStyle => deviceBillStyle() ?? (isStyle(defaultStyle) ? defaultStyle : "classic"), [defaultStyle]);
  const [style, setStyle] = React.useState<BillStyle>(initial);
  const [kept, setKept] = React.useState<BillStyle | null>(null);
  const [afterSale, setAfterSale] = React.useState(true);
  const [height, setHeight] = React.useState(420);
  // the slip keeps its real paper width; in a narrow place it is scaled down to fit
  const area = React.useRef<HTMLDivElement>(null);
  const [avail, setAvail] = React.useState(0);
  React.useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth - 24));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const frame = React.useRef<HTMLIFrameElement>(null);
  // a scanner types a whole code in a few milliseconds: collect it, then hand it to the till in one piece
  const typed = React.useRef<{ text: string; timer: ReturnType<typeof setTimeout> | null }>({ text: "", timer: null });
  const flushTyped = React.useCallback((submit: boolean) => {
    const t = typed.current;
    if (t.timer) clearTimeout(t.timer);
    const text = t.text; t.text = ""; t.timer = null;
    if (text && onTypeAhead) { onClose(); onTypeAhead(text, submit); }
  }, [onClose, onTypeAhead]);
  React.useEffect(() => () => { if (typed.current.timer) clearTimeout(typed.current.timer); }, []);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new sale opens on the till's style
    setStyle(initial()); setKept(deviceBillStyle()); setAfterSale(showPreviewAfterSale(settingDefault)); setLoading(true);
  }, [sale.id, initial, settingDefault]);

  const idx = Math.max(0, BILL_STYLES.findIndex((s) => s.v === style));
  const go = (d: number) => { setLoading(true); setStyle(BILL_STYLES[(idx + d + BILL_STYLES.length) % BILL_STYLES.length].v); };

  async function print(format: "thermal" | "a5" | "a4" = "thermal") {
    setBusy(true);
    try { await onPrint(sale.id, format, style); } finally { setBusy(false); }
    if (closeOnPrint) onClose();
  }
  async function share() {
    setBusy(true);
    try { await shareInvoicePdf(sale.id, sale.invoice_no); } finally { setBusy(false); }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.target as HTMLElement).closest("[role=menu]")) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (typed.current.text && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); flushTyped(true); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); go(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); go(1); }
    else if (variant === "dialog" && e.key === "Enter" && tag !== "BUTTON") { e.preventDefault(); void print(); }
    else if (variant === "dialog" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") { e.preventDefault(); void print(); }
    else if (onTypeAhead && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /[\w*+.-]/.test(e.key)) {
      e.preventDefault();
      const t = typed.current;
      t.text += e.key;
      if (t.timer) clearTimeout(t.timer);
      t.timer = setTimeout(() => flushTyped(false), 150);
    }
  }

  function fit() {
    setLoading(false);
    try {
      const doc = frame.current?.contentDocument;
      if (doc) setHeight(Math.max(240, Math.ceil(doc.documentElement.scrollHeight)));
    } catch { /* not readable: keep the default height */ }
  }

  const width = paper === "58mm" ? "58mm" : "80mm";
  const px = paper === "58mm" ? 219 : 302;
  const scale = avail > 0 ? Math.min(1, avail / px) : 1;
  const styleName = BILL_STYLES[idx]?.l ?? "Classic";
  const item = "flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2";
  const side = "flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50";

  return (
    <div onKeyDown={onKeyDown} className={cn("flex min-h-0 flex-col", variant === "panel" && "overflow-hidden rounded-xl border border-line")} data-testid="bill-preview">
      {/* the paper slip */}
      <div ref={area} className={cn("scroll-thin relative min-h-0 flex-1 overflow-y-auto bg-slate-200/70 p-3 dark:bg-slate-900/70", variant === "panel" && "max-h-[380px]")}>
        <div className="relative mx-auto overflow-hidden bg-white shadow-md ring-1 ring-black/5" style={{ width: px * scale, height: height * scale }}>
          <div className="absolute inset-x-0 top-0 z-10 flex justify-between p-1.5">
            <button type="button" onClick={() => previewInvoicePdf(sale.id)} title="Open the PDF invoice full size" aria-label="Open full size"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Expand className="h-3.5 w-3.5" /></button>
            <span className="rounded bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">{width}</span>
          </div>
          <iframe ref={frame} key={`${sale.id}-${style}-${paper}`} title={`Receipt in the ${styleName} style`} tabIndex={-1} onLoad={fit}
            src={`/print/sales/${sale.id}?format=thermal&embed=1&paper=${paper}&template=${style}`}
            className={cn("pointer-events-none block origin-top-left border-0 bg-white transition-opacity duration-150", loading && "opacity-40")} style={{ width: px, height, transform: scale < 1 ? `scale(${scale})` : undefined }} />
          {loading && <div className="absolute inset-0 flex items-center justify-center"><span className="h-6 w-6 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" /></div>}
        </div>
      </div>
      {/* style switcher */}
      <div className="border-t border-line bg-surface px-4 pb-1 pt-2">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => go(-1)} aria-label="Previous style (←)" className="rounded-full p-1.5 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-500/10"><ChevronLeft className="h-5 w-5" /></button>
          <div className="text-center">
            <p className="text-[13px] font-semibold text-ink" data-testid="bill-style">{styleName}{kept === style && <span className="ml-1 text-[11px] font-normal text-muted">(this till)</span>}</p>
            <div className="mt-1 flex justify-center gap-1" aria-hidden>
              {BILL_STYLES.map((s) => <span key={s.v} className={cn("h-1.5 rounded-full transition-all", s.v === style ? "w-4 bg-orange-500" : "w-1.5 bg-line-strong")} />)}
            </div>
          </div>
          <button type="button" onClick={() => go(1)} aria-label="Next style (→)" className="rounded-full p-1.5 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-500/10"><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>
      {/* actions */}
      <div className="grid grid-cols-[1fr_1fr_auto_1fr] items-center gap-1 bg-surface px-3 pb-2 pt-1">
        <button type="button" onClick={onClose} className={side} aria-label={`${closeLabel} (Esc)`}><X className="h-5 w-5" />{closeLabel}</button>
        <DM.Root modal={false}>
          <DM.Trigger className={cn(side, "outline-none data-[state=open]:bg-surface-2")}><SlidersHorizontal className="h-5 w-5" />Options</DM.Trigger>
          <DM.Portal>
            <DM.Content side="top" align="start" sideOffset={6} className="z-[60] w-64 rounded-xl border border-line bg-surface p-1 shadow-pop">
              <DM.Item className={item} onSelect={() => { const v = kept === style ? null : style; setDeviceBillStyle(v); setKept(v); }}>
                <Check className={cn("h-4 w-4", kept === style ? "text-orange-600" : "opacity-0")} />Always print {styleName} on this till
              </DM.Item>
              <DM.Item className={item} onSelect={() => { setDevicePreview(!afterSale); setAfterSale(!afterSale); }}>
                <Check className={cn("h-4 w-4", afterSale ? "text-orange-600" : "opacity-0")} />Show the bill preview after every sale
              </DM.Item>
              <DM.Separator className="my-1 h-px bg-line" />
              <DM.Item className={item} onSelect={() => void print("a5")}><FileText className="h-4 w-4" />Print A5 invoice</DM.Item>
              <DM.Item className={item} onSelect={() => void print("a4")}><FileText className="h-4 w-4" />Print A4 invoice</DM.Item>
              <DM.Item className={item} onSelect={() => downloadInvoicePdf(sale.id, sale.invoice_no)}><FileDown className="h-4 w-4" />Download PDF</DM.Item>
              <DM.Item className={item} onSelect={() => previewInvoicePdf(sale.id)}><Expand className="h-4 w-4" />Open PDF full size</DM.Item>
            </DM.Content>
          </DM.Portal>
        </DM.Root>
        <button type="button" autoFocus={variant === "dialog"} onClick={() => void print()} disabled={busy} data-testid="bill-preview-print"
          className="press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-6 text-sm font-semibold text-white shadow-md shadow-orange-600/25 hover:from-orange-400 hover:to-orange-600 disabled:opacity-60"
          title={printerName ? `Print on ${printerName}` : "Print"}>
          <Printer className="h-4 w-4" />Print
        </button>
        <button type="button" onClick={() => void share()} disabled={busy} className={side}><Share2 className="h-5 w-5" />Share</button>
      </div>
      {variant === "dialog" && <p className="bg-surface pb-2 text-center text-[10.5px] text-muted">← → style · Enter print · Esc close{onTypeAhead ? " · scan to continue" : ""}</p>}
    </div>
  );
}

/** The bill preview as a popup (Supermarket POS, sales pages). */
export function BillPreviewDialog({ sale, summary, onClose, ...rest }: Omit<BodyProps, "sale" | "variant"> & { sale: BillPreviewSale | null; summary?: React.ReactNode }) {
  return (
    <D.Root open={!!sale} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <D.Content aria-describedby={undefined} data-testid="bill-preview-dialog"
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[96dvh] w-[min(calc(100vw-1rem),calc(80mm+4rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop focus:outline-none data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out">
          <D.Title className="sr-only">Bill {sale?.invoice_no} preview</D.Title>
          {summary && <div className="border-b border-line bg-surface-2/60 px-4 py-2 text-center text-[13px]">{summary}</div>}
          {sale && <BillPreview sale={sale} onClose={onClose} {...rest} />}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
