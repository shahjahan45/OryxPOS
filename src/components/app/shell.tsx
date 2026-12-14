"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DM from "@radix-ui/react-dropdown-menu";
import { Menu, X, ChevronDown, ChevronRight, Pin, PinOff, LogOut, Store, Wifi, WifiOff, Search, ShieldCheck, UserRound, PanelLeftClose, PanelLeftOpen, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { NAV } from "./nav";
import { useApp } from "./app-context";
import { ThemeToggle, useTheme, useProfileTheme } from "./theme";
import { TILES, USAGE_KEY } from "./quick-access";
import { BrandLogo, BrandMark } from "./brand-mark";
import { CommandPalette } from "./command-palette";
import { NotificationBell } from "./notification-bell";
import { BRAND } from "@/lib/brand";

/** Counts visits to launcher destinations so Home can show "Frequently used" for this device. */
function useTrackUsage(pathname: string) {
  React.useEffect(() => {
    const tile = [...TILES].sort((a, b) => b.href.length - a.href.length).find((t) => pathname === t.href || pathname.startsWith(t.href + "/"));
    if (!tile) return;
    try {
      const u = JSON.parse(localStorage.getItem(USAGE_KEY) ?? "{}") as Record<string, number>;
      u[tile.href] = (u[tile.href] ?? 0) + 1;
      localStorage.setItem(USAGE_KEY, JSON.stringify(u));
    } catch {}
  }, [pathname]);
}

export function useOnline() {
  const [online, setOnline] = React.useState(true);
  React.useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

export function OnlineBadge({ pending = 0, iconOnlyOnPhone }: { pending?: number; iconOnlyOnPhone?: boolean }) {
  const online = useOnline();
  return (
    <span role="status" aria-label={online ? "Online" : "Offline"} className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset", online ? "bg-success-soft text-success ring-success/20" : "bg-danger-soft text-danger ring-danger/20")}>
      {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
      <span className={cn(iconOnlyOnPhone && "hidden sm:inline")}>{online ? "Online" : "Offline"}</span>
      {pending > 0 && <span className="ml-0.5 rounded-full bg-warning px-1.5 text-[10px] text-white">{pending} pending</span>}
    </span>
  );
}

export function BranchSwitcher({ compact }: { compact?: boolean }) {
  const { branches, user } = useApp();
  const router = useRouter();
  const current = branches.find((b) => b.id === user.activeBranchId);
  if (branches.length <= 1) {
    return <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-muted"><Store className="h-4 w-4 shrink-0" /><span className="truncate">{current?.name ?? "No branch"}</span></span>;
  }
  return (
    <DM.Root>
      <DM.Trigger className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium hover:bg-surface-2">
        <Store className="h-4 w-4 text-muted" />
        <span className={cn("max-w-24 truncate sm:max-w-40", compact && "sm:max-w-24")}>{current?.name ?? "Select branch"}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="start" sideOffset={6} className="z-50 min-w-52 rounded-xl border border-line bg-surface p-1 shadow-pop">
          <DM.Label className="px-2 py-1.5 text-xs font-medium text-muted">Switch branch</DM.Label>
          {branches.map((b) => (
            <DM.Item key={b.id} onSelect={async () => {
              try { await api("POST", "/api/v1/auth/branch", { branch_id: b.id }); router.refresh(); toast.success(`Switched to ${b.name}`); }
              catch (e) { toast.error((e as Error).message); }
            }} className={cn("flex cursor-pointer items-center justify-between rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2", b.id === user.activeBranchId && "font-semibold text-brand")}>
              {b.name}<span className="text-xs text-muted">{b.code}</span>
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

const menuItem = "flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface-2";

export function UserMenu() {
  const { user } = useApp();
  const router = useRouter();
  const { dark, setPref } = useTheme();
  const initials = user.name.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DM.Root>
      <DM.Trigger className="press flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-surface-2" aria-label="User menu">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-orange-400 to-orange-700 text-xs font-semibold text-white">{initials}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-36 truncate text-[13px] font-medium">{user.name}</span>
          <span className="block max-w-36 truncate text-[11px] text-muted">{user.roleName}</span>
        </span>
        <ChevronDown className="hidden h-3.5 w-3.5 text-muted md:block" />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={6} className="z-50 min-w-56 rounded-xl border border-line bg-surface p-1 shadow-pop">
          <div className="px-2 py-2">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <DM.Separator className="my-1 h-px bg-line" />
          <DM.Item onSelect={() => router.push("/profile")} className={menuItem}><UserRound className="h-4 w-4" /> Profile & account</DM.Item>
          <DM.Item onSelect={() => router.push("/account/security")} className={menuItem}><ShieldCheck className="h-4 w-4" /> Two-factor sign-in</DM.Item>
          <DM.Item onSelect={(e) => { e.preventDefault(); setPref(dark ? "light" : "dark"); }} className={menuItem}>
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} {dark ? "Light mode" : "Dark mode"}
          </DM.Item>
          <DM.Separator className="my-1 h-px bg-line" />
          <DM.Item onSelect={async () => { await api("POST", "/api/v1/auth/logout").catch(() => {}); window.location.href = "/login"; }}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-danger outline-none data-[highlighted]:bg-danger-soft">
            <LogOut className="h-4 w-4" /> Sign out
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

const SIDEBAR_KEY = "pos.sidebar";
const GROUPS_KEY = "pos.nav.closed";
const MENUS_KEY = "pos.nav.menus";

function useStoredState<T>(key: string, initial: T) {
  const [v, setV] = React.useState<T>(initial);
  React.useEffect(() => {
    try { const raw = localStorage.getItem(key); if (raw != null) setV(JSON.parse(raw)); } catch {}
  }, [key]);
  const set = React.useCallback((next: T) => { setV(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch {} }, [key]);
  return [v, set] as const;
}

function SidebarNav({ onNavigate, collapsed }: { onNavigate?: () => void; collapsed?: boolean }) {
  const { user } = useApp();
  const pathname = usePathname();
  const ok = React.useCallback((p?: string[]) => !p || p.some((x) => user.permissions.includes(x)), [user.permissions]);
  const items = NAV.filter((n) => ok(n.perms)).map((n) => ({ ...n, children: n.children?.filter((c) => ok(c.perms ?? n.perms)) }));
  const groups = [...new Set(items.map((i) => i.group))];
  const [closed, setClosed] = useStoredState<string[]>(GROUPS_KEY, []);
  const [openMenus, setOpenMenus] = useStoredState<string[]>(MENUS_KEY, []);
  const allHrefs = items.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
  const matches = (h: string) => pathname === h || pathname.startsWith(h + "/");
  /** The most specific menu link for this page wins, so only one entry is highlighted. */
  const best = allHrefs.filter(matches).sort((a, b) => b.length - a.length)[0];
  const linkCls = (active: boolean) => cn("group relative flex h-10 items-center gap-3 rounded-lg text-[13.5px] font-medium transition-[background-color,color] duration-150",
    collapsed ? "justify-center px-0" : "px-2.5",
    active ? "bg-white/[0.08] text-white" : "text-slate-300 hover:bg-white/[0.05] hover:text-white");
  return (
    <nav className={cn("flex flex-col gap-3 py-4", collapsed ? "px-2" : "px-3")} aria-label="Main">
      {groups.map((g) => {
        const groupItems = items.filter((i) => i.group === g);
        const hasActive = groupItems.some((i) => i.href === best || i.children?.some((c) => c.href === best));
        const isClosed = !collapsed && closed.includes(g) && !hasActive;
        return (
          <div key={g}>
            {collapsed ? <div className="mx-2 mb-2 h-px bg-white/10 first:hidden" /> : (
              <button type="button" onClick={() => setClosed(isClosed ? closed.filter((x) => x !== g) : [...closed, g])} aria-expanded={!isClosed}
                className="mb-1 flex w-full items-center justify-between rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-300">
                {g}<ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-300 ease-out", isClosed && "-rotate-90")} aria-hidden />
              </button>
            )}
            <Collapse open={!isClosed}>
              <ul className="space-y-0.5">
                {groupItems.map((i) => {
                  const kids = i.children && i.children.length > 1 ? i.children : null;
                  if (!kids) {
                    const href = i.children?.[0]?.href ?? i.href;
                    const active = best === href || best === i.href;
                    return (
                      <li key={i.href}>
                        <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={collapsed ? i.label : undefined} className={linkCls(active)}>
                          {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-orange-500" aria-hidden />}
                          <i.icon className={cn("h-[18px] w-[18px] shrink-0 transition-colors", active ? "text-orange-400" : "text-slate-400 group-hover:text-slate-200")} aria-hidden />
                          {!collapsed && <span className="truncate">{i.label}</span>}
                          {collapsed && <span className="sr-only">{i.label}</span>}
                        </Link>
                      </li>
                    );
                  }
                  const childActive = kids.some((c) => c.href === best);
                  const menuOpen = !collapsed && (openMenus.includes(i.label) || childActive);
                  if (collapsed) {
                    return (
                      <li key={i.label}>
                        <Link href={kids[0].href} onClick={onNavigate} title={i.label} className={linkCls(childActive)}>
                          {childActive && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-orange-500" aria-hidden />}
                          <i.icon className={cn("h-[18px] w-[18px] shrink-0", childActive ? "text-orange-400" : "text-slate-400 group-hover:text-slate-200")} aria-hidden />
                          <span className="sr-only">{i.label}</span>
                        </Link>
                      </li>
                    );
                  }
                  return (
                    <li key={i.label}>
                      <button type="button" aria-expanded={menuOpen} onClick={() => setOpenMenus(openMenus.includes(i.label) ? openMenus.filter((x) => x !== i.label) : [...openMenus, i.label])}
                        className={cn(linkCls(false), "w-full", childActive && "text-white")}>
                        <i.icon className={cn("h-[18px] w-[18px] shrink-0 transition-colors", childActive ? "text-orange-400" : "text-slate-400 group-hover:text-slate-200")} aria-hidden />
                        <span className="flex-1 truncate text-left">{i.label}</span>
                        <ChevronRight className={cn("h-4 w-4 text-slate-500 transition-transform duration-300 ease-out", menuOpen && "rotate-90 text-slate-300")} aria-hidden />
                      </button>
                      <Collapse open={menuOpen}>
                        <ul className="relative my-0.5 ml-[21px] space-y-0.5 border-l border-white/10 pl-3">
                          {kids.map((c, idx) => {
                            const active = best === c.href;
                            return (
                              <li key={c.href + c.label} style={{ transitionDelay: menuOpen ? `${idx * 30}ms` : "0ms" }}
                                className={cn("transition-[opacity,transform] duration-300 ease-out", menuOpen ? "translate-x-0 opacity-100" : "-translate-x-1 opacity-0")}>
                                <Link href={c.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
                                  className={cn("relative flex h-8 items-center rounded-md px-2.5 text-[13px] transition-colors duration-150",
                                    active ? "bg-orange-500/10 font-medium text-orange-300" : "text-slate-400 hover:bg-white/[0.05] hover:text-white")}>
                                  {active && <span className="absolute -left-[13px] top-1.5 bottom-1.5 w-[2px] rounded bg-orange-500" aria-hidden />}
                                  <span className="truncate">{c.label}</span>
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      </Collapse>
                    </li>
                  );
                })}
              </ul>
            </Collapse>
          </div>
        );
      })}
    </nav>
  );
}

/** Smooth height animation for menus (CSS grid rows, no measuring). */
function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} inert={!open}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  const { businessName } = useApp();
  return (
    <Link href="/home" className={cn("flex h-16 shrink-0 items-center border-b border-white/[0.08]", collapsed ? "justify-center px-0" : "px-4")} aria-label={`${BRAND.name} home`}>
      {collapsed ? <BrandMark title={BRAND.name} /> : <BrandLogo tone="light" sub={businessName} />}
    </Link>
  );
}

export function AppShell({ children, savedTheme }: { children: React.ReactNode; savedTheme?: string | null }) {
  useProfileTheme(savedTheme);
  const [open, setOpen] = React.useState(false);
  const [collapsed, setCollapsed] = useStoredState<boolean>(SIDEBAR_KEY, false);
  /** When the sidebar is not kept open it slides out over the page while the mouse is on it. */
  const [peek, setPeek] = React.useState(false);
  const narrow = collapsed && !peek;
  const [palette, setPalette] = React.useState(false);
  const pathname = usePathname();
  React.useEffect(() => setOpen(false), [pathname]);
  useTrackUsage(pathname);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); setCollapsed(!collapsed); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, setCollapsed]);
  // keep the sidebar where it was, also after a full page load (e.g. coming back from the till)
  const navScroll = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const v = Number(sessionStorage.getItem("pos.nav.scroll") ?? 0);
    if (navScroll.current && v > 0) navScroll.current.scrollTop = v;
  }, []);
  return (
    <div className={cn("app-root min-h-dvh transition-[padding] duration-200 ease-out", collapsed ? "lg:pl-[72px]" : "lg:pl-64")}>
      <aside onMouseEnter={() => collapsed && setPeek(true)} onMouseLeave={() => setPeek(false)}
        className={cn("no-print fixed inset-y-0 left-0 z-40 hidden flex-col bg-sidebar transition-[width,box-shadow] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] lg:flex", narrow ? "w-[72px]" : "w-64", collapsed && peek && "shadow-2xl shadow-black/50")}>
        <Brand collapsed={narrow} />
        <div ref={navScroll} onScroll={(e) => { try { sessionStorage.setItem("pos.nav.scroll", String(e.currentTarget.scrollTop)); } catch { /* private mode */ } }}
          className="scroll-thin flex-1 overflow-y-auto overflow-x-hidden"><SidebarNav collapsed={narrow} /></div>
        <button type="button" onClick={() => { setCollapsed(!collapsed); setPeek(false); }} title="Ctrl+B" aria-pressed={!collapsed}
          className={cn("flex h-12 shrink-0 items-center gap-3 border-t border-white/[0.08] text-[13px] text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-white", narrow ? "justify-center" : "px-5")}>
          {narrow ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : (
            <>
              {collapsed ? <Pin className="h-[18px] w-[18px]" /> : <PinOff className="h-[18px] w-[18px]" />}
              <span className="flex-1 text-left">Keep sidebar open</span>
              <span className={cn("relative h-5 w-9 rounded-full transition-colors duration-200", collapsed ? "bg-white/15" : "bg-orange-500")}>
                <span className={cn("absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-200", collapsed ? "translate-x-0.5" : "translate-x-[18px]")} />
              </span>
            </>
          )}
        </button>
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 animate-fade-in bg-slate-950/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] animate-slide-in-left flex-col bg-sidebar shadow-xl">
            <div className="flex items-center justify-between pr-3"><Brand /><button onClick={() => setOpen(false)} className="rounded-md p-2 text-slate-300 hover:bg-white/10" aria-label="Close menu"><X className="h-5 w-5" /></button></div>
            <div className="scroll-thin flex-1 overflow-y-auto"><SidebarNav onNavigate={() => setOpen(false)} /></div>
          </aside>
        </div>
      )}
      <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur-md sm:px-6">
        <button onClick={() => setOpen(true)} className="-ml-1 rounded-md p-2 hover:bg-surface-2 lg:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
        <BranchSwitcher />
        <button type="button" onClick={() => setPalette(true)} aria-label="Search everything (Ctrl+K)"
          className="group relative ml-2 hidden h-9 max-w-sm flex-1 items-center rounded-lg border border-line bg-surface-2 pl-9 pr-16 text-left text-[13px] text-muted transition-colors hover:border-line-strong hover:bg-surface md:flex">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted transition-colors group-hover:text-brand" />
          Search products, invoices, customers…
          <kbd className="kbd pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">Ctrl K</kbd>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <button type="button" onClick={() => setPalette(true)} className="rounded-md p-2 text-muted hover:bg-surface-2 hover:text-ink md:hidden" aria-label="Search"><Search className="h-5 w-5" /></button>
          <NotificationBell />
          <OnlineBadge iconOnlyOnPhone />
          <ThemeToggle className="hidden sm:inline-flex" />
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-6 sm:px-6">{children}</main>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}
