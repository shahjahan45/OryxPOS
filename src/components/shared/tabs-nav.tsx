"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function TabsNav({ tabs }: { tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className="scroll-thin mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Sections">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
            className={cn("relative -mb-px whitespace-nowrap px-3 py-2.5 text-sm font-medium transition-colors duration-150", active ? "text-brand" : "text-muted hover:text-ink")}>
            {t.label}
            {active && <motion.span layoutId="tabs-nav-underline" className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
          </Link>
        );
      })}
    </nav>
  );
}
