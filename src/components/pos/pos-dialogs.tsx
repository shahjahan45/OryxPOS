"use client";
import * as React from "react";
import { Banknote, CreditCard, Smartphone, Landmark, Plus, UserPlus, Search, Check, Trash2, Printer, FileText, RefreshCw, AlertTriangle, Mail, Eye } from "lucide-react";
import { BillPreview, BillPreviewDialog, type BillStyle } from "./bill-preview";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/lib/api-client";
import { formatMoney, formatDateTime, type CurrencyFmt } from "@/lib/format";
import { usePosT } from "./pos-text";
import type { CatCustomer, CatMethod, CatRegister, CartLine, QueuedSale, DigitalReceiptCfg, ReceiptChoice } from "./types";
import { DigitalBillPanel, ReceiptChoiceBar, receiptChoiceError } from "./digital-bill";
import { InvoiceActions } from "./invoice-actions";

const methodIcon = (t: string) => (t === "cash" ? Banknote : t === "card" ? CreditCard : t === "wallet" ? Smartphone : Landmark);

// ------------------------------------------------------------------ payment
export interface PayLine { method_id: number; amount: string; reference: string; currency: string }
export interface CatCurrency { code: string; name: string; symbol: string; decimals: number; rate: number; symbol_position?: "before" | "after" }
export interface PaymentOut { method_id: number; amount: number; reference: string | null; currency_code: string | null; foreign_amount?: number }

export function PayDialog({ open, onOpenChange, total, methods, currency, customer, onComplete, busy, currencies = [], bill = null, digital = null }: {
  open: boolean; onOpenChange: (o: boolean) => void; total: number; methods: CatMethod[]; currency: CurrencyFmt;
  customer: CatCustomer | null; onComplete: (payments: PaymentOut[], chargeToAccount: boolean, receipt: ReceiptChoice) => void; busy: boolean;
  /** v1.5: digital bill settings; shows Paper / WhatsApp / Both. */
  digital?: DigitalReceiptCfg | null;
  /** Other accepted currencies, with rate = units of the displayed (bill) currency per 1 unit; amounts typed in them are converted at that rate. */
  currencies?: CatCurrency[];
  /** Set when the bill is in another currency than the books: its code, its rate to the main currency and the main currency code. */
  bill?: { code: string; rate: number; mainCode: string } | null;
}) {
  const t = usePosT();
  const fx = (code: string) => currencies.find((c) => c.code === code);
  /** Main-currency value of a payment line (foreign amounts converted and rounded like the server does). */
  const mainValue = (l: PayLine) => {
    const c = l.currency ? fx(l.currency) : undefined;
    const n = Number(l.amount) || 0;
    return c ? Math.round(n * c.rate * 10 ** currency.decimals) / 10 ** currency.decimals : n;
  };
  const payable = methods.filter((m) => m.type !== "credit");
  const cash = payable.find((m) => m.type === "cash");
  const [lines, setLines] = React.useState<PayLine[]>([]);
  const [account, setAccount] = React.useState(false);
  const [receipt, setReceipt] = React.useState<ReceiptChoice>({ mode: "paper", phone: "" });
  const [receiptErr, setReceiptErr] = React.useState<string | null>(null);
  const firstInput = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (open) {
      setLines([{ method_id: cash?.id ?? payable[0]?.id, amount: total.toFixed(currency.decimals), reference: "", currency: "" }]);
      setAccount(false);
      setReceipt({ mode: digital?.enabled ? digital.default_receipt : "paper", phone: customer?.phone ?? "" });
      setReceiptErr(null);
      setTimeout(() => firstInput.current?.select(), 50);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const f = (n: number) => formatMoney(n, currency);
  const paid = lines.reduce((a, l) => a + mainValue(l), 0);
  const nonCash = lines.filter((l) => payable.find((m) => m.id === l.method_id)?.type !== "cash").reduce((a, l) => a + mainValue(l), 0);
  const remaining = Math.max(0, Math.round((total - paid) * 1e6) / 1e6);
  const change = Math.max(0, Math.round((paid - total) * 1e6) / 1e6);
  const nonCashOver = nonCash > total + 1e-9;
  const canAccount = !!customer && !customer.is_walk_in;
  const valid = !nonCashOver && (remaining <= 1e-9 || (account && canAccount));
  const quick = React.useMemo(() => {
    // banknote-like steps that fit the size of the bill (works for 12.50 USD and for 7,350 LKR)
    const notes: number[] = [];
    for (let e = -1; e <= 6; e++) for (const m of [1, 2, 5]) notes.push(m * 10 ** e);
    const set = new Set<number>([total]);
    for (const n of notes.filter((x) => x >= total / 40)) { const v = Number((Math.ceil(total / n - 1e-9) * n).toFixed(currency.decimals)); if (v > total) set.add(v); }
    return [...set].sort((a, b) => a - b).slice(0, 5);
  }, [total]);
  const submit = () => {
    if (!valid || busy) return;
    const rErr = receiptChoiceError(receipt, digital);
    if (rErr) { setReceiptErr(rErr); return; }
    const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
    onComplete(lines.filter((l) => Number(l.amount) > 0).map((l) => {
      const n = Number(l.amount);
      const reference = l.reference || null;
      if (!bill) {
        return l.currency
          ? { method_id: l.method_id, amount: mainValue(l), reference, currency_code: l.currency, foreign_amount: n }
          : { method_id: l.method_id, amount: n, reference, currency_code: null };
      }
      // bill in another currency: the server converts every amount itself; "amount" is only an estimate in the main currency
      if (!l.currency) return { method_id: l.method_id, amount: r4(n * bill.rate), reference, currency_code: bill.code, foreign_amount: n };
      if (l.currency === bill.mainCode) return { method_id: l.method_id, amount: n, reference, currency_code: null };
      return { method_id: l.method_id, amount: r4(mainValue(l) * bill.rate), reference, currency_code: l.currency, foreign_amount: n };
    }), account && remaining > 0, digital?.enabled ? receipt : { mode: "paper", phone: "" });
  };
  const single = lines.length === 1;
  const cur = lines[0];
  const curMethod = payable.find((m) => m.id === cur?.method_id);
  const setFirst = (patch: Partial<PayLine>) => setLines((ls) => ls.map((x, j) => (j === 0 ? { ...x, ...patch } : x)));
  const pickMethod = (m: CatMethod) => {
    if (!single) { setLines([{ method_id: m.id, amount: total.toFixed(currency.decimals), reference: "", currency: "" }]); return; }
    // card/wallet/bank cannot give change: fill in the exact amount
    setFirst({ method_id: m.id, ...(m.type !== "cash" ? { amount: total.toFixed(currency.decimals), currency: "" } : {}) });
    setTimeout(() => firstInput.current?.select(), 30);
  };
  const methodSub = (m: CatMethod) => (m.type === "cash" ? "With change" : m.type === "card" ? "Card terminal" : m.type === "wallet" ? "QR / wallet" : m.type === "bank" ? "Bank transfer" : "Exact amount");
  const addSplit = () => setLines((ls) => [...ls.filter((x) => Number(x.amount) > 0), { method_id: (payable.find((m) => m.id !== ls[0]?.method_id) ?? payable[0]).id, amount: remaining > 0 ? remaining.toFixed(currency.decimals) : "0", reference: "", currency: "" }]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title={t("pos.take_payment")} description={customer && !customer.is_walk_in ? customer.name : undefined} size="xl" className="sm:max-w-[920px]" footer={<>
          <Button variant="outline" size="lg" onClick={() => onOpenChange(false)}>{t("pos.back_to_cart")}</Button>
          <Button size="lg" disabled={!valid} loading={busy} onClick={submit} className="min-w-56 bg-gradient-to-r from-orange-500 to-orange-600 text-white hover:from-orange-400 hover:to-orange-600">
            <Check className="h-5 w-5" />{t("pos.complete_sale")} <kbd className="ml-1 rounded bg-black/15 px-1.5 text-xs">Enter</kbd>
          </Button>
        </>}>
          <form onSubmit={(e) => { e.preventDefault(); submit(); }} onKeyDown={(e) => { if (e.key === "F10") { e.preventDefault(); submit(); } }} className="grid gap-5 md:grid-cols-[220px_1fr]">
            {/* methods */}
            <div className="space-y-1.5" role="radiogroup" aria-label="Payment method">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Pay with</p>
              {payable.map((m) => {
                const Icon = methodIcon(m.type);
                const on = single && cur?.method_id === m.id;
                return (
                  <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => pickMethod(m)}
                    className={cn("press flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-150",
                      on ? "border-brand bg-brand-soft shadow-[0_0_0_3px_color-mix(in_srgb,var(--brand)_18%,transparent)]" : "border-line hover:border-line-strong hover:bg-surface-2")}>
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors", on ? "bg-brand text-brand-foreground" : "bg-surface-2 text-muted")}><Icon className="h-[18px] w-[18px]" /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{m.name}</span><span className="block truncate text-[11.5px] text-muted">{methodSub(m)}</span></span>
                  </button>
                );
              })}
              <button type="button" onClick={addSplit} className="press mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-2 text-[13px] font-medium text-muted hover:border-brand hover:text-brand">
                <Plus className="h-4 w-4" />Split payment
              </button>
            </div>

            {/* amounts */}
            <div className="min-w-0">
              <div className="flex items-end justify-between gap-4 rounded-2xl bg-surface-2 px-5 py-4">
                <div><p className="text-[12px] font-medium uppercase tracking-wider text-muted">{t("pos.total_due")}</p><p className="num text-[34px] font-bold leading-tight tracking-tight">{f(total)}</p></div>
                {bill && <p className="pb-1 text-right text-xs text-muted">Bill in {bill.code}</p>}
              </div>

              {single ? (
                <div className="mt-4">
                  <label htmlFor="pay-amt" className="text-[12px] font-medium text-muted">{curMethod?.type === "cash" ? "Cash received" : `${curMethod?.name ?? "Amount"} amount`}</label>
                  <div className="mt-1.5 flex gap-2">
                    {currencies.length > 0 && curMethod?.type === "cash" && (
                      <Select aria-label="Currency" value={cur.currency} className="h-16 w-28 text-base font-semibold" onChange={(e) => {
                        const code = e.target.value; const c = fx(code);
                        const amt = c ? (Math.ceil((total / c.rate) * 10 ** c.decimals) / 10 ** c.decimals).toFixed(c.decimals) : total.toFixed(currency.decimals);
                        setFirst({ currency: code, amount: amt });
                      }}>
                        <option value="">{currency.code}</option>
                        {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                      </Select>
                    )}
                    <Input id="pay-amt" ref={firstInput} aria-label="Amount" type="number" inputMode="decimal" step="any" min={0} value={cur.amount}
                      className="num h-16 flex-1 text-right text-[28px] font-bold tracking-tight" onChange={(e) => setFirst({ amount: e.target.value })} />
                  </div>
                  {curMethod?.type !== "cash" && (
                    <Input aria-label="Reference" placeholder="Reference / approval code (optional)" value={cur.reference} className="mt-2" onChange={(e) => setFirst({ reference: e.target.value })} />
                  )}
                  {curMethod?.type === "cash" && !cur.currency && (
                    <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {quick.map((v, i) => (
                        <button key={v} type="button" onClick={() => setFirst({ amount: v.toFixed(currency.decimals) })}
                          className={cn("press num h-12 rounded-xl border text-[15px] font-semibold transition-colors", Number(cur.amount) === v ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2")}>
                          {i === 0 ? "Exact" : f(v)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-2">
                  {lines.map((l, i) => (
                    <div key={i} className={cn("grid gap-2 animate-pop-in", currencies.length ? "grid-cols-[1fr_5.5rem_8rem_auto] sm:grid-cols-[10rem_1fr_6rem_9rem_auto]" : "grid-cols-[1fr_9rem_auto] sm:grid-cols-[10rem_1fr_9rem_auto]")}>
                      <Select aria-label="Payment method" value={l.method_id} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, method_id: Number(e.target.value) } : x)))}>
                        {payable.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </Select>
                      <Input aria-label="Reference" placeholder="Reference" value={l.reference} className="hidden sm:block" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, reference: e.target.value } : x)))} />
                      {currencies.length > 0 && (
                        <Select aria-label="Currency" value={l.currency} onChange={(e) => {
                          const code = e.target.value; const c = fx(code);
                          const rem = Math.max(0, total - lines.reduce((a, x, j) => a + (j === i ? 0 : mainValue(x)), 0));
                          const amt = c ? (Math.ceil((rem / c.rate) * 10 ** c.decimals) / 10 ** c.decimals).toFixed(c.decimals) : rem.toFixed(currency.decimals);
                          setLines((ls) => ls.map((x, j) => (j === i ? { ...x, currency: code, amount: amt } : x)));
                        }}>
                          <option value="">{currency.code}</option>
                          {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                        </Select>
                      )}
                      <Input ref={i === 0 ? firstInput : undefined} aria-label="Amount" type="number" inputMode="decimal" step="any" min={0} value={l.amount} className="text-right text-base font-semibold"
                        onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                      <Button variant="ghost" size="icon" aria-label="Remove payment" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  ))}
                </div>
              )}
              {lines.some((l) => l.currency) && (
                <ul className="mt-2 space-y-0.5 text-xs text-muted">
                  {lines.filter((l) => l.currency).map((l, i) => { const c = fx(l.currency)!; return <li key={i}>{c.symbol} {Number(l.amount || 0).toFixed(c.decimals)} {c.code} × {c.rate} = <span className="num font-medium text-ink">{f(mainValue(l))}</span>. Change is given in {currency.code}.</li>; })}
                </ul>
              )}
              {nonCashOver && <p className="mt-2 text-sm text-danger" role="alert">Card, wallet and bank payments cannot exceed the total. Only cash can give change.</p>}

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className={cn("rounded-2xl border px-4 py-3 transition-colors duration-200", remaining > 0 ? "border-warning/30 bg-warning-soft" : "border-line bg-surface-2")}>
                  <p className="text-[12px] font-medium text-muted">{t("pos.remaining")}</p>
                  <p className={cn("num text-2xl font-bold", remaining > 0 ? "text-warning" : "text-muted")}>{f(remaining)}</p>
                </div>
                <div className={cn("rounded-2xl border px-4 py-3 transition-colors duration-200", change > 0 ? "border-success/30 bg-success-soft" : "border-line bg-surface-2")}>
                  <p className="text-[12px] font-medium text-muted">{t("pos.change")}</p>
                  <p className={cn("num text-2xl font-bold", change > 0 ? "text-success" : "text-muted")} aria-live="polite">{f(change)}</p>
                </div>
              </div>
              {remaining > 0 && (
                <div className="mt-3 rounded-xl border border-line p-3">
                  {canAccount ? (
                    <Checkbox checked={account} onChange={(e) => setAccount(e.target.checked)}
                      label={<span>Charge the remaining <strong className="num">{f(remaining)}</strong> to {customer!.name}&apos;s account <span className="text-muted">(balance {f(customer!.balance)}, limit {f(customer!.credit_limit)})</span></span>} />
                  ) : (
                    <p className="text-[13px] text-muted">To sell on credit, select a customer account first (F3).</p>
                  )}
                </div>
              )}
              {digital?.enabled && <ReceiptChoiceBar value={receipt} onChange={(v) => { setReceipt(v); setReceiptErr(null); }} cfg={digital} error={receiptErr} />}
            </div>
            <button type="submit" className="hidden" />
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ customer
export function CustomerDialog({ open, onOpenChange, customers, currency, onSelect, canCreate }: {
  open: boolean; onOpenChange: (o: boolean) => void; customers: CatCustomer[]; currency: CurrencyFmt; onSelect: (c: CatCustomer) => void; canCreate: boolean;
}) {
  const [q, setQ] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<Record<string, string>>({});
  React.useEffect(() => { if (open) { setQ(""); setAdding(false); setErr({}); } }, [open]);
  const list = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    return customers.filter((c) => !s || c.name.toLowerCase().includes(s) || (c.phone ?? "").includes(s) || c.code.toLowerCase().includes(s)).slice(0, 50);
  }, [q, customers]);
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const body = { name: fd.get("name"), phone: fd.get("phone"), email: fd.get("email") };
      const r = await api<{ id: number }>("POST", "/api/v1/resources/customers", body);
      const c: CatCustomer = { id: r.id, code: "", name: String(body.name), phone: String(body.phone ?? ""), balance: 0, credit_limit: 0, is_walk_in: false };
      toast.success("Customer added");
      onSelect(c);
    } catch (e2) {
      if (e2 instanceof ApiError) { setErr(e2.fieldErrors()); if (!Object.keys(e2.fieldErrors()).length) toast.error(e2.message); }
    } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title={adding ? "Quick add customer" : "Select customer"} size="md">
          {adding ? (
            <form onSubmit={add} className="space-y-3">
              <Field label="Name" htmlFor="qa-name" error={err.name} required><Input id="qa-name" name="name" autoFocus required /></Field>
              <Field label="Phone" htmlFor="qa-phone" error={err.phone}><Input id="qa-phone" name="phone" inputMode="tel" /></Field>
              <Field label="Email" htmlFor="qa-email" error={err.email}><Input id="qa-email" name="email" type="email" /></Field>
              <div className="flex justify-end gap-2 pt-2"><Button variant="outline" onClick={() => setAdding(false)}>Back</Button><Button type="submit" loading={busy}>Add and select</Button></div>
            </form>
          ) : (
            <>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or code" className="pl-9" aria-label="Search customers" />
                </div>
                {canCreate && <Button variant="outline" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" />New</Button>}
              </div>
              <ul className="mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                {list.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => onSelect(c)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface-2 focus:bg-surface-2 focus:outline-none">
                      <span className="min-w-0"><span className="block truncate font-medium">{c.name}</span><span className="text-xs text-muted">{c.code}{c.phone ? ` · ${c.phone}` : ""}</span></span>
                      {!c.is_walk_in && <span className="text-right text-xs"><span className={cn("num block", c.balance > 0 && "text-warning")}>Bal. {formatMoney(c.balance, currency)}</span>{c.credit_limit > 0 && <span className="text-muted">Limit {formatMoney(c.credit_limit, currency)}</span>}</span>}
                    </button>
                  </li>
                ))}
                {list.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No customers found.</li>}
              </ul>
            </>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ discount
export function DiscountDialog({ open, onOpenChange, initial, onApply, title = "Cart discount", limitPct }: {
  open: boolean; onOpenChange: (o: boolean) => void; title?: string; limitPct: number;
  initial: { type: "percent" | "fixed" | null; value: number; reason: string };
  onApply: (d: { type: "percent" | "fixed" | null; value: number; reason: string }) => void;
}) {
  const [type, setType] = React.useState<"percent" | "fixed">("percent");
  const [value, setValue] = React.useState("");
  const [reason, setReason] = React.useState("");
  React.useEffect(() => { if (open) { setType(initial.type ?? "percent"); setValue(initial.value ? String(initial.value) : ""); setReason(initial.reason); } }, [open, initial]);
  const over = type === "percent" && Number(value) > limitPct;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title={title} size="sm" footer={<>
          <Button variant="outline" onClick={() => { onApply({ type: null, value: 0, reason: "" }); }}>Remove discount</Button>
          <Button onClick={() => onApply({ type: Number(value) > 0 ? type : null, value: Number(value) || 0, reason })}>Apply</Button>
        </>}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onApply({ type: Number(value) > 0 ? type : null, value: Number(value) || 0, reason }); }}>
            <div className="grid grid-cols-2 gap-2">
              {(["percent", "fixed"] as const).map((t) => (
                <button type="button" key={t} onClick={() => setType(t)} className={cn("h-11 rounded-lg border text-sm font-medium", type === t ? "border-brand bg-brand-soft text-brand" : "border-line-strong hover:bg-surface-2")}>
                  {t === "percent" ? "Percentage %" : "Fixed amount"}
                </button>
              ))}
            </div>
            <Field label={type === "percent" ? "Discount %" : "Discount amount"} htmlFor="disc-v" hint={type === "percent" ? `Your limit is ${limitPct}%. Above that a manager must approve.` : undefined}>
              <Input id="disc-v" type="number" step="any" min={0} autoFocus value={value} onChange={(e) => setValue(e.target.value)} className="text-right text-base" />
            </Field>
            {over && <p className="flex items-center gap-1.5 text-[13px] text-warning"><AlertTriangle className="h-4 w-4" />Manager approval will be requested at checkout.</p>}
            <Field label="Reason (optional)" htmlFor="disc-r" hint="Shown on reports and the audit log"><Input id="disc-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Loyal customer, damaged box" /></Field>
            <button type="submit" className="hidden" />
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ line edit
export function LineDialog({ line, onClose, onSave, onRemove, currency }: {
  line: CartLine | null; onClose: () => void; onSave: (l: CartLine) => void; onRemove: () => void; currency: CurrencyFmt;
}) {
  const [qty, setQty] = React.useState("1");
  const [dt, setDt] = React.useState<"percent" | "fixed">("percent");
  const [dv, setDv] = React.useState("");
  React.useEffect(() => { if (line) { setQty(String(line.qty)); setDt(line.discount_type ?? "percent"); setDv(line.discount_value ? String(line.discount_value) : ""); } }, [line]);
  if (!line) return null;
  const q = Number(qty);
  const validQty = q > 0 && (line.allow_decimal || Number.isInteger(q));
  return (
    <Dialog open={!!line} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={line.name} description={`${line.sku} · ${formatMoney(line.price, currency)} each`} size="sm" footer={<>
        <Button variant="outline" onClick={onRemove}><Trash2 className="h-4 w-4 text-danger" />Remove</Button>
        <Button disabled={!validQty} onClick={() => onSave({ ...line, qty: q, discount_type: Number(dv) > 0 ? dt : null, discount_value: Number(dv) || 0 })}>Update line</Button>
      </>}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (validQty) onSave({ ...line, qty: q, discount_type: Number(dv) > 0 ? dt : null, discount_value: Number(dv) || 0 }); }}>
          <Field label={`Quantity${line.unit ? ` (${line.unit})` : ""}`} htmlFor="ln-q" error={!validQty ? (line.allow_decimal ? "Enter a quantity above zero" : "Whole numbers only for this unit") : undefined}>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" aria-label="Decrease" onClick={() => setQty(String(Math.max(line.allow_decimal ? 0.1 : 1, q - 1)))}>−</Button>
              <Input id="ln-q" type="number" step={line.allow_decimal ? "0.001" : "1"} autoFocus value={qty} onChange={(e) => setQty(e.target.value)} className="text-center text-base" />
              <Button variant="outline" size="icon" aria-label="Increase" onClick={() => setQty(String(q + 1))}>+</Button>
            </div>
          </Field>
          <Field label="Line discount" htmlFor="ln-d">
            <div className="flex gap-2">
              <Select aria-label="Discount type" value={dt} onChange={(e) => setDt(e.target.value as "percent" | "fixed")} className="w-36"><option value="percent">%</option><option value="fixed">Amount</option></Select>
              <Input id="ln-d" type="number" step="any" min={0} value={dv} onChange={(e) => setDv(e.target.value)} placeholder="0" />
            </div>
          </Field>
          {line.track_stock && <p className="text-xs text-muted">In stock: {line.stock}</p>}
          <button type="submit" className="hidden" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ approval
export function ApprovalDialog({ reason, onCancel, onApprove }: { reason: string | null; onCancel: () => void; onApprove: (a: { username: string; secret: string }) => void }) {
  const [u, setU] = React.useState("");
  const [s, setS] = React.useState("");
  React.useEffect(() => { if (reason) { setU(""); setS(""); } }, [reason]);
  return (
    <Dialog open={!!reason} onOpenChange={(o) => !o && onCancel()}>
      {reason && (
        <DialogContent title="Manager approval required" description={reason} size="sm" footer={<>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button disabled={!u || !s} onClick={() => onApprove({ username: u, secret: s })}>Approve</Button>
        </>}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (u && s) onApprove({ username: u, secret: s }); }}>
            <Field label="Manager username" htmlFor="ap-u"><Input id="ap-u" autoFocus autoComplete="off" value={u} onChange={(e) => setU(e.target.value)} /></Field>
            <Field label="Password or PIN" htmlFor="ap-s"><Input id="ap-s" type="password" autoComplete="off" value={s} onChange={(e) => setS(e.target.value)} className="text-left" /></Field>
            <p className="text-xs text-muted">The approval is recorded in the audit log with the manager&apos;s name.</p>
            <button type="submit" className="hidden" />
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ open register
export function OpenRegisterDialog({ open, registers, userId, onOpened, currency, onCancel }: { open: boolean; registers: CatRegister[]; userId: number; onOpened: () => void; currency: CurrencyFmt; onCancel?: () => void }) {
  const free = registers.filter((r) => !r.session_id);
  const [reg, setReg] = React.useState<number | "">("");
  const [float, setFloat] = React.useState("0");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open && free[0]) setReg(free[0].id); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  async function go() {
    if (!reg) return;
    setBusy(true);
    try {
      await api("POST", "/api/v1/register-sessions/open", { register_id: reg, opening_float: Number(float) || 0 });
      toast.success("Register opened");
      onOpened();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not open register"); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel?.(); }}>
      {open && (
        <DialogContent title="Open register" description="Count the cash in the drawer and enter it as the opening float." size="sm"
          footer={<>{onCancel
            ? <Button variant="outline" onClick={onCancel}>Cancel</Button>
            : <a href="/pos/home" className="inline-flex h-10 items-center rounded-lg px-4 text-sm hover:bg-surface-2">POS home</a>}<Button disabled={!reg} loading={busy} onClick={go}>Open register</Button></>}>
          {free.length === 0 ? (
            <p className="text-sm text-muted">All registers in this branch are open by other users: {registers.filter((r) => r.session_user_id !== userId).map((r) => `${r.name} (${r.session_user})`).join(", ")}. Ask a manager to add a register or close one.</p>
          ) : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
              <Field label="Register" htmlFor="or-r"><Select id="or-r" value={reg} onChange={(e) => setReg(Number(e.target.value))}>{free.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
              <Field label={`Opening float (${currency.code})`} htmlFor="or-f"><Input id="or-f" type="number" step="any" min={0} value={float} onChange={(e) => setFloat(e.target.value)} autoFocus className="text-right text-base" /></Field>
              <button type="submit" className="hidden" />
            </form>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ held bills
export interface HeldCart { id: number; reference: string; payload: { lines?: CartLine[]; customer_name?: string; total?: number }; created_at: string; user_name: string }
export function HeldDialog({ open, onOpenChange, onRetrieve, currency, tz }: { open: boolean; onOpenChange: (o: boolean) => void; onRetrieve: (h: HeldCart) => void; currency: CurrencyFmt; tz: string }) {
  const [rows, setRows] = React.useState<HeldCart[] | null>(null);
  const load = React.useCallback(() => { setRows(null); api<HeldCart[]>("GET", "/api/v1/pos/held-carts").then(setRows).catch((e) => { toast.error(e.message); setRows([]); }); }, []);
  React.useEffect(() => { if (open) load(); }, [open, load]);
  async function act(h: HeldCart, action: "retrieve" | "cancel") {
    try {
      await api("POST", `/api/v1/pos/held-carts/${h.id}`, { action });
      if (action === "retrieve") onRetrieve(h); else { toast.success("Held bill removed"); load(); }
    } catch (e) { toast.error((e as Error).message); load(); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Held bills" description="Bills held in this branch" size="md">
          {rows === null ? <p className="py-6 text-center text-sm text-muted">Loading…</p> : rows.length === 0 ? <p className="py-6 text-center text-sm text-muted">No held bills.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rows.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{h.reference}</p>
                    <p className="text-xs text-muted">{h.payload.lines?.length ?? 0} items · {formatMoney(h.payload.total ?? 0, currency)} · {h.user_name} · {formatDateTime(h.created_at, tz)}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" aria-label="Remove held bill" onClick={() => act(h, "cancel")}><Trash2 className="h-4 w-4" /></Button>
                    <Button size="sm" onClick={() => act(h, "retrieve")}>Retrieve</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

export function HoldDialog({ open, onOpenChange, onHold }: { open: boolean; onOpenChange: (o: boolean) => void; onHold: (ref: string) => Promise<void> }) {
  const [ref, setRef] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) setRef(""); }, [open]);
  const go = async () => { if (!ref.trim()) return; setBusy(true); try { await onHold(ref.trim()); } finally { setBusy(false); } };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Hold bill" description="Park this sale and serve the next customer." size="sm" footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={!ref.trim()} loading={busy} onClick={go}>Hold</Button></>}>
          <form onSubmit={(e) => { e.preventDefault(); go(); }}>
            <Field label="Reference" htmlFor="hold-ref" hint="Customer name, table or note"><Input id="hold-ref" autoFocus value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ done / receipt
function EmailReceiptInline({ saleId }: { saleId: number }) {
  const t = usePosT();
  const [to, setTo] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "sent">("idle");
  async function send() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) { toast.error("Enter a valid email address."); return; }
    setState("busy");
    try { await api("POST", `/api/v1/sales/${saleId}/email`, { to: to.trim() }); setState("sent"); toast.success("Receipt emailed"); }
    catch (e) { setState("idle"); toast.error(e instanceof ApiError ? e.message : "Could not send."); }
  }
  return (
    <div className="col-span-2 flex gap-2">
      <Input type="email" placeholder={t("pos.email_receipt_to")} aria-label={t("pos.email_receipt_to")} value={to} onChange={(e) => setTo(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); send(); } }} className="h-10" disabled={state === "sent"} />
      <Button variant="outline" loading={state === "busy"} disabled={state === "sent"} onClick={send}><Mail className="h-4 w-4" />{state === "sent" ? "✓" : t("pos.send")}</Button>
    </div>
  );
}

export interface DoneSale {
  id?: number; invoice_no: string; total: number; change: number; balance: number; offline?: boolean; currency?: CurrencyFmt; autoPrinted?: boolean;
  /** v1.5: the customer asked for a digital bill (number typed on the payment screen). */
  digital?: { phone: string; paperless: boolean } | null;
  /** v1.5: phone of the selected customer, offered for the digital bill. */
  customerPhone?: string | null;
  /** v1.6: how it was paid ("Cash", "Card", "Split payment"). */
  method?: string | null;
}

export function DoneDialog({ sale, onClose, currency, canEmail = false, onPrint, printerName, digital = null, billStyle = null, paper = "80mm" }: {
  sale: DoneSale | null; onClose: () => void; currency: CurrencyFmt; canEmail?: boolean; digital?: DigitalReceiptCfg | null;
  /** Prints the receipt on this till's printer (thermal, in the style chosen in the preview) or through the print dialog (A5/A4). */
  onPrint?: (id: number, format: "thermal" | "a5" | "a4", style?: BillStyle) => void | Promise<void>; printerName?: string | null;
  /** v1.7: the receipt style and paper this till prints with (for the bill preview). */
  billStyle?: string | null; paper?: "58mm" | "80mm";
}) {
  const t = usePosT();
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const cur = sale?.currency ?? currency;
  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
      {sale && (
        <DialogContent title={sale.offline ? t("pos.sale_saved_offline") : t("pos.sale_completed")} size={sale.id ? "xl" : "sm"}>
          <div className={cn("grid gap-5", sale.id && "md:grid-cols-[1fr_340px]")}>
            <div className="flex flex-col">
              <div className="text-center">
                <div className={cn("animate-pop-in mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full", sale.offline ? "bg-warning-soft text-warning" : "bg-success-soft text-success")}>
                  {sale.offline ? <RefreshCw className="h-7 w-7" /> : <Check className="h-7 w-7" />}
                </div>
                <p className="text-sm text-muted">{sale.offline ? "Offline receipt" : t("receipt.invoice")} <span className="font-mono font-medium text-ink">{sale.invoice_no}</span></p>
                <p className="num mt-1 text-3xl font-bold">{formatMoney(sale.total, cur)}</p>
                <p className="mt-1 text-[12.5px] text-muted" data-testid="done-meta">{cur.code}{sale.method ? ` · ${sale.method}` : ""}</p>
                {sale.change > 0 && <p className="num animate-pop-in mt-3 rounded-xl bg-brand-soft py-3 text-2xl font-bold text-brand">{t("pos.change")}: {formatMoney(sale.change, cur)}</p>}
                {sale.balance > 0 && <p className="num mt-2 text-sm text-warning">Charged to account: {formatMoney(sale.balance, cur)}</p>}
                {sale.autoPrinted && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 text-[12.5px] font-medium text-success animate-fade-in"><Printer className="h-3.5 w-3.5" />Receipt sent to {printerName ?? "the printer"} automatically</p>}
                {sale.offline && <p className="mt-3 text-[13px] text-muted">It will sync automatically when the connection returns. The final invoice number is assigned on sync.</p>}
              </div>
              {digital && (digital.enabled || digital.sms?.ready) && (digital.ask_after_sale || sale.digital) && (
                <DigitalBillPanel className="mt-4" key={sale.invoice_no} saleId={sale.id ?? null} cfg={digital} initialPhone={sale.digital?.phone ?? sale.customerPhone ?? ""} autoSend={!!sale.digital} />
              )}
              <div className="mt-5 grid grid-cols-2 gap-2">
                {sale.id && onPrint && <Button variant="outline" className="col-span-2 md:hidden" onClick={() => setPreviewOpen(true)} data-testid="open-bill-preview"><Eye className="h-4 w-4" />Bill preview</Button>}
                {sale.id && onPrint && <Button variant="outline" className="col-span-2" onClick={() => onPrint(sale.id!, "thermal")}><Printer className="h-4 w-4" />{t("pos.receipt")}{printerName ? <span className="truncate text-xs text-muted">· {printerName}</span> : null}<kbd className="ml-auto rounded border border-line px-1 text-[10px] text-muted">Ctrl+P</kbd></Button>}
                {sale.id && onPrint && <Button variant="outline" onClick={() => onPrint(sale.id!, "a5")}><FileText className="h-4 w-4" />A5</Button>}
                {sale.id && onPrint && <Button variant="outline" onClick={() => onPrint(sale.id!, "a4")}><FileText className="h-4 w-4" />{t("pos.a4_invoice")}</Button>}
                {sale.id && <InvoiceActions className="col-span-2" saleId={sale.id} invoiceNo={sale.invoice_no} />}
                {sale.id && canEmail && <EmailReceiptInline saleId={sale.id} />}
                <Button autoFocus={!sale.digital} size="lg" className="col-span-2 mt-auto" onClick={onClose}>{t("pos.new_sale")} <kbd className="ml-1 rounded bg-white/20 px-1.5 text-xs">Enter</kbd></Button>
              </div>
            </div>
            {sale.id && onPrint && (
              <div className="hidden md:block">
                <p className="mb-1.5 text-xs font-medium text-muted">Bill preview</p>
                <BillPreview variant="panel" sale={{ id: sale.id, invoice_no: sale.invoice_no }} onClose={onClose} closeLabel="New sale"
                  onPrint={onPrint} defaultStyle={billStyle} paper={paper} printerName={printerName} />
              </div>
            )}
          </div>
        </DialogContent>
      )}
      {sale?.id && onPrint && (
        <BillPreviewDialog sale={previewOpen ? { id: sale.id, invoice_no: sale.invoice_no } : null} onClose={() => setPreviewOpen(false)}
          onPrint={onPrint} defaultStyle={billStyle} paper={paper} printerName={printerName} />
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ sync
export function SyncDialog({ open, onOpenChange, queue, onSync, onDiscard, currency, tz }: {
  open: boolean; onOpenChange: (o: boolean) => void; queue: QueuedSale[]; onSync: () => void; onDiscard: (id: string) => void; currency: CurrencyFmt; tz: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Offline sales" description="Sales made while offline are uploaded automatically, in order." size="md" footer={<Button onClick={onSync}><RefreshCw className="h-4 w-4" />Sync now</Button>}>
          {queue.length === 0 ? <p className="py-6 text-center text-sm text-muted">Everything is synced.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {queue.map((q) => (
                <li key={q.client_uuid} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-mono font-medium">{q.offline_receipt_no}</p>
                    <p className="text-xs text-muted">{formatDateTime(q.created_at, tz)} · {formatMoney(q.total, currency)} · {q.attempts} attempts</p>
                    {q.last_error && <p className="text-xs text-danger">{q.last_error}</p>}
                  </div>
                  {q.failed ? (
                    <div className="flex items-center gap-2"><Badge tone="danger">Needs review</Badge><Button size="sm" variant="ghost" onClick={() => onDiscard(q.client_uuid)}>Discard</Button></div>
                  ) : <Badge tone="warning">Pending</Badge>}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ cash in/out
export function CashDialog({ open, onOpenChange, sessionId }: { open: boolean; onOpenChange: (o: boolean) => void; sessionId: number | null }) {
  const [type, setType] = React.useState<"in" | "out">("out");
  const [amount, setAmount] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setAmount(""); setReason(""); } }, [open]);
  async function go() {
    setBusy(true);
    try {
      await api("POST", `/api/v1/register-sessions/${sessionId}/cash-movements`, { type, amount: Number(amount), reason });
      toast.success(type === "in" ? "Cash in recorded" : "Cash out recorded");
      onOpenChange(false);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Cash in / out" size="sm" footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button loading={busy} disabled={!(Number(amount) > 0) || reason.trim().length < 2} onClick={go}>Record</Button></>}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {(["in", "out"] as const).map((t) => (
                <button key={t} type="button" onClick={() => setType(t)} className={cn("h-11 rounded-lg border text-sm font-medium", type === t ? "border-brand bg-brand-soft text-brand" : "border-line-strong hover:bg-surface-2")}>{t === "in" ? "Cash in (pay-in)" : "Cash out (pay-out)"}</button>
              ))}
            </div>
            <Field label="Amount" htmlFor="cm-a"><Input id="cm-a" type="number" step="any" min={0} autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Reason" htmlFor="cm-r"><Textarea id="cm-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Change from bank, supplier delivery paid in cash" /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

export const SHORTCUTS: [string, string][] = [
  ["F1 or ?", "Show this help"], ["F2", "Search / scan products"], ["F3", "Select customer"], ["F4", "Cart discount"],
  ["F6", "Hold bill"], ["F7", "Held bills"], ["Alt+1 … Alt+4", "Switch between open bills"], ["Alt+N", "New parallel bill"], ["F8", "Return / refund"], ["F9", "Payment"], ["F10", "Complete sale (in payment)"],
  ["+ / −", "Change quantity of last line"], ["Del", "Remove last line"], ["Ctrl+P", "Reprint last receipt"], ["Esc", "Close dialog"],
];
