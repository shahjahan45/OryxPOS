import * as React from "react";
import { formatMoney, formatDateTime, formatQty } from "@/lib/format";
import { label, rateVars, type ReceiptData, type ReceiptDesign } from "@/lib/receipt/types";
import { BarcodeSvg } from "@/components/shared/barcode";
import { QrSvg } from "./qr-svg";

/*
 * One renderer for every printed bill: 58/80 mm thermal receipts (classic, compact, modern) and
 * A5/A4 invoices (standard, modern). Pure markup (no state), used by the print page, the POS
 * preview and the bill designer's live preview, so what you see is what prints.
 */

export type ReceiptFormat = "thermal" | "a5" | "a4";

const SPACING = { compact: 1.2, normal: 1.38, relaxed: 1.6 } as const;
const MONO = "ui-monospace, 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', 'Courier New', monospace";
const SANS = "'Inter Variable', Arial, Helvetica, sans-serif";

export function qrValue(d: ReceiptData, design: ReceiptDesign) {
  return (design.qr_text || "{invoice}").replaceAll("{invoice}", d.sale.invoice_no).replaceAll("{total}", d.totals.total.toFixed(d.currency.decimals)).replaceAll("{date}", d.sale.created_at.slice(0, 10));
}

export function ReceiptDocument({ data, design, format }: { data: ReceiptData; design: ReceiptDesign; format: ReceiptFormat }) {
  return format === "thermal" ? <Thermal d={data} s={design} /> : <Paper d={data} s={design} size={format} />;
}

// ------------------------------------------------------------------ thermal
function Rule({ double }: { double?: boolean }) {
  return <div aria-hidden style={{ borderTop: double ? "3px double #000" : "1px dashed #000", margin: "0.45em 0" }} />;
}
function Row({ l, r, bold, big, indent }: { l: React.ReactNode; r: React.ReactNode; bold?: boolean; big?: boolean; indent?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.6em", fontWeight: bold ? 700 : undefined, fontSize: big ? "1.45em" : undefined, paddingLeft: indent ? "0.8em" : undefined }}>
      <span style={{ minWidth: 0 }}>{l}</span><span style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{r}</span>
    </div>
  );
}

/** Promotion block printed under the barcode / QR code. Shared by every thermal template. */
export function Promo({ s, narrow }: { s: ReceiptDesign; narrow?: boolean }) {
  if (!s.show_promo || !(s.promo_title || s.promo_text)) return null;
  const title = s.promo_title && <div style={{ fontWeight: 800, letterSpacing: "0.08em", fontSize: narrow ? "1.05em" : "1.15em", textTransform: "uppercase" }}>{s.promo_title}</div>;
  const text = s.promo_text && <div style={{ whiteSpace: "pre-line", marginTop: s.promo_title ? "0.2em" : 0 }}>{s.promo_text}</div>;
  if (s.promo_style === "inverted") return (
    <div className="receipt-promo" style={{ margin: "0.6em 0", textAlign: "center", border: "2px solid #000", borderRadius: 6, overflow: "hidden" }}>
      {s.promo_title && <div style={{ background: "#000", color: "#fff", padding: "0.25em 0.4em", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase" }}>{s.promo_title}</div>}
      {s.promo_text && <div style={{ whiteSpace: "pre-line", padding: "0.35em 0.5em" }}>{s.promo_text}</div>}
    </div>
  );
  if (s.promo_style === "plain") return <div className="receipt-promo" style={{ margin: "0.6em 0", textAlign: "center" }}>{title}{text}</div>;
  return (
    <div className="receipt-promo" style={{ position: "relative", margin: "0.9em 0 0.6em", textAlign: "center", border: "1.5px dashed #000", borderRadius: 6, padding: "0.55em 0.5em 0.45em" }}>
      <span aria-hidden style={{ position: "absolute", top: "-0.75em", left: "50%", transform: "translateX(-50%)", background: "#fff", padding: "0 0.4em", fontSize: "0.95em" }}>✂</span>
      {title}{text}
    </div>
  );
}
function Social({ s }: { s: ReceiptDesign }) {
  return s.social_text ? <div style={{ textAlign: "center", fontSize: "0.86em", marginTop: "0.35em", letterSpacing: "0.02em" }}>{s.social_text}</div> : null;
}

function Thermal({ d, s }: { d: ReceiptData; s: ReceiptDesign }) {
  if (s.thermal_template === "elegant") return <ThermalElegant d={d} s={s} />;
  if (s.thermal_template === "market") return <ThermalMarket d={d} s={s} />;
  const narrow = s.paper === "58mm";
  const money = (n: number) => formatMoney(n, d.currency);
  const num = (n: number) => formatMoney(n, d.currency, { symbol: false });
  const tpl = s.thermal_template;
  const center = s.header_align === "center";
  const savings = d.totals.discount;
  const address = d.branch.address || d.business.address;
  const phone = d.branch.phone || d.business.phone;
  const taxNo = d.branch.tax_number || d.business.tax_number;
  const L = (k: string, v?: Record<string, string | number>) => label(d, k, v);
  const style: React.CSSProperties = {
    width: s.paper, padding: `3mm ${s.margin_mm}mm`, boxSizing: "border-box", background: "#fff", color: "#000",
    fontFamily: s.font_family === "mono" ? MONO : SANS, fontSize: `${s.font_size}px`, lineHeight: SPACING[s.line_spacing], wordBreak: "break-word",
  };
  return (
    <div className="receipt-thermal" style={style}>
      <header style={{ textAlign: center ? "center" : "left" }}>
        {s.show_logo && d.business.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.business.logo_url} alt="" style={{ display: "block", margin: center ? "0 auto 0.4em" : "0 0 0.4em", width: `${s.logo_width_pct}%`, maxHeight: "28mm", objectFit: "contain", filter: "grayscale(1)" }} />
        )}
        {s.show_business_name && <div style={{ fontSize: tpl === "modern" ? "1.55em" : "1.35em", fontWeight: 800, letterSpacing: tpl === "modern" ? "0.02em" : undefined, lineHeight: 1.15 }}>{d.business.name}</div>}
        {s.show_branch && d.branch.name && <div style={{ fontWeight: 600 }}>{d.branch.name}</div>}
        {s.show_address && address && <div style={{ whiteSpace: "pre-line" }}>{address}</div>}
        {s.show_phone && phone && <div>{L("receipt.tel")}: {phone}</div>}
        {s.show_email && (d.branch.email || d.business.email) && <div>{d.branch.email || d.business.email}</div>}
        {s.show_tax_number && taxNo && <div>{L("receipt.tax_reg_no")}: {taxNo}</div>}
        {s.header_text && <div style={{ marginTop: "0.35em", whiteSpace: "pre-line" }}>{s.header_text}</div>}
        {d.branch.header && <div style={{ whiteSpace: "pre-line" }}>{d.branch.header}</div>}
      </header>

      {(s.title || tpl === "modern") && (
        <div style={{ margin: "0.6em 0 0.2em", textAlign: "center", fontWeight: 800, letterSpacing: "0.12em", ...(tpl === "modern" ? { background: "#000", color: "#fff", padding: "0.25em 0" } : { borderTop: "1px solid #000", borderBottom: "1px solid #000", padding: "0.15em 0" }) }}>
          {s.title || L("receipt.receipt_title")}
        </div>
      )}
      {d.is_copy && <div style={{ textAlign: "center", fontWeight: 700, margin: "0.3em 0" }}>{L("receipt.reprint")}</div>}
      {d.sale.status === "voided" && <div style={{ textAlign: "center", fontWeight: 800, border: "2px solid #000", margin: "0.3em 0" }}>*** {L("receipt.voided")} ***</div>}

      <Rule />
      <div style={{ fontSize: tpl === "compact" ? "0.92em" : undefined }}>
        <Row l={L("receipt.invoice")} r={<strong>{d.sale.invoice_no}</strong>} />
        <Row l={L("receipt.date")} r={formatDateTime(d.sale.created_at, d.timezone)} />
        {s.show_cashier && <Row l={L("receipt.cashier")} r={d.sale.cashier} />}
        {s.show_register && d.sale.register && <Row l={L("receipt.register")} r={d.sale.register} />}
        {s.show_salesperson && d.sale.salesperson && <Row l={L("receipt.salesperson")} r={d.sale.salesperson} />}
        {s.show_customer && !d.sale.customer.is_walk_in && <Row l={L("receipt.customer")} r={d.sale.customer.name} />}
        {d.sale.offline_receipt_no && <Row l={L("receipt.offline_ref")} r={d.sale.offline_receipt_no} />}
      </div>
      <Rule />

      {/* items */}
      {tpl === "compact" ? (
        <div>
          {d.items.map((it, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: narrow ? "1fr auto" : "1fr 2.6em auto", columnGap: "0.5em" }}>
              <span style={{ overflow: "hidden", whiteSpace: "nowrap", textOverflow: "clip" }}>{narrow ? `${formatQty(it.qty)}x ${it.name}` : it.name}</span>
              {!narrow && <span style={{ textAlign: "right" }}>{formatQty(it.qty)}</span>}
              <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(it.amount)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div>
          {!narrow && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 3em 5.5em 6em", columnGap: "0.4em", fontWeight: 700, fontSize: "0.9em", borderBottom: tpl === "modern" ? "1px solid #000" : undefined, paddingBottom: "0.15em", marginBottom: "0.25em" }}>
              <span>{L("receipt.item")}</span><span style={{ textAlign: "right" }}>{L("receipt.qty")}</span><span style={{ textAlign: "right" }}>{L("receipt.price")}</span><span style={{ textAlign: "right" }}>{L("receipt.amount")}</span>
            </div>
          )}
          {d.items.map((it, i) => (
            <div key={i} style={{ marginBottom: "0.25em" }}>
              <div style={{ fontWeight: tpl === "modern" ? 600 : undefined }}>{it.name}{s.show_sku && it.sku ? <span style={{ fontWeight: 400 }}> · {it.sku}</span> : null}</div>
              {narrow ? (
                <Row l={<span style={{ paddingLeft: "0.8em" }}>{formatQty(it.qty)} x {num(it.unit_price)}</span>} r={num(it.amount)} />
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 3em 5.5em 6em", columnGap: "0.4em", fontVariantNumeric: "tabular-nums" }}>
                  <span /><span style={{ textAlign: "right" }}>{formatQty(it.qty)}</span><span style={{ textAlign: "right" }}>{num(it.unit_price)}</span><span style={{ textAlign: "right" }}>{num(it.amount)}</span>
                </div>
              )}
              {s.show_item_discount && it.discount > 0 && <Row indent l={L("receipt.discount")} r={`-${num(it.discount)}`} />}
            </div>
          ))}
        </div>
      )}

      <Rule />
      <Row l={<>{L("receipt.subtotal")}{s.show_item_count ? <span> ({L("receipt.items_count")}: {formatQty(d.totals.item_count)})</span> : null}</>} r={num(d.totals.subtotal)} />
      {d.totals.discount > 0 && <Row l={L("receipt.discount")} r={`-${num(d.totals.discount)}`} />}
      {s.show_tax_breakdown
        ? d.taxes.filter((x) => x.rate > 0).map((x) => <Row key={x.rate} l={`${d.tax_label} ${x.rate}%${d.sale.tax_inclusive ? ` (${L("receipt.incl")})` : ""}`} r={num(x.tax)} />)
        : d.totals.tax > 0 && <Row l={d.tax_label} r={num(d.totals.tax)} />}
      {d.totals.rounding !== 0 && <Row l={L("receipt.rounding")} r={num(d.totals.rounding)} />}
      {tpl === "modern" ? (
        <div style={{ background: "#000", color: "#fff", display: "flex", justifyContent: "space-between", padding: "0.3em 0.5em", margin: "0.45em 0", fontWeight: 800, fontSize: "1.5em" }}>
          <span>{L("receipt.total_caps")}</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{money(d.totals.total)}</span>
        </div>
      ) : (
        <><Rule double /><Row bold big l={L("receipt.total_caps")} r={money(d.totals.total)} /><Rule double /></>
      )}

      {d.payments.map((p, i) => (
        <div key={i}>
          <Row l={p.method} r={num(p.tendered)} />
          {p.currency_code && p.foreign_amount != null && <div style={{ paddingLeft: "0.8em", fontSize: "0.88em" }}>{p.foreign_amount} {p.currency_code}</div>}
        </div>
      ))}
      {d.totals.change > 0 && <Row bold l={L("receipt.change")} r={num(d.totals.change)} />}
      {d.totals.balance > 0 && <Row bold l={L("receipt.balance_due")} r={money(d.totals.balance)} />}
      {d.totals.returned > 0 && <Row l={L("receipt.returned")} r={`-${num(d.totals.returned)}`} />}
      {d.fx && (
        <div style={{ marginTop: "0.3em", fontSize: "0.88em" }}>
          <div>{L("receipt.exchange_rate", rateVars(d.fx))}</div>
          <Row l={L("receipt.main_total", { code: d.fx.main.code })} r={formatMoney(d.fx.main_total, d.fx.main)} />
        </div>
      )}
      {s.show_savings && savings > 0 && (
        <div style={{ textAlign: "center", border: "1px solid #000", margin: "0.5em 0", padding: "0.2em", fontWeight: 700 }}>{L("receipt.you_saved")} {money(savings)}</div>
      )}

      {(s.show_barcode || s.show_qr) && <Rule />}
      {s.show_barcode && <div style={{ display: "flex", justifyContent: "center", marginTop: "0.3em" }}><BarcodeSvg value={d.sale.invoice_no} height={narrow ? 32 : 40} width={narrow ? 1 : 1.3} fontSize={10} format="CODE128" /></div>}
      {s.show_qr && <div style={{ display: "flex", justifyContent: "center", marginTop: "0.4em" }}><QrSvg value={qrValue(d, s)} size={narrow ? 84 : 104} /></div>}
      <Promo s={s} narrow={narrow} />

      {(s.return_policy || s.footer_text || d.branch.footer || s.notes) && <Rule />}
      <footer style={{ textAlign: "center" }}>
        {s.notes && <div style={{ whiteSpace: "pre-line", marginBottom: "0.3em" }}>{s.notes}</div>}
        {s.return_policy && <div style={{ fontSize: "0.88em", marginBottom: "0.3em" }}><div style={{ fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>{L("receipt.return_policy")}</div><div style={{ whiteSpace: "pre-line" }}>{s.return_policy}</div></div>}
        {d.branch.footer && <div style={{ whiteSpace: "pre-line" }}>{d.branch.footer}</div>}
        {s.footer_text && <div style={{ whiteSpace: "pre-line", fontWeight: 600 }}>{s.footer_text}</div>}
      </footer>
      <Social s={s} />
      <div aria-hidden style={{ height: "4mm" }} />
    </div>
  );
}

/** "Elegant": large logo and name, clean meta grid, rounded total band, promotion coupon. Prints well in black and white. */
function ThermalElegant({ d, s }: { d: ReceiptData; s: ReceiptDesign }) {
  const narrow = s.paper === "58mm";
  const money = (n: number) => formatMoney(n, d.currency);
  const num = (n: number) => formatMoney(n, d.currency, { symbol: false });
  const center = s.header_align === "center";
  const address = d.branch.address || d.business.address;
  const phone = d.branch.phone || d.business.phone;
  const taxNo = d.branch.tax_number || d.business.tax_number;
  const L = (k: string, v?: Record<string, string | number>) => label(d, k, v);
  const style: React.CSSProperties = {
    width: s.paper, padding: `4mm ${s.margin_mm}mm 3mm`, boxSizing: "border-box", background: "#fff", color: "#000",
    fontFamily: s.font_family === "mono" ? MONO : SANS, fontSize: `${s.font_size}px`, lineHeight: SPACING[s.line_spacing], wordBreak: "break-word",
  };
  const cap: React.CSSProperties = { fontSize: "0.78em", letterSpacing: "0.1em", textTransform: "uppercase", opacity: 0.75 };
  const thin = <div aria-hidden style={{ borderTop: "1px solid #000", margin: "0.55em 0", opacity: 0.85 }} />;
  const dots = <div aria-hidden style={{ borderTop: "1px dotted #000", margin: "0.45em 0" }} />;
  const meta: [string, React.ReactNode][] = [
    [L("receipt.invoice"), <strong key="i">{d.sale.invoice_no}</strong>],
    [L("receipt.date"), formatDateTime(d.sale.created_at, d.timezone)],
  ];
  if (s.show_cashier) meta.push([L("receipt.cashier"), d.sale.cashier]);
  if (s.show_register && d.sale.register) meta.push([L("receipt.register"), d.sale.register]);
  if (s.show_salesperson && d.sale.salesperson) meta.push([L("receipt.salesperson"), d.sale.salesperson]);
  if (s.show_customer && !d.sale.customer.is_walk_in) meta.push([L("receipt.customer"), d.sale.customer.name]);
  if (d.sale.offline_receipt_no) meta.push([L("receipt.offline_ref"), d.sale.offline_receipt_no]);
  return (
    <div className="receipt-thermal receipt-elegant" style={style}>
      <header style={{ textAlign: center ? "center" : "left" }}>
        {s.show_logo && d.business.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.business.logo_url} alt="" style={{ display: "block", margin: center ? "0 auto 0.5em" : "0 0 0.5em", width: `${s.logo_width_pct}%`, maxHeight: "30mm", objectFit: "contain", filter: "grayscale(1) contrast(1.15)" }} />
        )}
        {s.show_business_name && <div style={{ fontFamily: SANS, fontSize: narrow ? "1.5em" : "1.75em", fontWeight: 800, letterSpacing: "0.04em", lineHeight: 1.1, textTransform: "uppercase" }}>{d.business.name}</div>}
        {s.show_branch && d.branch.name && <div style={{ ...cap, marginTop: "0.25em", opacity: 1, fontWeight: 600 }}>{d.branch.name}</div>}
        <div style={{ marginTop: "0.3em", fontSize: "0.92em" }}>
          {s.show_address && address && <div style={{ whiteSpace: "pre-line" }}>{address}</div>}
          {(s.show_phone && phone) || (s.show_email && (d.branch.email || d.business.email)) ? (
            <div>{[s.show_phone && phone ? `${L("receipt.tel")} ${phone}` : null, s.show_email ? d.branch.email || d.business.email : null].filter(Boolean).join("  ·  ")}</div>
          ) : null}
          {s.show_tax_number && taxNo && <div>{L("receipt.tax_reg_no")}: {taxNo}</div>}
        </div>
        {s.header_text && <div style={{ marginTop: "0.4em", whiteSpace: "pre-line", fontStyle: "italic" }}>{s.header_text}</div>}
        {d.branch.header && <div style={{ whiteSpace: "pre-line" }}>{d.branch.header}</div>}
      </header>

      <div style={{ display: "flex", alignItems: "center", gap: "0.5em", margin: "0.7em 0 0.5em" }}>
        <span style={{ flex: 1, borderTop: "1px solid #000" }} />
        <span style={{ fontFamily: SANS, fontWeight: 800, letterSpacing: "0.22em", fontSize: "0.95em" }}>{s.title || L("receipt.receipt_title")}</span>
        <span style={{ flex: 1, borderTop: "1px solid #000" }} />
      </div>
      {d.is_copy && <div style={{ textAlign: "center", fontWeight: 700, margin: "0.3em 0" }}>{L("receipt.reprint")}</div>}
      {d.sale.status === "voided" && <div style={{ textAlign: "center", fontWeight: 800, border: "2px solid #000", margin: "0.3em 0" }}>*** {L("receipt.voided")} ***</div>}

      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "0.8em", rowGap: "0.05em" }}>
        {meta.map(([k, v], i) => (
          <React.Fragment key={i}><span style={cap}>{k}</span><span style={{ textAlign: "right" }}>{v}</span></React.Fragment>
        ))}
      </div>
      {thin}

      <div>
        {d.items.map((it, i) => (
          <div key={i} style={{ padding: "0.2em 0", borderBottom: i < d.items.length - 1 ? "1px dotted #000" : undefined }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.6em" }}>
              <span style={{ fontWeight: 700, minWidth: 0 }}>{it.name}</span>
              <span style={{ whiteSpace: "nowrap", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{num(it.amount)}</span>
            </div>
            <div style={{ fontSize: "0.88em", fontVariantNumeric: "tabular-nums" }}>
              {formatQty(it.qty)} × {num(it.unit_price)}{s.show_sku && it.sku ? `  ·  ${it.sku}` : ""}
              {s.show_item_discount && it.discount > 0 ? `  ·  ${L("receipt.discount")} -${num(it.discount)}` : ""}
            </div>
          </div>
        ))}
      </div>
      {thin}

      <Row l={<>{L("receipt.subtotal")}{s.show_item_count ? <span style={{ fontSize: "0.88em" }}> · {formatQty(d.totals.item_count)} {L("receipt.items_count").toLowerCase()}</span> : null}</>} r={num(d.totals.subtotal)} />
      {d.totals.discount > 0 && <Row l={L("receipt.discount")} r={`-${num(d.totals.discount)}`} />}
      {s.show_tax_breakdown
        ? d.taxes.filter((x) => x.rate > 0).map((x) => <Row key={x.rate} l={`${d.tax_label} ${x.rate}%${d.sale.tax_inclusive ? ` (${L("receipt.incl")})` : ""}`} r={num(x.tax)} />)
        : d.totals.tax > 0 && <Row l={d.tax_label} r={num(d.totals.tax)} />}
      {d.totals.rounding !== 0 && <Row l={L("receipt.rounding")} r={num(d.totals.rounding)} />}
      <div style={{ background: "#000", color: "#fff", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "0.4em 0.6em", margin: "0.55em 0", fontFamily: SANS }}>
        <span style={{ fontWeight: 700, letterSpacing: "0.14em", fontSize: "0.9em" }}>{L("receipt.total_caps")}</span>
        <span style={{ fontWeight: 800, fontSize: narrow ? "1.45em" : "1.65em", fontVariantNumeric: "tabular-nums" }}>{money(d.totals.total)}</span>
      </div>

      {d.payments.map((p, i) => (
        <div key={i}>
          <Row l={p.method} r={num(p.tendered)} />
          {p.currency_code && p.foreign_amount != null && <div style={{ paddingLeft: "0.8em", fontSize: "0.88em" }}>{p.foreign_amount} {p.currency_code}</div>}
        </div>
      ))}
      {d.totals.change > 0 && <Row bold l={L("receipt.change")} r={num(d.totals.change)} />}
      {d.totals.balance > 0 && <Row bold l={L("receipt.balance_due")} r={money(d.totals.balance)} />}
      {d.totals.returned > 0 && <Row l={L("receipt.returned")} r={`-${num(d.totals.returned)}`} />}
      {d.fx && (
        <div style={{ marginTop: "0.3em", fontSize: "0.88em" }}>
          <div>{L("receipt.exchange_rate", rateVars(d.fx))}</div>
          <Row l={L("receipt.main_total", { code: d.fx.main.code })} r={formatMoney(d.fx.main_total, d.fx.main)} />
        </div>
      )}
      {s.show_savings && d.totals.discount > 0 && (
        <div style={{ textAlign: "center", margin: "0.55em 0" }}>
          <span style={{ display: "inline-block", border: "1.5px solid #000", borderRadius: 999, padding: "0.15em 0.9em", fontWeight: 700 }}>★ {L("receipt.you_saved")} {money(d.totals.discount)}</span>
        </div>
      )}

      {(s.show_barcode || s.show_qr) && dots}
      {s.show_barcode && <div style={{ display: "flex", justifyContent: "center", marginTop: "0.3em" }}><BarcodeSvg value={d.sale.invoice_no} height={narrow ? 32 : 40} width={narrow ? 1 : 1.3} fontSize={10} format="CODE128" /></div>}
      {s.show_qr && <div style={{ display: "flex", justifyContent: "center", marginTop: "0.4em" }}><QrSvg value={qrValue(d, s)} size={narrow ? 84 : 104} /></div>}
      <Promo s={s} narrow={narrow} />

      <footer style={{ textAlign: "center", marginTop: "0.5em" }}>
        {s.notes && <div style={{ whiteSpace: "pre-line", marginBottom: "0.3em" }}>{s.notes}</div>}
        {s.return_policy && <div style={{ fontSize: "0.85em", marginBottom: "0.35em" }}><div style={{ fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>{L("receipt.return_policy")}</div><div style={{ whiteSpace: "pre-line" }}>{s.return_policy}</div></div>}
        {d.branch.footer && <div style={{ whiteSpace: "pre-line" }}>{d.branch.footer}</div>}
        {s.footer_text && <div style={{ whiteSpace: "pre-line", fontFamily: SANS, fontWeight: 700, fontSize: "1.12em", marginTop: "0.2em" }}>{s.footer_text}</div>}
      </footer>
      <Social s={s} />
      <div aria-hidden style={{ height: "4mm" }} />
    </div>
  );
}

/**
 * "Supermarket": built for long baskets. Item name on its own line, then code (barcode or SKU),
 * quantity, unit price and amount in fixed columns; item and line counts, tax summary, paid and change.
 * Columns collapse to one "qty x price = amount" line on 58 mm paper.
 */
function ThermalMarket({ d, s }: { d: ReceiptData; s: ReceiptDesign }) {
  const narrow = s.paper === "58mm";
  const money = (n: number) => formatMoney(n, d.currency);
  const num = (n: number) => formatMoney(n, d.currency, { symbol: false });
  const center = s.header_align === "center";
  const address = d.branch.address || d.business.address;
  const phone = d.branch.phone || d.business.phone;
  const taxNo = d.branch.tax_number || d.business.tax_number;
  const L = (k: string, v?: Record<string, string | number>) => label(d, k, v);
  const style: React.CSSProperties = {
    width: s.paper, padding: `3mm ${s.margin_mm}mm`, boxSizing: "border-box", background: "#fff", color: "#000",
    fontFamily: s.font_family === "mono" ? MONO : SANS, fontSize: `${s.font_size}px`, lineHeight: SPACING[s.line_spacing], wordBreak: "break-word",
  };
  const cols = "minmax(0,1fr) 3.2em 5.6em 6.2em";
  const small: React.CSSProperties = { fontSize: "0.86em" };
  const paidTotal = d.payments.reduce((a, p) => a + p.tendered, 0);
  return (
    <div className="receipt-thermal receipt-market" style={style}>
      <header style={{ textAlign: center ? "center" : "left" }}>
        {s.show_logo && d.business.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.business.logo_url} alt="" style={{ display: "block", margin: center ? "0 auto 0.4em" : "0 0 0.4em", width: `${s.logo_width_pct}%`, maxHeight: "26mm", objectFit: "contain", filter: "grayscale(1) contrast(1.15)" }} />
        )}
        {s.show_business_name && <div style={{ fontFamily: SANS, fontSize: narrow ? "1.4em" : "1.6em", fontWeight: 800, lineHeight: 1.1, textTransform: "uppercase", letterSpacing: "0.02em" }}>{d.business.name}</div>}
        {s.show_branch && d.branch.name && <div style={{ fontWeight: 700 }}>{d.branch.name}</div>}
        <div style={small}>
          {s.show_address && address && <div style={{ whiteSpace: "pre-line" }}>{address}</div>}
          {s.show_phone && phone && <div>{L("receipt.tel")}: {phone}</div>}
          {s.show_email && (d.branch.email || d.business.email) && <div>{d.branch.email || d.business.email}</div>}
          {s.show_tax_number && taxNo && <div>{L("receipt.tax_reg_no")}: {taxNo}</div>}
        </div>
        {s.header_text && <div style={{ marginTop: "0.3em", whiteSpace: "pre-line" }}>{s.header_text}</div>}
        {d.branch.header && <div style={{ whiteSpace: "pre-line" }}>{d.branch.header}</div>}
      </header>

      <div style={{ margin: "0.55em 0 0.35em", background: "#000", color: "#fff", textAlign: "center", fontFamily: SANS, fontWeight: 800, letterSpacing: "0.16em", padding: "0.2em 0" }}>
        {s.title || L("receipt.receipt_title")}
      </div>
      {d.is_copy && <div style={{ textAlign: "center", fontWeight: 700, margin: "0.2em 0" }}>{L("receipt.reprint")}</div>}
      {d.sale.status === "voided" && <div style={{ textAlign: "center", fontWeight: 800, border: "2px solid #000", margin: "0.3em 0" }}>*** {L("receipt.voided")} ***</div>}

      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "0.6em", ...small }}>
        <span>{L("receipt.invoice")}</span><strong style={{ textAlign: "right" }}>{d.sale.invoice_no}</strong>
        <span>{L("receipt.date")}</span><span style={{ textAlign: "right" }}>{formatDateTime(d.sale.created_at, d.timezone)}</span>
        {s.show_cashier && <><span>{L("receipt.cashier")}</span><span style={{ textAlign: "right" }}>{d.sale.cashier}</span></>}
        {s.show_register && d.sale.register && <><span>{L("receipt.register")}</span><span style={{ textAlign: "right" }}>{d.sale.register}</span></>}
        {s.show_salesperson && d.sale.salesperson && <><span>{L("receipt.salesperson")}</span><span style={{ textAlign: "right" }}>{d.sale.salesperson}</span></>}
        {s.show_customer && !d.sale.customer.is_walk_in && <><span>{L("receipt.customer")}</span><span style={{ textAlign: "right" }}>{d.sale.customer.name}</span></>}
        {d.sale.offline_receipt_no && <><span>{L("receipt.offline_ref")}</span><span style={{ textAlign: "right" }}>{d.sale.offline_receipt_no}</span></>}
      </div>

      <div style={{ borderTop: "1px solid #000", borderBottom: "1px solid #000", margin: "0.4em 0 0.25em", padding: "0.1em 0", fontWeight: 700, ...small,
        ...(narrow ? { display: "flex", justifyContent: "space-between" } : { display: "grid", gridTemplateColumns: cols, columnGap: "0.35em" }) }}>
        {narrow ? <><span>{L("receipt.item")}</span><span>{L("receipt.amount")}</span></> : <>
          <span>{L("receipt.item")} / {L("receipt.code")}</span><span style={{ textAlign: "right" }}>{L("receipt.qty")}</span>
          <span style={{ textAlign: "right" }}>{L("receipt.price")}</span><span style={{ textAlign: "right" }}>{L("receipt.amount")}</span>
        </>}
      </div>
      {d.items.map((it, i) => {
        const code = it.barcode || it.sku;
        return (
          <div key={i} style={{ padding: "0.12em 0", borderBottom: "1px dotted #000" }}>
            <div style={{ fontWeight: 700 }}>{it.name}</div>
            {narrow ? (
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5em", fontVariantNumeric: "tabular-nums" }}>
                <span style={small}>{code ? `${code} · ` : ""}{formatQty(it.qty)} x {num(it.unit_price)}</span><span>{num(it.amount)}</span>
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: cols, columnGap: "0.35em", fontVariantNumeric: "tabular-nums" }}>
                <span style={{ ...small, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{code}</span>
                <span style={{ textAlign: "right" }}>{formatQty(it.qty)}</span>
                <span style={{ textAlign: "right" }}>{num(it.unit_price)}</span>
                <span style={{ textAlign: "right", fontWeight: 600 }}>{num(it.amount)}</span>
              </div>
            )}
            {s.show_item_discount && it.discount > 0 && <Row indent l={<span style={small}>{L("receipt.discount")}</span>} r={<span style={small}>-{num(it.discount)}</span>} />}
          </div>
        );
      })}

      <div style={{ display: "flex", justifyContent: "space-between", margin: "0.3em 0", ...small }}>
        <span>{L("receipt.items_count")}: <strong>{formatQty(d.totals.item_count)}</strong></span>
        <span>{L("receipt.lines_count")}: <strong>{d.items.length}</strong></span>
      </div>
      <Row l={L("receipt.subtotal")} r={num(d.totals.subtotal)} />
      {d.totals.discount > 0 && <Row l={L("receipt.discount")} r={`-${num(d.totals.discount)}`} />}
      {!s.show_tax_breakdown && d.totals.tax > 0 && <Row l={`${d.tax_label}${d.sale.tax_inclusive ? ` (${L("receipt.incl")})` : ""}`} r={num(d.totals.tax)} />}
      {s.show_tax_breakdown && d.totals.tax > 0 && <Row l={`${d.tax_label}${d.sale.tax_inclusive ? ` (${L("receipt.incl")})` : ""}`} r={num(d.totals.tax)} />}
      {d.totals.rounding !== 0 && <Row l={L("receipt.rounding")} r={num(d.totals.rounding)} />}
      <div style={{ background: "#000", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "0.3em 0.5em", margin: "0.4em 0", fontFamily: SANS }}>
        <span style={{ fontWeight: 800, letterSpacing: "0.1em" }}>{L("receipt.total_caps")}</span>
        <span style={{ fontWeight: 800, fontSize: narrow ? "1.5em" : "1.75em", fontVariantNumeric: "tabular-nums" }}>{money(d.totals.total)}</span>
      </div>
      {d.payments.map((p, i) => (
        <div key={i}>
          <Row l={p.method} r={num(p.tendered)} />
          {p.currency_code && p.foreign_amount != null && <div style={{ paddingLeft: "0.8em", ...small }}>{p.foreign_amount} {p.currency_code}</div>}
        </div>
      ))}
      {d.payments.length > 1 && <Row l={L("receipt.paid_total")} r={num(paidTotal)} />}
      {d.totals.change > 0 && (
        <div style={{ display: "flex", justifyContent: "space-between", border: "1.5px solid #000", padding: "0.15em 0.4em", margin: "0.3em 0", fontWeight: 800, fontSize: "1.15em" }}>
          <span>{L("receipt.change")}</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{money(d.totals.change)}</span>
        </div>
      )}
      {d.totals.balance > 0 && <Row bold l={L("receipt.balance_due")} r={money(d.totals.balance)} />}
      {d.totals.returned > 0 && <Row l={L("receipt.returned")} r={`-${num(d.totals.returned)}`} />}
      {d.fx && (
        <div style={{ marginTop: "0.3em", ...small }}>
          <div>{L("receipt.exchange_rate", rateVars(d.fx))}</div>
          <Row l={L("receipt.main_total", { code: d.fx.main.code })} r={formatMoney(d.fx.main_total, d.fx.main)} />
        </div>
      )}
      {s.show_tax_breakdown && d.taxes.some((x) => x.rate > 0) && (
        <div style={{ marginTop: "0.4em", ...small }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", fontWeight: 700, borderBottom: "1px solid #000" }}>
            <span>{d.tax_label} %</span><span style={{ textAlign: "right" }}>{L("receipt.taxable")}</span><span style={{ textAlign: "right" }}>{d.tax_label}</span>
          </div>
          {d.taxes.filter((x) => x.rate > 0).map((x) => (
            <div key={x.rate} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", fontVariantNumeric: "tabular-nums" }}>
              <span>{x.rate}%</span><span style={{ textAlign: "right" }}>{num(x.taxable)}</span><span style={{ textAlign: "right" }}>{num(x.tax)}</span>
            </div>
          ))}
        </div>
      )}
      {s.show_savings && d.totals.discount > 0 && (
        <div style={{ textAlign: "center", border: "1px dashed #000", margin: "0.5em 0", padding: "0.2em", fontWeight: 700 }}>{L("receipt.you_saved")} {money(d.totals.discount)}</div>
      )}

      {(s.show_barcode || s.show_qr) && <Rule />}
      {s.show_barcode && <div style={{ display: "flex", justifyContent: "center", marginTop: "0.2em" }}><BarcodeSvg value={d.sale.invoice_no} height={narrow ? 32 : 40} width={narrow ? 1 : 1.3} fontSize={10} format="CODE128" /></div>}
      {s.show_qr && <div style={{ display: "flex", justifyContent: "center", marginTop: "0.4em" }}><QrSvg value={qrValue(d, s)} size={narrow ? 84 : 104} /></div>}
      <Promo s={s} narrow={narrow} />

      <footer style={{ textAlign: "center", marginTop: "0.4em" }}>
        {s.notes && <div style={{ whiteSpace: "pre-line", marginBottom: "0.3em" }}>{s.notes}</div>}
        {s.return_policy && <div style={{ ...small, marginBottom: "0.3em" }}><div style={{ fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>{L("receipt.return_policy")}</div><div style={{ whiteSpace: "pre-line" }}>{s.return_policy}</div></div>}
        {d.branch.footer && <div style={{ whiteSpace: "pre-line" }}>{d.branch.footer}</div>}
        <div style={{ whiteSpace: "pre-line", fontFamily: SANS, fontWeight: 700, fontSize: "1.08em" }}>{s.footer_text || L("receipt.thank_you")}</div>
      </footer>
      <Social s={s} />
      <div aria-hidden style={{ height: "4mm" }} />
    </div>
  );
}

// ------------------------------------------------------------------ A4 / A5
function Paper({ d, s, size }: { d: ReceiptData; s: ReceiptDesign; size: "a4" | "a5" }) {
  const money = (n: number) => formatMoney(n, d.currency);
  const L = (k: string, v?: Record<string, string | number>) => label(d, k, v);
  const a5 = size === "a5";
  const modern = s.invoice_template === "modern";
  const accent = "#1d4ed8";
  const address = d.branch.address || d.business.address;
  const phone = d.branch.phone || d.business.phone;
  const taxNo = d.branch.tax_number || d.business.tax_number;
  const muted = { color: "#475569" };
  const th: React.CSSProperties = { padding: a5 ? "5px 6px" : "8px 8px", textAlign: "left", fontWeight: 700, fontSize: "0.86em", ...(modern ? { background: accent, color: "#fff" } : { borderTop: "1.5px solid #0f172a", borderBottom: "1.5px solid #0f172a" }) };
  const td: React.CSSProperties = { padding: a5 ? "4px 6px" : "7px 8px", borderBottom: "1px solid #e2e8f0", verticalAlign: "top" };
  const right: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  return (
    <div className="receipt-paper" style={{ width: a5 ? "148mm" : "210mm", minHeight: a5 ? "210mm" : "297mm", boxSizing: "border-box", padding: a5 ? "9mm 9mm" : "14mm 14mm", background: "#fff", color: "#0f172a", fontFamily: SANS, fontSize: a5 ? "10.5px" : "12.5px", lineHeight: 1.45 }}>
      {modern && <div style={{ height: 6, background: `linear-gradient(90deg, ${accent}, #7c3aed)`, margin: a5 ? "-9mm -9mm 7mm" : "-14mm -14mm 10mm" }} />}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 24, alignItems: "flex-start", paddingBottom: a5 ? 10 : 16, borderBottom: modern ? undefined : "2px solid #0f172a" }}>
        <div style={{ minWidth: 0 }}>
          {s.show_logo && d.business.logo_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.business.logo_url} alt="" style={{ maxHeight: a5 ? 40 : 60, maxWidth: 200, objectFit: "contain", marginBottom: 6 }} />
          )}
          {s.show_business_name && <div style={{ fontSize: "1.6em", fontWeight: 800, color: modern ? accent : undefined }}>{d.business.legal_name || d.business.name}</div>}
          {s.show_branch && d.branch.name && <div style={{ fontWeight: 600 }}>{d.branch.name}</div>}
          {s.show_address && address && <div style={{ ...muted, whiteSpace: "pre-line" }}>{address}</div>}
          <div style={muted}>{[s.show_phone ? phone : "", s.show_email ? (d.branch.email || d.business.email) : "", d.business.website].filter(Boolean).join(" · ")}</div>
          {s.show_tax_number && taxNo && <div style={muted}>{L("receipt.tax_reg_no")}: {taxNo}</div>}
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: "1.9em", fontWeight: 800, letterSpacing: "-0.01em", color: modern ? accent : undefined }}>{s.invoice_title || L("receipt.tax_invoice")}</div>
          {d.is_copy && <div style={{ display: "inline-block", border: "1.5px solid #0f172a", padding: "0 8px", fontWeight: 700, fontSize: "0.85em" }}>{L("receipt.copy")}</div>}
          {d.sale.status === "voided" && <div style={{ display: "inline-block", border: "1.5px solid #b91c1c", color: "#b91c1c", padding: "0 8px", fontWeight: 700, marginLeft: 6 }}>{L("receipt.voided")}</div>}
          <table style={{ marginLeft: "auto", marginTop: 8, borderCollapse: "collapse", fontSize: "0.95em" }}>
            <tbody>
              <tr><td style={{ ...muted, paddingRight: 12 }}>{L("receipt.invoice_no")}</td><td style={{ fontWeight: 700 }}>{d.sale.invoice_no}</td></tr>
              <tr><td style={{ ...muted, paddingRight: 12 }}>{L("receipt.date")}</td><td>{formatDateTime(d.sale.created_at, d.timezone)}</td></tr>
              {d.sale.due_date && <tr><td style={{ ...muted, paddingRight: 12 }}>{L("receipt.due_date")}</td><td>{d.sale.due_date}</td></tr>}
              {s.show_cashier && <tr><td style={{ ...muted, paddingRight: 12 }}>{L("receipt.cashier")}</td><td>{d.sale.cashier}</td></tr>}
              {s.show_salesperson && d.sale.salesperson && <tr><td style={{ ...muted, paddingRight: 12 }}>{L("receipt.salesperson")}</td><td>{d.sale.salesperson}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", gap: 24, marginTop: a5 ? 10 : 18 }}>
        {s.show_customer ? (
          <div style={modern ? { background: "#f1f5f9", borderRadius: 8, padding: "8px 12px", minWidth: "45%" } : undefined}>
            <div style={{ ...muted, fontSize: "0.8em", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>{L("receipt.bill_to")}</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{d.sale.customer.name}</div>
            {d.sale.customer.address && <div style={muted}>{d.sale.customer.address}</div>}
            {d.sale.customer.phone && <div style={muted}>{d.sale.customer.phone}</div>}
            {d.sale.customer.tax_id && <div style={muted}>{L("receipt.tax_id")}: {d.sale.customer.tax_id}</div>}
          </div>
        ) : <div />}
        <div style={{ textAlign: "right" }}>
          <div style={{ ...muted, fontSize: "0.8em", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>{L("receipt.payment_status")}</div>
          <div style={{ fontWeight: 700, marginTop: 2 }}>{d.sale.payment_status_label}</div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", marginTop: 6 }}>
            {s.show_barcode && <BarcodeSvg value={d.sale.invoice_no} height={a5 ? 26 : 34} width={a5 ? 1 : 1.3} fontSize={10} format="CODE128" />}
            {s.show_qr && <QrSvg value={qrValue(d, s)} size={a5 ? 56 : 72} />}
          </div>
        </div>
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: a5 ? 10 : 18 }}>
        <thead>
          <tr>
            <th style={{ ...th, width: 28 }}>#</th>
            <th style={th}>{L("receipt.item")}</th>
            <th style={{ ...th, textAlign: "right" }}>{L("receipt.qty")}</th>
            <th style={{ ...th, textAlign: "right" }}>{L("receipt.unit_price")}</th>
            {s.show_item_discount && <th style={{ ...th, textAlign: "right" }}>{L("receipt.discount")}</th>}
            <th style={{ ...th, textAlign: "right" }}>{d.tax_label}</th>
            <th style={{ ...th, textAlign: "right" }}>{L("receipt.amount")}</th>
          </tr>
        </thead>
        <tbody>
          {d.items.map((it, i) => (
            <tr key={i} style={modern && i % 2 ? { background: "#f8fafc" } : undefined}>
              <td style={td}>{i + 1}</td>
              <td style={td}><div style={{ fontWeight: 600 }}>{it.name}</div>{s.show_sku && <div style={{ ...muted, fontSize: "0.85em" }}>{it.sku}</div>}</td>
              <td style={{ ...td, ...right }}>{formatQty(it.qty)}</td>
              <td style={{ ...td, ...right }}>{money(it.unit_price)}</td>
              {s.show_item_discount && <td style={{ ...td, ...right }}>{it.discount > 0 ? money(it.discount) : "—"}</td>}
              <td style={{ ...td, ...right }}>{it.tax_rate}%</td>
              <td style={{ ...td, ...right, fontWeight: 600 }}>{money(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ display: "flex", justifyContent: "space-between", gap: 24, marginTop: 14, alignItems: "flex-start" }}>
        <div style={{ maxWidth: "55%", fontSize: "0.92em" }}>
          {s.show_tax_breakdown && d.taxes.length > 0 && (
            <table style={{ borderCollapse: "collapse", minWidth: 220, marginBottom: 8 }}>
              <thead><tr style={muted}><th style={{ textAlign: "left", padding: "2px 8px 2px 0", borderBottom: "1px solid #cbd5e1" }}>{d.tax_label} {L("receipt.rate")}</th><th style={{ ...right, padding: "2px 8px", borderBottom: "1px solid #cbd5e1" }}>{L("receipt.taxable")}</th><th style={{ ...right, padding: "2px 0", borderBottom: "1px solid #cbd5e1" }}>{d.tax_label}</th></tr></thead>
              <tbody>{d.taxes.map((x) => <tr key={x.rate}><td style={{ padding: "2px 8px 2px 0" }}>{x.rate}%</td><td style={{ ...right, padding: "2px 8px" }}>{money(x.taxable)}</td><td style={{ ...right }}>{money(x.tax)}</td></tr>)}</tbody>
            </table>
          )}
          {s.show_amount_in_words && <div style={muted}>{L("receipt.amount_in_words")}: <span style={{ color: "#0f172a" }}>{d.amount_in_words}</span></div>}
          {d.sale.tax_inclusive && <div style={muted}>{L("receipt.prices_include_tax", { tax: d.tax_label.toLowerCase() })}</div>}
          {d.fx && <div style={{ ...muted, marginTop: 4 }}>{L("receipt.exchange_rate", rateVars(d.fx))} · {L("receipt.main_total", { code: d.fx.main.code })}: {formatMoney(d.fx.main_total, d.fx.main)}</div>}
          {s.payment_info && <div style={{ marginTop: 10 }}><div style={{ fontWeight: 700 }}>{L("receipt.payment_info")}</div><div style={{ whiteSpace: "pre-line", ...muted }}>{s.payment_info}</div></div>}
        </div>
        <table style={{ borderCollapse: "collapse", minWidth: a5 ? 200 : 280 }}>
          <tbody>
            <tr><td style={{ ...muted, padding: "3px 0" }}>{L("receipt.subtotal")}</td><td style={{ ...right, padding: "3px 0" }}>{money(d.totals.subtotal)}</td></tr>
            {d.totals.discount > 0 && <tr><td style={{ ...muted, padding: "3px 0" }}>{L("receipt.discount")}</td><td style={{ ...right }}>−{money(d.totals.discount)}</td></tr>}
            <tr><td style={{ ...muted, padding: "3px 0" }}>{d.tax_label}</td><td style={right}>{money(d.totals.tax)}</td></tr>
            {d.totals.rounding !== 0 && <tr><td style={{ ...muted, padding: "3px 0" }}>{L("receipt.rounding")}</td><td style={right}>{money(d.totals.rounding)}</td></tr>}
            <tr style={modern ? { background: accent, color: "#fff" } : { borderTop: "2px solid #0f172a" }}>
              <td style={{ padding: "7px 8px 7px 0", paddingLeft: modern ? 8 : 0, fontWeight: 800, fontSize: "1.15em" }}>{L("receipt.total")}</td>
              <td style={{ ...right, padding: "7px 8px 7px 0", paddingRight: modern ? 8 : 0, fontWeight: 800, fontSize: "1.15em" }}>{money(d.totals.total)}</td>
            </tr>
            {d.payments.map((p, i) => <tr key={i}><td style={{ ...muted, padding: "2px 0" }}>{L("receipt.paid")} · {p.method}{p.currency_code ? ` (${p.foreign_amount} ${p.currency_code})` : ""}</td><td style={right}>{money(p.amount)}</td></tr>)}
            {d.totals.returned > 0 && <tr><td style={{ ...muted, padding: "2px 0" }}>{L("receipt.returned")}</td><td style={right}>−{money(d.totals.returned)}</td></tr>}
            <tr><td style={{ padding: "4px 0", fontWeight: 700 }}>{L("receipt.balance_due")}</td><td style={{ ...right, fontWeight: 700 }}>{money(d.totals.balance)}</td></tr>
          </tbody>
        </table>
      </div>

      {(d.sale.note || s.notes) && <div style={{ marginTop: 16, ...muted }}>{L("receipt.note")}: {[d.sale.note, s.notes].filter(Boolean).join(" · ")}</div>}
      {s.show_signature && (
        <div style={{ display: "flex", justifyContent: "space-between", gap: 40, marginTop: a5 ? 28 : 48 }}>
          {[L("receipt.customer_signature"), L("receipt.signature")].map((x) => <div key={x} style={{ flex: 1, borderTop: "1px solid #0f172a", paddingTop: 4, textAlign: "center", ...muted }}>{x}</div>)}
        </div>
      )}
      {s.show_promo && (s.promo_title || s.promo_text) && (
        <div className="receipt-promo" style={{ marginTop: a5 ? 14 : 22, border: "1.5px dashed #94a3b8", borderRadius: 10, padding: a5 ? "8px 12px" : "12px 16px", textAlign: "center" }}>
          {s.promo_title && <div style={{ fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "#0f172a" }}>{s.promo_title}</div>}
          {s.promo_text && <div style={{ whiteSpace: "pre-line", marginTop: 2, ...muted }}>{s.promo_text}</div>}
        </div>
      )}
      {(s.return_policy || s.footer_text || d.branch.footer || s.social_text) && (
        <div style={{ marginTop: a5 ? 18 : 32, borderTop: "1px solid #e2e8f0", paddingTop: 10, textAlign: "center", ...muted }}>
          {s.return_policy && <div style={{ whiteSpace: "pre-line" }}>{s.return_policy}</div>}
          {d.branch.footer && <div style={{ whiteSpace: "pre-line" }}>{d.branch.footer}</div>}
          {s.footer_text && <div style={{ whiteSpace: "pre-line", fontWeight: 600, color: "#0f172a" }}>{s.footer_text}</div>}
          {s.social_text && <div style={{ marginTop: 2 }}>{s.social_text}</div>}
        </div>
      )}
    </div>
  );
}
