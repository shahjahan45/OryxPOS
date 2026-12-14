"use client";
import * as React from "react";
import Link from "next/link";
import * as DM from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
  ScanLine, Search, User, Percent, PauseCircle, ListRestart, Undo2, Keyboard, Trash2, Minus, Plus, MoreVertical, Lock, Home,
  Printer, Eye, Check, X, Banknote, CreditCard, Wallet, ArrowDownUp, RefreshCw, Cloud, CloudOff, LayoutGrid, AlertTriangle, ShoppingBasket, Store, Monitor, Clock, FileText,
} from "lucide-react";
import { useApp, useCan } from "@/components/app/app-context";
import { OnlineBadge, useOnline } from "@/components/app/shell";
import { NotificationBell } from "@/components/app/notification-bell";
import { ThemeToggle } from "@/components/app/theme";
import { BrandMark } from "@/components/app/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/lib/api-client";
import { calculateCart, toMajor } from "@/lib/domain/cart";
import { parseScanInput } from "@/lib/domain/barcode";
import { formatMoney, formatQty, type CurrencyFmt } from "@/lib/format";
import { makeT } from "@/lib/i18n/messages";
import { devicePrinterId, setDevicePrinterId, shouldAutoPrint, printSale, resolvePrinter } from "@/components/receipt/printing";
import { BillPreviewDialog, deviceBillStyle, showPreviewAfterSale, type BillStyle } from "../bill-preview";
import { PriceLevelSwitch } from "../price-level-switch";
import { QuotationDialog, loadQuoteCart, quoteInCurrency, quoteParam } from "../quotation-dialog";
import { emptyCart, priceAt, repriceCart, type Cart, type CartLine, type Catalog, type CatCustomer, type CatProduct, type QueuedSale, type ReceiptChoice } from "../types";
import { InvoiceActions } from "../invoice-actions";
import { DigitalBillPanel } from "../digital-bill";
import { enqueue, readQueue, syncQueue, writeQueue } from "../offline-queue";
import { PosTextProvider } from "../pos-text";
import {
  PayDialog, CustomerDialog, DiscountDialog, LineDialog, ApprovalDialog, OpenRegisterDialog, HeldDialog, HoldDialog, SyncDialog, CashDialog, type PaymentOut, type HeldCart,
} from "../pos-dialogs";
import { ProductSearchDialog } from "./product-search-dialog";
import { beepError, beepOk } from "../scan-sound";

const MAX_BILLS = 4;
const CACHE_MAX = 3000;

type DialogName = "pay" | "customer" | "discount" | "hold" | "held" | "help" | "sync" | "cash" | "return" | "search" | "weight" | "quote" | null;
interface Feedback { key: number; kind: "ok" | "error" | "info"; title: string; detail?: string }
interface LastSale {
  id?: number; invoice_no: string; total: number; change: number; balance: number; offline?: boolean; printed: boolean; method: string;
  /** v1.5: digital bill asked on the payment screen, and the selected customer's phone. */
  digital?: { phone: string; paperless: boolean } | null; customerPhone?: string | null;
}
type PendingRemoval = { kind: "line"; index: number; qty: number | null } | { kind: "bill" };

export const MARKET_SHORTCUTS: [string, string][] = [
  ["Scan / Enter", "Add the product (type 3*code for 3 pieces)"], ["F2", "Find a product by name"], ["↑ ↓", "Choose a line"], ["+ / −", "Change the quantity of the chosen line"],
  ["Q", "Type the quantity of the chosen line"], ["Del", "Remove the chosen line"], ["Ctrl+Del", "Cancel the whole bill"],
  ["F3", "Customer"], ["F4", "Bill discount"], ["F6 / F7", "Hold bill / held bills"], ["F8", "Return / refund"],
  ["F9", "Payment (cash with change, split, other methods)"], ["F10", "Cash, exact amount"], ["F11", "Card, exact amount"],
  ["Alt+W", "Send the last bill on WhatsApp (digital bill)"],
  ["Alt+1 … Alt+4 / Alt+N", "Switch bill / new bill"], ["Ctrl+P", "Reprint last receipt"], ["Esc", "Clear the scan field / close"],
];

function useNow(intervalMs = 1000) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => { setNow(new Date()); const i = setInterval(() => setNow(new Date()), intervalMs); return () => clearInterval(i); }, [intervalMs]);
  return now;
}

function HeaderClock({ tz }: { tz: string }) {
  const now = useNow();
  if (!now) return <span className="hidden w-[150px] lg:block" />;
  return (
    <div className="hidden items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 py-1 lg:flex" aria-label="Date and time">
      <span className="text-center text-[10px] font-semibold uppercase leading-tight text-muted">
        {now.toLocaleDateString([], { weekday: "short", timeZone: tz })}<br />{now.toLocaleDateString([], { day: "2-digit", month: "short", timeZone: tz })}
      </span>
      <span className="num text-lg font-bold tracking-tight">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: tz })}</span>
    </div>
  );
}

/** Saves looked-up products so recently sold items can still be scanned while the server is unreachable. */
function useProductCache(key: string) {
  const ref = React.useRef<Map<string, CatProduct>>(new Map());
  const loaded = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => {
    try { const raw = localStorage.getItem(key); if (raw) ref.current = new Map(JSON.parse(raw) as [string, CatProduct][]); } catch { /* ignore */ }
    loaded.current = true;
  }, [key]);
  const save = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      try { localStorage.setItem(key, JSON.stringify([...ref.current.entries()].slice(-CACHE_MAX))); } catch { /* storage full */ }
    }, 800);
  }, [key]);
  const put = React.useCallback((p: CatProduct, ...codes: string[]) => {
    for (const c of new Set([p.barcode, p.sku.toLowerCase(), ...codes].filter(Boolean) as string[])) { ref.current.delete(c); ref.current.set(c, p); }
    save();
  }, [save]);
  const get = React.useCallback((code: string) => ref.current.get(code) ?? ref.current.get(code.toLowerCase()) ?? null, []);
  return { put, get };
}

export function MarketScreen() {
  const { user, currency: mainFmt, timezone } = useApp();
  const can = useCan();
  const online = useOnline();
  const branchId = user.activeBranchId ?? 0;
  const ctxKey = `pos.market.ctx.v1.${branchId}`;
  const billsKey = `pos.market.bills.v1.${branchId}.${user.id}`;
  const cache = useProductCache(`pos.market.products.v1.${branchId}`);

  const [catalog, setCatalog] = React.useState<Catalog | null>(null);
  // v1.6: the supermarket till sells in its branch currency (Settings > Branches); the books stay in the main currency
  const billCur = React.useMemo(() => {
    const code = catalog?.branch.default_currency;
    return code ? catalog?.currencies?.find((c) => c.code === code) ?? null : null;
  }, [catalog]);
  const currency: CurrencyFmt = React.useMemo(() => (billCur
    ? { ...mainFmt, code: billCur.code, symbol: billCur.symbol, decimals: billCur.decimals, symbol_position: billCur.symbol_position ?? "before" }
    : mainFmt), [billCur, mainFmt]);
  const toBill = React.useCallback((v: number) => (billCur ? Number((v / billCur.rate).toFixed(billCur.decimals)) : v), [billCur]);
  const toMainAmt = React.useCallback((v: number) => (billCur ? Number((v * billCur.rate).toFixed(4)) : v), [billCur]);
  const [stale, setStale] = React.useState(false);
  const [bills, setBills] = React.useState<Cart[]>(() => [emptyCart(null)]);
  const [active, setActive] = React.useState(0);
  const cart = bills[active] ?? bills[0];
  const setCart = React.useCallback((u: Cart | ((c: Cart) => Cart)) => {
    setBills((bs) => bs.map((b, i) => (i === active ? (typeof u === "function" ? u(b) : u) : b)));
  }, [active]);
  const [hydrated, setHydrated] = React.useState(false);
  const pendingQuote = React.useRef<number | null>(null);
  const [sel, setSel] = React.useState<number>(-1);
  const [scan, setScan] = React.useState("");
  const [feedback, setFeedback] = React.useState<Feedback | null>(null);
  const [dialog, setDialog] = React.useState<DialogName>(null);
  const [searchSeed, setSearchSeed] = React.useState("");
  const [editLine, setEditLine] = React.useState<number | null>(null);
  const [approval, setApproval] = React.useState<{ reason: string; payments: PaymentOut[]; account: boolean } | null>(null);
  const receiptRef = React.useRef<ReceiptChoice>({ mode: "paper", phone: "" });
  const [removal, setRemoval] = React.useState<{ reason: string; pending: PendingRemoval } | null>(null);
  const [weighed, setWeighed] = React.useState<{ product: CatProduct; qty: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [lastSale, setLastSale] = React.useState<LastSale | null>(null);
  /** v1.7: the bill preview popup (after a sale, or "Bill preview" on the last sale). */
  const [preview, setPreview] = React.useState<{ id: number; invoice_no: string } | null>(null);
  const [queue, setQueue] = React.useState<QueuedSale[]>([]);
  const [returnNo, setReturnNo] = React.useState("");
  const [printerId, setPrinterIdState] = React.useState<number | null>(null);
  const [lookups, setLookups] = React.useState(0);
  const scanRef = React.useRef<HTMLInputElement>(null);
  const focusScan = React.useCallback(() => { setTimeout(() => scanRef.current?.focus(), 30); }, []);
  const scanQueue = React.useRef<string[]>([]);
  const processing = React.useRef(false);
  const cartRef = React.useRef(cart);
  React.useLayoutEffect(() => { cartRef.current = cart; }, [cart]);
  const fbKey = React.useRef(0);

  const flashFeedback = React.useCallback((kind: Feedback["kind"], title: string, detail?: string) => {
    fbKey.current += 1;
    setFeedback({ key: fbKey.current, kind, title, detail });
  }, []);

  // ---------- context (registers, methods, customers, printers, settings; no product list)
  const loadContext = React.useCallback(async () => {
    try {
      const c = await api<Catalog>("GET", "/api/v1/pos/context");
      setCatalog(c); setStale(false);
      try { localStorage.setItem(ctxKey, JSON.stringify(c)); } catch { /* quota */ }
    } catch {
      const cached = localStorage.getItem(ctxKey);
      if (cached) { setCatalog(JSON.parse(cached)); setStale(true); toast.warning("Offline: recently sold products can still be scanned."); }
      else toast.error("Could not reach the server. Check the connection.");
    }
  }, [ctxKey]);

  React.useEffect(() => {
    loadContext();
    try {
      const saved = localStorage.getItem(billsKey);
      if (saved) {
        const v = JSON.parse(saved) as { bills: Cart[]; active: number };
        const list = (v.bills ?? []).slice(0, MAX_BILLS).map((b) => ({ ...emptyCart(null), ...b }));
        if (list.length) { setBills(list); setActive(Math.min(Math.max(0, v.active ?? 0), list.length - 1)); }
      }
    } catch { /* ignore */ }
    setPrinterIdState(devicePrinterId(branchId));
    setHydrated(true);
    // links from the POS home: /pos/market?open=held|return
    const open = new URLSearchParams(window.location.search).get("open");
    if (open === "held" || open === "return") { setDialog(open); window.history.replaceState(null, "", window.location.pathname); }
    pendingQuote.current = quoteParam();
    const q = () => setQueue(readQueue());
    q();
    window.addEventListener("pos-queue", q);
    return () => window.removeEventListener("pos-queue", q);
  }, [loadContext, billsKey, branchId]);
  React.useEffect(() => { if (hydrated) localStorage.setItem(billsKey, JSON.stringify({ bills, active })); }, [bills, active, billsKey, hydrated]);

  const runSync = React.useCallback(async (manual = false) => {
    const r = await syncQueue();
    if (r.synced) toast.success(`${r.synced} offline sale(s) synced`);
    if (r.failed) toast.error(`${r.failed} offline sale(s) need review`);
    if (manual && !r.synced && !r.failed && readQueue().some((x) => !x.failed)) toast.message(navigator.onLine ? "Server not reachable yet. Will retry." : "Still offline.");
  }, []);
  React.useEffect(() => {
    if (online) runSync();
    const t = setInterval(() => runSync(), 30_000);
    return () => clearInterval(t);
  }, [online, runSync]);

  const settings = catalog?.settings;
  const myRegister = catalog?.registers.find((r) => r.session_user_id === user.id) ?? null;
  const needsRegister = !!catalog && !stale && !myRegister;
  const sound = settings?.pos.scan_sound !== false;
  const customer: CatCustomer | null = React.useMemo(() => {
    if (!catalog) return null;
    return catalog.customers.find((c) => c.id === cart.customer_id) ?? catalog.customers.find((c) => c.is_walk_in) ?? null;
  }, [catalog, cart.customer_id]);

  // ---------- totals (same engine as the server)
  const totals = React.useMemo(() => {
    const d = currency.decimals;
    const r = calculateCart({
      lines: cart.lines.map((l) => ({ qty: l.qty, unitPrice: l.price, taxRate: l.tax_rate, discountType: l.discount_type, discountValue: l.discount_value })),
      cartDiscountType: cart.cart_discount_type, cartDiscountValue: cart.cart_discount_value,
      pricesIncludeTax: settings?.tax.prices_include_tax ?? false, decimals: d, roundingIncrement: billCur ? 0 : settings?.pos.cash_rounding ?? 0,
    });
    return {
      subtotal: toMajor(r.subtotal, d), discount: toMajor(r.discountTotal, d), tax: toMajor(r.taxTotal, d), rounding: toMajor(r.rounding, d),
      total: toMajor(r.grandTotal, d), lines: r.lines.map((l) => toMajor(l.total, d)), lineNet: r.lines.map((l) => toMajor(l.net, d)), lineDisc: r.lines.map((l) => toMajor(l.lineDiscount + l.cartDiscountShare, d)),
      items: cart.lines.reduce((a, l) => a + l.qty, 0),
    };
  }, [cart, currency.decimals, settings, billCur]);

  // ---------- printing
  const printers = React.useMemo(() => catalog?.printers ?? [], [catalog]);
  const printer = resolvePrinter(printers, { deviceId: printerId, register: myRegister });
  const invoicePrinter = resolvePrinter(printers, { register: myRegister, kind: "invoice" });
  const doPrint = React.useCallback(async (id: number, format: "thermal" | "a5" | "a4" = "thermal", style?: BillStyle) => {
    try {
      const p = format === "thermal" ? printer : invoicePrinter;
      await printSale(id, p ? { ...p, branch_id: branchId } : null, format, style ?? deviceBillStyle());
    } catch (e) {
      toast.error((e as Error).message || "Printing failed", { action: { label: "Print dialog", onClick: () => printSale(id, null, format) } });
    }
  }, [printer, invoicePrinter, branchId]);
  const choosePrinter = (id: number | null) => { setDevicePrinterId(branchId, id); setPrinterIdState(id); toast.success(id ? `Receipts print to ${printers.find((p) => p.id === id)?.name}` : "Receipts use the browser print dialog"); };

  // ---------- cart
  const addLine = React.useCallback((p: CatProduct, qty: number, fromStale = false) => {
    const c = cartRef.current;
    const idx = c.lines.findIndex((l) => l.product_id === p.id && !l.discount_type);
    const inCart = c.lines.filter((l) => l.product_id === p.id).reduce((a, l) => a + l.qty, 0);
    if (p.track_stock && !settings?.pos.allow_negative_stock && !fromStale && !stale && inCart + qty > p.stock + 1e-9) {
      if (sound) beepError();
      flashFeedback("error", `Only ${formatQty(p.stock)} ${p.unit} of ${p.name} in stock`, p.barcode ?? p.sku);
      return false;
    }
    setCart((cc) => {
      const lines = [...cc.lines];
      const idx = cc.lines.findIndex((l) => l.product_id === p.id && !l.discount_type);
      const shown = toBill(priceAt({ price: Number(p.price), level_prices: p.level_prices }, cc.price_level_id));
      if (idx >= 0) lines[idx] = { ...lines[idx], qty: Number((lines[idx].qty + qty).toFixed(3)), price: shown, base_price: Number(p.price), level_prices: p.level_prices ?? null, stock: Number(p.stock) };
      else lines.push({ product_id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, price: shown, base_price: Number(p.price), level_prices: p.level_prices ?? null, tax_rate: Number(p.tax_rate), qty, unit: p.unit, allow_decimal: p.allow_decimal, discount_type: null, discount_value: 0, track_stock: p.track_stock, stock: Number(p.stock) });
      const next = { ...cc, lines, currency_code: billCur?.code ?? null };
      cartRef.current = next;
      return next;
    });
    setSel(idx >= 0 ? idx : c.lines.length);
    setLastSale(null);
    if (sound) beepOk();
    flashFeedback("ok", p.name, `${formatQty(idx >= 0 ? c.lines[idx].qty + qty : qty)} ${p.unit || "×"} · ${formatMoney(toBill(Number(p.price)), currency)}${p.barcode ? ` · ${p.barcode}` : ""}`);
    return true;
  }, [settings, stale, sound, setCart, flashFeedback, currency, toBill, billCur]);

  /** A product the cashier picked or scanned without a quantity: weighed goods (kg, l…) ask for the weight first. */
  const offer = React.useCallback((p: CatProduct, qty: number | null, fromStale = false) => {
    if (qty == null && p.allow_decimal) { setWeighed({ product: p, qty: "" }); setDialog("weight"); return; }
    addLine(p, qty ?? 1, fromStale);
  }, [addLine]);

  // ---------- scanning: codes are processed one after the other, so fast scanning never loses or reorders items
  const lookup = React.useCallback(async (raw: string) => {
    const { qty, code } = parseScanInput(raw);
    if (!code) return;
    setLookups((n) => n + 1);
    try {
      const r = await api<{ product: CatProduct; qty: number | null; scale: { kind: string; value: number } | null }>("GET", `/api/v1/pos/scan?code=${encodeURIComponent(code)}`);
      cache.put(r.product, code);
      offer(r.product, r.qty ?? qty);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        const hit = cache.get(code);
        if (hit) { offer(hit, qty, true); return; }
        if (sound) beepError();
        flashFeedback("error", "Offline: this product was not sold on this till yet", code);
      } else if (e instanceof ApiError && e.code === "UNKNOWN_BARCODE" && !/^\d+$/.test(code)) {
        // typed words, not a barcode: open the search with them
        setSearchSeed(code); setDialog("search");
      } else {
        if (sound) beepError();
        const msg = e instanceof ApiError ? e.message : "Lookup failed";
        flashFeedback("error", msg, msg.includes(code) ? undefined : code);
      }
    } finally {
      setLookups((n) => n - 1);
    }
  }, [cache, offer, sound, flashFeedback]);

  const pump = React.useCallback(async () => {
    if (processing.current) return;
    processing.current = true;
    try { while (scanQueue.current.length) await lookup(scanQueue.current.shift()!); } finally { processing.current = false; }
  }, [lookup]);

  function submitScan() {
    const v = scan;
    setScan("");
    if (!v.trim()) return;
    if (needsRegister) { flashFeedback("error", "Open the register first"); return; }
    scanQueue.current.push(v);
    void pump();
  }

  // ---------- removing (may need approval, always logged)
  const needApproval = !!settings?.pos.require_approval_to_remove && !can("pos.void_line");
  const applyRemoval = React.useCallback((p: PendingRemoval) => {
    if (p.kind === "bill") { setCart(emptyCart(null)); setSel(-1); flashFeedback("info", "Bill cancelled"); return; }
    setCart((c) => {
      const lines = [...c.lines];
      const l = lines[p.index];
      if (!l) return c;
      if (p.qty == null || l.qty - p.qty <= 1e-9) lines.splice(p.index, 1);
      else lines[p.index] = { ...l, qty: Number((l.qty - p.qty).toFixed(3)) };
      return { ...c, lines };
    });
    setSel((s) => Math.max(-1, Math.min(s, cartRef.current.lines.length - 2)));
  }, [setCart, flashFeedback]);

  const requestRemoval = React.useCallback(async (p: PendingRemoval, approvalCreds?: { username: string; secret: string }) => {
    const c = cartRef.current;
    const line = p.kind === "line" ? c.lines[p.index] : null;
    if (p.kind === "line" && !line) return;
    const body = p.kind === "bill"
      ? { action: "cancel_bill", amount: toMainAmt(totals.total), qty: totals.items, approval: approvalCreds ?? null }
      : { action: "remove_line", product: line!.name, qty: p.qty ?? line!.qty, amount: toMainAmt(line!.price * (p.qty ?? line!.qty)), approval: approvalCreds ?? null };
    try {
      await api("POST", "/api/v1/pos/authorize", body);
      setRemoval(null);
      applyRemoval(p);
    } catch (e) {
      if (e instanceof ApiError && e.code === "APPROVAL_REQUIRED") { setRemoval({ reason: e.message, pending: p }); return; }
      if (e instanceof ApiError && e.status === 0 && !needApproval) { applyRemoval(p); return; } // offline and no approval needed
      toast.error(e instanceof ApiError ? e.message : "Not allowed.");
    }
  }, [totals.total, totals.items, applyRemoval, needApproval]);

  const changeQty = (idx: number, delta: number) => {
    const l = cartRef.current.lines[idx];
    if (!l) return;
    if (delta < 0) { void requestRemoval({ kind: "line", index: idx, qty: Math.min(l.qty, -delta) }); return; }
    const q = Number((l.qty + delta).toFixed(3));
    if (l.track_stock && !settings?.pos.allow_negative_stock && !stale && q > l.stock + 1e-9) { if (sound) beepError(); toast.error(`Only ${formatQty(l.stock)} in stock.`); return; }
    setCart((c) => ({ ...c, lines: c.lines.map((x, j) => (j === idx ? { ...x, qty: q } : x)) }));
  };

  // ---------- parallel bills
  const newBill = () => {
    const empty = bills.findIndex((b) => b.lines.length === 0);
    if (empty >= 0 && empty !== active) { setActive(empty); return; }
    if (bills.length >= MAX_BILLS) { toast.message(`Up to ${MAX_BILLS} open bills. Finish or hold one first.`); return; }
    setBills((bs) => [...bs, emptyCart(null)]);
    setActive(bills.length); setSel(-1);
  };

  // ---------- checkout
  const cashMethod = catalog?.methods.find((m) => m.type === "cash") ?? null;
  const cardMethod = catalog?.methods.find((m) => m.type === "card") ?? null;
  const doCheckout = async (payments: PaymentOut[], account: boolean, approvalCreds?: { username: string; secret: string }, receipt: ReceiptChoice = { mode: "paper", phone: "" }) => {
    if (!catalog || !cart.lines.length || busy) return;
    receiptRef.current = receipt;
    const wantsDigital = !!settings?.digital_receipt?.enabled && receipt.mode !== "paper";
    const digital = wantsDigital ? { phone: receipt.phone, paperless: receipt.mode === "digital" } : null;
    const customerPhone = customer && !customer.is_walk_in ? customer.phone : null;
    const clientUuid = crypto.randomUUID();
    const payload = {
      client_uuid: clientUuid, register_id: myRegister?.id ?? null, customer_id: customer && !customer.is_walk_in ? customer.id : null,
      salesperson_id: cart.salesperson_id, lines: cart.lines.map((l) => ({ product_id: l.product_id, qty: l.qty, discount_type: l.discount_type, discount_value: l.discount_value })),
      cart_discount_type: cart.cart_discount_type, cart_discount_value: cart.cart_discount_value, discount_reason: cart.discount_reason || null,
      payments, note: cart.note || null, approval: approvalCreds ?? null, source: "online" as const, currency_code: billCur?.code ?? null,
      price_level_id: cart.price_level_id ?? null, quotation_id: cart.quotation_id ?? null,
    };
    void account;
    const methodName = payments.length > 1 ? "Split payment" : catalog.methods.find((m) => m.id === payments[0]?.method_id)?.name ?? "";
    setBusy(true);
    try {
      // Idempotency-Key: a double click or a retry after a time-out never records the sale twice
      const r = await api<{ id: number; invoice_no: string; grand_total: number; change: number; balance_due: number; doc_grand_total: number | null; doc_change: number | null }>("POST", "/api/v1/pos/checkout", payload, { "Idempotency-Key": clientUuid });
      // a digital-only bill saves the paper: no automatic print
      const autoPrint = receipt.mode !== "digital" && shouldAutoPrint(printer, settings?.receipt.auto_print);
      const shown = billCur
        ? { total: Number(r.doc_grand_total), change: Number(r.doc_change ?? 0), balance: toBill(r.balance_due) }
        : { total: r.grand_total, change: r.change, balance: r.balance_due };
      setLastSale({ id: r.id, invoice_no: r.invoice_no, ...shown, printed: autoPrint, method: methodName, digital, customerPhone });
      setDialog(null); setApproval(null);
      setCart(emptyCart(null)); setSel(-1);
      flashFeedback("ok", `Sale ${r.invoice_no} completed`, shown.change > 0 ? `Change ${formatMoney(shown.change, currency)}` : undefined);
      if (autoPrint) void doPrint(r.id, settings?.receipt.pos_format ?? "thermal");
      // v1.7: the bill preview pops up (not for paperless bills); scanning the next item closes it
      if (receipt.mode !== "digital" && showPreviewAfterSale(settings?.pos.bill_preview)) setPreview({ id: r.id, invoice_no: r.invoice_no });
    } catch (e) {
      if (e instanceof ApiError && e.code === "APPROVAL_REQUIRED") {
        setApproval({ reason: e.message, payments, account });
      } else if (e instanceof ApiError && e.status === 0) {
        const n = readQueue().length + 1;
        const offlineNo = `OFF-${myRegister?.id ?? 0}-${Date.now().toString(36).toUpperCase()}-${n}`;
        enqueue({ client_uuid: clientUuid, payload: { ...payload, source: "offline", offline_receipt_no: offlineNo, offline_created_at: new Date().toISOString(), approval: null }, offline_receipt_no: offlineNo, created_at: new Date().toISOString(), total: totals.total, attempts: 0 });
        const paid = payments.reduce((a, p) => a + p.amount, 0);
        setLastSale({ invoice_no: offlineNo, total: totals.total, change: Math.max(0, paid - totals.total), balance: Math.max(0, totals.total - paid), offline: true, printed: false, method: methodName, digital, customerPhone });
        setDialog(null); setCart(emptyCart(null)); setSel(-1);
      } else {
        if (sound) beepError();
        toast.error(e instanceof ApiError ? e.message : "Sale failed.");
        if (e instanceof ApiError && ["REGISTER_CLOSED"].includes(e.code)) loadContext();
      }
    } finally {
      setBusy(false);
    }
  };
  const quickPay = (kind: "cash" | "card") => {
    const m = kind === "cash" ? cashMethod : cardMethod;
    if (!m) { toast.error(`No ${kind} payment method is active. Use Payment (F9).`); return; }
    if (!cart.lines.length || needsRegister) return;
    void doCheckout([billCur
      ? { method_id: m.id, amount: toMainAmt(totals.total), reference: null, currency_code: billCur.code, foreign_amount: totals.total }
      : { method_id: m.id, amount: totals.total, reference: null, currency_code: null }], false);
  };

  async function holdCart(reference: string) {
    try {
      await api("POST", "/api/v1/pos/held-carts", { reference, register_id: myRegister?.id ?? null, payload: { ...cart, customer_name: customer?.name, total: totals.total } });
      toast.success(`Bill held: ${reference}`);
      setCart(emptyCart(null)); setSel(-1); setDialog(null);
    } catch (e) { toast.error((e as Error).message); }
  }
  function retrieve(h: HeldCart) {
    const p = h.payload as Partial<Cart>;
    const restored = { ...emptyCart(null), ...p, currency_code: null };
    if (cart.lines.length && bills.length < MAX_BILLS) { setBills((bs) => [...bs, restored]); setActive(bills.length); }
    else setCart(restored);
    setDialog(null); setSel(-1);
    toast.success(`Retrieved: ${h.reference}`);
  }
  // v1.7: open a saved quotation into a bill (prices in this till's bill currency)
  async function openQuote(id: number) {
    try {
      const { cart: qc, notes } = await loadQuoteCart(id, branchId);
      if (!qc.lines.length) { toast.error(`${qc.quotation_no} has no items that can be sold now.`); return; }
      const c = { ...quoteInCurrency(qc, billCur, true), currency_code: null };
      const at = bills.findIndex((b) => b.quotation_id === id);
      if (at >= 0) { setActive(at); setDialog(null); toast.message(`${qc.quotation_no} is already open.`); return; }
      if (cart.lines.length && bills.length < MAX_BILLS) { setBills((bs) => [...bs, c]); setActive(bills.length); }
      else { if (cart.lines.length) toast.message("Current bill replaced by the quotation."); setCart(c); }
      setDialog(null); setSel(-1);
      if (c.customer_id && catalog && !catalog.customers.some((x) => x.id === c.customer_id)) notes.push("The quotation's customer is not on this till's list. Choose the customer again.");
      toast.success(`Quotation ${qc.quotation_no} opened`, notes.length ? { description: notes.join(" ") } : undefined);
    } catch (e) { toast.error((e as Error).message); }
  }
  React.useEffect(() => {
    if (!catalog || !hydrated || !pendingQuote.current) return;
    const id = pendingQuote.current; pendingQuote.current = null;
    void openQuote(id);
  }, [catalog, hydrated]); // eslint-disable-line react-hooks/exhaustive-deps

  async function goReturn() {
    const no = returnNo.trim();
    if (!no) return;
    try {
      const rows = await api<{ id: number }[]>("GET", `/api/v1/sales/lookup?invoice=${encodeURIComponent(no)}`);
      if (!rows.length) { toast.error(`No sale found with number ${no}.`); return; }
      window.location.href = `/sales/${rows[0].id}?return=1`;
    } catch (e) { toast.error((e as Error).message); }
  }

  // ---------- keyboard: everything can be done with the scanner and the keyboard
  const anyDialog = !!(dialog || editLine !== null || approval || removal || preview);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const target = e.target as HTMLElement | null;
      const inScan = target === scanRef.current;
      const inOther = !!target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) && !inScan;
      if (k === "F1") { e.preventDefault(); setDialog("help"); return; }
      if (anyDialog) return;
      const scanEmpty = !scanRef.current?.value;
      const n = cartRef.current.lines.length;
      if (e.altKey && /^[1-4]$/.test(k)) { e.preventDefault(); const i = Number(k) - 1; if (i < bills.length) { setActive(i); setSel(-1); } return; }
      if (e.altKey && k.toLowerCase() === "n") { e.preventDefault(); newBill(); return; }
      if (k === "F2") { e.preventDefault(); setSearchSeed(scanRef.current?.value ?? ""); setScan(""); setDialog("search"); return; }
      if (k === "F3") { e.preventDefault(); setDialog("customer"); return; }
      if (k === "F4") { e.preventDefault(); if (n && can("pos.discount", "pos.discount_override")) setDialog("discount"); return; }
      if (k === "F6") { e.preventDefault(); if (n && can("pos.hold")) setDialog("hold"); return; }
      if (k === "F7") { e.preventDefault(); if (can("pos.hold")) setDialog("held"); return; }
      if (k === "F8") { e.preventDefault(); setDialog("return"); return; }
      if (k === "F9") { e.preventDefault(); if (n && !needsRegister) setDialog("pay"); return; }
      if (k === "F10") { e.preventDefault(); quickPay("cash"); return; }
      if (k === "F11") { e.preventDefault(); quickPay("card"); return; }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "p") { e.preventDefault(); if (lastSale?.id) void doPrint(lastSale.id); return; }
      if (e.altKey && k.toLowerCase() === "w") {
        // digital bill of the last sale: send when a number is filled in, otherwise type the number
        e.preventDefault();
        const phone = document.querySelector<HTMLInputElement>('[data-testid="market-last-sale"] [data-testid="digital-bill-phone"]');
        const send = document.querySelector<HTMLButtonElement>('[data-testid="market-last-sale"] [data-testid="digital-bill-send"]');
        if (phone && !phone.value.trim()) phone.focus(); else send?.click();
        return;
      }
      if (inOther) return;
      if ((e.ctrlKey || e.metaKey) && k === "Delete") { e.preventDefault(); if (n) void requestRemoval({ kind: "bill" }); return; }
      if (k === "ArrowDown" && n) { e.preventDefault(); setSel((s) => Math.min(n - 1, s < 0 ? n - 1 : s + 1)); return; }
      if (k === "ArrowUp" && n) { e.preventDefault(); setSel((s) => Math.max(0, s < 0 ? n - 1 : s - 1)); return; }
      if (!scanEmpty) { if (k === "Escape") { e.preventDefault(); setScan(""); } return; }
      const idx = sel >= 0 && sel < n ? sel : n - 1;
      if ((k === "+" || k === "=") && idx >= 0) { e.preventDefault(); changeQty(idx, 1); }
      else if (k === "-" && idx >= 0) { e.preventDefault(); changeQty(idx, -1); }
      else if (k === "Delete" && idx >= 0) { e.preventDefault(); void requestRemoval({ kind: "line", index: idx, qty: null }); }
      else if ((k === "q" || k === "Q") && idx >= 0) { e.preventDefault(); setEditLine(idx); }
      else if (k === "Escape") { setSel(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // the scan field keeps the focus whenever nothing else needs it
  React.useEffect(() => { if (!anyDialog) scanRef.current?.focus(); }, [anyDialog, active]);
  React.useEffect(() => {
    const refocus = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (anyDialog || t.closest("input,select,textarea,[role=dialog],[role=menu]")) return;
      setTimeout(() => { if (!document.activeElement || document.activeElement === document.body || (document.activeElement as HTMLElement).tagName === "BUTTON") scanRef.current?.focus(); }, 0);
    };
    window.addEventListener("click", refocus);
    return () => window.removeEventListener("click", refocus);
  }, [anyDialog]);
  React.useEffect(() => { if (!feedback || feedback.kind === "ok") return; const t = setTimeout(() => setFeedback(null), 6000); return () => clearTimeout(t); }, [feedback]);
  React.useEffect(() => { document.querySelector(`[data-line="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  if (!catalog) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg" role="status" aria-label="Loading">
        <div className="h-14 border-b border-line bg-surface" />
        <div className="flex flex-1 gap-4 p-4">
          <div className="flex-1 space-y-3"><div className="skeleton h-16 rounded-2xl" />{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-14 rounded-xl" />)}</div>
          <div className="skeleton hidden w-[400px] rounded-2xl lg:block" />
        </div>
      </div>
    );
  }

  const f = (v: number) => formatMoney(v, currency);
  const t = makeT(catalog.messages ?? {});
  const pending = queue.filter((q) => !q.failed).length;
  const failed = queue.filter((q) => q.failed).length;
  const backoffice = can("backoffice.access") || user.roleSlug === "super_admin";
  const lockTill = async () => { await api("POST", "/api/v1/auth/logout").catch(() => {}); window.location.href = "/cashier"; };
  const limit = user.discountLimitPct ?? catalog.settings.pos.default_discount_limit_pct;
  const selIdx = sel >= 0 && sel < cart.lines.length ? sel : -1;

  return (
    <PosTextProvider messages={catalog.messages}>
    <div className="flex h-dvh flex-col bg-bg">
      {/* ------------------------------------------------ header: who, where, which till, when */}
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <Link href="/pos/home" className="press flex items-center gap-2 rounded-xl p-1.5 pr-2.5 hover:bg-surface-2" title="POS home">
          <BrandMark className="h-8 w-8" />
          <span className="hidden leading-tight sm:block"><span className="block text-[13px] font-bold">Supermarket</span><span className="block text-[11px] text-muted">OryxPOS</span></span>
        </Link>
        <div className="hidden items-center gap-1.5 md:flex">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs"><Store className="h-3.5 w-3.5 text-muted" />{catalog.branch.name}</span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs">
            <span className={cn("h-1.5 w-1.5 rounded-full", myRegister ? "bg-success" : stale ? "bg-warning" : "bg-danger")} aria-hidden />
            <Monitor className="h-3.5 w-3.5 text-muted" />{myRegister ? myRegister.name : stale ? "Offline" : "Register closed"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs"><User className="h-3.5 w-3.5 text-muted" />{user.name}<span className="text-muted">· {user.roleName}</span></span>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <HeaderClock tz={timezone} />
          <NotificationBell />
          <ThemeToggle className="hidden sm:inline-flex" />
          <button onClick={() => setDialog("sync")} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-surface-2" aria-label="Sync status">
            {failed > 0 ? <CloudOff className="h-4 w-4 text-danger" /> : pending > 0 ? <RefreshCw className="h-4 w-4 text-warning" /> : <Cloud className="h-4 w-4 text-success" />}
            <OnlineBadge pending={pending} />
          </button>
          <Button variant="ghost" size="icon-sm" onClick={() => setDialog("help")} aria-label="Keyboard shortcuts (F1)"><Keyboard className="h-4 w-4" /></Button>
          <DM.Root>
            <DM.Trigger className="rounded-md p-2 hover:bg-surface-2" aria-label="Till menu"><MoreVertical className="h-4 w-4" /></DM.Trigger>
            <DM.Portal>
              <DM.Content align="end" sideOffset={6} className="z-50 min-w-60 rounded-xl border border-line bg-surface p-1 shadow-lg">
                <DM.Item asChild><Link href="/pos/home" className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><Home className="h-4 w-4" />POS home</Link></DM.Item>
                <DM.Item asChild><Link href="/pos" className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><LayoutGrid className="h-4 w-4" />Standard POS (product tiles)</Link></DM.Item>
                <DM.Separator className="my-1 h-px bg-line" />
                <DM.Item disabled={!myRegister || !can("pos.register")} onSelect={() => setDialog("cash")} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-2"><ArrowDownUp className="h-4 w-4" />Cash in / out</DM.Item>
                {can("quotations.manage") && <DM.Item disabled={stale} onSelect={() => setDialog("quote")} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-2" data-testid="market-quotation"><FileText className="h-4 w-4" />Quotation: save or open</DM.Item>}
                <DM.Item onSelect={() => setDialog("return")} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><Undo2 className="h-4 w-4" />Return / refund (F8)</DM.Item>
                <DM.Item disabled={!lastSale?.id} onSelect={() => lastSale?.id && doPrint(lastSale.id)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-2"><Printer className="h-4 w-4" />Reprint last receipt (Ctrl+P)</DM.Item>
                <DM.Separator className="my-1 h-px bg-line" />
                <DM.Label className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Receipt printer (this computer)</DM.Label>
                <DM.Item onSelect={() => choosePrinter(null)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2">
                  {!printer ? <Check className="h-4 w-4 text-brand" /> : <span className="w-4" />}Browser print dialog
                </DM.Item>
                {printers.filter((p) => (p.purpose ?? "receipt") === "receipt").map((p) => (
                  <DM.Item key={p.id} onSelect={() => choosePrinter(p.id)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2">
                    {printer?.id === p.id ? <Check className="h-4 w-4 text-brand" /> : <span className="w-4" />}<Printer className="h-4 w-4 text-muted" />{p.name}<span className="ml-auto text-xs text-muted">{p.paper}</span>
                  </DM.Item>
                ))}
                <DM.Separator className="my-1 h-px bg-line" />
                <DM.Item onSelect={lockTill} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><Lock className="h-4 w-4" />Switch cashier (sign out)</DM.Item>
                {backoffice && <DM.Item asChild><Link href="/home" className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><Store className="h-4 w-4" />Back office</Link></DM.Item>}
              </DM.Content>
            </DM.Portal>
          </DM.Root>
        </div>
      </header>
      {stale && <div className="bg-warning-soft px-4 py-1.5 text-center text-xs text-warning" role="status">Offline: products sold recently on this till can still be scanned. Sales are queued and uploaded automatically.</div>}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* ------------------------------------------------ left: scan + cart */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Bill">
          <div className="border-b border-line bg-surface p-3">
            <form onSubmit={(e) => { e.preventDefault(); submitScan(); }} className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <ScanLine className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-brand" aria-hidden />
                <Input ref={scanRef} value={scan} onChange={(e) => setScan(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Scan barcode or type a code"
                  placeholder="Scan barcode or type code, Enter  (3*code = 3 pcs)"
                  className="h-14 rounded-2xl border-2 border-brand/40 pl-14 pr-28 font-mono text-lg focus:border-brand" data-testid="market-scan" />
                <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                  {lookups > 0 && <RefreshCw className="h-4 w-4 animate-spin text-muted" aria-label="Looking up" />}
                  <kbd className="kbd">Enter</kbd>
                </span>
              </div>
              <Button type="button" variant="outline" className="h-14 rounded-2xl px-4" onClick={() => { setSearchSeed(scan); setScan(""); setDialog("search"); }}>
                <Search className="h-5 w-5" /><span className="hidden sm:inline">Find</span><kbd className="kbd hidden sm:inline">F2</kbd>
              </Button>
            </form>
            {/* scan feedback: what was just added, or why not */}
            <div className="mt-2 h-12" aria-live="polite">
              <AnimatePresence mode="popLayout" initial={false}>
                {feedback ? (
                  <motion.div key={feedback.key} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0, x: feedback.kind === "error" ? [0, -6, 6, -4, 4, 0] : 0 }} exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                    className={cn("flex h-12 items-center gap-3 rounded-xl border px-3",
                      feedback.kind === "ok" ? "border-success/30 bg-success-soft text-success" : feedback.kind === "error" ? "border-danger/30 bg-danger-soft text-danger" : "border-line bg-surface-2 text-ink")}>
                    {feedback.kind === "ok" ? <Check className="h-5 w-5 shrink-0" /> : feedback.kind === "error" ? <AlertTriangle className="h-5 w-5 shrink-0" /> : <ShoppingBasket className="h-5 w-5 shrink-0" />}
                    <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{feedback.title}</span>
                    {feedback.detail && <span className="num ml-auto shrink-0 truncate text-sm">{feedback.detail}</span>}
                  </motion.div>
                ) : (
                  <motion.p key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex h-12 items-center gap-2 px-1 text-sm text-muted">
                    <ScanLine className="h-4 w-4" />Ready to scan. Keep scanning: every item is added in order.
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* bills */}
          <div className="flex flex-wrap items-center gap-1 border-b border-line bg-surface-2/60 px-2 py-1.5" role="tablist" aria-label="Open bills">
            {bills.map((b, i) => {
              const items = b.lines.reduce((a, l) => a + l.qty, 0);
              return (
                <button key={i} role="tab" aria-selected={i === active} onClick={() => { setActive(i); setSel(-1); }} title={`Alt+${i + 1}`}
                  className={cn("press relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors", i === active ? "text-ink" : "text-muted hover:text-ink")}>
                  {i === active && <motion.span layoutId="market-bill-tab" className="absolute inset-0 rounded-lg bg-surface shadow-card" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                  <span className="relative">{t("pos.bill")} {i + 1}</span>
                  {items > 0 && <span className="num relative rounded-full bg-brand-soft px-1.5 text-[11px] font-semibold text-brand">{formatQty(items)}</span>}
                </button>
              );
            })}
            {bills.length < MAX_BILLS && <button onClick={newBill} aria-label="New bill (Alt+N)" title="New bill (Alt+N)" className="press inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink"><Plus className="h-4 w-4" /></button>}
            <span className="ml-auto hidden pr-2 text-xs text-muted sm:inline">{cart.lines.length} line{cart.lines.length === 1 ? "" : "s"} · {formatQty(totals.items)} item{totals.items === 1 ? "" : "s"}</span>
            {cart.quotation_no && (
              <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-brand/30 bg-brand-soft pl-2 pr-1 text-xs font-semibold text-brand" data-testid="bill-quotation">
                <FileText className="h-3.5 w-3.5" aria-hidden />{cart.quotation_no}
                <button type="button" aria-label="Detach quotation" title="Detach the quotation from this bill" onClick={() => setCart((c) => ({ ...c, quotation_id: null, quotation_no: null }))} className="rounded p-0.5 hover:bg-brand/10"><X className="h-3.5 w-3.5" /></button>
              </span>
            )}
            <PriceLevelSwitch levels={catalog.price_levels ?? []} value={cart.price_level_id} customerLevel={customer?.price_level_id ?? null}
              canChoose={can("pos.price_level")} onChange={(id) => { setCart((c) => repriceCart(c, id, toBill)); focusScan(); }} />
          </div>

          {/* cart table */}
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto bg-surface">
            <div className="sticky top-0 z-10 grid grid-cols-[2.5rem_minmax(0,1fr)_8.5rem_6.5rem_6rem_7.5rem_2.75rem] items-center gap-2 border-b border-line bg-surface-2/95 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted backdrop-blur">
              <span>#</span><span>Product · barcode</span><span className="text-center">Qty</span><span className="text-right">Unit price</span><span className="text-right">Discount</span><span className="text-right">Subtotal</span><span />
            </div>
            {cart.lines.length === 0 ? (
              <div className="flex h-[calc(100%-2.5rem)] min-h-56 flex-col items-center justify-center p-8 text-center text-muted">
                <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.25 }}><ScanLine className="mx-auto mb-3 h-14 w-14 opacity-30" /></motion.div>
                <p className="text-base font-medium text-ink">{lastSale ? "Next customer" : t("pos.cart_empty")}</p>
                <p className="mt-1 text-sm">Scan the first item. Press F2 to find products without a barcode.</p>
              </div>
            ) : (
              <ul className="divide-y divide-line" data-testid="market-cart">
                <AnimatePresence initial={false}>
                  {cart.lines.map((l, i) => (
                    <motion.li key={`${l.product_id}-${l.discount_type ?? ""}`} layout="position" data-line={i}
                      initial={{ opacity: 0, backgroundColor: "rgba(249,115,22,0.18)" }} animate={{ opacity: 1, backgroundColor: "rgba(249,115,22,0)" }}
                      exit={{ opacity: 0, height: 0, transition: { duration: 0.16 } }} transition={{ duration: 0.45, ease: "easeOut" }}
                      onClick={() => setSel(i)}
                      className={cn("grid cursor-default grid-cols-[2.5rem_minmax(0,1fr)_8.5rem_6.5rem_6rem_7.5rem_2.75rem] items-center gap-2 px-3 py-2", i === selIdx && "!bg-brand-soft ring-1 ring-inset ring-brand/40")}>
                      <span className="num text-sm text-muted">{i + 1}</span>
                      <button type="button" className="min-w-0 text-left" onClick={() => setEditLine(i)} title="Edit line (Q)">
                        <span className="block truncate text-[15px] font-semibold">{l.name}</span>
                        <span className="block truncate font-mono text-xs text-muted">{l.barcode ?? l.sku}{l.unit ? ` · ${l.unit}` : ""}</span>
                      </button>
                      <div className="flex items-center justify-center rounded-lg border border-line">
                        <button type="button" className="flex h-9 w-9 items-center justify-center hover:bg-surface-2" aria-label={`Decrease ${l.name}`} onClick={() => changeQty(i, -1)}><Minus className="h-3.5 w-3.5" /></button>
                        <button type="button" className="num min-w-12 px-1 text-center text-[15px] font-bold" onClick={() => setEditLine(i)} aria-label="Edit quantity">{formatQty(l.qty)}</button>
                        <button type="button" className="flex h-9 w-9 items-center justify-center hover:bg-surface-2" aria-label={`Increase ${l.name}`} onClick={() => changeQty(i, 1)}><Plus className="h-3.5 w-3.5" /></button>
                      </div>
                      <span className="num text-right text-sm">{f(l.price)}</span>
                      <span className={cn("num text-right text-sm", (totals.lineDisc[i] ?? 0) > 0 ? "text-success" : "text-muted")}>{(totals.lineDisc[i] ?? 0) > 0 ? `−${f(totals.lineDisc[i])}` : "—"}</span>
                      <span className="num text-right text-[15px] font-bold" title={catalog.settings.tax.prices_include_tax ? "Tax included" : "Before tax"}>{f((catalog.settings.tax.prices_include_tax ? totals.lines[i] : totals.lineNet[i]) ?? 0)}</span>
                      <button type="button" className="rounded-md p-2 text-muted transition-colors hover:bg-danger-soft hover:text-danger" aria-label={`Remove ${l.name}`} onClick={() => void requestRemoval({ kind: "line", index: i, qty: null })}><Trash2 className="h-4 w-4" /></button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </div>

          {/* bill actions */}
          <div className="grid grid-cols-3 gap-2 border-t border-line bg-surface p-2 sm:grid-cols-6">
            <Button variant="outline" onClick={() => setDialog("customer")} title="Customer (F3)" className="justify-start"><User className="h-4 w-4" /><span className="truncate">{customer && !customer.is_walk_in ? customer.name : "Customer"}</span><kbd className="kbd ml-auto hidden xl:inline">F3</kbd></Button>
            <Button variant="outline" disabled={!can("pos.discount", "pos.discount_override") || !cart.lines.length} onClick={() => setDialog("discount")} title="Discount (F4)"><Percent className="h-4 w-4" />Discount<kbd className="kbd ml-auto hidden xl:inline">F4</kbd></Button>
            <Button variant="outline" disabled={!can("pos.hold") || !cart.lines.length || stale} onClick={() => setDialog("hold")} title="Hold (F6)"><PauseCircle className="h-4 w-4" />Hold<kbd className="kbd ml-auto hidden xl:inline">F6</kbd></Button>
            <Button variant="outline" disabled={!can("pos.hold") || stale} onClick={() => setDialog("held")} title="Held bills (F7)"><ListRestart className="h-4 w-4" />Held<kbd className="kbd ml-auto hidden xl:inline">F7</kbd></Button>
            <Button variant="outline" disabled={selIdx < 0} onClick={() => selIdx >= 0 && setEditLine(selIdx)} title="Quantity / line discount (Q)"><Keyboard className="h-4 w-4" />Qty<kbd className="kbd ml-auto hidden xl:inline">Q</kbd></Button>
            <Button variant="outline" disabled={!cart.lines.length} onClick={() => void requestRemoval({ kind: "bill" })} title="Cancel bill (Ctrl+Del)" className="text-danger hover:bg-danger-soft"><X className="h-4 w-4" />Cancel bill</Button>
          </div>
        </section>

        {/* ------------------------------------------------ right: totals and payment, always visible */}
        <aside className="flex w-full shrink-0 flex-col border-t border-line bg-surface lg:w-[400px] lg:border-l lg:border-t-0 xl:w-[440px]" aria-label="Totals and payment">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            <dl className="space-y-1.5 text-[15px]">
              <div className="flex justify-between"><dt className="text-muted">Items</dt><dd className="num font-medium">{formatQty(totals.items)} <span className="text-muted">({cart.lines.length} lines)</span></dd></div>
              <div className="flex justify-between"><dt className="text-muted">{t("pos.subtotal")}</dt><dd className="num">{f(totals.subtotal)}</dd></div>
              <div className="flex justify-between"><dt className={totals.discount > 0 ? "text-success" : "text-muted"}>Discount{cart.discount_reason ? ` · ${cart.discount_reason}` : ""}</dt><dd className={cn("num", totals.discount > 0 && "text-success")}>{totals.discount > 0 ? `−${f(totals.discount)}` : f(0)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{catalog.settings.tax.tax_label}{catalog.settings.tax.prices_include_tax ? " (included)" : ""}</dt><dd className="num">{f(totals.tax)}</dd></div>
              {totals.rounding !== 0 && <div className="flex justify-between"><dt className="text-muted">Rounding</dt><dd className="num">{f(totals.rounding)}</dd></div>}
            </dl>
            <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white shadow-lg dark:from-black dark:to-slate-900">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">{t("pos.total")}</p>
              <motion.p key={totals.total} initial={{ opacity: 0.6, y: 2 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}
                className="num mt-1 text-right text-[44px] font-bold leading-none tracking-tight text-orange-400" aria-live="polite" data-testid="market-total">{f(totals.total)}</motion.p>
            </div>
            <AnimatePresence>
              {lastSale && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}
                  className={cn("rounded-2xl border p-4", lastSale.offline ? "border-warning/40 bg-warning-soft" : "border-success/40 bg-success-soft")} data-testid="market-last-sale">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {lastSale.offline ? <RefreshCw className="h-4 w-4 text-warning" /> : <Check className="h-4 w-4 text-success" />}
                    <span className="text-ink">{lastSale.offline ? "Saved offline" : "Sale completed"}</span>
                    <span className="ml-auto font-mono text-xs text-muted">{lastSale.invoice_no}</span>
                  </div>
                  <div className="mt-2 flex items-end justify-between">
                    <span className="text-sm text-muted">{lastSale.method} · {f(lastSale.total)}</span>
                    {lastSale.change > 0 && <span className="num text-right"><span className="block text-xs text-muted">Change</span><span className="text-3xl font-bold text-ink">{f(lastSale.change)}</span></span>}
                  </div>
                  {lastSale.balance > 0 && <p className="num mt-1 text-sm text-warning">On account: {f(lastSale.balance)}</p>}
                  {lastSale.id && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setPreview({ id: lastSale.id!, invoice_no: lastSale.invoice_no })} data-testid="market-bill-preview"><Eye className="h-4 w-4" />Bill preview</Button>
                      <Button size="sm" variant="outline" onClick={() => doPrint(lastSale.id!)}><Printer className="h-4 w-4" />{lastSale.printed ? "Print again" : "Print receipt"}</Button>
                      <Button size="sm" variant="outline" onClick={() => doPrint(lastSale.id!, "a4")}>A4 invoice</Button>
                      <InvoiceActions size="sm" className="w-full" saleId={lastSale.id} invoiceNo={lastSale.invoice_no} />
                    </div>
                  )}
                  {lastSale.printed && <p className="mt-2 text-xs text-muted">Receipt sent to {printer?.name ?? "the print dialog"} automatically.</p>}
                  {lastSale.digital?.paperless && !lastSale.printed && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">Paperless sale: no receipt printed.</p>}
                  {settings?.digital_receipt && (settings.digital_receipt.enabled || settings.digital_receipt.sms?.ready) && (settings.digital_receipt.ask_after_sale || lastSale.digital) && (
                    <DigitalBillPanel key={lastSale.invoice_no} compact className="mt-3 bg-surface/70" saleId={lastSale.id ?? null} cfg={settings.digital_receipt}
                      initialPhone={lastSale.digital?.phone ?? lastSale.customerPhone ?? ""} autoSend={!!lastSale.digital} focusSend={false} onDone={focusScan} />
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="space-y-2 border-t border-line p-3">
            <div className="grid grid-cols-2 gap-2">
              <Button size="lg" variant="outline" className="h-14 justify-start" disabled={!cart.lines.length || needsRegister || busy || !cashMethod} onClick={() => quickPay("cash")}>
                <Banknote className="h-5 w-5 text-success" /><span className="text-left leading-tight"><span className="block">Cash exact</span><span className="block text-[11px] text-muted">no change</span></span><kbd className="kbd ml-auto">F10</kbd>
              </Button>
              <Button size="lg" variant="outline" className="h-14 justify-start" disabled={!cart.lines.length || needsRegister || busy || !cardMethod} onClick={() => quickPay("card")}>
                <CreditCard className="h-5 w-5 text-info" /><span className="text-left leading-tight"><span className="block">Card</span><span className="block text-[11px] text-muted">exact amount</span></span><kbd className="kbd ml-auto">F11</kbd>
              </Button>
            </div>
            <button type="button" disabled={!cart.lines.length || needsRegister || busy} onClick={() => setDialog("pay")} data-testid="market-pay"
              className="press group flex h-16 w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-orange-500 to-orange-600 px-5 text-white shadow-lg shadow-orange-600/25 transition-all hover:from-orange-400 hover:to-orange-600 hover:shadow-orange-600/40 disabled:cursor-not-allowed disabled:from-slate-400 disabled:to-slate-500 disabled:shadow-none dark:disabled:from-slate-700 dark:disabled:to-slate-700">
              <Wallet className="h-6 w-6" />
              <span className="text-left leading-tight"><span className="block text-lg font-bold">{t("pos.checkout")}</span><span className="block text-[11px] font-medium text-white/80">Cash with change, split, other</span></span>
              <span className="num ml-auto text-2xl font-bold tracking-tight">{f(totals.total)}</span>
              <kbd className="rounded-md bg-black/20 px-1.5 py-0.5 text-[11px]">F9</kbd>
            </button>
          </div>
        </aside>
      </div>

      {/* ------------------------------------------------ dialogs */}
      <OpenRegisterDialog open={needsRegister && can("pos.register")} registers={catalog.registers} userId={user.id} onOpened={loadContext} currency={mainFmt} />
      {needsRegister && !can("pos.register") && (
        <Dialog open><DialogContent title="Register closed" size="sm"><p className="text-sm text-muted">No register is open for you. Ask a manager to open a register.</p></DialogContent></Dialog>
      )}
      <ProductSearchDialog open={dialog === "search"} onOpenChange={(o) => setDialog(o ? "search" : null)} initial={searchSeed} currency={currency} toDisplay={toBill} categories={catalog.categories}
        showImages={!!catalog.settings.pos.show_product_images}
        onPick={(p) => { cache.put(p); setDialog(null); offer(p, null); }} />
      <Dialog open={dialog === "weight"} onOpenChange={(o) => { if (!o) { setDialog(null); setWeighed(null); } }}>
        {dialog === "weight" && weighed && (
          <DialogContent title={weighed.product.name} description={`Sold by ${weighed.product.unit || "weight"} · ${f(toBill(weighed.product.price))} per ${weighed.product.unit || "unit"}`} size="sm"
            footer={<><Button variant="outline" onClick={() => { setDialog(null); setWeighed(null); }}>Cancel</Button><Button disabled={!(Number(weighed.qty) > 0)} onClick={() => { addLine(weighed.product, Number(weighed.qty)); setDialog(null); setWeighed(null); }}>Add</Button></>}>
            <form onSubmit={(e) => { e.preventDefault(); if (Number(weighed.qty) > 0) { addLine(weighed.product, Number(weighed.qty)); setDialog(null); setWeighed(null); } }}>
              <label className="text-sm font-medium" htmlFor="wq">Quantity ({weighed.product.unit || "units"})</label>
              <Input id="wq" autoFocus type="number" step="0.001" min="0" inputMode="decimal" value={weighed.qty} onChange={(e) => setWeighed({ ...weighed, qty: e.target.value })} className="mt-1.5 h-12 text-right text-xl" />
              <p className="num mt-2 text-right text-sm text-muted">= {f((Number(weighed.qty) || 0) * toBill(weighed.product.price))}</p>
            </form>
          </DialogContent>
        )}
      </Dialog>
      <PayDialog open={dialog === "pay"} onOpenChange={(o) => setDialog(o ? "pay" : null)} total={totals.total} methods={catalog.methods} currency={currency}
        customer={customer && !customer.is_walk_in ? customer : null} busy={busy} onComplete={(p, acc, rc) => doCheckout(p, acc, undefined, rc)}
        bill={billCur ? { code: billCur.code, rate: billCur.rate, mainCode: mainFmt.code } : null}
        currencies={billCur
          ? [{ code: mainFmt.code, name: mainFmt.code, symbol: mainFmt.symbol, decimals: mainFmt.decimals, rate: 1 / billCur.rate, symbol_position: mainFmt.symbol_position }, ...(catalog.currencies ?? []).filter((c) => c.code !== billCur.code).map((c) => ({ ...c, rate: c.rate / billCur.rate }))]
          : catalog.currencies ?? []}
        digital={settings?.digital_receipt ?? null} />
      <CustomerDialog open={dialog === "customer"} onOpenChange={(o) => setDialog(o ? "customer" : null)} customers={catalog.customers} currency={mainFmt} canCreate={can("customers.create", "customers.manage")}
        onSelect={(c) => {
          if (!catalog.customers.some((x) => x.id === c.id)) setCatalog({ ...catalog, customers: [...catalog.customers, c] });
          // v1.7: the customer's price level applies to the whole bill
          setCart((x) => repriceCart({ ...x, customer_id: c.is_walk_in ? null : c.id }, c.is_walk_in ? null : c.price_level_id ?? null, toBill)); setDialog(null);
        }} />
      <DiscountDialog open={dialog === "discount"} onOpenChange={(o) => setDialog(o ? "discount" : null)} limitPct={limit}
        initial={{ type: cart.cart_discount_type, value: cart.cart_discount_value, reason: cart.discount_reason }}
        onApply={(d) => { setCart((c) => ({ ...c, cart_discount_type: d.type, cart_discount_value: d.value, discount_reason: d.reason })); setDialog(null); }} />
      <LineDialog line={editLine !== null && cart.lines[editLine] ? cart.lines[editLine] : null} currency={currency} onClose={() => setEditLine(null)}
        onRemove={() => { const i = editLine!; setEditLine(null); void requestRemoval({ kind: "line", index: i, qty: null }); }}
        onSave={(l) => {
          const i = editLine!;
          const before = cart.lines[i];
          if (l.discount_type && !can("pos.discount", "pos.discount_override")) { toast.error("You are not allowed to give discounts."); return; }
          if (l.track_stock && !catalog.settings.pos.allow_negative_stock && !stale && l.qty > l.stock) { toast.error(`Only ${formatQty(l.stock)} in stock.`); return; }
          setEditLine(null);
          if (before && l.qty < before.qty) {
            // lowering a quantity is a removal: it follows the same approval rule
            setCart((c) => ({ ...c, lines: c.lines.map((x, j) => (j === i ? { ...l, qty: before.qty, price: x.price } : x)) }));
            void requestRemoval({ kind: "line", index: i, qty: Number((before.qty - l.qty).toFixed(3)) });
            return;
          }
          setCart((c) => ({ ...c, lines: c.lines.map((x, j) => (j === i ? { ...l, price: x.price } : x)) }));
        }} />
      <ApprovalDialog reason={approval?.reason ?? null} onCancel={() => setApproval(null)} onApprove={(a) => approval && doCheckout(approval.payments, approval.account, a, receiptRef.current)} />
      <ApprovalDialog reason={removal?.reason ?? null} onCancel={() => setRemoval(null)} onApprove={(a) => removal && requestRemoval(removal.pending, a)} />
      <QuotationDialog open={dialog === "quote"} onOpenChange={(o) => setDialog(o ? "quote" : null)} cart={cart} customer={customer} canSave={can("quotations.manage")}
        foreignCurrency={!!billCur} onSaved={() => { setCart(emptyCart(null)); setSel(-1); }} onOpenQuote={openQuote} money={(v) => formatMoney(v, mainFmt)} />
      <HoldDialog open={dialog === "hold"} onOpenChange={(o) => setDialog(o ? "hold" : null)} onHold={holdCart} />
      <HeldDialog open={dialog === "held"} onOpenChange={(o) => setDialog(o ? "held" : null)} onRetrieve={retrieve} currency={currency} tz={timezone} />
      <SyncDialog open={dialog === "sync"} onOpenChange={(o) => setDialog(o ? "sync" : null)} queue={queue} currency={currency} tz={timezone} onSync={() => runSync(true)}
        onDiscard={(id) => { if (confirm("Discard this offline sale? It will not be recorded.")) writeQueue(readQueue().filter((q) => q.client_uuid !== id)); }} />
      <CashDialog open={dialog === "cash"} onOpenChange={(o) => setDialog(o ? "cash" : null)} sessionId={myRegister?.session_id ?? null} />
      <Dialog open={dialog === "return"} onOpenChange={(o) => setDialog(o ? "return" : null)}>
        {dialog === "return" && (
          <DialogContent title="Return / refund" description="Scan the receipt barcode or type the invoice number." size="sm" footer={<><Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button><Button disabled={!returnNo.trim() || !online} onClick={goReturn}>Find sale</Button></>}>
            <form onSubmit={(e) => { e.preventDefault(); goReturn(); }}>
              <Input autoFocus placeholder="e.g. INV-000123" value={returnNo} onChange={(e) => setReturnNo(e.target.value)} aria-label="Invoice number" />
              {!online && <p className="mt-2 text-xs text-warning">Returns need a connection to the server.</p>}
            </form>
          </DialogContent>
        )}
      </Dialog>
      <BillPreviewDialog sale={preview} onClose={() => { setPreview(null); focusScan(); }} closeOnPrint
        onPrint={(id, fmt, style) => doPrint(id, fmt, style)} printerName={printer?.name ?? null}
        defaultStyle={printer?.template ?? settings?.receipt.thermal_template ?? null}
        paper={printer?.paper === "58mm" ? "58mm" : printer?.paper === "80mm" ? "80mm" : settings?.receipt.paper === "58mm" ? "58mm" : "80mm"}
        settingDefault={settings?.pos.bill_preview}
        summary={lastSale && preview && lastSale.id === preview.id ? (
          <span className="flex items-center justify-center gap-3"><span className="text-muted">{lastSale.method} · {formatMoney(lastSale.total, currency)}</span>
            {lastSale.change > 0 && <span className="num font-semibold text-ink">Change {formatMoney(lastSale.change, currency)}</span>}
            {lastSale.printed && <span className="text-xs text-success">Printed</span>}</span>
        ) : null}
        onTypeAhead={(text, submit) => {
          if (submit && !needsRegister) { scanQueue.current.push(text); void pump(); }
          else setScan(text);
          focusScan();
        }} />
      <Dialog open={dialog === "help"} onOpenChange={(o) => setDialog(o ? "help" : null)}>
        {dialog === "help" && (
          <DialogContent title="Supermarket till: keyboard" size="md">
            <ul className="divide-y divide-line text-sm">
              {MARKET_SHORTCUTS.map(([k, v]) => <li key={k} className="flex justify-between gap-4 py-2"><span>{v}</span><kbd className="shrink-0 rounded border border-line bg-surface-2 px-2 font-mono text-xs">{k}</kbd></li>)}
            </ul>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Clock className="h-3.5 w-3.5" />Scanners that send Enter after the code work without any setup.</p>
          </DialogContent>
        )}
      </Dialog>
    </div>
    </PosTextProvider>
  );
}
