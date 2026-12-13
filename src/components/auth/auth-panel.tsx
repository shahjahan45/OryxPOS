import { BarChart3, ShieldCheck, WifiOff, Zap } from "lucide-react";
import { BrandLogo } from "@/components/app/brand-mark";

/** Left-hand brand panel shared by the back-office and cashier sign-in pages. */
export function AuthPanel({ title, sub, businessName }: { title: string; sub: string; businessName: string }) {
  const points = [
    { icon: Zap, t: "Quick billing with barcode, shortcuts and parallel bills" },
    { icon: WifiOff, t: "Keeps selling offline and syncs when the internet is back" },
    { icon: BarChart3, t: "Live stock, branches and reports in one place" },
    { icon: ShieldCheck, t: "Separate cashier and admin sign-in, roles and audit log" },
  ];
  return (
    <div className="relative hidden flex-col justify-between overflow-hidden bg-[#07090e] p-10 text-white lg:flex">
      <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-orange-600/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-20 h-[26rem] w-[26rem] rounded-full bg-rose-700/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" />
      <div className="relative"><BrandLogo tone="light" sub={businessName} /></div>
      <div className="relative max-w-md animate-page-in">
        <h2 className="text-[34px] font-semibold leading-[1.15] tracking-tight">{title}</h2>
        <p className="mt-3 text-[15px] text-slate-300">{sub}</p>
        <ul className="mt-8 space-y-3">
          {points.map((p) => (
            <li key={p.t} className="flex items-center gap-3 text-[14px] text-slate-200">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] ring-1 ring-white/10"><p.icon className="h-4 w-4 text-orange-400" /></span>{p.t}
            </li>
          ))}
        </ul>
      </div>
      <p className="relative text-xs text-slate-500">OryxPOS · Secure sign-in · Sessions end automatically when idle</p>
    </div>
  );
}
