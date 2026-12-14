#!/usr/bin/env node
// Mess-Tor (Phase 3): öffnet jede Hauptseite bei 375 und 1280 px in Headless-Chrome
// (Chrome DevTools Protocol, ohne Abhängigkeit — Node ≥ 22 hat WebSocket eingebaut),
// misst Höhe, /api-Anfragen, API-Bytes, JS-Bytes, DOM-Knoten und Zeit bis zur letzten
// API-Antwort, schreibt perf/out/report.{json,md} und vergleicht mit perf/baseline.json.
//
//   node scripts/perf-gate.mjs                 messen + vergleichen (Exit 1 bei Regression)
//   node scripts/perf-gate.mjs --update        messen + als neue Baseline speichern
//   --base=http://localhost  --runs=2  --only=/,/training/laufen  --chrome=<pfad>
//
// Der Bericht enthält nur Pfade und Zahlen — nie Inhalte der Seiten.

import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PERF = join(HERE, "..", "perf");
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, "").split("=");
  return [k, v ?? true];
}));
const BASE = String(args.base ?? process.env.PERF_BASE ?? "http://localhost").replace(/\/$/, "");
const RUNS = Number(args.runs ?? 2);

export const PAGES = [
  "/", "/plan/woche", "/plan/tag", "/plan/rad",
  "/training/laufen", "/training/rad", "/training/kraft", "/training/laufband",
  "/koerper", "/koerper/ernaehrung", "/koerper/alltag", "/koerper/fotos",
  "/coach", "/heldenreise", "/jahr", "/einstellungen",
];
export const VIEWPORTS = [{ name: "mobile", width: 375, height: 812, mobile: true }, { name: "desktop", width: 1280, height: 900, mobile: false }];

// Laufend abgefragte Endpunkte (Laufband 1 Hz) zählen nicht für „Netz ruhig“.
const POLLING = [/\/api\/walkpad\/control/];

/** Toleranzen je Kennzahl: Regression, wenn neu > alt · (1 + rel) + abs. */
export const TOLERANCE = {
  height: { rel: 0.10, abs: 120 },
  api_requests: { rel: 0, abs: 2 },
  api_kb: { rel: 0.30, abs: 20 },
  js_kb: { rel: 0.10, abs: 15 },
  dom_nodes: { rel: 0.15, abs: 100 },
  last_api_ms: { rel: 0.75, abs: 400 },
};

export function compare(base, cur) {
  const out = [];
  for (const [key, m] of Object.entries(cur)) {
    const b = base?.[key];
    if (!b) continue;
    for (const [metric, tol] of Object.entries(TOLERANCE)) {
      if (b[metric] == null || m[metric] == null) continue;
      const limit = b[metric] * (1 + tol.rel) + tol.abs;
      if (m[metric] > limit) out.push({ key, metric, base: b[metric], now: m[metric], limit: Math.round(limit) });
    }
  }
  return out;
}

function findChrome() {
  if (args.chrome) return String(args.chrome);
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cands = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  const hit = cands.find((p) => existsSync(p));
  if (!hit) throw new Error("Chrome nicht gefunden — --chrome=<pfad> oder CHROME_PATH setzen");
  return hit;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const dir = mkdtempSync(join(tmpdir(), "milon-perf-"));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(findChrome(), [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", "about:blank",
  ], { stdio: "ignore" });
  let ver;
  for (let i = 0; i < 100 && !ver; i++) {
    try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(100); }
  }
  if (!ver) throw new Error("Chrome startet nicht");
  return { port, close: () => { proc.kill(); setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows sperrt kurz */ } }, 1500); } };
}

class Cdp {
  constructor(url) { this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.handlers = []; }
  open() {
    return new Promise((res, rej) => {
      this.ws.onopen = res; this.ws.onerror = rej;
      this.ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id); this.pending.delete(msg.id);
          msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
        } else if (msg.method) this.handlers.forEach((h) => h(msg));
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  close() { this.ws.close(); }
}

async function measure(port, path, vp) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.open();
  const reqs = new Map();
  let lastActivity = Date.now();
  let t0 = 0;
  cdp.handlers.push((m) => {
    const p = m.params;
    if (m.method === "Network.requestWillBeSent") {
      const polling = POLLING.some((re) => re.test(p.request.url));
      reqs.set(p.requestId, { url: p.request.url, type: p.type, start: p.timestamp, bytes: 0, done: false, polling });
      if (!polling) lastActivity = Date.now();
    } else if (m.method === "Network.responseReceived") {
      const r = reqs.get(p.requestId); if (r) r.type = p.type;
    } else if (m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") {
      const r = reqs.get(p.requestId);
      if (r) { r.done = true; r.end = p.timestamp; r.bytes = p.encodedDataLength ?? 0; if (!r.polling) lastActivity = Date.now(); }
    }
  });
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile });
  const nav = await cdp.send("Page.navigate", { url: BASE + path });
  if (nav.errorText) throw new Error(`${path}: ${nav.errorText}`);
  // Netz ruhig = 2,5 s ohne neue/fertige Anfrage und keine offene (außer Polling); höchstens 25 s.
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    await sleep(250);
    const open = [...reqs.values()].some((r) => !r.done && !r.polling);
    if (!open && Date.now() - lastActivity > 2500) break;
  }
  const docReq = [...reqs.values()].find((r) => r.type === "Document");
  t0 = docReq?.start ?? Math.min(...[...reqs.values()].map((r) => r.start));
  const isApi = (r) => { try { return new URL(r.url).pathname.startsWith("/api/") && !r.polling; } catch { return false; } };
  const all = [...reqs.values()];
  const api = all.filter(isApi);
  const js = all.filter((r) => r.type === "Script");
  const { result } = await cdp.send("Runtime.evaluate", {
    expression: "JSON.stringify({h: document.documentElement.scrollHeight, dom: document.getElementsByTagName('*').length, w: document.documentElement.scrollWidth})",
    returnByValue: true,
  });
  const page = JSON.parse(result.value);
  cdp.close();
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  const lastEnd = api.filter((r) => r.end).reduce((m, r) => Math.max(m, r.end), t0);
  return {
    height: page.h,
    overflow_x: page.w > vp.width,
    api_requests: api.length,
    api_kb: Math.round(api.reduce((s, r) => s + r.bytes, 0) / 102.4) / 10,
    js_kb: Math.round(js.reduce((s, r) => s + r.bytes, 0) / 102.4) / 10,
    dom_nodes: page.dom,
    last_api_ms: api.length ? Math.round((lastEnd - t0) * 1000) : 0,
    api_paths: api.map((r) => { const u = new URL(r.url); return u.pathname + u.search; }).sort(),
  };
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };

function mergeRuns(runs) {
  const out = {};
  for (const k of Object.keys(runs[0])) {
    const v = runs[0][k];
    out[k] = typeof v === "number" ? median(runs.map((r) => r[k])) : Array.isArray(v) ? v : runs.some((r) => r[k]);
  }
  return out;
}

function toMarkdown(cur, base, regressions) {
  const lines = [`# Mess-Tor ${new Date().toISOString().slice(0, 16).replace("T", " ")} · ${BASE} · ${RUNS} Läufe (Median)`, ""];
  lines.push("| Seite | Ansicht | Höhe | /api | API-KB | JS-KB | DOM | letzte API ms |", "|---|---|---|---|---|---|---|---|");
  const fmt = (now, b) => (b == null || b === now ? `${now}` : `${now} (${b})`);
  for (const [key, m] of Object.entries(cur)) {
    const [path, vp] = key.split(" @ ");
    const b = base?.[key] ?? {};
    lines.push(`| ${path} | ${vp} | ${fmt(m.height, b.height)}${m.overflow_x ? " ⚠ quer" : ""} | ${fmt(m.api_requests, b.api_requests)} | ${fmt(m.api_kb, b.api_kb)} | ${fmt(m.js_kb, b.js_kb)} | ${fmt(m.dom_nodes, b.dom_nodes)} | ${fmt(m.last_api_ms, b.last_api_ms)} |`);
  }
  lines.push("", "In Klammern: Baseline.", "");
  if (regressions.length) {
    lines.push("## Regressionen", "", ...regressions.map((r) => `- ${r.key}: ${r.metric} ${r.now} > Grenze ${r.limit} (Baseline ${r.base})`));
  } else lines.push("Keine Regression.");
  return lines.join("\n") + "\n";
}

async function main() {
  const only = args.only ? String(args.only).split(",") : null;
  const pages = only ?? PAGES;
  const chrome = await launch();
  const cur = {};
  try {
    for (const path of pages) for (const vp of VIEWPORTS) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) runs.push(await measure(chrome.port, path, vp));
      cur[`${path} @ ${vp.name}`] = mergeRuns(runs);
      const m = cur[`${path} @ ${vp.name}`];
      console.log(`${path.padEnd(22)} ${vp.name.padEnd(8)} h=${m.height} api=${m.api_requests} apiKB=${m.api_kb} jsKB=${m.js_kb} dom=${m.dom_nodes} last=${m.last_api_ms}ms`);
    }
  } finally { chrome.close(); }

  const basePath = join(PERF, "baseline.json");
  const base = existsSync(basePath) ? JSON.parse(readFileSync(basePath, "utf8")).pages : null;
  const regressions = args.update ? [] : compare(base, cur);
  mkdirSync(join(PERF, "out"), { recursive: true });
  writeFileSync(join(PERF, "out", "report.json"), JSON.stringify({ base: BASE, runs: RUNS, at: new Date().toISOString(), pages: cur, regressions }, null, 2));
  writeFileSync(join(PERF, "out", "report.md"), toMarkdown(cur, base, regressions));
  if (args.update) {
    const slim = Object.fromEntries(Object.entries(cur).map(([k, { api_paths, ...m }]) => [k, m]));
    const merged = { ...(base ?? {}), ...slim };
    writeFileSync(basePath, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), tolerance: TOLERANCE, pages: merged }, null, 2) + "\n");
    console.log(`Baseline gespeichert: ${basePath}`);
  }
  console.log(`Bericht: ${join(PERF, "out", "report.md")}`);
  if (regressions.length) {
    console.error(`\n${regressions.length} Regression(en):`);
    regressions.forEach((r) => console.error(`  ${r.key}: ${r.metric} ${r.now} > ${r.limit} (Baseline ${r.base})`));
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(2); });
}
