// Prüfregel: feste Hex-Farben in Tailwind-Klassen (`bg-[#…]`) nicht wieder einführen — Tokens aus globals.css nutzen.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const BASELINE = 25; // Stand 2026-12-14: Einzelfarben (Expedition, Zwift, Logger) — nur sinken lassen

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.tsx$/.test(e.name) ? [p] : [];
  });
}

test("no new hard-coded hex colours in class names", () => {
  const root = path.join(__dirname, "..");
  const hits = [...files(path.join(root, "app")), ...files(path.join(root, "components"))]
    .flatMap((f) => (fs.readFileSync(f, "utf8").match(/[a-z:-]+-\[#[0-9a-fA-F]{3,8}\]/g) ?? []).map((m) => `${path.relative(root, f)}: ${m}`));
  assert.ok(hits.length <= BASELINE, `${hits.length} > ${BASELINE} feste Hex-Klassen:\n${hits.join("\n")}`);
});
