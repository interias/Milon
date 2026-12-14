"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type HeroSummary } from "@/lib/api";
import { de0 } from "@/lib/format";

// Helden-Zeile für die Übersicht (eine Zeile): Stufe, Klasse, EP-Balken und nur die Hinweise, die etwas
// zu tun bedeuten (Truhe wählbar, Tagesaufgabe offen). Truhen-Fortschritt und Event stehen im Tooltip.
export function HeroWidget() {
  const [hero, setHero] = useState<HeroSummary | null>(null);
  useEffect(() => { api.heroSummary().then(setHero).catch(() => {}); }, []);
  if (!hero) return null;
  const h = hero.hero, cur = hero.vault.current, d = hero.daily?.today, ev = hero.event;
  const max = Math.max(...cur.slots.map((s) => s.threshold));
  const chest = hero.vault.claimable || hero.vault.veteran;
  const alerts: [string, string][] = [
    ...(chest ? [["! Truhe wählbar", "Truhe wählbar"] as [string, string]] : []),
    ...(d && !d.done ? [["! Aufgabe", `Tagesaufgabe: ${d.title}`] as [string, string]] : []),
  ];
  const details = [
    `${h.class_label} · <${h.title_chosen ?? h.title}>${hero.companion?.name ? ` · ${hero.companion.name}` : ""}`,
    `Stufe ${h.level} · noch ${de0(h.next - h.xp)} EP bis Stufe ${h.level + 1} · diese Woche +${de0(h.week_xp)} EP`,
    ...(d ? [`Tagesaufgabe: ${d.title}${d.done ? " ✓" : ""}`] : []),
    `Wochentruhe: ${cur.runs}/${max} Läufe/Fahrten`,
    ...(ev ? [`${ev.name}: ${ev.tokens}/${ev.goal}`] : []),
    ...(chest ? ["Truhe wählbar"] : []),
  ].join("\n");
  return (
    <Link href="/heldenreise" aria-label={`Zur Heldenreise. ${details.replace(/\n/g, ". ")}`} title={details}
          className="flex min-w-0 items-center gap-2.5 rounded-card border px-3 py-2 transition hover:brightness-110"
          style={{ borderColor: "#5a4424", background: "linear-gradient(90deg, #1d170f, #0d0a07)", color: "#efe3c8" }}>
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full font-display text-xs font-extrabold"
            style={{ color: "#ffd100", background: "#0b0907", boxShadow: `0 0 0 1.5px ${h.class_color}, 0 0 8px ${h.class_color}66` }}>{h.level}</span>
      <span className="min-w-0 shrink truncate text-sm font-bold" style={{ color: h.class_color }}>{h.class_label}</span>
      <span aria-hidden className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-black/60 min-[400px]:block" style={{ boxShadow: "0 0 0 1px #5b4526" }}>
        <span className="block h-full" style={{ width: `${h.progress * 100}%`, background: "linear-gradient(180deg, #b36cf0, #8f3fd6)" }} />
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {alerts.map(([short, label]) => (
          <span key={label} title={label} className="whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-semibold" style={{ borderColor: "#ffd100", color: "#ffd100" }}>{short}</span>
        ))}
        <span aria-hidden className="text-wow-sand">→</span>
      </span>
    </Link>
  );
}
