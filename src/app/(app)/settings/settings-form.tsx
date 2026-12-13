"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea, Field, Checkbox } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { BusinessSettings } from "@/server/settings";

export interface SettingField {
  name: string; label: string; type?: "text" | "number" | "select" | "checkbox" | "textarea" | "email";
  options?: { value: string; label: string }[]; hint?: string; full?: boolean; required?: boolean; step?: string; maxLength?: number;
}

/** Inline settings group form (PUT /api/v1/settings/:group). `children` receives live values (e.g. for a receipt preview). */
export function SettingsForm({ group, title, description, fields, initial, canEdit }: {
  group: string; title: string; description?: string; fields: SettingField[]; initial: Record<string, unknown>; canEdit: boolean;
  /** Live preview shown beside the form (functions cannot cross the server/client boundary, so previews are named). */
}) {
  const router = useRouter();
  const [values, setValues] = React.useState<Record<string, unknown>>(initial);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setErrors({});
    try {
      await api("PUT", `/api/v1/settings/${group}`, values);
      toast.success(`${title} saved`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) { setErrors(err.fieldErrors()); toast.error(err.message); } else toast.error("Could not save.");
    } finally { setSaving(false); }
  }

  const form = (
    <form onSubmit={save} noValidate>
      <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const v = values[f.name];
          const id = `${group}-${f.name}`;
          if (f.type === "checkbox") return (
            <div key={f.name} className={cn("sm:col-span-2")}>
              <Checkbox label={f.label} checked={!!v} onChange={(e) => set(f.name, e.target.checked)} />
              {f.hint && <p className="ml-6 text-xs text-muted">{f.hint}</p>}
            </div>
          );
          let control: React.ReactNode;
          if (f.type === "select") control = <Select id={id} value={String(v ?? "")} onChange={(e) => set(f.name, e.target.value)}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
          else if (f.type === "textarea") control = <Textarea id={id} value={String(v ?? "")} maxLength={f.maxLength} onChange={(e) => set(f.name, e.target.value)} />;
          else control = <Input id={id} type={f.type ?? "text"} step={f.step} value={v == null ? "" : String(v)} maxLength={f.maxLength}
            onChange={(e) => set(f.name, f.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)} className={f.type === "number" ? "text-right" : undefined} />;
          return <Field key={f.name} label={f.label} htmlFor={id} hint={f.hint} error={errors[f.name]} required={f.required} className={cn((f.full || f.type === "textarea") && "sm:col-span-2")}>{control}</Field>;
        })}
      </fieldset>
      {canEdit && (
        <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
          {dirty && <Button variant="ghost" onClick={() => { setValues(initial); setErrors({}); }}>Discard changes</Button>}
          <Button type="submit" loading={saving} disabled={!dirty}>Save</Button>
        </div>
      )}
    </form>
  );

  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>
        {form}
      </CardBody>
    </Card>
  );
}
