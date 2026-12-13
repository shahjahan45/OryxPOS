"use client";
import * as React from "react";
import { Pencil, Plus, Trash2, Inbox, ArrowUp, ArrowDown, ChevronsUpDown, Download, Search } from "lucide-react";
import { downloadCsv } from "@/lib/csv";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { EntityForm, type FieldDef } from "./entity-form";
import { ConfirmAction } from "./confirm-action";
import { useMoney } from "@/components/app/app-context";
import { cn } from "@/lib/utils";

export interface ColDef { key: string; label: string; type?: "text" | "bool" | "money" | "percent" | "lookup"; lookup?: Record<string, string>; align?: "right" }

export function ResourceTable({ resource, label, title, description, rows: allRows, columns, fields, canEdit, canDelete = canEdit, defaults, endpointBase, idKey = "id", rowActions }: {
  resource: string; label: string; title: string; description?: string; rows: Record<string, unknown>[]; columns: ColDef[];
  fields: FieldDef[]; canEdit: boolean; canDelete?: boolean; defaults?: Record<string, unknown>;
  /** Custom API base (default /api/v1/resources/:resource) and the row key used in URLs. */
  endpointBase?: string; idKey?: string;
  /** Extra buttons shown before edit/delete on each row. */
  rowActions?: (r: Record<string, unknown>) => React.ReactNode;
}) {
  const money = useMoney();
  const [sort, setSort] = React.useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [q, setQ] = React.useState("");
  const text = (c: ColDef, r: Record<string, unknown>) => {
    const v = r[c.key];
    if (c.type === "bool") return v ? "Yes" : "No";
    if (c.type === "lookup") return c.lookup?.[String(v)] ?? "";
    return v == null ? "" : String(v);
  };
  const rows = React.useMemo(() => {
    let out = allRows;
    const needle = q.trim().toLowerCase();
    if (needle) out = out.filter((r) => columns.some((c) => text(c, r).toLowerCase().includes(needle)));
    if (sort) {
      const c = columns.find((x) => x.key === sort.key)!;
      const numeric = c.type === "money" || c.type === "percent";
      out = [...out].sort((a, b) => {
        const x = numeric ? Number(a[c.key] ?? 0) - Number(b[c.key] ?? 0) : text(c, a).localeCompare(text(c, b), undefined, { numeric: true, sensitivity: "base" });
        return x * sort.dir;
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allRows, q, sort, columns]);
  const toggleSort = (key: string) => setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));
  const exportCsv = () => downloadCsv(`${resource}-${new Date().toISOString().slice(0, 10)}`, columns.map((c) => c.label), rows.map((r) => columns.map((c) => (c.type === "money" || c.type === "percent" ? Number(r[c.key] ?? 0) : text(c, r)))));
  const endpoint = endpointBase ?? `/api/v1/resources/${resource}`;
  const cell = (c: ColDef, r: Record<string, unknown>) => {
    const v = r[c.key];
    if (c.type === "bool") return v ? <Badge tone="success">Yes</Badge> : <Badge tone="neutral">No</Badge>;
    if (c.type === "money") return <span className="num">{money(v as number)}</span>;
    if (c.type === "percent") return <span className="num">{Number(v)}%</span>;
    if (c.type === "lookup") return c.lookup?.[String(v)] ?? "—";
    return v == null || v === "" ? <span className="text-muted">—</span> : String(v);
  };
  return (
    <Card>
      <CardHeader title={title} description={description} action={
        <div className="flex flex-wrap items-center gap-2">
          {allRows.length > 8 && (
            <label className="relative">
              <span className="sr-only">Search {title.toLowerCase()}</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="h-8 w-40 rounded-lg border border-line-strong bg-surface pl-8 pr-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20" />
            </label>
          )}
          {allRows.length > 0 && <Button size="sm" variant="outline" onClick={exportCsv} aria-label={`Export ${title} to CSV`}><Download className="h-4 w-4" />CSV</Button>}
          {canEdit && <EntityForm title={`New ${label.toLowerCase()}`} endpoint={endpoint} fields={fields} initial={defaults} trigger={<Button size="sm"><Plus className="h-4 w-4" />Add</Button>} successMessage={`${label} created`} />}
        </div>
      } />
      {rows.length === 0 ? <EmptyState icon={Inbox} title={q ? "Nothing matches the filter" : `No ${title.toLowerCase()} yet`} /> : (
        <Table>
          <thead><tr>{columns.map((c) => (
            <Th key={c.key} align={c.align}>
              <button type="button" onClick={() => toggleSort(c.key)} className={cn("inline-flex items-center gap-1 uppercase hover:text-ink", c.align === "right" && "flex-row-reverse")}
                aria-label={`Sort by ${c.label}`}>
                {c.label}
                {sort?.key === c.key ? (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
              </button>
            </Th>
          ))}{(canEdit || canDelete || rowActions) && <Th align="right"><span className="sr-only">Actions</span></Th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r[idKey])} className="hover:bg-surface-2/60">
                {columns.map((c) => <Td key={c.key} align={c.align}>{cell(c, r)}</Td>)}
                {(canEdit || canDelete || rowActions) && (
                  <Td align="right">
                    <div className="flex justify-end gap-1">
                      {rowActions?.(r)}
                      {canEdit && <EntityForm title={`Edit ${label.toLowerCase()}`} endpoint={endpoint} id={r[idKey] as number | string} fields={fields} initial={r}
                        trigger={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${String(r.name ?? "")}`}><Pencil className="h-4 w-4" /></Button>} />}
                      {canDelete && <ConfirmAction title={`Delete ${label.toLowerCase()}`} message={<>Delete <strong>{String(r.name ?? r.code ?? "")}</strong>? This cannot be undone from the screen.</>}
                        endpoint={`${endpoint}/${r[idKey]}`} method="DELETE" confirmLabel="Delete" successMessage={`${label} deleted`}
                        trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${String(r.name ?? "")}`}><Trash2 className="h-4 w-4 text-danger" /></Button>} />}
                    </div>
                  </Td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
