"use client";
import * as React from "react";
import { toast } from "sonner";
import Link from "next/link";
import { CheckCircle2, Monitor, Printer, Usb, Wifi, Bluetooth, Share2, Info, Eye } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ResourceTable } from "@/components/shared/resource-table";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { FieldDef } from "@/components/shared/entity-form";
import { devicePrinterId, setDevicePrinterId, deviceAutoPrint, setDeviceAutoPrint, testPrint, browserPrint, supportsSerial, supportsUsb, type PrinterConfig } from "@/components/receipt/printing";
import type { ReceiptData, ReceiptDesign } from "@/lib/receipt/types";

const CONNECTIONS = [
  { value: "browser", label: "Browser print dialog (any printer with a Windows driver)" },
  { value: "network", label: "Network / LAN (Ethernet or Wi-Fi, ESC/POS, port 9100)" },
  { value: "usb", label: "USB, direct ESC/POS from Chrome/Edge (WebUSB)" },
  { value: "serial", label: "Serial or Bluetooth (COM port, Web Serial)" },
  { value: "windows_share", label: "Shared Windows printer (\\\\PC\\Share, server on Windows)" },
];
const ICONS: Record<string, React.ElementType> = { browser: Monitor, network: Wifi, usb: Usb, serial: Bluetooth, windows_share: Share2 };

export function PrintersView({ rows, branches, activeBranchId, canEdit, sample }: {
  rows: Record<string, unknown>[]; branches: { id: number; name: string }[]; activeBranchId: number; canEdit: boolean;
  sample: { data: ReceiptData; design: ReceiptDesign };
}) {
  const [mine, setMine] = React.useState<number | null>(null);
  const [auto, setAuto] = React.useState<boolean | null>(null);
  const [busy, setBusy] = React.useState<number | null>(null);
  const [preview, setPreview] = React.useState<Record<string, unknown> | null>(null);
  const previewUrl = (r: Record<string, unknown>) => `/print/test?paper=${r.paper}${r.template ? `&template=${r.template}` : ""}&preview=1`;
  const [caps, setCaps] = React.useState({ usb: false, serial: false });
  React.useEffect(() => { setMine(devicePrinterId(activeBranchId)); setAuto(deviceAutoPrint()); setCaps({ usb: supportsUsb(), serial: supportsSerial() }); }, [activeBranchId]);

  const fields: FieldDef[] = [
    { name: "branch_id", label: "Branch", type: "select", required: true, options: branches.map((b) => ({ value: b.id, label: b.name })) },
    { name: "name", label: "Name", required: true, placeholder: "Counter 1 receipt printer" },
    { name: "connection", label: "Connection", type: "select", required: true, options: CONNECTIONS, full: true },
    { name: "address", label: "IP address or share", placeholder: "192.168.1.50  or  \\\\SHOP-PC\\POS80", hint: "Network: the printer's IP. Shared Windows printer: \\\\COMPUTER\\ShareName. Leave empty for USB, serial and browser." },
    { name: "port", label: "Port", type: "number", placeholder: "9100", hint: "Network printers only (usually 9100)." },
    { name: "purpose", label: "Used for", type: "select", required: true, options: [
      { value: "receipt", label: "Receipts (thermal 58 / 80 mm)" }, { value: "invoice", label: "A4 / A5 invoices (office printer)" }, { value: "label", label: "Barcode labels (label printer)" },
    ] },
    { name: "paper", label: "Paper", type: "select", required: true, options: [
      { value: "80mm", label: "80 mm roll" }, { value: "58mm", label: "58 mm roll" }, { value: "a4", label: "A4 sheet" }, { value: "a5", label: "A5 sheet" }, { value: "label", label: "Labels (size below)" },
    ] },
    { name: "chars_per_line", label: "Characters per line", type: "number", required: true, hint: "Direct (ESC/POS) printing only. 80 mm: 48 (or 42). 58 mm: 32." },
    { name: "template", label: "Receipt layout", type: "select", emptyOption: "As in the bill designer", options: [
      { value: "market", label: "Supermarket (codes, qty, price columns)" }, { value: "elegant", label: "Elegant" }, { value: "classic", label: "Classic" }, { value: "compact", label: "Compact" }, { value: "modern", label: "Modern" },
    ], hint: "Receipt printers: this printer's own layout. Fields, logo and texts come from the bill designer." },
    { name: "copies", label: "Copies per sale", type: "number", required: true, step: "1", hint: "1–5. Extra copies are marked COPY." },
    { name: "auto_print", label: "Print after payment", type: "select", emptyOption: "As in the bill designer", options: [{ value: "true", label: "Always, automatically" }, { value: "false", label: "Only when the cashier presses Print" }] },
    { name: "label_width_mm", label: "Label width (mm)", type: "number", step: "1", placeholder: "50", hint: "Label printers only." },
    { name: "label_height_mm", label: "Label height (mm)", type: "number", step: "1", placeholder: "30", hint: "Label printers only." },
    { name: "baud_rate", label: "Baud rate", type: "number", placeholder: "9600", hint: "Serial/Bluetooth only." },
    { name: "cut", label: "Cut paper after the receipt", type: "checkbox" },
    { name: "open_drawer", label: "Open the cash drawer", type: "checkbox" },
    { name: "print_logo", label: "Print the logo", type: "checkbox" },
    { name: "is_default", label: "Default printer of the branch", type: "checkbox" },
    { name: "is_active", label: "Active", type: "checkbox" },
  ];

  const chooseHere = (r: Record<string, unknown>) => {
    const id = Number(r.id);
    const next = mine === id ? null : id;
    setDevicePrinterId(Number(r.branch_id), next);
    setMine(next);
    toast.success(next ? `This computer now prints to “${r.name}”` : "This computer follows the register / branch default printer again");
  };

  const test = async (r: Record<string, unknown>) => {
    const p = r as unknown as PrinterConfig;
    setBusy(p.id);
    try {
      if (p.connection === "browser") await browserPrint(`/print/test?paper=${p.paper}${p.template ? `&template=${p.template}` : ""}`);
      else await testPrint({ ...p, chars_per_line: Number(p.chars_per_line), port: p.port ? Number(p.port) : null }, sample);
      toast.success(`Test page sent to “${p.name}”`);
    } catch (e) {
      toast.error((e as Error).message || "Printing failed");
    } finally {
      setBusy(null);
    }
  };

  const toggleAuto = (v: boolean | null) => { setDeviceAutoPrint(v); setAuto(v); };

  return (
    <div className="grid gap-5">
      <ResourceTable resource="printers" label="Printer" title="Printers"
        description="Receipt (58/80 mm), A4/A5 invoice and label printers for each branch. Choose a default per branch and kind, or set printers on each register under Branches &amp; registers."
        rows={rows} canEdit={canEdit} fields={fields}
        defaults={{ branch_id: activeBranchId, connection: "network", port: 9100, purpose: "receipt", paper: "80mm", chars_per_line: 48, copies: 1, auto_print: "", template: "", cut: true, print_logo: true, is_active: true, is_default: rows.length === 0 }}
        columns={[
          { key: "name", label: "Name" }, { key: "branch_name", label: "Branch" },
          { key: "connection", label: "Connection", type: "lookup", lookup: { browser: "Browser", network: "Network", usb: "USB", serial: "Serial / Bluetooth", windows_share: "Windows share" } },
          { key: "purpose", label: "Used for", type: "lookup", lookup: { receipt: "Receipts", invoice: "A4 / A5", label: "Labels" } },
          { key: "address", label: "Address" }, { key: "paper", label: "Paper", type: "lookup", lookup: { "58mm": "58 mm", "80mm": "80 mm", a4: "A4", a5: "A5", label: "Label" } },
          { key: "copies", label: "Copies" }, { key: "is_default", label: "Default", type: "bool" }, { key: "is_active", label: "Active", type: "bool" },
        ]}
        rowActions={(r) => {
          const Icon = ICONS[String(r.connection)] ?? Printer;
          return (
            <>
              {(r.purpose ?? "receipt") === "receipt" && (
                <Button variant={mine === Number(r.id) ? "success" : "ghost"} size="sm" onClick={() => chooseHere(r)} aria-pressed={mine === Number(r.id)}>
                  {mine === Number(r.id) ? <CheckCircle2 className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}{mine === Number(r.id) ? "Used here" : "Use here"}
                </Button>
              )}
              {r.purpose !== "label" && <Button variant="ghost" size="sm" onClick={() => setPreview(r)}><Eye className="h-4 w-4" />Preview</Button>}
              {r.purpose !== "label" && <Button variant="ghost" size="sm" loading={busy === Number(r.id)} onClick={() => test(r)}><Icon className="h-4 w-4" />Test</Button>}
              {r.purpose === "label" && <Link className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm hover:bg-surface-2" href="/products"><Printer className="h-4 w-4" />Print labels from Products</Link>}
            </>
          );
        }}
      />
      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        {preview && (
          <DialogContent title={`Print preview · ${String(preview.name)}`} description={`${String(preview.paper).toUpperCase()} · ${preview.template ? `layout “${String(preview.template)}”` : "bill designer layout"} · sample sale`} size="lg">
            <iframe title="Receipt preview" src={previewUrl(preview)} className="h-[70vh] w-full rounded-lg border border-line bg-surface-2" />
          </DialogContent>
        )}
      </Dialog>
      <Card>
        <CardHeader title="Which printer prints what" description="Each register (terminal) can have its own receipt, A4/A5 and label printer under Settings > Branches & registers. Without one, the branch default printer of that kind is used." />
        <div className="grid gap-2 px-5 pb-5 pt-4 text-sm text-muted sm:grid-cols-3">
          <p><strong className="text-ink">Receipts</strong>: the printer chosen on this computer (“Use here”), then the register’s receipt printer, then the branch default.</p>
          <p><strong className="text-ink">A4 / A5 invoices</strong>: the register’s invoice printer, then the branch default. They always print through the print dialog.</p>
          <p><strong className="text-ink">Labels</strong>: label printers appear as label sizes on the label printing page (Products &gt; Print labels).</p>
        </div>
      </Card>
      <Card>
        <CardHeader title="This computer" description="These choices are saved in this browser only, so every till can use its own printer." />
        <div className="grid gap-4 px-5 pb-5 pt-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Print automatically after payment:</span>
            {([[null, "As in the bill design"], [true, "Always"], [false, "Never"]] as const).map(([v, l]) => (
              <Button key={String(v)} size="sm" variant={auto === v ? "primary" : "outline"} onClick={() => toggleAuto(v)} aria-pressed={auto === v}>{l}</Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={caps.usb ? "success" : "neutral"}>USB printing {caps.usb ? "available in this browser" : "needs Chrome or Edge"}</Badge>
            <Badge tone={caps.serial ? "success" : "neutral"}>Serial / Bluetooth {caps.serial ? "available in this browser" : "needs Chrome or Edge"}</Badge>
          </div>
          <p className="flex gap-2 rounded-lg bg-info-soft p-3 text-info"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Easiest setup on Windows: install the printer’s own driver and choose <strong>Browser print dialog</strong>, or connect the printer to the network and choose <strong>Network</strong>.
            USB direct printing needs the WinUSB driver (see the user guide). <strong>Silent printing</strong> (no print dialog) works in two ways only: Network / USB / Serial printers (sent directly), or browser printing when the
            OryxPOS desktop shortcut starts Edge/Chrome with <code>--kiosk-printing</code>, which prints to the Windows <em>default</em> printer. A normal browser window always shows the print dialog.</span>
          </p>
        </div>
      </Card>
    </div>
  );
}
