"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, type DayPlan, type DayPlanBlock, type DayPlanCheck, type DayPlanDay, type DayPlanKind, type DayPlanTemplate } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import { dm } from "@/lib/format";

const KIND_BAR: Record<string, string> = {
  routine: "bg-line", deep: "bg-accent", meeting: "bg-warn", walk: "bg-accent-2", training: "bg-bad", meal: "bg-[#ab7f00]",
  family: "bg-sick", work: "bg-accent/50", winddown: "bg-ink/40", sleep: "bg-ink",
};
const KIND_LABEL: Record<string, string> = {
  routine: "Routine", deep: "Fokusarbeit", meeting: "Termine", walk: "Bewegung", training: "Training", meal: "Mahlzeit",
  family: "Familie", work: "Arbeit", winddown: "Runterfahren", sleep: "Schlaf",
};
const WEEKDAY_KINDS: DayPlanKind[] = ["gym", "lauf", "ruhe"];
const SHORT: Record<DayPlanKind, string> = { gym: "Gym", lauf: "Lauf", ruhe: "Ohne Training", wochenende: "Wochenende" };
const STATE_ICON: Record<DayPlanCheck["state"], string> = { hit: "✓", miss: "✗", open: "○", none: "–" };
const STATE_CLASS: Record<DayPlanCheck["state"], string> = {
  hit: "border-accent/30 bg-accent/10 text-accent", miss: "border-bad/30 bg-bad/10 text-bad",
  open: "border-line text-muted", none: "border-line text-muted/70",
};

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const nowMinutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
const span = (m: number) => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`;

/** Welcher Block läuft, welcher kommt — Blöcke ohne Ende gelten bis zum nächsten Beginn. */
function locate(blocks: DayPlanBlock[], at: number) {
  const ranged = blocks.map((b, i) => {
    const start = minutes(b.start);
    const nextStart = blocks.slice(i + 1).map((x) => minutes(x.start)).find((m) => m > start) ?? 24 * 60;
    return { b, start, end: b.end ? minutes(b.end) : Math.min(nextStart, start + 15) };
  });
  const current = ranged.filter((r) => r.start <= at && at < r.end).sort((x, y) => y.start - x.start)[0] ?? null;
  const next = ranged.find((r) => r.start > at) ?? null;
  return { current, next };
}

function Checks({ checks }: { checks: DayPlanCheck[] }) {
  return <div className="flex flex-wrap gap-1.5">
    {checks.map((c) => <span key={c.key} title={c.detail || undefined}
      className={`rounded-full border px-2 py-0.5 text-[11px] ${STATE_CLASS[c.state]}`}>{STATE_ICON[c.state]} {c.label}{c.detail ? ` · ${c.detail}` : ""}</span>)}
  </div>;
}

function Timeline({ blocks, at, isToday }: { blocks: DayPlanBlock[]; at: number; isToday: boolean }) {
  const { current } = locate(blocks, at);
  return <ol className="mt-2 space-y-0.5">
    {blocks.map((b, i) => {
      const past = isToday && (b.end ? minutes(b.end) <= at : minutes(b.start) < at && current?.b !== b);
      const live = isToday && current?.b === b;
      return <li key={`${b.start}-${i}`} className={`flex gap-2.5 rounded px-1.5 py-1 text-sm ${live ? "bg-accent/10" : ""} ${past ? "opacity-45" : ""}`}>
        <span className="w-[5.5rem] shrink-0 tabular-nums text-muted">{b.start}{b.end ? `–${b.end}` : ""}</span>
        <span className={`mt-1 h-3 w-1 shrink-0 rounded ${KIND_BAR[b.kind] ?? "bg-line"}`} title={KIND_LABEL[b.kind]} />
        <span className="min-w-0 flex-1"><span className={live ? "font-semibold" : ""}>{b.title}</span>
          {b.note && <span className="block text-xs text-muted">{b.note}</span>}</span>
      </li>;
    })}
  </ol>;
}

/** Heute: Jetzt / Als Nächstes, Licht-aus-Countdown, Abgleich mit den Daten; ganzer Ablauf aufklappbar. */
export function TodayPlan({ full = false }: { full?: boolean }) {
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.dayPlan().then(setPlan).catch(() => setPlan(null)); }, []);
  useEffect(() => {
    load();
    const tick = setInterval(() => setClock(new Date()), 30_000);
    const reload = setInterval(load, 10 * 60_000);
    return () => { clearInterval(tick); clearInterval(reload); };
  }, [load]);
  if (!plan) return null;
  const at = nowMinutes(clock);
  const { current, next } = locate(plan.blocks, at);
  const lights = plan.blocks.find((b) => b.kind === "sleep");
  const toLights = lights ? minutes(lights.start) - at : null;
  async function pick(kind: DayPlanKind | null) {
    setBusy(true);
    try { setPlan(await api.dayPlanChoose(plan!.date, kind)); } finally { setBusy(false); }
  }
  return <Card className="mb-4 min-w-0">
    <CardTitle title={<>Heute · {plan.kind_label}</>} sub={<>
      <p>{plan.reason}. Der Abgleich nutzt nur Uhr- und Trainingsdaten: Schlaf (Garmin), Gehen und Laufen (Move IQ, erst ab ~10 min), Trainingsstart (Hevy, Läufe), Schritte.</p>
      <p className="mt-1">Licht aus zählt bis 21:15 (Plan 20:45). Eine Nacht ohne Schlafdaten zählt nicht.</p>
    </>} />
    {plan.kind !== "wochenende" && <div className="-mt-1 mb-3 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Tagesart heute">
      {WEEKDAY_KINDS.map((k) => <button key={k} type="button" disabled={busy} aria-pressed={plan.kind === k} onClick={() => void pick(k)}
        className={`rounded-full border px-2.5 py-1 ${plan.kind === k ? "border-accent bg-accent text-white" : "border-line hover:border-accent"}`}>{SHORT[k]}</button>)}
      {plan.chosen && <button type="button" disabled={busy} onClick={() => void pick(null)} className="text-muted underline underline-offset-4">automatisch</button>}
    </div>}

    {toLights != null && toLights <= 30 && toLights > -45 && <p className="mb-3 rounded-card bg-ink px-3 py-2 text-sm font-semibold text-white" role="status">
      🌙 {toLights > 0 ? `Licht aus in ${toLights} min` : "Licht aus — jetzt."}</p>}

    <div className="grid gap-3 sm:grid-cols-2">
      <div><p className="text-xs text-muted">Jetzt</p>
        <p className="font-semibold">{current ? current.b.title : "–"}</p>
        {current?.b.end && <p className="text-xs text-muted">bis {current.b.end}</p>}</div>
      <div><p className="text-xs text-muted">Als Nächstes{next ? ` · in ${span(next.start - at)}` : ""}</p>
        <p className="font-semibold">{next ? `${next.b.start} ${next.b.title}` : "Feierabend"}</p>
        {next?.b.note && <p className="text-xs text-muted">{next.b.note}</p>}</div>
    </div>

    <div className="mt-3"><Checks checks={plan.checks} /></div>

    {full ? <Timeline blocks={plan.blocks} at={at} isToday /> : <details className="mt-2">
      <summary className="cursor-pointer text-xs text-accent">Ganzer Tag</summary>
      <Timeline blocks={plan.blocks} at={at} isToday />
      <Link href="/tagesablauf" className="mt-1 inline-block text-xs text-accent underline underline-offset-4">Tagesablauf bearbeiten →</Link>
    </details>}
  </Card>;
}

const HISTORY_KEYS: [string, string][] = [["wake", "Bis 5"], ["sleep", "7,5 h"], ["walk", "Runde"], ["training", "Training"],
  ["midday", "Mittag"], ["steps", "10k"], ["lights", "Licht"]];

export function DayPlanHistory() {
  const [rows, setRows] = useState<DayPlanDay[] | null>(null);
  useEffect(() => { api.dayPlanHistory(14).then(setRows).catch(() => setRows([])); }, []);
  if (!rows) return null;
  const total = rows.reduce((a, r) => a + r.total, 0), hits = rows.reduce((a, r) => a + r.hits, 0);
  return <Card className="mb-4 min-w-0">
    <CardTitle title="Letzte 14 Tage" sub="✓ geschafft · ✗ verpasst · leer = gilt an dem Tag nicht oder keine Daten" />
    <p className="mb-2 text-sm">{total ? `${hits} von ${total} Punkten (${Math.round(hits / total * 100)} %)` : "noch keine Daten"}</p>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-xs">
        <thead><tr className="text-left text-muted"><th className="py-1 font-normal">Tag</th>
          {HISTORY_KEYS.map(([k, l]) => <th key={k} className="py-1 text-center font-normal">{l}</th>)}
          <th className="py-1 text-right font-normal">Quote</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.date} className="border-t border-line">
          <td className="py-1 whitespace-nowrap">{new Date(`${r.date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short" })} {dm(r.date)}
            <span className="ml-1 text-muted">{SHORT[r.kind]}</span></td>
          {HISTORY_KEYS.map(([k]) => {
            const st = r.checks[k];
            return <td key={k} className={`py-1 text-center ${st === "hit" ? "text-accent" : st === "miss" ? "text-bad" : "text-muted"}`}>
              {st === "hit" ? "✓" : st === "miss" ? "✗" : ""}</td>;
          })}
          <td className="py-1 text-right tabular-nums">{r.total ? `${r.hits}/${r.total}` : "–"}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </Card>;
}

export function DayPlanEditor() {
  const [templates, setTemplates] = useState<DayPlanTemplate[] | null>(null);
  const [key, setKey] = useState<DayPlanKind>("gym");
  const [draft, setDraft] = useState<DayPlanBlock[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.dayPlanTemplates().then(setTemplates).catch(() => setTemplates([])); }, []);
  const current = templates?.find((t) => t.key === key);
  useEffect(() => { if (current) setDraft(current.blocks.map((b) => ({ ...b }))); setSaved(false); setError(null); }, [current]);
  if (!templates?.length || !current) return null;
  const set = (i: number, patch: Partial<DayPlanBlock>) => setDraft((d) => d.map((b, j) => j === i ? { ...b, ...patch } : b));
  async function save(blocks: DayPlanBlock[] | null) {
    setError(null);
    try {
      const t = await api.dayPlanSaveTemplate(key, blocks);
      setTemplates((all) => all!.map((x) => x.key === key ? t : x));
      setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }
  const input = "rounded border border-line bg-surface px-1.5 py-1 text-base sm:text-sm";
  return <Card className="min-w-0">
    <CardTitle title="Vorlagen bearbeiten" sub="Je Tagesart ein Ablauf. Blöcke ohne Ende sind Zeitpunkte (z. B. Mahlzeit, Licht aus)." />
    <div className="mb-3 flex flex-wrap gap-1.5 text-xs" role="tablist">
      {templates.map((t) => <button key={t.key} type="button" role="tab" aria-selected={t.key === key} onClick={() => setKey(t.key)}
        className={`rounded-full border px-2.5 py-1 ${t.key === key ? "border-accent bg-accent text-white" : "border-line"}`}>{t.name}{t.custom ? " ·" : ""}</button>)}
    </div>
    <div className="space-y-2">
      {draft.map((b, i) => <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-start gap-1.5 border-b border-line pb-2 sm:grid-cols-[6.5rem_6.5rem_8rem_1fr_auto] sm:border-0 sm:pb-0">
        <input aria-label="Beginn" type="time" value={b.start} onChange={(e) => set(i, { start: e.target.value })} className={input} />
        <input aria-label="Ende" type="time" value={b.end ?? ""} onChange={(e) => set(i, { end: e.target.value || null })} className={input} />
        <select aria-label="Art" value={b.kind} onChange={(e) => set(i, { kind: e.target.value })} className={`${input} order-last col-span-3 min-w-0 sm:order-none sm:col-span-1`}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <button type="button" aria-label={`${b.title} entfernen`} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}
          className="px-2 py-1 text-muted hover:text-bad sm:order-last">✕</button>
        <div className="col-span-3 min-w-0 space-y-1 sm:col-span-1">
          <input aria-label="Titel" value={b.title} onChange={(e) => set(i, { title: e.target.value })} className={`${input} w-full`} />
          <input aria-label="Notiz" value={b.note} placeholder="Notiz" onChange={(e) => set(i, { note: e.target.value })} className={`${input} w-full text-xs`} />
        </div>
      </div>)}
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <button type="button" onClick={() => setDraft((d) => [...d, { start: "12:00", end: null, title: "Neuer Block", kind: "routine", note: "" }])}
        className="rounded border border-line px-3 py-1.5">+ Block</button>
      <button type="button" onClick={() => void save(draft)} className="rounded bg-accent px-3 py-1.5 font-semibold text-white">Speichern</button>
      {current.custom && <button type="button" onClick={() => void save(null)} className="text-muted underline underline-offset-4">Auf Standard zurück</button>}
      {saved && <span className="text-xs text-accent" role="status">Gespeichert ✓</span>}
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-bad">{error}</p>}
  </Card>;
}
