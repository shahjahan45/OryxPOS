"use client";
import * as React from "react";
import { makeT } from "@/lib/i18n/messages";

/** Till texts (Settings > Language overrides travel with the cached catalogue, so they work offline too). */
const Ctx = React.createContext(makeT({}));
export function PosTextProvider({ messages, children }: { messages?: Record<string, string>; children: React.ReactNode }) {
  const t = React.useMemo(() => makeT(messages ?? {}), [messages]);
  return <Ctx.Provider value={t}>{children}</Ctx.Provider>;
}
export const usePosT = () => React.useContext(Ctx);
