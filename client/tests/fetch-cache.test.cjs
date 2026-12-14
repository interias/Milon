const test = require("node:test");
const assert = require("node:assert");

test("GET /api is shared and cleared by writes", async () => {
  let calls = 0;
  global.window = { location: { href: "http://x/", origin: "http://x" } };
  window.fetch = async (_input, init) => { calls++; return new Response(JSON.stringify({ n: calls, m: init?.method ?? "GET" }), { status: 200 }); };
  const { installFetchCache } = await import("../lib/fetch-cache.ts");
  installFetchCache();
  const a = await (await window.fetch("/api/metrics/x")).json();
  const b = await (await window.fetch("/api/metrics/x")).json();
  assert.equal(a.n, 1); assert.equal(b.n, 1);
  await window.fetch("/api/metrics/x", { method: "POST" });
  const c = await (await window.fetch("/api/metrics/x")).json();
  assert.equal(c.n, 3);
  await window.fetch("/api/walkpad/control"); await window.fetch("/api/walkpad/control");
  assert.equal(calls, 5); // nie zwischengespeichert
  await window.fetch("/other"); assert.equal(calls, 6);
});

test("an aborted caller does not abort the shared request for others", async () => {
  global.window = { location: { href: "http://x/", origin: "http://x" } };
  let calls = 0;
  window.fetch = async (_input, init) => {
    calls++;
    assert.equal(init?.signal, undefined, "shared request must not carry a caller's signal");
    await new Promise((r) => setTimeout(r, 20));
    return new Response(JSON.stringify({ n: calls }), { status: 200 });
  };
  delete window.__milonFetchCache;
  const { installFetchCache, clearFetchCache } = await import("../lib/fetch-cache.ts");
  clearFetchCache();
  installFetchCache();
  const first = new AbortController();
  const a = window.fetch("/api/metrics/shared", { signal: first.signal });
  const b = window.fetch("/api/metrics/shared", { signal: new AbortController().signal });
  first.abort();
  await assert.rejects(a, (e) => e.name === "AbortError");
  assert.deepEqual(await (await b).json(), { n: 1 });
  assert.equal(calls, 1);
});

test("page bundle seeds the cache; card requests during the bundle wait instead of firing", async () => {
  global.window = { location: { href: "http://x/", origin: "http://x" } };
  const seen = [];
  window.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.url;
    seen.push(url);
    if (url === "/api/page/today") {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify({ page: "today", responses: { "/metrics/a?days=14": { a: 1 } }, failed: ["/metrics/b"] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ own: url }), { status: 200 });
  };
  delete window.__milonFetchCache;
  const { installFetchCache, clearFetchCache, preloadPage } = await import("../lib/fetch-cache.ts");
  clearFetchCache();
  installFetchCache();
  preloadPage("/");
  preloadPage("/"); // idempotent
  const [a, b] = await Promise.all([window.fetch("/api/metrics/a?days=14"), window.fetch("/api/metrics/b")]);
  assert.deepEqual(await a.json(), { a: 1 });
  assert.deepEqual(await b.json(), { own: "/api/metrics/b" });
  assert.deepEqual(seen, ["/api/page/today", "/api/metrics/b"]);
  preloadPage("/unbekannt");
  assert.equal(seen.length, 2);
});
