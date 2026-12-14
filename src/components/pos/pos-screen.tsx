"use client";
import * as React from "react";
import Link from "next/link";
import * as DM from "@radix-ui/react-dropdown-menu";
import { toast } from "sonner";
import {
  ArrowLeft, Search, User, Percent, PauseCircle, ListRestart, Undo2, Keyboard, Trash2, Minus, Plus, MoreVertical, LogOut,
  ArrowDownUp, Package, ShoppingCart, FileText, RefreshCw, ScanLine, CloudOff, Cloud, Printer, Check, X, Coins, Clock, LayoutGrid, Lock, ArrowRight,
} from "lucide-react";
import { useApp, useCan } from "@/components/app/app-context";
import { OnlineBadge, BranchSwitcher, useOnline } from "@/components/app/shell";
import { NotificationBell } from "@/components/app/notification-bell";
import { ThemeToggle } from "@/components/app/theme";
import { BrandMark } from "@/components/app/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/lib/api-client";
import { calculateCart, toMajor } from "@/lib/domain/cart";
import { formatMoney, formatQty, type CurrencyFmt } from "@/lib/format";
import { devicePrinterId, setDevicePrinterId, shouldAutoPrint, printSale, resolvePrinter } from "@/components/receipt/printing";
import { deviceBillStyle, type BillStyle } from "./bill-preview";
import { PriceLevelSwitch } from "./price-level-switch";
import { QuotationDialog, loadQuoteCart, quoteInCurrency, quoteParam } from "./quotation-dialog";
import { emptyCart, priceAt, repriceCart, type Cart, type CartLine, type Catalog, type CatCustomer, type CatProduct, type QueuedSale, type ReceiptChoice } from "./types";
import { enqueue, readQueue, syncQueue, writeQueue } from "./offline-queue";
import { PosTextProvider } from "./pos-text";
import { makeT } from "@/lib/i18n/messages";
import {
  PayDialog, CustomerDialog, DiscountDialog, LineDialog, ApprovalDialog, OpenRegisterDialog, HeldDialog, HoldDialog, DoneDialog, SyncDialog, CashDialog, SHORTCUTS, type PaymentOut,
  type HeldCart, type DoneSale, type CatCurrency,
} from "./pos-dialogs";

const MAX_BILLS = 4;

function LiveClock({ tz }: { tz: string }) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => { setNow(new Date()); const i = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(i); }, []);
  if (!now) return null;
  return (
    <span className="num hidden items-center gap-1.5 text-xs text-muted lg:inline-flex" aria-label="Current time">
      <Clock className="h-3.5 w-3.5" aria-hidden />{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: tz })}
    </span>
  );
}

type DialogName = "pay" | "customer" | "discount" | "hold" | "held" | "help" | "sync" | "cash" | "return" | "quote" | null;

export function PosScreen() {
  const { user, currency, timezone } = useApp();
  const can = useCan();
  const online = useOnline();
  const branchId = user.activeBranchId;
  const catKey = `pos.catalog.v1.${branchId}`;
  const cartKey = `pos.cart.v1.${branchId}.${user.id}`; // v1.1 single cart, migrated to parallel bills
  const billsKey = `pos.bills.v2.${branchId}.${user.id}`;

  const [catalog, setCatalog] = React.useState<Catalog | null>(null);
  const [catalogStale, setCatalogStale] = React.useState(false);
  // parallel bills: serve the next customer while one is still looking for their wallet
  const [bills, setBills] = React.useState<Cart[]>(() => [emptyCart()]);
  const [active, setActive] = React.useState(0);
  const cart = bills[active] ?? bills[0];
  const setCart = React.useCallback((u: Cart | ((c: Cart) => Cart)) => {
    setBills((bs) => bs.map((b, i) => (i === active ? (typeof u === "function" ? u(b) : u) : b)));
  }, [active]);
  const [printerId, setPrinterIdState] = React.useState<number | null>(null);
  const [hydrated, setHydrated] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<number | null>(null);
  const [dialog, setDialog] = React.useState<DialogName>(null);
  const [editLine, setEditLine] = React.useState<number | null>(null);
  const [approval, setApproval] = React.useState<{ reason: string; payments: PaymentOut[]; account: boolean } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<DoneSale | null>(null);
  /** v1.5: Paper / WhatsApp / Both chosen on the payment screen for the sale being completed. */
  const receiptRef = React.useRef<ReceiptChoice>({ mode: "paper", phone: "" });
  const [lastSaleId, setLastSaleId] = React.useState<number | null>(null);
  const [queue, setQueue] = React.useState<QueuedSale[]>([]);
  const [mobileTab, setMobileTab] = React.useState<"products" | "cart">("products");
  const [returnNo, setReturnNo] = React.useState("");
  const searchRef = React.useRef<HTMLInputElement>(null);
  const scanRef = React.useRef<HTMLInputElement>(null);
  const [scan, setScan] = React.useState("");
  const [flash, setFlash] = React.useState<number | null>(null);

  const pendingQuote = React.useRef<number | null>(null);
  // ---------- load catalogue (network first, cached copy offline)
  const loadCatalog = React.useCallback(async () => {
    try {
      const c = await api<Catalog>("GET", "/api/v1/pos/catalog");
      setCatalog(c);
      setCatalogStale(false);
      try { localStorage.setItem(catKey, JSON.stringify(c)); } catch { /* quota */ }
    } catch {
      const cached = localStorage.getItem(catKey);
      if (cached) { setCatalog(JSON.parse(cached)); setCatalogStale(true); toast.warning("Offline: using the saved product catalogue."); }
      else toast.error("Could not load products. Check the connection.");
    }
  }, [catKey]);

  React.useEffect(() => {
    loadCatalog();
    try {
      const saved = localStorage.getItem(billsKey);
      if (saved) {
        const v = JSON.parse(saved) as { bills: Cart[]; active: number };
        const list = (v.bills ?? []).slice(0, MAX_BILLS).map((b) => ({ ...emptyCart(), ...b }));
        if (list.length) { setBills(list); setActive(Math.min(Math.max(0, v.active ?? 0), list.length - 1)); }
      } else {
        const old = localStorage.getItem(cartKey);
        if (old) { setBills([{ ...emptyCart(), ...JSON.parse(old) }]); localStorage.removeItem(cartKey); }
      }
    } catch { /* ignore */ }
    setPrinterIdState(devicePrinterId(branchId ?? 0));
    setHydrated(true);
    const open = new URLSearchParams(window.location.search).get("open");
    if (open === "held" || open === "return") { setDialog(open); window.history.replaceState(null, "", window.location.pathname); }
    pendingQuote.current = quoteParam();
    const q = () => setQueue(readQueue());
    q();
    window.addEventListener("pos-queue", q);
    return () => window.removeEventListener("pos-queue", q);
  }, [loadCatalog, cartKey, billsKey, branchId]);

  React.useEffect(() => { if (hydrated) localStorage.setItem(billsKey, JSON.stringify({ bills, active })); }, [bills, active, billsKey, hydrated]);

  // ---------- background sync of offline sales
  const runSync = React.useCallback(async (manual = false) => {
    const r = await syncQueue();
    if (r.synced) { toast.success(`${r.synced} offline sale(s) synced`); loadCatalog(); }
    if (r.failed) toast.error(`${r.failed} offline sale(s) need review`);
    if (manual && !r.synced && !r.failed && readQueue().some((q) => !q.failed)) toast.message(navigator.onLine ? "Server not reachable yet. Will retry." : "Still offline.");
  }, [loadCatalog]);
  React.useEffect(() => {
    if (online) runSync();
    const t = setInterval(() => runSync(), 30_000);
    return () => clearInterval(t);
  }, [online, runSync]);

  const settings = catalog?.settings;
  const myRegister = catalog?.registers.find((r) => r.session_user_id === user.id) ?? null;
  const needsRegister = !!catalog && !catalogStale && !myRegister;
  const productsById = React.useMemo(() => new Map((catalog?.products ?? []).map((p) => [p.id, p])), [catalog]);
  const customer: CatCustomer | null = React.useMemo(() => {
    if (!catalog) return null;
    return catalog.customers.find((c) => c.id === cart.customer_id) ?? catalog.customers.find((c) => c.is_walk_in) ?? null;
  }, [catalog, cart.customer_id]);

  // ---------- bill currency (prices are converted from the main currency; the books stay in the main currency)
  const mainCode = currency.code.toUpperCase();
  const curList: CatCurrency[] = React.useMemo(() => catalog?.currencies ?? [], [catalog]);
  const branchCur = catalog?.branch.default_currency && curList.some((c) => c.code === catalog.branch.default_currency) ? catalog.branch.default_currency : null;
  const billCur = cart.currency_code ? curList.find((c) => c.code === cart.currency_code) ?? null : null;
  const billFmt: CurrencyFmt = React.useMemo(() => (billCur
    ? { ...currency, code: billCur.code, symbol: billCur.symbol, decimals: billCur.decimals, symbol_position: billCur.symbol_position ?? "before" }
    : currency), [billCur, currency]);
  const toBill = React.useCallback((v: number) => (billCur ? Number((v / billCur.rate).toFixed(billCur.decimals)) : v), [billCur]);
  // new, untouched bills start in the branch's default currency
  React.useEffect(() => {
    if (!catalog) return;
    setBills((bs) => bs.map((b) => (b.currency_code === undefined && b.lines.length === 0 ? { ...b, currency_code: branchCur } : b)));
  }, [catalog, branchCur]);
  const newCart = React.useCallback(() => emptyCart(branchCur), [branchCur]);

  function switchCurrency(code: string | null) {
    const from = billCur, to = code ? curList.find((c) => c.code === code) ?? null : null;
    const conv = (v: number) => {
      const main = from ? v * from.rate : v;
      return to ? Number((main / to.rate).toFixed(to.decimals)) : Number(main.toFixed(currency.decimals));
    };
    setCart((c) => ({
      ...c, currency_code: to?.code ?? null,
      lines: c.lines.map((l) => (l.discount_type === "fixed" ? { ...l, discount_value: conv(l.discount_value) } : l)),
      cart_discount_value: c.cart_discount_type === "fixed" ? conv(c.cart_discount_value) : c.cart_discount_value,
    }));
  }

  // ---------- totals (same engine as the server, in the bill currency)
  const totals = React.useMemo(() => {
    const d = billFmt.decimals;
    const r = calculateCart({
      lines: cart.lines.map((l) => ({ qty: l.qty, unitPrice: toBill(l.price), taxRate: l.tax_rate, discountType: l.discount_type, discountValue: l.discount_value })),
      cartDiscountType: cart.cart_discount_type, cartDiscountValue: cart.cart_discount_value,
      pricesIncludeTax: settings?.tax.prices_include_tax ?? false, decimals: d, roundingIncrement: billCur ? 0 : settings?.pos.cash_rounding ?? 0,
    });
    return {
      subtotal: toMajor(r.subtotal, d), discount: toMajor(r.discountTotal, d), tax: toMajor(r.taxTotal, d), rounding: toMajor(r.rounding, d),
      total: toMajor(r.grandTotal, d), lines: r.lines.map((l) => toMajor(l.total, d)), items: cart.lines.reduce((a, l) => a + l.qty, 0),
    };
  }, [cart, billFmt.decimals, settings, toBill, billCur]);

  // ---------- printing
  const printers = React.useMemo(() => catalog?.printers ?? [], [catalog]);
  const printer = resolvePrinter(printers, { deviceId: printerId, register: myRegister });
  const invoicePrinter = resolvePrinter(printers, { register: myRegister, kind: "invoice" });
  const doPrint = React.useCallback(async (id: number, format: "thermal" | "a5" | "a4", style?: BillStyle) => {
    try {
      const p = format === "thermal" ? printer : invoicePrinter;
      // v1.7: the style picked in the bill preview, else the style kept on this till, else the printer's / bill design's
      await printSale(id, p ? { ...p, branch_id: branchId ?? 0 } : null, format, style ?? deviceBillStyle());
    } catch (e) {
      toast.error((e as Error).message || "Printing failed", { action: { label: "Print dialog", onClick: () => printSale(id, null, format) } });
    }
  }, [printer, invoicePrinter, branchId]);
  const choosePrinter = (id: number | null) => { setDevicePrinterId(branchId ?? 0, id); setPrinterIdState(id); toast.success(id ? `Receipts print to ${printers.find((p) => p.id === id)?.name}` : "Receipts use the browser print dialog"); };

  // ---------- cart operations
  const addProduct = React.useCallback((p: CatProduct, qty = 1) => {
    setFlash(p.id);
    if (p.track_stock && !settings?.pos.allow_negative_stock) {
      const inCart = cart.lines.find((l) => l.product_id === p.id)?.qty ?? 0;
      if (inCart + qty > p.stock && !catalogStale) { toast.error(`Only ${formatQty(p.stock)} ${p.unit} of ${p.name} in stock.`); return; }
    }
    setCart((c) => {
      const i = c.lines.findIndex((l) => l.product_id === p.id && !l.discount_type);
      if (i >= 0) {
        const lines = [...c.lines];
        lines[i] = { ...lines[i], qty: Number((lines[i].qty + qty).toFixed(3)) };
        const [moved] = lines.splice(i, 1);
        return { ...c, lines: [...lines, moved] };
      }
      const nl = { product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), base_price: Number(p.price), level_prices: p.level_prices ?? null, tax_rate: Number(p.tax_rate), qty, unit: p.unit, allow_decimal: p.allow_decimal, discount_type: null, discount_value: 0, track_stock: p.track_stock, stock: Number(p.stock) };
      return { ...c, lines: [...c.lines, { ...nl, price: priceAt(nl, c.price_level_id) }] };
    });
  }, [cart.lines, settings, catalogStale]);

  const changeQty = (idx: number, delta: number) => setCart((c) => {
    const lines = [...c.lines];
    const l = lines[idx];
    if (!l) return c;
    const q = Number((l.qty + delta).toFixed(3));
    if (q <= 0) lines.splice(idx, 1);
    else {
      if (delta > 0 && l.track_stock && !settings?.pos.allow_negative_stock && q > l.stock && !catalogStale) { toast.error(`Only ${formatQty(l.stock)} in stock.`); return c; }
      lines[idx] = { ...l, qty: q };
    }
    return { ...c, lines };
  });

  const clearCart = () => setCart((c) => emptyCart(c.currency_code ?? branchCur));

  // ---------- parallel bills
  const newBill = () => {
    const empty = bills.findIndex((b) => b.lines.length === 0);
    if (empty >= 0 && empty !== active) { setActive(empty); return; }
    if (bills.length >= MAX_BILLS) { toast.message(`Up to ${MAX_BILLS} open bills. Finish or hold one first.`); return; }
    setBills((bs) => [...bs, newCart()]);
    setActive(bills.length);
  };
  const closeBill = (i: number) => {
    if (bills.length === 1) { clearCart(); return; }
    setBills((bs) => bs.filter((_, j) => j !== i));
    setActive((a) => (a > i ? a - 1 : a === i ? Math.max(0, i - 1) : a));
  };

  // ---------- search & scanning
  const results = React.useMemo(() => {
    if (!catalog) return [];
    const s = query.trim().toLowerCase();
    let list = catalog.products;
    if (category) {
      const kids = new Set([category, ...catalog.categories.filter((c) => c.parent_id === category).map((c) => c.id)]);
      list = list.filter((p) => p.category_id && kids.has(p.category_id));
    }
    if (s) list = list.filter((p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || p.barcode === s || (p.brand ?? "").toLowerCase().includes(s));
    return list.slice(0, 120);
  }, [catalog, query, category]);

  function submitSearch() {
    const s = query.trim();
    if (!s || !catalog) return;
    const exact = catalog.products.find((p) => p.barcode === s || p.sku.toLowerCase() === s.toLowerCase());
    if (exact) { addProduct(exact); setQuery(""); return; }
    if (results.length === 1) { addProduct(results[0]); setQuery(""); return; }
    if (/^\d{6,}$/.test(s)) { toast.error(`Unknown barcode: ${s}`); setQuery(""); }
  }

  /** Barcode scanners type the code and press Enter: add the exact match, never a fuzzy one. */
  function submitScan() {
    const s = scan.trim();
    if (!s || !catalog) return;
    const exact = catalog.products.find((p) => p.barcode === s || p.sku.toLowerCase() === s.toLowerCase());
    if (exact) addProduct(exact); else toast.error(`Unknown barcode: ${s}`);
    setScan("");
  }

  // ---------- checkout
  const doCheckout = async (payments: PaymentOut[], account: boolean, approvalCreds?: { username: string; secret: string }) => {
    if (!catalog || !cart.lines.length) return;
    const receipt = receiptRef.current;
    const wantsDigital = !!settings?.digital_receipt?.enabled && receipt.mode !== "paper";
    const clientUuid = crypto.randomUUID();
    const payload = {
      client_uuid: clientUuid, register_id: myRegister?.id ?? null, customer_id: customer && !customer.is_walk_in ? customer.id : null,
      salesperson_id: cart.salesperson_id, lines: cart.lines.map((l) => ({ product_id: l.product_id, qty: l.qty, discount_type: l.discount_type, discount_value: l.discount_value })),
      cart_discount_type: cart.cart_discount_type, cart_discount_value: cart.cart_discount_value, discount_reason: cart.discount_reason || null,
      payments, note: cart.note || null, approval: approvalCreds ?? null, source: "online" as const, currency_code: billCur?.code ?? null,
      price_level_id: cart.price_level_id ?? null, quotation_id: cart.quotation_id ?? null,
    };
    void account;
    setBusy(true);
    try {
      const r = await api<{ id: number; invoice_no: string; grand_total: number; change: number; balance_due: number; doc_grand_total: number | null; doc_change: number | null }>("POST", "/api/v1/pos/checkout", payload, { "Idempotency-Key": clientUuid });
      // a digital-only bill saves the paper: no automatic print
      const autoPrint = receipt.mode !== "digital" && shouldAutoPrint(printer, settings?.receipt.auto_print);
      const method = payments.length > 1 ? "Split payment" : catalog?.methods.find((m) => m.id === payments[0]?.method_id)?.name ?? (account ? "On account" : null);
      const extra = { digital: wantsDigital ? { phone: receipt.phone, paperless: receipt.mode === "digital" } : null, customerPhone: customer && !customer.is_walk_in ? customer.phone : null, method };
      setDone(billCur
        ? { id: r.id, invoice_no: r.invoice_no, total: Number(r.doc_grand_total), change: Number(r.doc_change ?? 0), balance: toBill(r.balance_due), currency: billFmt, autoPrinted: autoPrint, ...extra }
        : { id: r.id, invoice_no: r.invoice_no, total: r.grand_total, change: r.change, balance: r.balance_due, autoPrinted: autoPrint, ...extra });
      setLastSaleId(r.id);
      setDialog(null);
      setApproval(null);
      clearCart();
      // refresh stock levels in the background
      loadCatalog();
      if (autoPrint) void doPrint(r.id, settings?.receipt.pos_format ?? "thermal");
    } catch (e) {
      if (e instanceof ApiError && e.code === "APPROVAL_REQUIRED") {
        setApproval({ reason: e.message, payments, account });
      } else if (e instanceof ApiError && e.status === 0) {
        // offline: queue the sale
        const n = readQueue().length + 1;
        const offlineNo = `OFF-${(myRegister?.id ?? 0)}-${Date.now().toString(36).toUpperCase()}-${n}`;
        enqueue({ client_uuid: clientUuid, payload: { ...payload, source: "offline", offline_receipt_no: offlineNo, offline_created_at: new Date().toISOString(), approval: null }, offline_receipt_no: offlineNo, created_at: new Date().toISOString(), total: totals.total, attempts: 0 });
        const cashPaid = payments.reduce((a, p) => a + p.amount, 0);
        setDone({ invoice_no: offlineNo, total: totals.total, change: billCur ? 0 : Math.max(0, cashPaid - totals.total), balance: billCur ? 0 : Math.max(0, totals.total - cashPaid), offline: true, currency: billFmt,
          digital: wantsDigital ? { phone: receipt.phone, paperless: receipt.mode === "digital" } : null });
        setDialog(null);
        clearCart();
      } else {
        toast.error(e instanceof ApiError ? e.message : "Sale failed.");
        if (e instanceof ApiError && ["REGISTER_CLOSED", "EXPIRED_STOCK", "INSUFFICIENT_STOCK"].includes(e.code)) loadCatalog();
      }
    } finally {
      setBusy(false);
    }
  };

  async function holdCart(reference: string) {
    try {
      await api("POST", "/api/v1/pos/held-carts", { reference, register_id: myRegister?.id ?? null, payload: { ...cart, customer_name: customer?.name, total: totals.total } });
      toast.success(`Bill held: ${reference}`);
      clearCart();
      setDialog(null);
    } catch (e) { toast.error((e as Error).message); }
  }

  function retrieve(h: HeldCart) {
    const p = h.payload as Partial<Cart>;
    if (cart.lines.length) toast.message("Current cart replaced by the held bill.");
    const restored = { ...emptyCart(), ...p, lines: (p.lines ?? []).filter((l) => productsById.has(l.product_id)) };
    if (cart.lines.length && bills.length < MAX_BILLS) { setBills((bs) => [...bs, restored]); setActive(bills.length); setDialog(null); toast.success(`Retrieved into a new bill: ${h.reference}`); return; }
    setCart(restored);
    setDialog(null);
    toast.success(`Retrieved: ${h.reference}`);
  }

  // v1.7: open a saved quotation into a bill (a new bill when this one has items)
  async function openQuote(id: number) {
    try {
      const { cart: qc, notes } = await loadQuoteCart(id, branchId ?? null);
      const lines = qc.lines.filter((l) => productsById.has(l.product_id));
      if (!lines.length) { toast.error(`${qc.quotation_no} has no items that can be sold here.`); return; }
      const c = quoteInCurrency({ ...qc, lines }, branchCur ? curList.find((x) => x.code === branchCur) ?? null : null, false);
      if (bills.some((b) => b.quotation_id === id)) { setActive(bills.findIndex((b) => b.quotation_id === id)); setDialog(null); toast.message(`${qc.quotation_no} is already open.`); return; }
      if (cart.lines.length && bills.length < MAX_BILLS) { setBills((bs) => [...bs, c]); setActive(bills.length); }
      else { if (cart.lines.length) toast.message("Current bill replaced by the quotation."); setCart(c); }
      setDialog(null);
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

  // ---------- keyboard shortcuts
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inField = e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) && e.target !== searchRef.current && e.target !== scanRef.current;
      const anyDialog = dialog || editLine !== null || approval || done;
      const k = e.key;
      if (done && k === "Enter") return; // DoneDialog button handles Enter
      if (done && (e.ctrlKey || e.metaKey) && k.toLowerCase() === "p") { e.preventDefault(); if (done.id) void doPrint(done.id, "thermal"); return; }
      if (k === "F1" || (k === "?" && !inField && !anyDialog)) { e.preventDefault(); setDialog("help"); return; }
      if (anyDialog) return;
      if (e.altKey && /^[1-4]$/.test(k)) { e.preventDefault(); const i = Number(k) - 1; if (i < bills.length) setActive(i); return; }
      if (e.altKey && k.toLowerCase() === "n") { e.preventDefault(); newBill(); return; }
      if (k === "F2" || (k === "/" && !inField && document.activeElement !== searchRef.current)) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); setMobileTab("products"); return; }
      if (k === "F12") { e.preventDefault(); scanRef.current?.focus(); return; }
      if (k === "F3") { e.preventDefault(); setDialog("customer"); return; }
      if (k === "F4") { e.preventDefault(); if (can("pos.discount", "pos.discount_override")) setDialog("discount"); return; }
      if (k === "F6") { e.preventDefault(); if (cart.lines.length && can("pos.hold")) setDialog("hold"); return; }
      if (k === "F7") { e.preventDefault(); if (can("pos.hold")) setDialog("held"); return; }
      if (k === "F8") { e.preventDefault(); setDialog("return"); return; }
      if (k === "F9" || k === "F10") { e.preventDefault(); if (cart.lines.length && !needsRegister) setDialog("pay"); return; }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "p") { e.preventDefault(); if (lastSaleId) void doPrint(lastSaleId, "thermal"); return; }
      if (inField) return;
      const last = cart.lines.length - 1;
      if ((k === "+" || k === "=") && last >= 0) { e.preventDefault(); changeQty(last, 1); }
      else if ((k === "-" || k === "_") && last >= 0 && document.activeElement !== searchRef.current) { e.preventDefault(); changeQty(last, -1); }
      else if (k === "Delete" && last >= 0) { e.preventDefault(); setCart((c) => ({ ...c, lines: c.lines.slice(0, -1) })); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // keep focus on the scanner input when idle
  React.useEffect(() => { if (!dialog && editLine === null && !done && !approval) (scanRef.current ?? searchRef.current)?.focus(); }, [dialog, editLine, done, approval]);
  React.useEffect(() => { if (flash === null) return; const t = setTimeout(() => setFlash(null), 450); return () => clearTimeout(t); }, [flash]);

  if (!catalog) {
    return <div className="flex min-h-dvh items-center justify-center text-sm text-muted"><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Loading POS…</div>;
  }

  const f = (n: number) => formatMoney(n, billFmt);
  const fm = (n: number) => formatMoney(n, currency);
  const t = makeT(catalog.messages ?? {});
  const pending = queue.filter((q) => !q.failed).length;
  const failed = queue.filter((q) => q.failed).length;
  const topCats = catalog.categories.filter((c) => !c.parent_id);
  const catCount = (id: number) => {
    const kids = new Set([id, ...catalog.categories.filter((c) => c.parent_id === id).map((c) => c.id)]);
    return catalog.products.filter((p) => p.category_id && kids.has(p.category_id)).length;
  };
  const backoffice = can("backoffice.access") || user.roleSlug === "super_admin";
  const lockTill = async () => { await api("POST", "/api/v1/auth/logout").catch(() => {}); window.location.href = "/cashier"; };
  const limit = user.discountLimitPct ?? catalog.settings.pos.default_discount_limit_pct;

  const cartPanel = (
    <section className="flex min-h-0 flex-1 flex-col bg-surface" aria-label="Cart">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-surface-2/60 px-2 py-1.5">
        <div role="tablist" aria-label="Open bills" className="scroll-thin flex min-w-[9rem] flex-1 items-center gap-1 overflow-x-auto">
          {bills.map((b, i) => {
            const n = b.lines.reduce((a, l) => a + l.qty, 0);
            return (
              <div key={i} className={cn("inline-flex h-9 shrink-0 items-center rounded-lg text-sm transition-colors", i === active ? "bg-surface text-ink shadow-card" : "text-muted hover:bg-surface hover:text-ink")}>
                <button role="tab" aria-selected={i === active} onClick={() => setActive(i)} title={`Alt+${i + 1}`} className="inline-flex h-9 items-center gap-1.5 pl-3 pr-1.5 font-medium">
                  {t("pos.bill")} {i + 1}
                  {n > 0 && <span className="num rounded-full bg-brand-soft px-1.5 text-[11px] font-semibold text-brand">{formatQty(n)}</span>}
                </button>
                {bills.length > 1 && (
                  <button aria-label={`Close bill ${i + 1}`} onClick={() => { if (!b.lines.length || confirm(`Discard bill ${i + 1} with ${b.lines.length} item(s)?`)) closeBill(i); }}
                    className="mr-1 rounded p-1 text-muted hover:bg-danger-soft hover:text-danger"><X className="h-3.5 w-3.5" /></button>
                )}
              </div>
            );
          })}
          {bills.length < MAX_BILLS && (
            <button onClick={newBill} aria-label="New bill (Alt+N)" title="New bill (Alt+N)" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink"><Plus className="h-4 w-4" /></button>
          )}
        </div>
        {cart.quotation_no && (
          <span className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-brand/30 bg-brand-soft pl-2.5 pr-1 text-sm font-semibold text-brand" data-testid="bill-quotation">
            <FileText className="h-4 w-4" aria-hidden />{cart.quotation_no}
            <button type="button" aria-label="Detach quotation" title="Detach the quotation from this bill" onClick={() => setCart((c) => ({ ...c, quotation_id: null, quotation_no: null }))} className="rounded p-1 hover:bg-brand/10"><X className="h-3.5 w-3.5" /></button>
          </span>
        )}
        {can("quotations.manage") && !catalogStale && (
          <Button variant="outline" className="h-9 shrink-0 px-2.5" onClick={() => setDialog("quote")} title="Save or open a quotation" data-testid="pos-quotation"><FileText className="h-4 w-4" /><span className="hidden 2xl:inline">Quotation</span></Button>
        )}
        <PriceLevelSwitch levels={catalog.price_levels ?? []} value={cart.price_level_id} customerLevel={customer?.price_level_id ?? null}
          canChoose={can("pos.price_level")} onChange={(id) => setCart((c) => repriceCart(c, id))} />
        {curList.length > 0 && !can("pos.change_currency") && (
          <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-sm font-semibold" title="Bills at this branch use this currency" data-testid="bill-currency-fixed">
            <Coins className="h-4 w-4 text-muted" aria-hidden />{billCur?.code ?? mainCode}
          </span>
        )}
        {curList.length > 0 && can("pos.change_currency") && (
          <label className="relative shrink-0">
            <span className="sr-only">Bill currency</span>
            <Coins className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <select value={cart.currency_code ?? ""} onChange={(e) => switchCurrency(e.target.value || null)} title="Bill currency"
              className="h-9 appearance-none rounded-lg border border-line bg-surface pl-7 pr-2 text-sm font-semibold outline-none focus:border-brand focus:ring-2 focus:ring-brand/20">
              <option value="">{mainCode}</option>
              {curList.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <button onClick={() => setDialog("customer")} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line px-3 py-2 text-left hover:bg-surface-2">
          <User className="h-4 w-4 shrink-0 text-muted" />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{customer?.name ?? t("pos.walk_in")}</span>
            {customer && !customer.is_walk_in && <span className="num block text-xs text-muted">Balance {fm(customer.balance)}{customer.credit_limit > 0 ? ` · Limit ${fm(customer.credit_limit)}` : ""}</span>}</span>
          <kbd className="hidden rounded border border-line px-1 text-[10px] text-muted sm:inline">F3</kbd>
        </button>
        {catalog.salespeople.length > 0 && (
          <select aria-label="Salesperson" value={cart.salesperson_id ?? ""} onChange={(e) => setCart((c) => ({ ...c, salesperson_id: e.target.value ? Number(e.target.value) : null }))}
            className="h-10 max-w-32 rounded-lg border border-line bg-surface px-2 text-xs">
            <option value="">Salesperson</option>
            {catalog.salespeople.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {cart.lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-muted">
            <ScanLine className="mb-2 h-10 w-10 opacity-40" />
            <p className="font-medium text-ink">{t("pos.cart_empty")}</p>
            <p className="mt-1 text-[13px]">{t("pos.cart_empty_hint")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {cart.lines.map((l, i) => (
              <li key={`${l.product_id}-${i}`} className={cn("group flex items-center gap-2 px-3 py-2 transition-colors duration-300", i === cart.lines.length - 1 && "animate-pop-in", flash === l.product_id && "bg-brand-soft")}>
                <button className="min-w-0 flex-1 text-left" onClick={() => setEditLine(i)}>
                  <span className="block truncate text-sm font-medium">{l.name}</span>
                  <span className="num text-xs text-muted">{f(toBill(l.price))}{l.unit ? ` / ${l.unit}` : ""}{l.discount_type ? <span className="ml-1 text-success">−{l.discount_type === "percent" ? `${l.discount_value}%` : f(l.discount_value)}</span> : null}</span>
                </button>
                <div className="flex items-center rounded-lg border border-line">
                  <button className="flex h-10 w-9 items-center justify-center hover:bg-surface-2" aria-label={`Decrease ${l.name}`} onClick={() => changeQty(i, -1)}><Minus className="h-3.5 w-3.5" /></button>
                  <button className="num min-w-10 px-1 text-center text-sm font-semibold" onClick={() => setEditLine(i)} aria-label="Edit quantity">{formatQty(l.qty)}</button>
                  <button className="flex h-10 w-9 items-center justify-center hover:bg-surface-2" aria-label={`Increase ${l.name}`} onClick={() => changeQty(i, 1)}><Plus className="h-3.5 w-3.5" /></button>
                </div>
                <span className="num w-24 text-right text-sm font-semibold">{f(totals.lines[i] ?? 0)}</span>
                <button className="rounded-md p-2 text-muted hover:bg-danger-soft hover:text-danger" aria-label={`Remove ${l.name}`} onClick={() => setCart((c) => ({ ...c, lines: c.lines.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="border-t border-line bg-surface-2/50 px-4 py-3">
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted">{t("pos.subtotal")} ({formatQty(totals.items)} {t("pos.items")})</dt><dd className="num">{f(totals.subtotal)}</dd></div>
          {totals.discount > 0 && <div className="flex justify-between text-success"><dt>Discount{cart.discount_reason ? ` · ${cart.discount_reason}` : ""}</dt><dd className="num">−{f(totals.discount)}</dd></div>}
          <div className="flex justify-between"><dt className="text-muted">{catalog.settings.tax.tax_label}{catalog.settings.tax.prices_include_tax ? " (included)" : ""}</dt><dd className="num">{f(totals.tax)}</dd></div>
          {totals.rounding !== 0 && <div className="flex justify-between"><dt className="text-muted">Rounding</dt><dd className="num">{f(totals.rounding)}</dd></div>}
        </dl>
        <div className="mt-2 flex items-end justify-between border-t border-line pt-2">
          <span className="text-sm font-medium">{t("pos.total")}</span>
          <span className="num text-[32px] font-bold leading-none tracking-tight" aria-live="polite">{f(totals.total)}</span>
        </div>
        {billCur && totals.total > 0 && (
          <p className="num mt-1 text-right text-xs text-muted">≈ {fm(totals.total * billCur.rate)} · {billCur.rate >= 1 ? `1 ${billCur.code} = ${Number(billCur.rate.toFixed(4))} ${mainCode}` : `1 ${mainCode} = ${Number((1 / billCur.rate).toFixed(4))} ${billCur.code}`}</p>
        )}
        <div className="mt-3 grid grid-cols-4 gap-2">
          <Button variant="outline" size="lg" className="px-2" disabled={!can("pos.discount", "pos.discount_override") || !cart.lines.length} onClick={() => setDialog("discount")} title="Discount (F4)"><Percent className="h-4 w-4" /><span className="hidden xl:inline">{t("pos.discount")}</span></Button>
          <Button variant="outline" size="lg" className="px-2" disabled={!can("pos.hold") || !cart.lines.length || catalogStale} onClick={() => setDialog("hold")} title="Hold (F6)"><PauseCircle className="h-4 w-4" /><span className="hidden xl:inline">{t("pos.hold")}</span></Button>
          <Button variant="outline" size="lg" className="px-2" disabled={!cart.lines.length} onClick={() => { if (confirm("Clear the cart?")) clearCart(); }} title="Clear cart"><Trash2 className="h-4 w-4" /><span className="hidden xl:inline">{t("pos.clear")}</span></Button>
          <Button variant="outline" size="lg" className="px-2" disabled={!can("pos.hold") || catalogStale} onClick={() => setDialog("held")} title="Held bills (F7)"><ListRestart className="h-4 w-4" /><span className="hidden xl:inline">{t("pos.held")}</span></Button>
        </div>
        <button type="button" disabled={!cart.lines.length || needsRegister} onClick={() => setDialog("pay")}
          className="press group mt-2 flex h-16 w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-orange-500 to-orange-600 px-5 text-white shadow-lg shadow-orange-600/25 transition-all hover:from-orange-400 hover:to-orange-600 hover:shadow-orange-600/40 disabled:cursor-not-allowed disabled:from-slate-400 disabled:to-slate-500 disabled:shadow-none dark:disabled:from-slate-700 dark:disabled:to-slate-700">
          <span className="text-left leading-tight"><span className="block text-lg font-bold">{t("pos.checkout")}</span><span className="block text-[11px] font-medium text-white/80">{formatQty(totals.items)} {t("pos.items")}</span></span>
          <span className="num ml-auto text-2xl font-bold tracking-tight">{f(totals.total)}</span>
          <span className="flex items-center gap-1.5"><kbd className="rounded-md bg-black/20 px-1.5 py-0.5 text-[11px]">F9</kbd><ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" /></span>
        </button>
      </div>
    </section>
  );

  return (
    <PosTextProvider messages={catalog.messages}>
    <div className="flex h-dvh flex-col bg-bg">
      {/* top bar */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <Link href="/pos/home" className="press flex items-center gap-1.5 rounded-lg p-1.5 pr-2.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-ink" aria-label="POS home" title="POS home"><ArrowLeft className="h-4 w-4" /><BrandMark className="h-7 w-7" /></Link>
        <BranchSwitcher compact />
        <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-muted sm:inline-flex">
          <span className={cn("h-1.5 w-1.5 rounded-full", myRegister ? "bg-success" : catalogStale ? "bg-warning" : "bg-danger")} aria-hidden />
          {myRegister ? <>{myRegister.name} · {user.name}</> : catalogStale ? "Offline mode" : "Register closed"}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <LiveClock tz={timezone} />
          <NotificationBell />
          <ThemeToggle className="hidden sm:inline-flex" />
          <button onClick={() => setDialog("sync")} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-surface-2" aria-label="Sync status">
            {failed > 0 ? <CloudOff className="h-4 w-4 text-danger" /> : pending > 0 ? <RefreshCw className="h-4 w-4 text-warning" /> : <Cloud className="h-4 w-4 text-success" />}
            <OnlineBadge pending={pending} />
          </button>
          <Button variant="ghost" size="icon-sm" onClick={() => setDialog("help")} aria-label="Keyboard shortcuts"><Keyboard className="h-4 w-4" /></Button>
          <DM.Root>
            <DM.Trigger className="rounded-md p-2 hover:bg-surface-2" aria-label="Register menu"><MoreVertical className="h-4 w-4" /></DM.Trigger>
            <DM.Portal>
              <DM.Content align="end" sideOffset={6} className="z-50 min-w-56 rounded-lg border border-line bg-surface p-1 shadow-lg">
                <DM.Item asChild><Link href="/pos/market" className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><ScanLine className="h-4 w-4" />Supermarket POS (barcode-first)</Link></DM.Item>
                {backoffice && <DM.Item asChild><Link href="/home" className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><LayoutGrid className="h-4 w-4" />Back office</Link></DM.Item>}
                <DM.Separator className="my-1 h-px bg-line" />
                <DM.Item disabled={!myRegister || !can("pos.register")} onSelect={() => setDialog("cash")} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-2"><ArrowDownUp className="h-4 w-4" />Cash in / out</DM.Item>
                <DM.Item onSelect={() => setDialog("return")} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"><Undo2 className="h-4 w-4" />Return / refund (F8)</DM.Item>
                <DM.Item disabled={!lastSaleId} onSelect={() => lastSaleId && doPrint(lastSaleId, "thermal")} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-2"><RefreshCw className="h-4 w-4" />Reprint last receipt (Ctrl+P)</DM.Item>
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
                <DM.Item disabled={!myRegister || !backoffice} onSelect={() => { window.location.href = `/registers/${myRegister?.session_id}?close=1`; }} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-danger outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-danger-soft"><LogOut className="h-4 w-4" />Close register (Z-report)</DM.Item>
              </DM.Content>
            </DM.Portal>
          </DM.Root>
        </div>
      </header>
      {catalogStale && <div className="bg-warning-soft px-4 py-1.5 text-center text-xs text-warning" role="status">Offline mode: prices and stock are from the last sync ({new Date(catalog.generated_at).toLocaleTimeString()}). Sales are queued and uploaded automatically.</div>}

      <div className="flex min-h-0 flex-1">
        {/* products */}
        <section className={cn("min-h-0 min-w-0 flex-1 flex-col", mobileTab === "products" ? "flex" : "hidden md:flex")} aria-label="Products">
          <div className="space-y-2 border-b border-line bg-surface p-3">
            <div className="flex gap-2">
              <form onSubmit={(e) => { e.preventDefault(); submitSearch(); }} className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
                <Input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("pos.search")} aria-label="Search or scan products" className="h-12 rounded-xl pl-11 pr-12 text-base" autoComplete="off"
                  onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } else if (e.key === "Escape") scanRef.current?.focus(); }} />
                <kbd className="kbd pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">/</kbd>
              </form>
              <form onSubmit={(e) => { e.preventDefault(); submitScan(); }} className="relative hidden w-56 shrink-0 sm:block xl:w-64">
                <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-brand" />
                <Input ref={scanRef} value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan barcode" aria-label="Scan barcode" className="h-12 rounded-xl border-brand/30 pl-11 pr-12 font-mono text-[15px] focus:border-brand" autoComplete="off" inputMode="none" />
                <kbd className="kbd pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">F12</kbd>
              </form>
            </div>
            <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="tablist" aria-label="Categories">
              <button role="tab" aria-selected={category === null} onClick={() => setCategory(null)} className={cn("press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors", category === null ? "border-brand bg-brand text-brand-foreground" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2")}>
                <LayoutGrid className="h-3.5 w-3.5" />{t("pos.all")}<span className={cn("num rounded-full px-1.5 text-[11px]", category === null ? "bg-black/15" : "bg-surface-2 text-muted")}>{catalog.products.length}</span>
              </button>
              {topCats.map((c) => (
                <button key={c.id} role="tab" aria-selected={category === c.id} onClick={() => setCategory(c.id)} className={cn("press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors", category === c.id ? "border-brand bg-brand text-brand-foreground" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2")}>
                  {c.name}<span className={cn("num rounded-full px-1.5 text-[11px]", category === c.id ? "bg-black/15" : "bg-surface-2 text-muted")}>{catCount(c.id)}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
            {results.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-muted"><Package className="mb-2 h-10 w-10 opacity-40" /><p>No products found.</p></div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {results.map((p, i) => {
                  const out = p.track_stock && p.stock <= 0;
                  const low = p.track_stock && !out && p.stock <= 5;
                  const inCart = cart.lines.filter((l) => l.product_id === p.id).reduce((a, l) => a + l.qty, 0);
                  return (
                    <button key={p.id} data-product={p.id} onClick={() => addProduct(p)} disabled={out && !catalog.settings.pos.allow_negative_stock && !catalogStale}
                      style={{ animationDelay: `${Math.min(i, 20) * 12}ms` }}
                      className={cn("group relative flex flex-col overflow-hidden rounded-2xl border bg-surface text-left shadow-card transition-all duration-150 animate-fade-in hover:-translate-y-0.5 hover:border-brand/60 hover:shadow-pop active:translate-y-0 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 disabled:hover:border-line disabled:hover:shadow-card",
                        flash === p.id ? "border-brand ring-4 ring-brand/20" : "border-line")}>
                      <span className={cn("relative block w-full overflow-hidden bg-surface-2", p.image_url ? "h-24" : "h-16")}>
                        {p.image_url
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={p.image_url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                          : <span className="flex h-full w-full items-center justify-center text-2xl font-bold uppercase text-muted/50" style={{ background: `linear-gradient(135deg, hsl(${(p.id * 47) % 360} 70% 55% / 0.16), hsl(${(p.id * 47 + 40) % 360} 70% 45% / 0.06))` }}>{p.name.trim().slice(0, 2)}</span>}
                        {p.track_stock && (
                          <span className={cn("num absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10.5px] font-semibold backdrop-blur", out ? "bg-danger text-white" : low ? "bg-warning/90 text-white" : "bg-black/55 text-white")}>
                            {out ? t("pos.out_of_stock") : `${formatQty(p.stock)} ${p.unit}`}
                          </span>
                        )}
                        {inCart > 0 && <span className="num absolute right-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-bold text-brand-foreground shadow animate-pop-in">{formatQty(inCart)}</span>}
                      </span>
                      <span className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
                        <span className="line-clamp-2 text-[13px] font-medium leading-snug">{p.name}</span>
                        <span className="flex items-end justify-between gap-1">
                          <span className="num text-[15px] font-bold text-brand">{f(toBill(priceAt({ price: Number(p.price), level_prices: p.level_prices }, cart.price_level_id)))}</span>
                          {p.brand && <span className="truncate text-[10.5px] text-muted">{p.brand}</span>}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
        {/* cart: right column on md+, tab on mobile */}
        <div className={cn("min-h-0 w-full flex-col border-l border-line md:flex md:w-[380px] lg:w-[420px] xl:w-[460px]", mobileTab === "cart" ? "flex" : "hidden")}>{cartPanel}</div>
      </div>

      {/* mobile bottom bar */}
      <nav className="grid shrink-0 grid-cols-2 border-t border-line bg-surface md:hidden">
        <button onClick={() => setMobileTab("products")} className={cn("flex h-14 items-center justify-center gap-2 text-sm font-medium", mobileTab === "products" && "text-brand")}><Package className="h-5 w-5" />Products</button>
        <button onClick={() => setMobileTab("cart")} className={cn("flex h-14 items-center justify-center gap-2 text-sm font-medium", mobileTab === "cart" && "text-brand")}>
          <ShoppingCart className="h-5 w-5" />Cart · <span className="num">{f(totals.total)}</span>
          {cart.lines.length > 0 && <span className="rounded-full bg-brand px-1.5 text-xs text-brand-foreground">{cart.lines.length}</span>}
        </button>
      </nav>

      {/* dialogs */}
      <OpenRegisterDialog open={needsRegister && can("pos.register")} registers={catalog.registers} userId={user.id} onOpened={loadCatalog} currency={currency} />
      {needsRegister && !can("pos.register") && (
        <Dialog open><DialogContent title="Register closed" size="sm"><p className="text-sm text-muted">No register is open for you. Ask a manager to open a register.</p></DialogContent></Dialog>
      )}
      <PayDialog open={dialog === "pay"} onOpenChange={(o) => setDialog(o ? "pay" : null)} total={totals.total} methods={catalog.methods} currency={billFmt} customer={customer && !customer.is_walk_in ? customer : null}
        busy={busy} onComplete={(p, acc, rc) => { receiptRef.current = rc; void doCheckout(p, acc); }} digital={settings?.digital_receipt ?? null}
        bill={billCur ? { code: billCur.code, rate: billCur.rate, mainCode } : null}
        currencies={billCur
          ? [{ code: mainCode, name: mainCode, symbol: currency.symbol, decimals: currency.decimals, rate: 1 / billCur.rate, symbol_position: currency.symbol_position }, ...curList.filter((c) => c.code !== billCur.code).map((c) => ({ ...c, rate: c.rate / billCur.rate }))]
          : curList} />
      <CustomerDialog open={dialog === "customer"} onOpenChange={(o) => setDialog(o ? "customer" : null)} customers={catalog.customers} currency={currency} canCreate={can("customers.create", "customers.manage")}
        onSelect={(c) => {
          if (!catalog.customers.some((x) => x.id === c.id)) setCatalog({ ...catalog, customers: [...catalog.customers, c] });
          // v1.7: the customer's price level applies to the whole bill
          setCart((x) => repriceCart({ ...x, customer_id: c.is_walk_in ? null : c.id }, c.is_walk_in ? null : c.price_level_id ?? null)); setDialog(null);
        }} />
      <DiscountDialog open={dialog === "discount"} onOpenChange={(o) => setDialog(o ? "discount" : null)} limitPct={limit}
        initial={{ type: cart.cart_discount_type, value: cart.cart_discount_value, reason: cart.discount_reason }}
        onApply={(d) => { setCart((c) => ({ ...c, cart_discount_type: d.type, cart_discount_value: d.value, discount_reason: d.reason })); setDialog(null); }} />
      <LineDialog line={editLine !== null && cart.lines[editLine] ? { ...cart.lines[editLine], price: toBill(cart.lines[editLine].price) } : null} currency={billFmt} onClose={() => setEditLine(null)}
        onRemove={() => { setCart((c) => ({ ...c, lines: c.lines.filter((_, j) => j !== editLine) })); setEditLine(null); }}
        onSave={(l) => {
          if (l.discount_type && !can("pos.discount", "pos.discount_override")) { toast.error("You are not allowed to give discounts."); return; }
          if (l.track_stock && !catalog.settings.pos.allow_negative_stock && l.qty > l.stock && !catalogStale) { toast.error(`Only ${formatQty(l.stock)} in stock.`); return; }
          setCart((c) => ({ ...c, lines: c.lines.map((x, j) => (j === editLine ? { ...l, price: x.price } : x)) })); setEditLine(null);
        }} />
      <ApprovalDialog reason={approval?.reason ?? null} onCancel={() => setApproval(null)} onApprove={(a) => approval && doCheckout(approval.payments, approval.account, a)} />
      <QuotationDialog open={dialog === "quote"} onOpenChange={(o) => setDialog(o ? "quote" : null)} cart={cart} customer={customer} canSave={can("quotations.manage")}
        foreignCurrency={!!billCur} onSaved={clearCart} onOpenQuote={openQuote} money={fm} />
      <HoldDialog open={dialog === "hold"} onOpenChange={(o) => setDialog(o ? "hold" : null)} onHold={holdCart} />
      <HeldDialog open={dialog === "held"} onOpenChange={(o) => setDialog(o ? "held" : null)} onRetrieve={retrieve} currency={currency} tz={timezone} />
      <DoneDialog sale={done} currency={currency} canEmail={!!catalog?.settings.email_receipts} digital={settings?.digital_receipt ?? null} onClose={() => setDone(null)} onPrint={(id, fmt, style) => doPrint(id, fmt, style)} printerName={printer?.name ?? null}
        billStyle={printer?.template ?? settings?.receipt.thermal_template ?? null} paper={printer?.paper === "58mm" ? "58mm" : printer?.paper === "80mm" ? "80mm" : settings?.receipt.paper === "58mm" ? "58mm" : "80mm"} />
      <SyncDialog open={dialog === "sync"} onOpenChange={(o) => setDialog(o ? "sync" : null)} queue={queue} currency={currency} tz={timezone} onSync={() => runSync(true)}
        onDiscard={(id) => { if (confirm("Discard this offline sale? It will not be recorded.")) writeQueue(readQueue().filter((q) => q.client_uuid !== id)); }} />
      <CashDialog open={dialog === "cash"} onOpenChange={(o) => setDialog(o ? "cash" : null)} sessionId={myRegister?.session_id ?? null} />
      <Dialog open={dialog === "return"} onOpenChange={(o) => setDialog(o ? "return" : null)}>
        {dialog === "return" && (
          <DialogContent title="Return / refund" description="Look up the original sale by invoice number." size="sm" footer={<><Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button><Button disabled={!returnNo.trim() || !online} onClick={goReturn}>Find sale</Button></>}>
            <form onSubmit={(e) => { e.preventDefault(); goReturn(); }}>
              <Input autoFocus placeholder="e.g. INV-000123 or scan receipt barcode" value={returnNo} onChange={(e) => setReturnNo(e.target.value)} aria-label="Invoice number" />
              {!online && <p className="mt-2 text-xs text-warning">Returns need a connection to the server.</p>}
            </form>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={dialog === "help"} onOpenChange={(o) => setDialog(o ? "help" : null)}>
        {dialog === "help" && (
          <DialogContent title="Keyboard shortcuts" size="sm">
            <ul className="divide-y divide-line text-sm">
              {SHORTCUTS.map(([k, v]) => <li key={k} className="flex justify-between py-2"><span>{v}</span><kbd className="rounded border border-line bg-surface-2 px-2 font-mono text-xs">{k}</kbd></li>)}
            </ul>
          </DialogContent>
        )}
      </Dialog>
    </div>
    </PosTextProvider>
  );
}
