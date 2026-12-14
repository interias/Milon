"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { captureSyncInventory, finishManualSync } from "@/lib/sync-feedback";
import { SyncFeedbackNotice } from "@/components/SyncFeedback";
import { installFetchCache } from "@/lib/fetch-cache";

installFetchCache(); // vor dem ersten Laden einer Karte (Modul läuft im Browser zuerst)

function latestSync(state: { last_sync: string | null }[]): string | null {
  const t = state.map((s) => s.last_sync).filter(Boolean) as string[];
  if (!t.length) return null;
  const max = t.sort().at(-1)!;
  return new Date(max).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

const NAV = [
  { href: "/", label: "Übersicht" },
  { href: "/woche", label: "Woche" },
  { href: "/tagesablauf", label: "Tagesablauf" },
  { href: "/koerper", label: "Körper" },
  { href: "/ernaehrung", label: "Ernährung" },
  { href: "/gesundheit", label: "Gesundheit" },
  { href: "/laufband", label: "Laufband" },
  { href: "/laufen", label: "Laufen" },
  { href: "/rad", label: "Rad" },
  { href: "/kraft", label: "Kraft" },
  { href: "/fortschritt", label: "Fortschritt" },
  { href: "/jahr", label: "Mein Jahr" },
  { href: "/coach", label: "Coach" },
  { href: "/heldenreise", label: "Heldenreise" },
  { href: "/einstellungen", label: "Einstellungen" },
];

// Handy: feste Leiste unten mit den Zielen des Alltags, der Rest unter „Mehr“ (Raster von unten).
const TABS = ["/", "/woche", "/laufen", "/kraft"];
// Seiten mit eigener Bedienleiste unten (STOPP, Satz-Timer, Expedition): dort keine Leiste.
const NO_TABBAR = ["/laufband", "/kraft/training", "/heldenreise/expedition"];
const isActive = (href: string, path: string) => href === "/" ? path === "/" : path === href || path.startsWith(href + "/");

function NavIcon({ href, className = "h-[18px] w-[18px]" }: { href: string; className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0`} aria-hidden="true">
    {ICON[href]}
  </svg>;
}

// Inline-SVG-Icons (lucide-Pfade, erben die Textfarbe via currentColor — keine Icon-Lib nötig).
const ICON: Record<string, React.ReactNode> = {
  "/": <><rect width="7" height="9" x="3" y="3" rx="1" /><rect width="7" height="5" x="14" y="3" rx="1" /><rect width="7" height="9" x="14" y="12" rx="1" /><rect width="7" height="5" x="3" y="16" rx="1" /></>,
  "/tagesablauf": <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  "/woche": <><path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /><path d="m9 16 2 2 4-4" /></>,
  "/koerper": <><circle cx="12" cy="5" r="1" /><path d="m9 20 3-6 3 6" /><path d="m6 8 6 2 6-2" /><path d="M12 10v4" /></>,
  "/ernaehrung": <><path d="M3 2v7c0 1.1.9 2 2 2h0a2 2 0 0 0 2-2V2" /><path d="M7 2v20" /><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" /></>,
  "/gesundheit": <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  "/laufband": <><rect width="20" height="6" x="2" y="14" rx="3" /><path d="M6 14 9 4h3" /><circle cx="6" cy="17" r="1" /><circle cx="18" cy="17" r="1" /></>,
  "/laufen": <><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" /><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" /><path d="M16 17h4" /><path d="M4 13h4" /></>,
  "/rad": <><circle cx="5.5" cy="17.5" r="3.5" /><circle cx="18.5" cy="17.5" r="3.5" /><circle cx="15" cy="5" r="1" /><path d="M12 17.5V14l-3-3 4-3 2 3h2" /></>,
  "/kraft": <><path d="M14.4 14.4 9.6 9.6" /><path d="M18.657 21.485a2 2 0 1 1-2.829-2.828l-1.767 1.768a2 2 0 1 1-2.829-2.829l6.364-6.364a2 2 0 1 1 2.829 2.829l-1.768 1.767a2 2 0 1 1 2.828 2.829z" /><path d="m21.5 21.5-1.4-1.4" /><path d="M3.9 3.9 2.5 2.5" /><path d="M6.404 12.768a2 2 0 1 1-2.829-2.829l1.768-1.767a2 2 0 1 1-2.828-2.829l2.828-2.828a2 2 0 1 1 2.829 2.828l1.767-1.768a2 2 0 1 1 2.829 2.829z" /></>,
  "/fortschritt": <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" /><circle cx="12" cy="13" r="3" /></>,
  "/jahr": <><circle cx="12" cy="8" r="6" /><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" /></>,
  "/coach": <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .962 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.962 0z" />,
  "/heldenreise": <><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" /><line x1="13" x2="19" y1="19" y2="13" /><line x1="16" x2="20" y1="16" y2="20" /><line x1="19" x2="21" y1="21" y2="19" /><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5" /><line x1="5" x2="9" y1="14" y2="18" /><line x1="7" x2="4" y1="17" y2="20" /><line x1="3" x2="5" y1="19" y2="21" /></>,
  "/einstellungen": <><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>,
};

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const [refreshMessage, setRefreshMessage] = useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api.ingestStatus().then((st) => setLast(latestSync(st.state))).catch(() => {});
  }, []);

  const tabbar = !NO_TABBAR.some((p) => path === p || path.startsWith(p + "/"));
  const moreActive = !TABS.some((href) => isActive(href, path));

  // Drawer bei Routenwechsel schließen
  useEffect(() => { setOpen(false); }, [path]);

  async function refresh() {
    if (busy) return;
    setBusy(true);
    setRefreshMessage(null);
    setRefreshFailed(false);
    const before = await captureSyncInventory();
    try {
      const result = await api.ingestRefresh();
      const feedback = await finishManualSync(before);
      const failed = Object.entries(result).filter(([, value]) =>
        value != null && typeof value === "object" && "error" in value
      ).map(([source]) => ({ hevy: "Hevy", hevy_routines: "Hevy-Routinen", fddb: "FDDB", biss: "BISS", health_connect: "Health Connect", garmin: "Garmin" }[source] || source));
      setRefreshFailed(failed.length > 0);
      setRefreshMessage(failed.length ? `Import teilweise fehlgeschlagen: ${failed.join(", ")}. ${feedback}` : feedback);
      try { const st = await api.ingestStatus(); setLast(latestSync(st.state)); }
      catch { /* A failed status read must not overwrite the completed import result. */ }
    } catch (error) {
      setRefreshFailed(true);
      setRefreshMessage(`Aktualisierung fehlgeschlagen${error instanceof Error ? `: ${error.message}` : "."}`);
    } finally {
      setBusy(false);
    }
  }

  const brand = (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="h-2.5 w-2.5 rounded-full bg-accent" />
      <span className="font-display text-lg font-extrabold tracking-tight">Milon</span>
    </Link>
  );

  const navList = (
    <nav className="flex flex-col gap-1">
      {NAV.map((n) => {
        const active = isActive(n.href, path);
        return (
          <Link
            key={n.href}
            href={n.href}
            onClick={() => setOpen(false)}
            className={
              "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors " +
              (active ? "bg-accent text-white" : "text-muted hover:bg-surface-alt hover:text-ink")
            }
          >
            <NavIcon href={n.href} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );

  const foot = (withImg: boolean) => (
    <div className="mt-auto pt-6">
      <button
        type="button"
        onClick={refresh}
        disabled={busy}
        className="w-full rounded-lg border border-line bg-surface-alt px-3 py-2.5 text-sm font-medium text-ink hover:border-accent disabled:opacity-60"
      >
        {busy ? "synchronisiert …" : "↻ Daten aktualisieren"}
      </button>
      {last && <p className="mt-2 px-1 text-[11px] text-muted">zuletzt: {last}</p>}
      {refreshMessage && <p role={refreshFailed ? "alert" : "status"} className={`mt-2 px-1 text-xs ${refreshFailed ? "text-bad" : "text-muted"}`}>{refreshMessage}</p>}
      {withImg && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/img/run-ink-slash.png" alt="" className="mt-6 w-full opacity-90" />
      )}
    </div>
  );

  return (
    <div className="md:flex md:min-h-screen">
      {/* Mobile-Top-Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/90 px-4 py-3 backdrop-blur md:hidden">
        {brand}
        <button
          type="button"
          aria-label="Daten aktualisieren"
          onClick={refresh}
          disabled={busy}
          className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-surface text-ink disabled:opacity-60"
        >
          <span className={`text-lg leading-none ${busy ? "animate-spin" : ""}`}>↻</span>
        </button>
      </header>
      {refreshMessage && !open && <p role={refreshFailed ? "alert" : "status"} className={`border-b border-line bg-surface px-4 py-2 text-xs md:hidden ${refreshFailed ? "text-bad" : "text-muted"}`}>{refreshMessage}</p>}

      {/* Mobile: „Mehr“ als Raster von unten */}
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Alle Bereiche" className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-line bg-surface px-4 pt-3 shadow-2xl"
               style={{ paddingBottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}>
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" aria-hidden />
            <nav className="grid grid-cols-3 gap-2">
              {NAV.filter((n) => !TABS.includes(n.href)).map((n) => {
                const active = isActive(n.href, path);
                return <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border px-1 py-3 text-xs font-medium ${active ? "border-accent bg-accent text-white" : "border-line bg-surface-alt text-ink"}`}>
                  <NavIcon href={n.href} className="h-6 w-6" />{n.label}
                </Link>;
              })}
            </nav>
            <button type="button" onClick={refresh} disabled={busy}
              className="mt-3 w-full rounded-lg border border-line bg-surface-alt px-3 py-2.5 text-sm font-medium text-ink disabled:opacity-60">
              {busy ? "synchronisiert …" : "↻ Daten aktualisieren"}{last && !busy && <span className="ml-2 text-xs font-normal text-muted">zuletzt {last}</span>}
            </button>
            {refreshMessage && <p role={refreshFailed ? "alert" : "status"} className={`mt-2 px-1 text-xs ${refreshFailed ? "text-bad" : "text-muted"}`}>{refreshMessage}</p>}
          </div>
        </div>
      )}

      {/* Desktop-Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface px-5 py-6 md:flex">
        <div className="mb-8 px-2">{brand}</div>
        {navList}
        {foot(true)}
      </aside>

      <main className={`flex-1 px-4 py-6 md:px-10 md:py-8 ${tabbar ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8" : ""}`}>
        <div className="mx-auto max-w-[1200px]">{children}</div>
      </main>

      {/* Mobile: feste Leiste unten */}
      {tabbar && (
        <nav aria-label="Hauptnavigation" className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t border-line bg-surface/95 backdrop-blur md:hidden"
             style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          {TABS.map((href) => {
            const n = NAV.find((x) => x.href === href)!;
            const active = !open && isActive(href, path);
            return <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-accent" : "text-muted"}`}>
              <NavIcon href={href} className="h-6 w-6" />{n.label}
            </Link>;
          })}
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Alle Bereiche"
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${open || moreActive ? "text-accent" : "text-muted"}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-6 w-6" aria-hidden="true">
              <rect width="7" height="7" x="3" y="3" rx="1.5" /><rect width="7" height="7" x="14" y="3" rx="1.5" /><rect width="7" height="7" x="3" y="14" rx="1.5" /><rect width="7" height="7" x="14" y="14" rx="1.5" />
            </svg>
            <span className="max-w-full truncate px-0.5">{moreActive ? NAV.find((x) => isActive(x.href, path))?.label ?? "Mehr" : "Mehr"}</span>
          </button>
        </nav>
      )}
      <SyncFeedbackNotice />
    </div>
  );
}
