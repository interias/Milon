// Mess-Tor: Vergleichsregel gegen die Baseline (ohne Browser).
const test = require("node:test");
const assert = require("node:assert");

test("compare flags only values above base · (1 + rel) + abs", async () => {
  const { compare, TOLERANCE } = await import("../scripts/perf-gate.mjs");
  const base = { "/ @ mobile": { height: 1000, api_requests: 5, api_kb: 10, js_kb: 200, dom_nodes: 500, last_api_ms: 400 } };
  const same = { "/ @ mobile": { ...base["/ @ mobile"] } };
  assert.deepStrictEqual(compare(base, same), []);

  const hLimit = 1000 * (1 + TOLERANCE.height.rel) + TOLERANCE.height.abs;
  const atLimit = { "/ @ mobile": { ...base["/ @ mobile"], height: hLimit } };
  assert.deepStrictEqual(compare(base, atLimit), []);

  const worse = { "/ @ mobile": { ...base["/ @ mobile"], height: hLimit + 1, api_requests: 8 } };
  const r = compare(base, worse);
  assert.deepStrictEqual(r.map((x) => x.metric).sort(), ["api_requests", "height"]);

  // Besser wird nie gemeldet; unbekannte Seiten auch nicht.
  const better = { "/ @ mobile": { ...base["/ @ mobile"], height: 10, api_requests: 1 }, "/neu @ mobile": { height: 99999 } };
  assert.deepStrictEqual(compare(base, better), []);
});
