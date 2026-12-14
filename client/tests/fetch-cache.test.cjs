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
