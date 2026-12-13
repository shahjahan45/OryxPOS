"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function SequenceEditor({ branchId, docType, label, prefix, next }: { branchId: number; docType: string; label: string; prefix: string; next: number }) {
  const [open, setOpen] = React.useState(false);
  const [p, setP] = React.useState(prefix);
  const [n, setN] = React.useState(String(next));
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      await api("PUT", "/api/v1/settings/sequences", { branch_id: branchId, doc_type: docType, prefix: p, next_number: Number(n) });
      toast.success("Numbering updated"); setOpen(false); router.refresh();
    } catch (err) { toast.error(err instanceof ApiError ? err.message : "Could not save."); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setP(prefix); setN(String(next)); } }}>
      <DialogTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Edit ${label} numbering`}><Pencil className="h-4 w-4" /></Button></DialogTrigger>
      {open && (
        <DialogContent title={`${label} numbering`} size="sm">
          <form onSubmit={save} className="grid gap-4">
            <Field label="Prefix" htmlFor="seq-prefix" hint="Letters, numbers, / _ - (up to 20)"><Input id="seq-prefix" value={p} maxLength={20} onChange={(e) => setP(e.target.value)} /></Field>
            <Field label="Next number" htmlFor="seq-next" hint={`Must be ${next} or higher.`}><Input id="seq-next" type="number" min={next} step="1" value={n} onChange={(e) => setN(e.target.value)} className="text-right" /></Field>
            <div className="flex justify-end gap-2 border-t border-line pt-4"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
