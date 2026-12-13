"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, Crown } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { formatMoney, type CurrencyFmt } from "@/lib/format";
import { api, ApiError } from "@/lib/api-client";

interface Cur { code: string; name: string; symbol: string; decimals: number; rate: number; symbol_position: "before" | "after"; is_active: boolean }

export function MainCurrencyCard({ main, mainFmt, currencies, locked, canEdit }: {
  main: string; mainFmt: CurrencyFmt; currencies: Cur[]; locked: boolean; canEdit: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState(currencies[0]?.code ?? "");
  const [convert, setConvert] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [amount, setAmount] = React.useState("100");
  const [from, setFrom] = React.useState(currencies.find((c) => c.is_active)?.code ?? currencies[0]?.code ?? main);
  const fmtOf = (c: Cur): CurrencyFmt => ({ ...mainFmt, code: c.code, symbol: c.symbol, decimals: c.decimals, symbol_position: c.symbol_position });
  const src = currencies.find((c) => c.code === from);
  const inMain = src ? Number(amount || 0) * src.rate : Number(amount || 0);
  async function change() {
    setBusy(true);
    try {
      const r = await api<{ converted?: number }>("POST", `/api/v1/currencies/${code}/main`, { convert_prices: convert });
      toast.success(`${code} is now the main currency${r.converted ? `; ${r.converted} product prices converted` : ""}`);
      setOpen(false);
      router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not change the main currency."); }
    finally { setBusy(false); }
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Main currency" description="Your books, stock values and reports are kept in this currency." />
        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white"><Crown className="h-6 w-6" /></span>
            <div>
              <p className="text-lg font-semibold">{main}</p>
              <p className="num text-[13px] text-muted">Example: {formatMoney(1250.5, mainFmt)}</p>
            </div>
          </div>
          {canEdit && <Button variant="outline" onClick={() => setOpen(true)} disabled={!currencies.length}>Change main currency</Button>}
        </div>
        {locked && <p className="border-t border-line px-5 py-3 text-[13px] text-muted">Transactions exist, so the main currency is fixed. Customers can still be billed and pay in any active currency below.</p>}
      </Card>
      <Card>
        <CardHeader title="Quick converter" description="Uses the rates below." />
        <div className="grid grid-cols-[1fr_auto] items-end gap-3 p-5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount" htmlFor="conv-amount"><Input id="conv-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Currency" htmlFor="conv-from">
              <Select id="conv-from" value={from} onChange={(e) => setFrom(e.target.value)}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</Select>
            </Field>
          </div>
          <ArrowRightLeft className="mb-3 h-5 w-5 text-muted" aria-hidden />
          <p className="num col-span-2 rounded-lg bg-surface-2 px-4 py-3 text-lg font-semibold" aria-live="polite">
            {src ? formatMoney(Number(amount || 0), fmtOf(src)) : amount} = {formatMoney(inMain, mainFmt)}
          </p>
        </div>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Change main currency" description="Allowed only before the first transaction. Stored amounts are not re-valued."
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={change} loading={busy} disabled={locked}>Make {code} main</Button></>}>
          <div className="grid gap-4">
            {locked && <p className="rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning">This database already has transactions, so the main currency cannot be changed. Install a fresh database to start in another currency.</p>}
            <Field label="New main currency" htmlFor="new-main">
              <Select id="new-main" value={code} onChange={(e) => setCode(e.target.value)}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</Select>
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={convert} onChange={(e) => setConvert(e.target.checked)} className="mt-0.5 h-4 w-4" />
              <span>Convert product prices, costs and customer credit limits at today&apos;s rate<span className="block text-[13px] text-muted">Untick if you already entered prices in {code}.</span></span>
            </label>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
