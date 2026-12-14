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

function apiPath(input: RequestInfo | URL): string | null {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return null;
  return url.pathname + url.search;
}

export function cacheable(path: string): boolean { return !SKIP.some((re) => re.test(path)); }

export function installFetchCache(): void {
  if (typeof window === "undefined" || (window as { __milonFetchCache?: boolean }).__milonFetchCache) return;
  (window as { __milonFetchCache?: boolean }).__milonFetchCache = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = apiPath(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!path) return original(input, init);
    if (method !== "GET") {
      clearFetchCache();
      const response = await original(input, init);
      clearFetchCache(); // Abfragen, die während des Schreibens starteten, sahen den alten Stand
      return response;
    }
    if (!cacheable(path)) return original(input, init);
    const hit = store.get(path);
    if (!hit || Date.now() - hit.at > FRESH_MS) {
      const record = original(input, init).then(async (r) => {
        const value = { status: r.status, statusText: r.statusText, headers: [...r.headers.entries()], body: await r.arrayBuffer() };
        if (!r.ok) store.delete(path);
        return value;
      });
      record.catch(() => store.delete(path));
      store.set(path, { at: Date.now(), record });
      const v = await record;
      return new Response(v.body.slice(0), { status: v.status, statusText: v.statusText, headers: v.headers });
    }
    const v = await hit.record;
    return new Response(v.body.slice(0), { status: v.status, statusText: v.statusText, headers: v.headers });
  };
}
