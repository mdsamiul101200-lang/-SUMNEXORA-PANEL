// Behavioural tests for public/sw.js and the /offline page script, run in a sandbox with stubbed browser APIs.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

function makeWorker({ fetchImpl, withOffline = true }) {
  const handlers = {}, store = new Map();
  const cache = { add: async (r) => { const url = typeof r === "string" ? r : r.url; const res = await fetchImpl(new Request(new URL(url, "https://x.test"))); if (!res.ok) throw new Error("bad " + url); store.set(new URL(url, "https://x.test").pathname, res.clone()); }, put: async (r, res) => store.set(new URL(r.url).pathname, res) };
  const caches = { open: async () => cache, keys: async () => ["old-cache", "snx-v2"], delete: async () => true, match: async (r) => { const key = typeof r === "string" ? r : new URL(r.url).pathname; const hit = store.get(key); return hit ? hit.clone() : undefined; } };
  const self = { location: { origin: "https://x.test" }, addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  // Browsers resolve relative URLs against the worker's own location; emulate that in Node.
  class BrowserRequest extends Request { constructor(input, init) { super(typeof input === "string" ? new URL(input, "https://x.test").href : input, init); } }
  const browserFetch = (input, init) => fetchImpl(typeof input === "string" ? new Request(new URL(input, "https://x.test")) : input, init);
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches, fetch: browserFetch, Response, Request: BrowserRequest, URL, Promise });
  const dispatch = async (name, extra) => { let p; handlers[name]({ ...extra, waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } }); return p; };
  return { dispatch, handlers };
}
const nav = (path) => ({ request: { method: "GET", url: "https://x.test" + path, mode: "navigate" } });
const html = (t) => new Response(t, { status: 200, headers: { "content-type": "text/html" } });

test("online navigation returns the real page, never the offline screen", async () => {
  const w = makeWorker({ fetchImpl: async (r) => html(new URL(r.url).pathname === "/offline" ? "OFFLINE" : "APP") });
  await w.dispatch("install");
  const res = await w.dispatch("fetch", nav("/dashboard"));
  assert.equal(await res.text(), "APP");
});
test("HTTP 500 from the server is passed through, not replaced by 'offline'", async () => {
  const w = makeWorker({ fetchImpl: async (r) => new URL(r.url).pathname === "/offline" ? html("OFFLINE") : new Response("server error", { status: 500 }) });
  await w.dispatch("install");
  const res = await w.dispatch("fetch", nav("/dashboard"));
  assert.equal(res.status, 500); assert.equal(await res.text(), "server error");
});
test("real network failure shows the cached offline screen", async () => {
  let down = false;
  const w = makeWorker({ fetchImpl: async (r) => { if (down && new URL(r.url).pathname !== "/offline") throw new TypeError("Failed to fetch"); return html(new URL(r.url).pathname === "/offline" ? "OFFLINE" : "APP"); } });
  await w.dispatch("install"); down = true;
  assert.equal(await (await w.dispatch("fetch", nav("/dashboard"))).text(), "OFFLINE");
});
test("network failure with nothing cached still returns a usable page (503)", async () => {
  const w = makeWorker({ fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
  const res = await w.dispatch("fetch", nav("/"));
  assert.equal(res.status, 503); assert.match(await res.text(), /Try again/);
});
test("install survives a missing icon", async () => {
  const w = makeWorker({ withOffline: false, fetchImpl: async (r) => new URL(r.url).pathname.startsWith("/icons") ? new Response("", { status: 404 }) : html("OFFLINE") });
  await assert.doesNotReject(() => w.dispatch("install"));
});
test("/api/* and the worker itself are never intercepted", async () => {
  const w = makeWorker({ fetchImpl: async () => html("x") });
  let called = false;
  w.handlers.fetch({ request: new Request("https://x.test/api/health"), respondWith: () => { called = true; } });
  w.handlers.fetch({ request: new Request("https://x.test/sw.js"), respondWith: () => { called = true; } });
  assert.equal(called, false);
});

// ---- /offline page script ----
const src = readFileSync("src/app/offline/route.ts", "utf8");
const script = src.match(/<script>([\s\S]*?)<\/script>/)[1];
function runPage({ fetchImpl, onLine = true, stored = "[]" }) {
  const els = {}; const el = (id) => (els[id] ||= { id, textContent: "", className: "", addEventListener: (e, f) => (els[id]["on" + e] = f) });
  const ctx = { document: { getElementById: el }, navigator: { get onLine() { return onLine; } }, sessionStorage: { v: stored, getItem() { return this.v; }, setItem(k, v) { this.v = v; } }, location: { replaced: null, replace(u) { this.replaced = u; } }, fetch: fetchImpl, setTimeout: () => 1, clearTimeout() {}, AbortController, Date, JSON, Math, window: { addEventListener() {} } };
  vm.runInNewContext(script, ctx);
  return { ctx, els };
}
const tick = () => new Promise((r) => setImmediate(r));
test("offline page: server healthy -> redirects back into the app by itself", async () => {
  const { ctx } = runPage({ fetchImpl: async () => ({ ok: true }) }); await tick(); await tick();
  assert.equal(ctx.location.replaced, "/");
});
test("offline page: no internet -> says so and does not redirect", async () => {
  const { ctx, els } = runPage({ onLine: false, fetchImpl: async () => { throw new TypeError("x"); } }); await tick(); await tick();
  assert.equal(ctx.location.replaced, null); assert.match(els.m.textContent, /offline/i);
});
test("offline page: internet ok but server silent -> explains it is the server", async () => {
  const { els } = runPage({ fetchImpl: async () => { throw new TypeError("x"); } }); await tick(); await tick();
  assert.match(els.m.textContent, /server is not answering/i);
});
test("offline page: server up but DB down (500) -> 'starting up', keeps retrying, no redirect", async () => {
  const { ctx, els } = runPage({ fetchImpl: async () => ({ ok: false, status: 500 }) }); await tick(); await tick();
  assert.equal(ctx.location.replaced, null); assert.match(els.m.textContent, /starting up/i);
});
test("offline page: redirect-loop guard stops endless bouncing", async () => {
  const now = Date.now();
  const { ctx, els } = runPage({ stored: JSON.stringify([now - 1000, now - 800, now - 500]), fetchImpl: async () => ({ ok: true }) }); await tick(); await tick();
  assert.equal(ctx.location.replaced, null); assert.match(els.m.textContent, /could not be loaded/i);
});
