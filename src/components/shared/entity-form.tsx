"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export interface FieldDef {
  name: string;
  label: string;
  type?: "text" | "number" | "email" | "textarea" | "select" | "checkbox" | "date" | "password";
  options?: { value: string | number; label: string }[];
  required?: boolean;
  hint?: string;
  full?: boolean;
  step?: string;
  placeholder?: string;
  emptyOption?: string;
}

export function EntityForm({ title, description, endpoint, id, fields, initial, trigger, successMessage, onSaved, size = "md", submitLabel, hidden }: {
  title: string; description?: string; endpoint: string; id?: number | string | null; fields: FieldDef[];
  initial?: Record<string, unknown>; trigger: React.ReactNode; successMessage?: string;
  onSaved?: (data: { id?: number }) => void; size?: "sm" | "md" | "lg"; submitLabel?: string;
  /** Values sent with the form but not shown (e.g. the parent of a new variant). */
  hidden?: Record<string, unknown>;
}) {
  const [open, setOpen] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);
  const router = useRouter();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body: Record<string, unknown> = { ...(hidden ?? {}) };
    for (const f of fields) {
      if (f.type === "checkbox") body[f.name] = fd.get(f.name) === "on";
      else {
        const v = fd.get(f.name);
        body[f.name] = v === null ? null : String(v);
        if (f.type === "number" && v !== "" && v !== null) body[f.name] = Number(v);
      }
    }
    setLoading(true);
    setErrors({});
    try {
      const res = await api<{ id?: number }>(id ? "PUT" : "POST", id ? `${endpoint}/${id}` : endpoint, body);
      toast.success(successMessage ?? (id ? "Changes saved" : "Created"));
      setOpen(false);
      onSaved?.(res);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = err.fieldErrors();
        setErrors(fe);
        if (!Object.keys(fe).length || !fields.some((f) => fe[f.name])) toast.error(err.message);
      } else toast.error("Could not save.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setErrors({}); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      {open && (
        <DialogContent title={title} description={description} size={size}>
          <form id="entity-form" onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
            {fields.map((f) => {
              const val = initial?.[f.name];
              const common = { id: `f-${f.name}`, name: f.name, "aria-invalid": !!errors[f.name] || undefined, required: f.required };
              let control: React.ReactNode;
              if (f.type === "checkbox") {
                return (
                  <div key={f.name} className={cn(f.full && "sm:col-span-2")}>
                    <Checkbox label={f.label} name={f.name} defaultChecked={val === undefined ? true : !!val} />
                    {f.hint && <p className="text-xs text-muted">{f.hint}</p>}
                  </div>
                );
              }
              if (f.type === "textarea") control = <Textarea {...common} defaultValue={(val as string) ?? ""} placeholder={f.placeholder} />;
              else if (f.type === "select")
                control = (
                  <Select {...common} defaultValue={val == null ? "" : String(val)}>
                    {f.emptyOption !== undefined && <option value="">{f.emptyOption}</option>}
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                );
              else control = <Input {...common} type={f.type ?? "text"} step={f.step ?? (f.type === "number" ? "any" : undefined)} defaultValue={val == null ? "" : String(val)} placeholder={f.placeholder} className={f.type === "number" ? "text-right" : undefined} />;
              return (
                <Field key={f.name} label={f.label} htmlFor={`f-${f.name}`} error={errors[f.name]} hint={f.hint} required={f.required} className={cn((f.full || f.type === "textarea") && "sm:col-span-2")}>
                  {control}
                </Field>
              );
            })}
          </form>
          <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="entity-form" loading={loading}>{submitLabel ?? (id ? "Save changes" : "Create")}</Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
