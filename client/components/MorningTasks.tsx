"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, type MorningTask, type MorningTasks as Data } from "@/lib/api";
import { CheckIn, CHECKINS_CHANGED } from "@/components/CheckIn";
import { YesterdayCheck } from "@/components/YesterdayCheck";
import { ScaleWeigh, WEIGHT_SAVED } from "@/components/ScaleWeigh";

const ICON: Record<MorningTask["key"], string> = { weigh: "⚖", checkin: "☺", yesterday: "↺", measure: "📏", photo: "📷" };

/**
 * Morgen-Bereich der Übersicht: Wiegen, Check-in, Rückblick auf gestern, montags Taille & Bauch,
 * einmal im Monat Fotos — als Kachelreihe mit Haken. Antippen öffnet die Aufgabe darunter.
 * Sind alle erledigt, schrumpft die Reihe auf eine Zeile. Die Waage bleibt (unsichtbar) bereit,
 * solange nicht gewogen ist, weil sie nur mit eingehängter Karte in Bereitschaft geht.
 */
export function MorningTasks({ onWeighed }: { onWeighed?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState<MorningTask["key"] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const load = useCallback(() => {
    api.morning().then((next) => {
      setData(next);
      setOpen((key) => key && next.tasks.find((t) => t.key === key)?.done ? null : key); // erledigt → zu
    }).catch(() => setData(null));
  }, []);
  useEffect(() => {
    load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener(CHECKINS_CHANGED, load);
    window.addEventListener(WEIGHT_SAVED, load);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(CHECKINS_CHANGED, load);
      window.removeEventListener(WEIGHT_SAVED, load);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);
  if (!data) return null;
  const weighOpen = data.tasks.some((t) => t.key === "weigh" && !t.done);
  const doneCount = data.tasks.filter((t) => t.done).length;

  if (data.all_done && !expanded) {
    return <button type="button" onClick={() => setExpanded(true)} aria-label="Morgen-Aufgaben anzeigen"
      className="mb-4 flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-accent/30 bg-accent/5 px-3 py-2 text-left text-sm">
      <span className="font-semibold text-accent">✓ Morgen erledigt</span>
      {data.tasks.map((t) => <span key={t.key} className="text-xs text-muted">{ICON[t.key]} {t.value ?? t.title}</span>)}
    </button>;
  }

  const current = data.tasks.find((t) => t.key === open);
  return <section className="mb-4" aria-label="Morgen-Aufgaben">
    <div className="mb-2 flex items-center justify-between text-xs text-muted">
      <span>Guten Morgen · {doneCount} von {data.tasks.length} erledigt</span>
      {data.all_done && <button type="button" className="underline" onClick={() => setExpanded(false)}>Einklappen</button>}
    </div>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
      {data.tasks.map((t) => <Tile key={t.key} task={t} active={open === t.key}
        onClick={() => setOpen((key) => key === t.key ? null : t.key)} />)}
    </div>
    {(current || weighOpen) && <div className={current ? "mt-2 rounded-card border border-line bg-surface p-4" : ""}>
      {/* Waage immer eingehängt, solange nicht gewogen — sichtbar nur, wenn die Kachel offen ist. */}
      {weighOpen && <div hidden={open !== "weigh"}><ScaleWeigh compact onSaved={() => { onWeighed?.(); load(); }} /></div>}
      {open === "checkin" && <CheckIn hideWhenDone className="" />}
      {open === "yesterday" && <YesterdayCheck />}
      {current?.href && (open === "measure" || open === "photo") && <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted">{current.detail}</span>
        <Link href={current.href} className="btn btn-primary btn-sm">{open === "measure" ? "Zu den Umfängen" : "Zu den Fotos"}</Link>
      </div>}
      {current?.done && <p className="text-sm text-muted">{current.title}: erledigt{current.value ? ` · ${current.value}` : ""}{current.detail && current.key === "weigh" ? ` ${current.detail}` : ""}</p>}
    </div>}
  </section>;
}

function Tile({ task, active, onClick }: { task: MorningTask; active: boolean; onClick: () => void }) {
  const tone = task.done ? "border-accent/30 bg-accent/5" : task.overdue ? "border-warn/60 bg-warn/5" : "border-line bg-surface";
  const state = task.done ? task.value ?? "erledigt" : task.overdue ? "überfällig" : "offen";
  return <button type="button" onClick={onClick} aria-pressed={active}
    aria-label={`${task.title}: ${task.done ? "erledigt" : state}`}
    className={`flex min-h-16 min-w-0 items-center gap-2 rounded-card border px-3 py-2 text-left ${tone} ${active ? "ring-2 ring-accent" : ""}`}>
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm ${task.done ? "bg-accent text-white" : "border border-line"}`} aria-hidden="true">
      {task.done ? "✓" : ICON[task.key]}
    </span>
    <span className="min-w-0">
      <span className="block truncate text-sm font-semibold">{task.title}</span>
      <span className={`block truncate text-xs ${task.done ? "text-accent" : task.overdue ? "text-warn" : "text-muted"}`}>{state}</span>
    </span>
  </button>;
}
