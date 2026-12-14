// Kurzer Zwischenspeicher für GET-Abfragen an `/api` im Browser — Zurück-Navigation zeigt sofort Daten,
// gleichzeitige gleiche Abfragen teilen sich eine Antwort. Jede schreibende Abfrage (POST/PUT/DELETE)
// an `/api` leert ihn, damit nach dem Speichern nie ein alter Stand erscheint.
// Bewusst global über `fetch`, weil Seiten ihre Daten auch über eigene Helfer in `lib/` holen.

export const FRESH_MS = 30_000;
/** Nie zwischenspeichern: Live-Steuerung, Live-Expedition, Medien, Sync-Status (zeigt „zuletzt“). */
const SKIP = [/^\/api\/walkpad\/control/, /^\/api\/hero\/live/, /^\/api\/media\//, /^\/api\/ingest\//, /\.(jpg|png|gpx|fit|zwo)(\?|$)/];

type Entry = { at: number; record: Promise<{ status: number; statusText: string; headers: [string, string][]; body: ArrayBuffer }> };
const store = new Map<string, Entry>();

export function clearFetchCache(): void { store.clear(); }

// Sammel-Abfragen je Seite (Phase 3): `/api/page/<name>` bringt die Antworten der ersten Ansicht in einer
// Antwort; sie landen unter ihrer eigenen Adresse im Speicher. Abfragen, die starten, solange die Sammel-
// Abfrage läuft, warten auf sie (höchstens BUNDLE_WAIT_MS) und fragen nur selbst, wenn sie nicht dabei war.
export const PAGE_BUNDLES: Record<string, string> = {
  "/": "today",
  "/training/laufen": "running",
  "/training/rad": "cycling",
  "/training/kraft": "strength",
  "/koerper": "body",
};
const BUNDLE_WAIT_MS = 4000;
let pendingBundle: Promise<void> | null = null;
let original: typeof fetch | null = null;

function seed(path: string, body: unknown): void {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  store.set(path, { at: Date.now(), record: Promise.resolve({ status: 200, statusText: "OK", headers: [["content-type", "application/json"]], body: buffer }) });
}

/** Startet die Sammel-Abfrage der Seite `pathname` (falls es eine gibt und ihr Stand nicht frisch ist). */
export function preloadPage(pathname: string): void {
  const name = PAGE_BUNDLES[pathname];
  if (!name || !original || typeof window === "undefined") return;
  const key = `/api/page/${name}`;
  const hit = store.get(key);
  if (hit && Date.now() - hit.at <= FRESH_MS) return;
  const record = original(key).then(async (r) => {
    const value = { status: r.status, statusText: r.statusText, headers: [...r.headers.entries()], body: await r.arrayBuffer() };
    if (!r.ok) { store.delete(key); return value; }
    try {
      const data = JSON.parse(new TextDecoder().decode(value.body)) as { responses?: Record<string, unknown> };
      for (const [url, body] of Object.entries(data.responses ?? {})) {
        const path = "/api" + url;
        const own = store.get(path);
        if (cacheable(path) && (!own || Date.now() - own.at > FRESH_MS)) seed(path, body);
      }
    } catch { /* kaputte Sammel-Antwort: Karten fragen selbst */ }
    return value;
  });
  store.set(key, { at: Date.now(), record });
  const done = record.then(() => undefined, () => { store.delete(key); });
  const waiting = Promise.race([done, new Promise<void>((r) => setTimeout(r, BUNDLE_WAIT_MS))]);
  pendingBundle = waiting;
  void waiting.then(() => { if (pendingBundle === waiting) pendingBundle = null; });
}

function apiPath(input: RequestInfo | URL): string | null {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return null;
  return url.pathname + url.search;
}

export function cacheable(path: string): boolean { return !SKIP.some((re) => re.test(path)); }

/** Wartet auf die gemeinsame Antwort, bricht aber nur für diesen Aufrufer ab, wenn sein Signal feuert. */
function forCaller<T>(shared: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return shared;
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    shared.then((v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e) => { signal.removeEventListener("abort", onAbort); reject(e); });
  });
}

export function installFetchCache(): void {
  if (typeof window === "undefined" || (window as { __milonFetchCache?: boolean }).__milonFetchCache) return;
  (window as { __milonFetchCache?: boolean }).__milonFetchCache = true;
  const own = window.fetch.bind(window);
  original = own;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = apiPath(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!path) return own(input, init);
    if (method !== "GET") {
      clearFetchCache();
      const response = await own(input, init);
      clearFetchCache(); // Abfragen, die während des Schreibens starteten, sahen den alten Stand
      return response;
    }
    if (!cacheable(path)) return own(input, init);
    const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
    if (pendingBundle && !path.startsWith("/api/page/") && !store.has(path)) await forCaller(pendingBundle, signal);
    const hit = store.get(path);
    if (!hit || Date.now() - hit.at > FRESH_MS) {
      // Die gemeinsame Anfrage läuft ohne das Signal des ersten Aufrufers: bricht der ab (z. B. Komponente
      // wieder ausgehängt), bekämen sonst alle anderen Aufrufer derselben Adresse den Abbruch mit.
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const record = own(url, { ...init, signal: undefined }).then(async (r) => {
        const value = { status: r.status, statusText: r.statusText, headers: [...r.headers.entries()], body: await r.arrayBuffer() };
        if (!r.ok) store.delete(path);
        return value;
      });
      record.catch(() => store.delete(path));
      store.set(path, { at: Date.now(), record });
      const v = await forCaller(record, signal);
      return new Response(v.body.slice(0), { status: v.status, statusText: v.statusText, headers: v.headers });
    }
    const v = await forCaller(hit.record, signal);
    return new Response(v.body.slice(0), { status: v.status, statusText: v.statusText, headers: v.headers });
  };
}
