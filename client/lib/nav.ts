// Navigation in fünf Bereichen (2026-12-14): Heute · Plan · Training · Körper · Mehr.
// Eine Liste für Sidebar, Leiste unten, Segment-Leiste und „Mehr“-Blatt.

export type NavItem = { href: string; label: string; short?: string };
export type Area = { key: "heute" | "plan" | "training" | "koerper"; label: string; href: string; subs: NavItem[]; also?: string[] };

export const AREAS: Area[] = [
  { key: "heute", label: "Heute", href: "/", subs: [] },
  { key: "plan", label: "Plan", href: "/plan/woche", subs: [
    { href: "/plan/woche", label: "Woche" },
    { href: "/plan/tag", label: "Tag" },
    { href: "/plan/rad", label: "Rad-Plan" },
  ] },
  { key: "training", label: "Training", href: "/training/laufen", subs: [
    { href: "/training/laufen", label: "Laufen" },
    { href: "/training/rad", label: "Rad" },
    { href: "/training/kraft", label: "Kraft" },
    { href: "/training/laufband", label: "Laufband" },
  ] },
  { key: "koerper", label: "Körper", href: "/koerper", also: ["/wiegen"], subs: [
    { href: "/koerper", label: "Gewicht & Maße", short: "Gewicht" },
    { href: "/koerper/ernaehrung", label: "Ernährung" },
    { href: "/koerper/alltag", label: "Alltag & Schlaf", short: "Alltag" },
    { href: "/koerper/fotos", label: "Fotos" },
  ] },
];

/** „Mehr“: Begleiter und System — gruppiert im Blatt, mit Trennern in der Sidebar. */
export const COMPANIONS: NavItem[] = [
  { href: "/coach", label: "Coach" },
  { href: "/heldenreise", label: "Heldenreise" },
  { href: "/jahr", label: "Mein Jahr" },
];
export const SYSTEM: NavItem[] = [{ href: "/einstellungen", label: "Einstellungen" }];

/** Seiten mit eigener Bedienleiste unten (STOPP, Satz-Timer, Expedition): keine Leisten. */
export const NO_TABBAR = ["/training/laufband", "/training/kraft/training", "/heldenreise/expedition"];

const under = (href: string, path: string) => href === "/" ? path === "/" : path === href || path.startsWith(href + "/");

/** Unterseite mit dem längsten passenden Pfad (so gewinnt /koerper/alltag vor /koerper). */
export function activeSub(path: string, items: NavItem[]): NavItem | null {
  return items.filter((i) => under(i.href, path)).sort((a, b) => b.href.length - a.href.length)[0] ?? null;
}

export function areaOf(path: string): Area | null {
  return AREAS.find((a) => a.key === "heute" ? path === "/" : activeSub(path, a.subs) || (a.also ?? []).some((h) => under(h, path))) ?? null;
}

export function moreItem(path: string): NavItem | null {
  return activeSub(path, [...COMPANIONS, ...SYSTEM]);
}

export const noTabbar = (path: string) => NO_TABBAR.some((p) => under(p, path));

const TRAINING_KEY = "milon.nav.training";

/** „Training“ öffnet die zuletzt genutzte Sportart. */
export function lastTraining(): string {
  try {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem(TRAINING_KEY) : null;
    const hit = AREAS[2].subs.find((s) => s.href === v);
    if (hit) return hit.href;
  } catch { /* privater Modus */ }
  return AREAS[2].subs[0].href;
}

export function rememberTraining(path: string): void {
  const sub = activeSub(path, AREAS[2].subs);
  if (!sub) return;
  try { localStorage.setItem(TRAINING_KEY, sub.href); } catch { /* privater Modus */ }
}
