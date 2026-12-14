/* OryxPOS service worker: keeps the app shell (POS screen + static assets) available offline.
   API calls are never cached; offline sales are queued by the POS screen itself (localStorage) and synced later. */
const VERSION = "oryxpos-v1.7.0";
const SHELL = ["/pos", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  // Immutable build assets: cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/fonts/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // Pages: network first, fall back to the cached POS shell when offline.
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && url.pathname === "/pos") { const copy = res.clone(); caches.open(VERSION).then((c) => c.put("/pos", copy)); }
      return res;
    }).catch(() => caches.match(url.pathname).then((hit) => hit || caches.match("/pos"))));
  }
});
