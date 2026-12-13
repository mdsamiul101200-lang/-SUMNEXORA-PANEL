/* SUMNEXORA Panel service worker — never blocks the app.
 * - Pages: network first. The offline screen is shown ONLY when the network request itself fails.
 * - /api/* is never touched (always live data). HTTP errors (4xx/5xx) are passed through untouched.
 * - The install step cannot be broken by one missing icon, and old workers/caches are replaced immediately. */
const VERSION = "snx-v2";
const OFFLINE_URL = "/offline";
const SHELL = ["/logo.svg", "/icons/icon-192.png", "/icons/icon-512.png"];
const FALLBACK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SUMNEXORA</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#04050d;color:#ece9ff;font-family:system-ui"><div style="text-align:center"><h1>SUMNEXORA</h1><p>Cannot reach the server. Check your connection.</p><button onclick="location.reload()" style="padding:12px 24px;border:0;border-radius:12px;font-weight:700">Try again</button></div></body>';

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.add(new Request(OFFLINE_URL, { cache: "reload" })).catch(() => undefined);
    await Promise.allSettled(SHELL.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => { if (event.data === "SKIP_WAITING") self.skipWaiting(); });

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js" || url.pathname === OFFLINE_URL) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try { return await fetch(request); }
      catch {
        const cached = await caches.match(OFFLINE_URL);
        return cached || new Response(FALLBACK, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
      }
    })());
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || /\.(png|jpe?g|svg|webp|woff2?)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const hit = await caches.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") { const copy = response.clone(); caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => undefined); }
      return response;
    })());
  }
});
