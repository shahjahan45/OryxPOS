"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImagePlus, Trash2, RotateCcw, Save, Printer, LayoutTemplate, Type, ListChecks, Image as ImageIcon, Settings2, Receipt, FileText, Megaphone, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Field, Checkbox } from "@/components/ui/input";
import { ReceiptDocument, type ReceiptFormat } from "@/components/receipt/receipt-document";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { DESIGN_DEFAULTS, type ReceiptData, type ReceiptDesign } from "@/lib/receipt/types";
import { browserPrint } from "@/components/receipt/printing";
import { LABEL_KEYS } from "./label-keys";

type Tab = "template" | "header" | "promo" | "content" | "text" | "printing";
const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: "template", label: "Template", icon: LayoutTemplate },
  { id: "header", label: "Logo & header", icon: ImageIcon },
  { id: "promo", label: "Promotion", icon: Megaphone },
  { id: "content", label: "Fields", icon: ListChecks },
  { id: "text", label: "Text & labels", icon: Type },
  { id: "printing", label: "Printing", icon: Settings2 },
];

const PREVIEWS: { id: string; label: string; format: ReceiptFormat; paper?: "58mm" | "80mm"; icon: React.ElementType }[] = [
  { id: "t80", label: "80 mm", format: "thermal", paper: "80mm", icon: Receipt },
  { id: "t58", label: "58 mm", format: "thermal", paper: "58mm", icon: Receipt },
  { id: "a5", label: "A5", format: "a5", icon: FileText },
  { id: "a4", label: "A4", format: "a4", icon: FileText },
];

const FIELD_GROUPS: { title: string; items: [keyof ReceiptDesign, string][] }[] = [
  { title: "Business & branch", items: [["show_business_name", "Business name"], ["show_branch", "Branch name"], ["show_address", "Address"], ["show_phone", "Phone"], ["show_email", "Email"], ["show_tax_number", "Tax / VAT number"]] },
  { title: "Bill details", items: [["show_cashier", "Cashier"], ["show_register", "Till / register"], ["show_salesperson", "Salesperson"], ["show_customer", "Customer"]] },
  { title: "Items", items: [["show_sku", "Item code (SKU)"], ["show_item_discount", "Item discounts"], ["show_item_count", "Number of items"], ["show_savings", "“You saved” line"]] },
  { title: "Totals & extras", items: [["show_tax_breakdown", "Tax breakdown"], ["show_amount_in_words", "Amount in words (A4/A5)"], ["show_barcode", "Invoice barcode (fast returns)"], ["show_qr", "QR code"], ["show_signature", "Signature lines (A4/A5)"]] },
];

export function BillDesigner({ initial, sample, logoUrl, labelDefaults, labelOverrides, locale, canEdit }: {
  initial: ReceiptDesign; sample: ReceiptData; logoUrl: string; labelDefaults: Record<string, string>; labelOverrides: Record<string, string>;
  locale: { language: string; direction: "ltr" | "rtl"; overrides: Record<string, string> }; canEdit: boolean;
}) {
  const router = useRouter();
  const [d, setD] = React.useState<ReceiptDesign>({ ...DESIGN_DEFAULTS, ...initial });
  const [labels, setLabels] = React.useState<Record<string, string>>(labelOverrides);
  const [logo, setLogo] = React.useState(logoUrl);
  const [tab, setTab] = React.useState<Tab>("template");
  const [preview, setPreview] = React.useState(initial.pos_format === "thermal" ? (initial.paper === "58mm" ? "t58" : "t80") : initial.pos_format);
  const [saving, setSaving] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [saved, setSaved] = React.useState(() => JSON.stringify({ d: { ...DESIGN_DEFAULTS, ...initial }, labels: labelOverrides }));
  const dirty = JSON.stringify({ d, labels }) !== saved;
  const set = <K extends keyof ReceiptDesign>(k: K, v: ReceiptDesign[K]) => setD((x) => ({ ...x, [k]: v }));

  React.useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const pv = PREVIEWS.find((p) => p.id === preview) ?? PREVIEWS[0];
  const data: ReceiptData = React.useMemo(() => {
    const merged = { ...sample.labels };
    for (const [k, v] of Object.entries(labels)) if (v.trim()) merged[k] = v;
    return { ...sample, business: { ...sample.business, logo_url: logo }, labels: merged };
  }, [sample, labels, logo]);
  const design: ReceiptDesign = pv.paper ? { ...d, paper: pv.paper } : d;

  const save = async () => {
    setSaving(true);
    try {
      await api("PUT", "/api/v1/settings/receipt", d);
      const overrides = { ...locale.overrides };
      for (const k of LABEL_KEYS) {
        const v = (labels[k] ?? "").trim();
        if (v && v !== labelDefaults[k]) overrides[k] = v; else delete overrides[k];
      }
      if (JSON.stringify(overrides) !== JSON.stringify(locale.overrides)) await api("PUT", "/api/v1/settings/locale", { ...locale, overrides });
      setSaved(JSON.stringify({ d, labels }));
      toast.success("Bill design saved. New and reprinted bills use it.");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save the bill design");
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return toast.error("Choose a PNG, JPG, WebP or GIF image.");
    if (file.size > 1024 * 1024) return toast.error("The image is larger than 1 MB. Make it smaller and try again.");
    setUploading(true);
    try {
      const data_url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
      const out = await api<{ logo_url: string }>("POST", "/api/v1/branding/logo", { data_url });
      setLogo(out.logo_url);
      set("show_logo", true);
      toast.success("Logo uploaded");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };
  const removeLogo = async () => {
    try { await api("DELETE", "/api/v1/branding/logo"); setLogo(""); toast.success("Logo removed"); } catch (e) { toast.error((e as Error).message); }
  };

  const disabled = !canEdit;
  const chk = (k: keyof ReceiptDesign, l: string) => (
    <Checkbox key={k} label={l} checked={!!d[k]} disabled={disabled} onChange={(e) => set(k, e.target.checked as never)} />
  );
  const choice = <K extends keyof ReceiptDesign>(k: K, opts: { v: ReceiptDesign[K]; l: string; sub?: string }[]) => (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2" role="radiogroup">
      {opts.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={d[k] === o.v} disabled={disabled} onClick={() => set(k, o.v)}
          className={cn("press lift rounded-xl border p-3 text-left text-sm transition-colors", d[k] === o.v ? "border-brand bg-brand-soft ring-2 ring-brand/20" : "border-line hover:border-line-strong")}>
          <span className="block font-medium">{o.l}</span>
          {o.sub && <span className="mt-0.5 block text-xs text-muted">{o.sub}</span>}
        </button>
      ))}
    </div>
  );

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,520px)]">
      <Card className="overflow-hidden">
        <div role="tablist" aria-label="Bill designer sections" className="scroll-thin flex gap-1 overflow-x-auto border-b border-line px-3 pt-3">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={cn("relative inline-flex h-10 shrink-0 items-center gap-2 rounded-t-lg px-3 text-sm font-medium text-muted transition-colors hover:text-ink", tab === t.id && "text-brand after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand")}>
              <t.icon className="h-4 w-4" aria-hidden />{t.label}
            </button>
          ))}
        </div>
        <div key={tab} role="tabpanel" className="animate-fade-in grid gap-5 p-5">
          {tab === "template" && (<>
            <Section title="Receipt (thermal) style">
              {choice("thermal_template", [{ v: "elegant", l: "Elegant", sub: "Big logo, rounded total, coupon" }, { v: "classic", l: "Classic", sub: "Columns, clear totals" }, { v: "compact", l: "Compact", sub: "Saves paper" }, { v: "modern", l: "Modern", sub: "Bold total band" }])}
            </Section>
            <Section title="Invoice (A4 / A5) style">
              {choice("invoice_template", [{ v: "standard", l: "Standard", sub: "Classic tax invoice" }, { v: "modern", l: "Modern", sub: "Coloured header" }])}
            </Section>
            <Section title="What the POS prints after a sale">
              {choice("pos_format", [{ v: "thermal", l: "Receipt", sub: "58/80 mm roll" }, { v: "a5", l: "A5 invoice" }, { v: "a4", l: "A4 invoice" }])}
            </Section>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Receipt paper width" htmlFor="paper"><Select id="paper" value={d.paper} disabled={disabled} onChange={(e) => { set("paper", e.target.value as "58mm" | "80mm"); if (pv.format === "thermal") setPreview(e.target.value === "58mm" ? "t58" : "t80"); }}><option value="80mm">80 mm</option><option value="58mm">58 mm</option></Select></Field>
              <Field label="Font" htmlFor="font"><Select id="font" value={d.font_family} disabled={disabled} onChange={(e) => set("font_family", e.target.value as "mono" | "sans")}><option value="mono">Receipt (monospace)</option><option value="sans">Clean (sans-serif)</option></Select></Field>
              <Field label={`Font size: ${d.font_size}px`} htmlFor="fs"><input id="fs" type="range" min={9} max={16} value={d.font_size} disabled={disabled} onChange={(e) => set("font_size", Number(e.target.value))} className="w-full accent-[var(--brand)]" /></Field>
              <Field label={`Side margins: ${d.margin_mm} mm`} htmlFor="mg"><input id="mg" type="range" min={0} max={8} step={0.5} value={d.margin_mm} disabled={disabled} onChange={(e) => set("margin_mm", Number(e.target.value))} className="w-full accent-[var(--brand)]" /></Field>
              <Field label="Header alignment" htmlFor="al"><Select id="al" value={d.header_align} disabled={disabled} onChange={(e) => set("header_align", e.target.value as "center" | "left")}><option value="center">Centre</option><option value="left">Left</option></Select></Field>
              <Field label="Line spacing" htmlFor="ls"><Select id="ls" value={d.line_spacing} disabled={disabled} onChange={(e) => set("line_spacing", e.target.value as ReceiptDesign["line_spacing"])}><option value="compact">Compact</option><option value="normal">Normal</option><option value="relaxed">Relaxed</option></Select></Field>
            </div>
          </>)}

          {tab === "header" && (<>
            <Section title="Logo">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex h-20 w-40 items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface-2 p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {logo ? <img src={logo} alt="Current logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">No logo</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className={cn("press inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-ctl)] bg-brand px-4 text-sm font-medium text-brand-foreground hover:bg-brand-hover", (disabled || uploading) && "pointer-events-none opacity-50")}>
                    <ImagePlus className="h-4 w-4" />{uploading ? "Uploading…" : logo ? "Replace logo" : "Upload logo"}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={disabled || uploading} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  {logo && <Button variant="outline" disabled={disabled} onClick={removeLogo}><Trash2 className="h-4 w-4" />Remove</Button>}
                </div>
              </div>
              <p className="text-xs text-muted">PNG or JPG up to 1 MB. A black-and-white logo prints best on thermal paper. The logo is saved immediately.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {chk("show_logo", "Print the logo")}
                <Field label={`Logo width: ${d.logo_width_pct}%`} htmlFor="lw"><input id="lw" type="range" min={20} max={100} step={5} value={d.logo_width_pct} disabled={disabled} onChange={(e) => set("logo_width_pct", Number(e.target.value))} className="w-full accent-[var(--brand)]" /></Field>
              </div>
            </Section>
            <Section title="Header">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Receipt title" htmlFor="tt" hint="e.g. SALES RECEIPT. Empty = no title."><Input id="tt" maxLength={40} value={d.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} /></Field>
                <Field label="Invoice title (A4/A5)" htmlFor="it" hint="Empty = TAX INVOICE"><Input id="it" maxLength={40} value={d.invoice_title} disabled={disabled} onChange={(e) => set("invoice_title", e.target.value)} /></Field>
                <Field label="Header text" htmlFor="ht" hint="Printed under the business details on every bill." className="sm:col-span-2"><Textarea id="ht" maxLength={300} value={d.header_text} disabled={disabled} onChange={(e) => set("header_text", e.target.value)} /></Field>
              </div>
              <p className="text-xs text-muted">Business name, address and tax number come from Settings &gt; Business; branch address, phone and branch header/footer from Settings &gt; Branches.</p>
            </Section>
          </>)}

          {tab === "promo" && (<>
            <Section title="Promotion under the barcode" hint="An offer, coupon or event printed on every receipt, under the barcode and QR code.">
              {chk("show_promo", "Print a promotion on the receipt")}
              <div className={cn("grid gap-4 transition-opacity sm:grid-cols-2", !d.show_promo && "opacity-60")}>
                <Field label="Headline" htmlFor="pt" hint="Short and bold, e.g. 10% OFF YOUR NEXT VISIT"><Input id="pt" maxLength={40} value={d.promo_title} disabled={disabled} onChange={(e) => set("promo_title", e.target.value)} /></Field>
                <Field label="Style" htmlFor="ps">
                  <Select id="ps" value={d.promo_style} disabled={disabled} onChange={(e) => set("promo_style", e.target.value as ReceiptDesign["promo_style"])}>
                    <option value="coupon">Coupon (dashed box with scissors)</option><option value="inverted">Banner (black headline)</option><option value="plain">Plain text</option>
                  </Select>
                </Field>
                <Field label="Details" htmlFor="px" hint="e.g. Show this receipt before 31 Dec. Code: THANKYOU10" className="sm:col-span-2"><Textarea id="px" maxLength={300} rows={3} value={d.promo_text} disabled={disabled} onChange={(e) => set("promo_text", e.target.value)} /></Field>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs text-muted"><Sparkles className="h-3.5 w-3.5" />Ideas:</span>
                {[
                  ["10% OFF YOUR NEXT VISIT", "Bring this receipt within 30 days.\nNot valid with other offers."],
                  ["JOIN OUR LOYALTY CLUB", "Earn points on every purchase.\nAsk the cashier to sign up."],
                  ["WEEKEND SALE", "Up to 30% off selected items\nevery Friday and Saturday."],
                  ["FREE HOME DELIVERY", "On orders above 100. Call or WhatsApp us."],
                ].map(([t1, t2]) => (
                  <button key={t1} type="button" disabled={disabled} onClick={() => setD((x) => ({ ...x, show_promo: true, promo_title: t1, promo_text: t2 }))}
                    className="press rounded-full border border-line px-2.5 py-1 text-[12px] hover:border-brand/40 hover:text-brand">{t1.charAt(0) + t1.slice(1).toLowerCase()}</button>
                ))}
              </div>
            </Section>
            <Section title="Social media / website line" hint="One line at the very bottom of every bill.">
              <Field label="Text" htmlFor="so" hint="e.g. @mystore · www.mystore.com · WhatsApp +974 5555 0000"><Input id="so" maxLength={120} value={d.social_text} disabled={disabled} onChange={(e) => set("social_text", e.target.value)} /></Field>
            </Section>
          </>)}

          {tab === "content" && (
            <div className="grid gap-5 sm:grid-cols-2">
              {FIELD_GROUPS.map((g) => (
                <Section key={g.title} title={g.title}><div className="grid">{g.items.map(([k, l]) => chk(k, l))}</div></Section>
              ))}
              {d.show_qr && (
                <Field label="QR code content" htmlFor="qr" hint="Text or a link. {invoice}, {total} and {date} are replaced. Empty = invoice number." className="sm:col-span-2">
                  <Input id="qr" maxLength={300} value={d.qr_text} disabled={disabled} onChange={(e) => set("qr_text", e.target.value)} placeholder="https://example.com/receipt/{invoice}" />
                </Field>
              )}
            </div>
          )}

          {tab === "text" && (<>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Footer text" htmlFor="ft" hint="e.g. Thank you for shopping with us!"><Textarea id="ft" maxLength={300} value={d.footer_text} disabled={disabled} onChange={(e) => set("footer_text", e.target.value)} /></Field>
              <Field label="Return policy" htmlFor="rp" hint="Printed in small text at the bottom."><Textarea id="rp" maxLength={400} value={d.return_policy} disabled={disabled} onChange={(e) => set("return_policy", e.target.value)} /></Field>
              <Field label="Notes / terms (A4/A5)" htmlFor="nt"><Textarea id="nt" maxLength={400} value={d.notes} disabled={disabled} onChange={(e) => set("notes", e.target.value)} /></Field>
              <Field label="Payment information (A4/A5)" htmlFor="pi" hint="e.g. bank name and account number for transfers."><Textarea id="pi" maxLength={400} value={d.payment_info} disabled={disabled} onChange={(e) => set("payment_info", e.target.value)} /></Field>
            </div>
            <Section title="Labels" hint="Change the wording printed on bills. Leave empty to use the default.">
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                {LABEL_KEYS.map((k) => (
                  <Field key={k} label={labelDefaults[k]} htmlFor={`lb-${k}`}>
                    <Input id={`lb-${k}`} maxLength={80} placeholder={labelDefaults[k]} value={labels[k] ?? ""} disabled={disabled} onChange={(e) => setLabels((x) => ({ ...x, [k]: e.target.value }))} />
                  </Field>
                ))}
              </div>
            </Section>
          </>)}

          {tab === "printing" && (<>
            <Section title="After payment">
              {chk("auto_print", "Print the bill automatically after each sale")}
              <p className="text-xs text-muted">Each till can override this and choose its own printer under Settings &gt; Printers (“This computer”).</p>
            </Section>
            <Section title="Test">
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={dirty} title={dirty ? "Save your changes first" : undefined} onClick={() => browserPrint(`/print/test?paper=${d.paper}`)}><Printer className="h-4 w-4" />Print a test receipt</Button>
                <Button variant="outline" onClick={() => router.push("/settings/printers")}>Set up receipt printers</Button>
              </div>
            </Section>
          </>)}
        </div>
        {canEdit && (
          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur">
            <span className={cn("text-sm", dirty ? "font-medium text-warning" : "text-muted")}>{dirty ? "Unsaved changes" : "All changes saved"}</span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => { setD({ ...DESIGN_DEFAULTS, auto_print: d.auto_print }); setLabels({}); }}><RotateCcw className="h-4 w-4" />Reset to default</Button>
              <Button onClick={save} loading={saving} disabled={!dirty}><Save className="h-4 w-4" />Save design</Button>
            </div>
          </div>
        )}
      </Card>

      <div className="xl:sticky xl:top-20">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Live preview</p>
          <div role="tablist" aria-label="Preview format" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
            {PREVIEWS.map((p) => (
              <button key={p.id} role="tab" aria-selected={preview === p.id} onClick={() => setPreview(p.id)}
                className={cn("press inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted", preview === p.id && "bg-brand text-brand-foreground")}>
                <p.icon className="h-3.5 w-3.5" aria-hidden />{p.label}
              </button>
            ))}
          </div>
        </div>
        <ScaledPreview wide={pv.format !== "thermal"}>
          <ReceiptDocument data={data} design={design} format={pv.format} />
        </ScaledPreview>
        <p className="mt-2 text-center text-xs text-muted">Example bill. Your real items, totals and currency appear when you sell.</p>
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Shows a bill on a neutral "desk", shrunk to fit the column when the paper is wider than the space. */
function ScaledPreview({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  const outer = React.useRef<HTMLDivElement>(null);
  const inner = React.useRef<HTMLDivElement>(null);
  const [box, setBox] = React.useState({ s: 1, w: 0, h: 0 });
  React.useLayoutEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i) return;
    const fit = () => {
      const w = i.offsetWidth, h = i.offsetHeight;
      const s = Math.min(1, (o.clientWidth - 32) / w);
      setBox((b) => (b.s === s && b.w === w && b.h === h ? b : { s, w, h }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(o); ro.observe(i);
    return () => ro.disconnect();
  }, [wide]);
  return (
    <div ref={outer} className="scroll-thin max-h-[calc(100dvh-10rem)] overflow-y-auto overflow-x-hidden rounded-2xl border border-line bg-surface-2 p-4">
      <div className="relative mx-auto" style={{ width: box.w ? box.w * box.s : undefined, height: box.h ? box.h * box.s : undefined }}>
        <div ref={inner} className="absolute left-0 top-0 w-max bg-white text-black shadow-pop" style={{ transform: `scale(${box.s})`, transformOrigin: "top left" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
