const test = require("node:test");
const assert = require("node:assert");

test("area and sub-page of a path", async () => {
  const { areaOf, activeSub, moreItem, noTabbar, AREAS } = await import("../lib/nav.ts");
  assert.equal(areaOf("/").key, "heute");
  assert.equal(areaOf("/plan/rad").key, "plan");
  assert.equal(areaOf("/training/kraft/Beinpresse").key, "training");
  assert.equal(activeSub("/training/kraft/training", AREAS[2].subs).label, "Kraft");
  assert.equal(activeSub("/koerper/alltag", AREAS[3].subs).label, "Alltag & Schlaf");
  assert.equal(activeSub("/koerper", AREAS[3].subs).label, "Gewicht & Maße");
  assert.equal(areaOf("/wiegen").key, "koerper");
  assert.equal(areaOf("/heldenreise"), null);
  assert.equal(moreItem("/heldenreise/expedition").label, "Heldenreise");
  assert.equal(areaOf("/kraftwerk"), null);
  assert.ok(noTabbar("/training/kraft/training"));
  assert.ok(!noTabbar("/training/kraft"));
});

test("training remembers the last sport", async () => {
  const mem = new Map();
  global.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const { lastTraining, rememberTraining } = await import("../lib/nav.ts");
  assert.equal(lastTraining(), "/training/laufen");
  rememberTraining("/training/rad/123");
  assert.equal(lastTraining(), "/training/rad");
  rememberTraining("/koerper");
  assert.equal(lastTraining(), "/training/rad");
  mem.set("milon.nav.training", "/evil");
  assert.equal(lastTraining(), "/training/laufen");
});

test("every old URL redirects into the new areas", async () => {
  const fs = require("node:fs");
  const cfg = fs.readFileSync(require("node:path").join(__dirname, "../next.config.ts"), "utf8");
  for (const old of ["/woche", "/tagesablauf", "/rad/plan", "/laufen/:path*", "/rad/:path*", "/kraft/:path*", "/laufband", "/ernaehrung", "/gesundheit", "/fortschritt"])
    assert.ok(cfg.includes(`to("${old}"`), old);
  assert.ok(cfg.indexOf('to("/rad/plan"') < cfg.indexOf('to("/rad/:path*"'), "/rad/plan must win over /rad/:path*");
});
