"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Upload, RotateCcw } from "lucide-react";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { api, ApiError } from "@/lib/api-client";

const GROUPS: Record<string, string> = { receipt: "Receipts & invoices", status: "Payment statuses", login: "Sign-in page", pos: "POS till", portal: "Customer portal" };

export function LanguageEditor({ canEdit, defaults, initial }: {
  canEdit: boolean; defaults: Record<string, string>; initial: { language: string; direction: "ltr" | "rtl"; overrides: Record<string, string> };
}) {
  const router = useRouter();
  const [language, setLanguage] = React.useState(initial.language);
  const [direction, setDirection] = React.useState(initial.direction);
  const [ov, setOv] = React.useState<Record<string, string>>(initial.overrides);
  const [group, setGroup] = React.useState("receipt");
  const [q, setQ] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const keys = Object.keys(defaults).filter((k) => k.startsWith(group + ".") && (!q || k.includes(q.toLowerCase()) || defaults[k].toLowerCase().includes(q.toLowerCase()) || (ov[k] ?? "").toLowerCase().includes(q.toLowerCase())));
  const changed = Object.keys(ov).filter((k) => ov[k]?.trim()).length;
  const dirty = JSON.stringify({ language, direction, ov }) !== JSON.stringify({ language: initial.language, direction: initial.direction, ov: initial.overrides });

  async function save() {
    setBusy(true);
    const overrides = Object.fromEntries(Object.entries(ov).filter(([k, v]) => v.trim() && k in defaults && v !== defaults[k]));
    try {
      await api("PUT", "/api/v1/settings/locale", { language: language.trim() || "en", direction, overrides });
      toast.success("Language saved. The POS picks it up on its next catalogue refresh.");
      router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  function exportJson() {
    const data = Object.fromEntries(Object.keys(defaults).map((k) => [k, ov[k] || defaults[k]]));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ language, direction, texts: data }, null, 2)], { type: "application/json" }));
    a.download = `pos-texts-${language || "en"}.json`; a.click();
  }
  async function importJson(f: File) {
    try {
      const j = JSON.parse(await f.text());
      const texts: Record<string, string> = j.texts ?? j;
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(texts)) if (k in defaults && typeof v === "string" && v !== defaults[k]) next[k] = v.slice(0, 500);
      setOv(next);
      if (typeof j.language === "string") setLanguage(j.language.slice(0, 10));
      if (j.direction === "rtl" || j.direction === "ltr") setDirection(j.direction);
      toast.success(`${Object.keys(next).length} texts loaded. Review and save.`);
    } catch { toast.error("That file is not a valid texts file."); }
  }

  return (
    <div className="grid gap-5">
      <Card>
        <CardHeader title="Language" description="Receipts, the sign-in page, the POS till and the customer portal can be shown in any language: type your own text next to each English original, or export the list, translate it and import it back." />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Language code" htmlFor="lg-code" hint="e.g. en, fr, es, si, ta, ar (used for the page language)">
            <Input id="lg-code" value={language} maxLength={10} disabled={!canEdit} onChange={(e) => setLanguage(e.target.value)} />
          </Field>
          <Field label="Text direction" htmlFor="lg-dir" hint="Right-to-left for Arabic, Hebrew, Urdu…">
            <Select id="lg-dir" value={direction} disabled={!canEdit} onChange={(e) => setDirection(e.target.value as "ltr" | "rtl")}><option value="ltr">Left to right</option><option value="rtl">Right to left</option></Select>
          </Field>
          <div className="flex flex-wrap items-end gap-2">
            <Button variant="outline" onClick={exportJson}><Download className="h-4 w-4" />Export texts</Button>
            {canEdit && <><Button variant="outline" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" />Import</Button>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} /></>}
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Texts" description={`${changed} of ${Object.keys(defaults).length} texts changed. Leave a box empty to use the English text. {name}-style placeholders must be kept.`}
          action={canEdit && <Button disabled={!dirty} loading={busy} onClick={save}>Save</Button>} />
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 pb-3">
          {Object.entries(GROUPS).map(([g, label]) => (
            <button key={g} onClick={() => setGroup(g)} className={`h-8 rounded-full px-3 text-[13px] font-medium ${group === g ? "bg-ink text-white" : "bg-surface-2 hover:bg-line"}`}>{label}</button>
          ))}
          <Input aria-label="Filter texts" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} className="ml-auto h-8 w-48" />
        </div>
        <ul className="divide-y divide-line">
          {keys.map((k) => (
            <li key={k} className="grid gap-2 px-5 py-2.5 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
              <div className="min-w-0"><p className="truncate text-sm">{defaults[k]}</p><p className="truncate font-mono text-[11px] text-muted">{k}</p></div>
              <Input aria-label={`Text for ${k}`} value={ov[k] ?? ""} placeholder={defaults[k]} disabled={!canEdit} dir={direction} maxLength={500} onChange={(e) => setOv((o) => ({ ...o, [k]: e.target.value }))} />
              <div className="flex w-20 justify-end">{ov[k]?.trim() ? (canEdit ? <Button variant="ghost" size="icon-sm" aria-label={`Reset ${k}`} onClick={() => setOv((o) => { const n = { ...o }; delete n[k]; return n; })}><RotateCcw className="h-4 w-4" /></Button> : <Badge tone="brand" icon={false}>Changed</Badge>) : null}</div>
            </li>
          ))}
          {keys.length === 0 && <li className="px-5 py-6 text-sm text-muted">No texts match.</li>}
        </ul>
      </Card>
    </div>
  );
}
