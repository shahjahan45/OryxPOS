"use client";
import * as React from "react";
import { Toaster } from "sonner";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type ThemePref = "light" | "dark" | "system";
const KEY = "pos.theme";

/** Runs before first paint (inlined in <head>) so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('${KEY}')||'light';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})()`;

function systemDark() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.classList.toggle("dark", pref === "dark" || (pref === "system" && systemDark()));
  window.setTimeout(() => root.classList.remove("theme-switching"), 50);
}

const listeners = new Set<() => void>();
function readPref(): ThemePref {
  try { return (localStorage.getItem(KEY) as ThemePref) || "light"; } catch { return "light"; }
}

export function setThemePref(pref: ThemePref) {
  try { localStorage.setItem(KEY, pref); } catch {}
  applyTheme(pref);
  listeners.forEach((l) => l());
}

export function useTheme() {
  const pref = React.useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    readPref,
    () => "light" as ThemePref,
  );
  const [dark, setDark] = React.useState(false);
  React.useEffect(() => {
    const update = () => setDark(document.documentElement.classList.contains("dark"));
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSys = () => { if (readPref() === "system") applyTheme("system"); };
    mq.addEventListener("change", onSys);
    return () => { mo.disconnect(); mq.removeEventListener("change", onSys); };
  }, []);
  return { pref, dark, setPref: setThemePref };
}

/** Adopt the theme saved on the user's profile when this device has no choice yet. */
export function useProfileTheme(saved?: string | null) {
  React.useEffect(() => {
    if (!saved) return;
    let local: string | null = null;
    try { local = localStorage.getItem(KEY); } catch {}
    if (!local && (saved === "light" || saved === "dark" || saved === "system")) setThemePref(saved);
  }, [saved]);
}

export function ThemedToaster() {
  const { dark } = useTheme();
  return <Toaster position="top-right" richColors closeButton theme={dark ? "dark" : "light"} />;
}

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export function ThemeSegmented({ onChange, className }: { onChange?: (p: ThemePref) => void; className?: string }) {
  const { pref, setPref } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("inline-flex rounded-lg border border-line bg-surface-2 p-0.5", className)}>
      {OPTIONS.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={pref === o.value}
          onClick={() => { setPref(o.value); onChange?.(o.value); }}
          className={cn("press inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-muted",
            pref === o.value && "bg-surface text-ink shadow-card")}>
          <o.icon className="h-4 w-4" aria-hidden />{o.label}
        </button>
      ))}
    </div>
  );
}

/** Small icon button that flips light/dark. */
export function ThemeToggle({ className }: { className?: string }) {
  const { dark, setPref } = useTheme();
  return (
    <button type="button" onClick={() => setPref(dark ? "light" : "dark")} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      className={cn("press rounded-md p-2 text-muted hover:bg-surface-2 hover:text-ink", className)}>
      {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}
