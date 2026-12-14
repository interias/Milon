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
