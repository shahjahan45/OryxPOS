import type { Metadata, Viewport } from "next";
import { MotionProvider } from "@/components/app/motion-provider";
import { THEME_SCRIPT, ThemedToaster } from "@/components/app/theme";
import "./globals.css";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = {
  title: { default: "OryxPOS", template: "%s · OryxPOS" },
  description: "OryxPOS: point of sale and back-office management",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
  applicationName: "OryxPOS",
  appleWebApp: { capable: true, title: "OryxPOS", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ea580c" }, { media: "(prefers-color-scheme: dark)", color: "#0a0d14" }], width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getSettings().then((s) => s.locale).catch(() => null);
  return (
    <html lang={locale?.language ?? "en"} dir={locale?.direction ?? "ltr"} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="antialiased">
        <MotionProvider>{children}</MotionProvider>
        <ThemedToaster />
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}` }} />
      </body>
    </html>
  );
}
