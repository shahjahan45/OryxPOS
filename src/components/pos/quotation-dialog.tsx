"use client";
import * as React from "react";
import { toast } from "sonner";
import { FileText, Printer, Search, FolderOpen } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { priceAt, type Cart, type CartLine, type CatCustomer } from "./types";

/** What the till needs from GET /api/v1/quotations/{id}. */
interface QuoteForTill {
  id: number; quote_no: string; status: string; branch_id: number; customer_id: number | null; customer_name: string | null; customer_phone: string | null;
  price_level_id: number | null; cart_discount_type: "percent" | "fixed" | null; cart_discount_value: string | number; grand_total: string | number; note: string | null; expired: boolean;
  items: { product_id: number; name: string; sku: string | null; qty: number; unit_price: number; discount_type: "percent" | "fixed" | null; discount_value: number; tax_rate: number;
    base_price: number; track_stock: boolean; unit: string; allow_decimal: boolean; stock: number; available: boolean; level_prices: Record<string, number> | null }[];
}
interface QuoteRow { id: number; quote_no: string; status: string; customer_name: string | null; grand_total: string; valid_until: string | null; lines: number }

/**
 * v1.7: loads a quotation into a till cart (main currency). Lines are priced at today's price for the quotation's level, so a
 * price that changed since the offer is reported; products no longer for sale are left out.
 */
export async function loadQuoteCart(id: number, branchId: number | null): Promise<{ cart: Cart; notes: string[] }> {
  const q = await api<QuoteForTill>("GET", `/api/v1/quotations/${id}`);
  if (q.status === "converted") throw new Error(`${q.quote_no} is already billed.`);
  if (q.status === "cancelled") throw new Error(`${q.quote_no} is cancelled. Reopen it first.`);
  if (branchId && q.branch_id !== branchId) throw new Error(`${q.quote_no} belongs to another branch.`);
  const notes: string[] = [];
  const skipped = q.items.filter((i) => !i.available);
  if (skipped.length) notes.push(`Not for sale any more, left out: ${skipped.map((i) => i.name).join(", ")}.`);
  const lines: CartLine[] = q.items.filter((i) => i.available).map((i) => {
    const l = { product_id: i.product_id, name: i.name, sku: i.sku ?? "", price: i.base_price, base_price: i.base_price, level_prices: i.level_prices, tax_rate: Number(i.tax_rate), qty: Number(i.qty),
      unit: i.unit, allow_decimal: i.allow_decimal, discount_type: i.discount_type, discount_value: Number(i.discount_value), track_stock: i.track_stock, stock: Number(i.stock) };
    return { ...l, price: priceAt(l, q.price_level_id) };
  });
  const changed = q.items.filter((i) => i.available && Math.abs(priceAt({ price: i.base_price, base_price: i.base_price, level_prices: i.level_prices }, q.price_level_id) - Number(i.unit_price)) > 0.0001);
  if (changed.length) notes.push(`Price changed since the quotation for ${changed.length} item${changed.length === 1 ? "" : "s"}; the bill uses today's price.`);
  if (q.expired) notes.push("This quotation is past its valid date.");
  const cart: Cart = {
    lines, customer_id: q.customer_id, salesperson_id: null, cart_discount_type: q.cart_discount_type, cart_discount_value: Number(q.cart_discount_value ?? 0),
    discount_reason: q.cart_discount_type ? `Quotation ${q.quote_no}` : "", note: q.note ?? "", currency_code: null, price_level_id: q.price_level_id,
    quotation_id: q.id, quotation_no: q.quote_no,
  };
  return { cart, notes };
}

/** Removes ?quote= from the address bar once it is loaded, so a refresh does not load it again. */
export function quoteParam(): number | null {
  if (typeof window === "undefined") return null;
  const u = new URL(window.location.href);
  const v = Number(u.searchParams.get("quote"));
  if (!u.searchParams.has("quote")) return null;
  u.searchParams.delete("quote");
  window.history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
  return Number.isInteger(v) && v > 0 ? v : null;
}

/**
 * v1.7: "Quotation" on the till: save the current bill as a price offer (no stock or money moves), or open a saved one into a bill.
 */
export function QuotationDialog({ open, onOpenChange, cart, customer, canSave, foreignCurrency, onSaved, onOpenQuote, money }: {
  open: boolean; onOpenChange: (o: boolean) => void; cart: Cart; customer: CatCustomer | null; canSave: boolean; foreignCurrency: boolean;
  onSaved: () => void; onOpenQuote: (id: number) => void; money: (v: number) => string;
}) {
  const walkIn = !customer || customer.is_walk_in;
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [days, setDays] = React.useState("14");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [saved, setSaved] = React.useState<{ id: number; quote_no: string; grand_total: number } | null>(null);
  const [search, setSearch] = React.useState("");
  const [rows, setRows] = React.useState<QuoteRow[] | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setName(walkIn ? "" : customer?.name ?? ""); setPhone(walkIn ? "" : customer?.phone ?? ""); setDays("14"); setNote(cart.note ?? ""); setSaved(null); setSearch(""); setRows(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const canSaveNow = canSave && cart.lines.length > 0 && !foreignCurrency && !cart.quotation_id;
  async function save() {
    setBusy(true);
    try {
      const r = await api<{ id: number; quote_no: string; grand_total: number }>("POST", "/api/v1/quotations", {
        customer_id: walkIn ? null : customer?.id, customer_name: name.trim() || null, customer_phone: phone.trim() || null, price_level_id: cart.price_level_id ?? null,
        valid_days: Number(days) || 14, note: note.trim() || null,
        lines: cart.lines.map((l) => ({ product_id: l.product_id, qty: l.qty, discount_type: l.discount_type, discount_value: l.discount_value })),
        cart_discount_type: cart.cart_discount_type, cart_discount_value: cart.cart_discount_value,
      });
      setSaved(r);
      onSaved();
      toast.success(`Quotation ${r.quote_no} saved`);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save the quotation."); } finally { setBusy(false); }
  }
  async function find(e?: React.FormEvent) {
    e?.preventDefault();
    try {
      const r = await api<{ rows: QuoteRow[] }>("GET", `/api/v1/quotations?per=8${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`);
      setRows(r.rows.filter((q) => q.status === "open" || q.status === "accepted"));
    } catch (err) { toast.error((err as Error).message); }
  }
  React.useEffect(() => { if (open && !canSaveNow) void find(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Quotation" description="A price offer for the customer. Nothing leaves stock until it is billed." size="md"
          footer={saved ? <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Done</Button>
            <a href={`/print/quotations/${saved.id}`} target="_blank" rel="noopener"><Button><Printer className="h-4 w-4" />Print quotation</Button></a>
          </> : canSaveNow ? <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button loading={busy} onClick={save} data-testid="quote-save"><FileText className="h-4 w-4" />Save quotation</Button>
          </> : undefined}>
          {saved ? (
            <div className="rounded-xl border border-success/30 bg-success-soft p-4 text-center" data-testid="quote-saved">
              <p className="text-sm text-success">Quotation saved</p>
              <p className="mt-1 font-mono text-xl font-bold text-ink">{saved.quote_no}</p>
              <p className="num text-sm text-muted">{money(Number(saved.grand_total))}</p>
              <p className="mt-2 text-xs text-muted">The bill was cleared. Open the quotation here or from Sales &gt; Quotations when the customer is ready.</p>
            </div>
          ) : (
            <div className="space-y-5">
              {canSaveNow ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Customer name" htmlFor="q-name"><Input id="q-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={walkIn ? "Optional" : undefined} autoFocus /></Field>
                  <Field label="Mobile" htmlFor="q-phone"><Input id="q-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Optional" /></Field>
                  <Field label="Valid for (days)" htmlFor="q-days"><Input id="q-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
                  <div className="flex items-end pb-2 text-sm text-muted">{cart.lines.length} line{cart.lines.length === 1 ? "" : "s"} on this bill</div>
                  <Field label="Note" htmlFor="q-note" className="sm:col-span-2"><Textarea id="q-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Printed on the quotation" /></Field>
                </div>
              ) : (
                <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-muted">
                  {!canSave ? "You can open quotations, but not save new ones." : cart.quotation_id ? `This bill is quotation ${cart.quotation_no}. Pay it to make the sale.` : foreignCurrency ? "Quotations are in the main currency. Switch the bill to the main currency to save one." : "Add items to the bill to save it as a quotation."}
                </p>
              )}
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><FolderOpen className="h-4 w-4 text-muted" />Open a saved quotation</p>
                <form onSubmit={find} className="flex gap-2">
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Quotation no., customer or mobile" aria-label="Find quotation" data-testid="quote-search" />
                  <Button type="submit" variant="outline"><Search className="h-4 w-4" />Find</Button>
                </form>
                {rows && (rows.length === 0 ? <p className="mt-2 text-sm text-muted">No open quotations found.</p> : (
                  <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => onOpenQuote(r.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2" data-testid="quote-open">
                          <span className="font-mono font-medium text-brand">{r.quote_no}</span>
                          <span className="min-w-0 flex-1 truncate text-muted">{r.customer_name || "No name"} · {r.lines} line{r.lines === 1 ? "" : "s"}</span>
                          <span className="num font-semibold">{money(Number(r.grand_total))}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

/**
 * A loaded quotation is in the main currency; tills bill in the branch currency. Converts the fixed discounts (and, on the
 * Supermarket POS where line prices are kept in the bill currency, the prices too).
 */
export function quoteInCurrency(c: Cart, cur: { code: string; rate: number; decimals: number } | null, pricesInBillCurrency: boolean): Cart {
  if (!cur) return c;
  const conv = (v: number) => Number((v / cur.rate).toFixed(cur.decimals));
  return {
    ...c, currency_code: cur.code,
    lines: c.lines.map((l) => ({ ...l, price: pricesInBillCurrency ? conv(l.price) : l.price, discount_value: l.discount_type === "fixed" ? conv(l.discount_value) : l.discount_value })),
    cart_discount_value: c.cart_discount_type === "fixed" ? conv(c.cart_discount_value) : c.cart_discount_value,
  };
}
