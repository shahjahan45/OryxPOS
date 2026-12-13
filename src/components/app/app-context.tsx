"use client";
import * as React from "react";
import { formatMoney, type CurrencyFmt } from "@/lib/format";

export interface ClientUser {
  id: number; name: string; email: string; roleName: string; roleSlug: string; permissions: string[];
  activeBranchId: number | null; allBranches: boolean; discountLimitPct: number | null;
}
export interface ClientBranch { id: number; name: string; code: string }
export interface AppContextValue {
  user: ClientUser;
  branches: ClientBranch[];
  currency: CurrencyFmt;
  businessName: string;
  timezone: string;
  taxLabel: string;
  pricesIncludeTax: boolean;
}

const Ctx = React.createContext<AppContextValue | null>(null);
export function AppProvider({ value, children }: { value: AppContextValue; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useApp() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
export function useCan() {
  const { user } = useApp();
  return React.useCallback((...perms: string[]) => perms.some((p) => user.permissions.includes(p)), [user.permissions]);
}
export function useMoney() {
  const { currency } = useApp();
  return React.useCallback((n: number | string | null | undefined) => formatMoney(n, currency), [currency]);
}
export function Money({ value, className }: { value: number | string | null | undefined; className?: string }) {
  const fmt = useMoney();
  return <span className={"num " + (className ?? "")}>{fmt(value)}</span>;
}
