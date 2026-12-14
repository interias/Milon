"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, type DayPlan, type DayPlanBlock, type DayPlanCheck, type DayPlanDay, type DayPlanKind, type DayPlanTemplate, type WeekItem, type WeekToday } from "@/lib/api";
import { Item, TODAY_STATUS, WeekTotalsLine } from "@/components/WeekPlan";
import { Card, CardTitle, More } from "@/components/ui";
import { de, de0, dm } from "@/lib/format";
import { pollVisible } from "@/lib/poll";

const KIND_BAR: Record<string, string> = {
  routine: "bg-line", deep: "bg-accent", meeting: "bg-warn", walk: "bg-accent-2", training: "bg-bad", meal: "bg-amber",
  family: "bg-sick", work: "bg-accent/50", winddown: "bg-ink/40", sleep: "bg-ink",
};
const KIND_LABEL: Record<string, string> = {
  routine: "Routine", deep: "Fokusarbeit", meeting: "Termine", walk: "Bewegung", training: "Training", meal: "Mahlzeit",
  family: "Familie", work: "Arbeit", winddown: "Runterfahren", sleep: "Schlaf",
};
const WEEKDAY_KINDS: DayPlanKind[] = ["gym", "lauf", "ruhe"];
const SHORT: Record<DayPlanKind, string> = { gym: "Gym", lauf: "Lauf", ruhe: "Ohne Training", wochenende: "Wochenende" };
const STATE_ICON: Record<DayPlanCheck["state"], string> = { hit: "✓", miss: "✗", open: "○", none: "–" };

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
          {b.note && !past && <span className="block text-xs text-muted">{b.note}</span>}</span>
      </li>;
    })}
  </ol>;
}

const BAR_FROM = 5 * 60, BAR_TO = 21 * 60;

/** Tagesbalken 5–21 Uhr: Blöcke mit Dauer als Flächen (spätere liegen oben), Zeitpunkte als Striche, Jetzt-Linie. */
function DayBar({ blocks, at }: { blocks: DayPlanBlock[]; at: number }) {
  const x = (m: number) => `${Math.min(100, Math.max(0, (m - BAR_FROM) / (BAR_TO - BAR_FROM) * 100))}%`;
  const w = (a: number, b: number) => `${Math.max(0, (Math.min(b, BAR_TO) - Math.max(a, BAR_FROM)) / (BAR_TO - BAR_FROM) * 100)}%`;
  const ranged = blocks.filter((b) => b.end).sort((a, b) => (minutes(b.end!) - minutes(b.start)) - (minutes(a.end!) - minutes(a.start)));
  return <div aria-hidden className="mb-1">
    <div className="relative h-5 overflow-hidden rounded bg-line/40">
      {ranged.map((b, i) => <div key={i} title={`${b.start}–${b.end} ${b.title}`}
        className={`absolute inset-y-0 ${KIND_BAR[b.kind] ?? "bg-line"} border-r border-white/70`} style={{ left: x(minutes(b.start)), width: w(minutes(b.start), minutes(b.end!)) }} />)}
      {blocks.filter((b) => !b.end).map((b, i) => <div key={`p${i}`} title={`${b.start} ${b.title}`}
        className={`absolute inset-y-0 w-[3px] ${b.kind === "meal" ? "bg-amber" : "bg-ink"} ring-1 ring-white`} style={{ left: x(minutes(b.start)) }} />)}
      {at >= BAR_FROM && at <= BAR_TO && <div className="absolute -inset-y-0 w-0.5 bg-bad" style={{ left: x(at) }} />}
    </div>
    <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-muted">
      {[5, 9, 13, 17, 21].map((h) => <span key={h}>{h}</span>)}
    </div>
  </div>;
}

function GoalBalance({ checks }: { checks: DayPlanCheck[] }) {
  const counted = checks.filter((c) => c.state !== "none");
  const hits = counted.filter((c) => c.state === "hit").length;
  const misses = counted.filter((c) => c.state === "miss").length;
  const pct = (n: number) => `${counted.length ? n / counted.length * 100 : 0}%`;
  return <div className="mt-4 border-t border-line pt-3">
    <div className="flex items-baseline justify-between gap-2">
      <p className="text-sm font-semibold">Zielbalance</p>
      <p className="text-sm tabular-nums"><span className="text-lg font-semibold text-accent">{hits}</span> von {counted.length} geschafft</p>
    </div>
    <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-line/60" role="img" aria-label={`${hits} geschafft, ${misses} verpasst, ${counted.length - hits - misses} offen`}>
      <div className="bg-accent" style={{ width: pct(hits) }} />
      <div className="bg-bad/70" style={{ width: pct(misses) }} />
    </div>
    <ul className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
      {checks.map((c) => <li key={c.key} className="flex min-w-0 items-baseline gap-2">
        <span className={`w-4 shrink-0 text-center ${c.state === "hit" ? "text-accent" : c.state === "miss" ? "text-bad" : "text-muted"}`}>{STATE_ICON[c.state]}</span>
        <span className={c.state === "open" || c.state === "none" ? "text-muted" : ""}>{c.label}</span>
        {c.detail && <span className="truncate text-xs text-muted">{c.detail}</span>}
      </li>)}
    </ul>
  </div>;
}

/** Kompakte Zielbalance: ein Chip je Ziel (✓/✗/○), Details im Aufklapper. */
function GoalChips({ checks }: { checks: DayPlanCheck[] }) {
  const counted = checks.filter((c) => c.state !== "none");
  const hits = counted.filter((c) => c.state === "hit").length;
  return <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
    <span className="mr-1 tabular-nums text-muted"><strong className="text-sm text-accent">{hits}</strong>/{counted.length} Ziele</span>
    {counted.map((c) => <span key={c.key} title={c.detail ?? undefined}
      className={`rounded-full border px-2 py-0.5 ${c.state === "hit" ? "border-accent/40 bg-accent/10 text-accent" : c.state === "miss" ? "border-bad/40 bg-bad/10 text-bad" : "border-line text-muted"}`}>
      {STATE_ICON[c.state]} {c.label.replace(/ ≥.*$/, "")}</span>)}
  </div>;
}

/** Heute: Übersicht kompakt (Balken, als Nächstes, Ziel-Chips; Rest unter „Mehr“); /tagesablauf mit Zielbalance. */
export function TodayPlan({ onPage = false }: { onPage?: boolean }) {
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.dayPlan().then(setPlan).catch(() => setPlan(null)); }, []);
  useEffect(() => {
    const tick = setInterval(() => setClock(new Date()), 30_000);
    const stop = pollVisible(load, 10 * 60_000);
    return () => { clearInterval(tick); stop(); };
  }, [load]);
  if (!plan) return null;
  const at = nowMinutes(clock);
  const { next } = locate(plan.blocks, at);
  const lights = plan.blocks.find((b) => b.kind === "sleep");
  const toLights = lights ? minutes(lights.start) - at : null;
  async function pick(kind: DayPlanKind | null) {
    setBusy(true);
    try { setPlan(await api.dayPlanChoose(plan!.date, kind)); } finally { setBusy(false); }
  }
  const timeline = <Timeline blocks={plan.blocks} at={at} isToday />;
  const kindPicker = plan.kind !== "wochenende" && <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Tagesart heute">
    {WEEKDAY_KINDS.map((k) => <button key={k} type="button" disabled={busy} aria-pressed={plan.kind === k} onClick={() => void pick(k)}
      className={`rounded-full border px-2.5 py-1 ${plan.kind === k ? "border-accent bg-accent text-white" : "border-line hover:border-accent"}`}>{SHORT[k]}</button>)}
    {plan.chosen && <button type="button" disabled={busy} onClick={() => void pick(null)} className="text-muted underline underline-offset-4">automatisch</button>}
  </div>;
  const lightsNote = toLights != null && toLights <= 30 && toLights > -45 && <p className="mb-3 rounded-card bg-ink px-3 py-2 text-sm font-semibold text-white" role="status">
    🌙 {toLights > 0 ? `Licht aus in ${toLights} min` : "Licht aus — jetzt."}</p>;
  const nextLine = next && <p className="mb-1 text-sm"><span className="text-muted">Als Nächstes · in {span(next.start - at)}:</span> <span className="font-semibold">{next.b.start} {next.b.title}</span></p>;
  if (!onPage) return <Card className="mb-4 min-w-0">
    <CardTitle title={<>Tagesplan · {plan.kind_label}</>} sub={<><p>{plan.reason}.</p><p className="mt-1">Die Uhrzeiten sind Vorgaben; die Ziele zählen nur, ob es passiert ist.</p></>} />
    {lightsNote}
    <DayBar blocks={plan.blocks} at={at} />
    {nextLine}
    <GoalChips checks={plan.checks} />
    <More label="Ganzer Tag & Tagesart">
      {kindPicker}
      {timeline}
      <GoalBalance checks={plan.checks} />
      <Link href="/plan/tag" className="mt-2 inline-block text-xs text-accent underline underline-offset-4">Verlauf & Vorlagen →</Link>
    </More>
  </Card>;
  return <Card className="mb-4 min-w-0">
    <CardTitle title={<>Tagesplan · {plan.kind_label}</>} sub={<>
      <p>{plan.reason}. Die Tagesart folgt dem, was du wirklich trainierst — Gym und Lauf/Rad dürfen tauschen, die Uhrzeit ist frei.</p>
      <p className="mt-1">Die Uhrzeiten im Plan sind Vorgaben. Die Zielbalance zählt nur, ob es passiert ist: Schlaf ≥ 7 h (7,5 h besser), ein Spaziergang ≥ 30 min (Move IQ, erst ab ~10 min), Training (Hevy, Läufe, Zwift) und 10.000 Schritte — egal zu welcher Uhrzeit. Eine Nacht ohne Schlafdaten zählt nicht.</p>
    </>} />
    {kindPicker}
    {lightsNote}
    <DayBar blocks={plan.blocks} at={at} />
    {nextLine}
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-accent">Ganzer Tag</summary>
      {timeline}
    </details>
    <GoalBalance checks={plan.checks} />
  </Card>;
}

/** Startknopf je offener Einheit: Kraft in Milon loggen, Rad als .zwo. */
function StartAction({ it }: { it: WeekItem }) {
  if ((it.type === "gym" || it.type === "home") && (it.variant || it.program))
    return <Link href={`/training/kraft/training?start=plan:${it.variant ?? it.program}`} className="btn btn-primary btn-sm shrink-0">Starten</Link>;
  return null;
}

/**
 * „Heute dran“ (Übersicht): EINE Wahrheit fürs heutige Training = der Wochenplan (B2).
 * Der Tagesplan liefert nur Uhrzeiten („Als Nächstes“, Tagesbalken) und die Ziele; die Tagesart-Wahl
 * schreibt den Kraft-Tag in den Wochenplan zurück, deshalb lädt eine Wahl beide neu.
 */
export function TodayFocus() {
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [today, setToday] = useState<WeekToday | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.dayPlan().then(setPlan).catch(() => setPlan(null));
    api.weekToday().then(setToday).catch(() => setToday(null));
  }, []);
  useEffect(() => {
    const tick = setInterval(() => setClock(new Date()), 30_000);
    const stop = pollVisible(load, 10 * 60_000);
    return () => { clearInterval(tick); stop(); };
  }, [load]);
  if (!plan && !today) return <Card className="mb-4 min-w-0"><CardTitle title="Heute dran" /><div className="h-24 animate-pulse rounded bg-line/40" aria-hidden /></Card>;
  const at = nowMinutes(clock);
  const next = plan ? locate(plan.blocks, at).next : null;
  const lights = plan?.blocks.find((b) => b.kind === "sleep");
  const toLights = lights ? minutes(lights.start) - at : null;
  async function pick(kind: DayPlanKind | null) {
    if (!plan) return;
    setBusy(true);
    try { setPlan(await api.dayPlanChoose(plan.date, kind)); api.weekToday().then(setToday).catch(() => {}); } finally { setBusy(false); }
  }
  const open = today?.open ?? [];
  const done = today?.done ?? [];
  return <Card className="mb-4 min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <CardTitle title={<>Heute dran{today && <span className="font-normal text-muted"> · {today.weekday} {dm(today.date)}</span>}</>} sub={<>
        <p>Training aus deinem Wochenplan. Die Tagesart ({plan?.kind_label ?? "–"}: {plan?.reason ?? "–"}) stellt nur die Uhrzeiten; wählst du sie, ändert sich der Kraft-Tag im Wochenplan mit.</p>
        {today?.headline && <p className="mt-1">Briefing: {today.headline}</p>}
        <p className="mt-1">Die Uhrzeiten sind Vorgaben; die Ziele zählen nur, ob es passiert ist.</p>
      </>} />
      {today && <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${today.status === "done" ? "border-good text-good" : today.status === "sick" ? "border-sick-ink text-sick-ink" : "border-line text-muted"}`}>{TODAY_STATUS[today.status]}</span>}
    </div>
    {toLights != null && toLights <= 30 && toLights > -45 && <p className="mb-3 rounded-card bg-ink px-3 py-2 text-sm font-semibold text-white" role="status">
      🌙 {toLights > 0 ? `Licht aus in ${toLights} min` : "Licht aus — jetzt."}</p>}
    {next && <p className="mb-2 text-sm"><span className="text-muted">Als Nächstes · in {span(next.start - at)}:</span> <span className="font-semibold">{next.b.start} {next.b.title}</span></p>}
    {today?.adjustments.map((a) => <p key={a} className="mb-1.5 rounded border border-accent/30 bg-accent/5 px-2 py-1 text-xs">↻ {a}</p>)}
    {open.length > 0 && <div className="grid gap-1.5 md:grid-cols-2">{open.map((it, i) => <div key={i} className="flex items-start gap-2">
      <div className="min-w-0 flex-1"><Item it={it} /></div><StartAction it={it} /></div>)}</div>}
    {open.length === 0 && today && <p className="text-sm text-muted">{today.status === "sick" ? "Krank — heute zählt nur Erholung." : today.status === "rest" ? "Heute steht kein Training im Plan." : "Alles für heute erledigt ✓"}</p>}
    {done.length > 0 && <p className="mt-1.5 truncate text-xs text-muted">Erledigt: {done.map((it) => it.title).join(" · ")}</p>}
    {plan && <GoalChips checks={plan.checks} />}
    <More label="Ganzer Tag & Woche">
      {plan && plan.kind !== "wochenende" && <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Tagesart heute">
        <span className="text-muted">Tagesart:</span>
        {WEEKDAY_KINDS.map((k) => <button key={k} type="button" disabled={busy} aria-pressed={plan.kind === k} onClick={() => void pick(k)}
          className={`rounded-full border px-2.5 py-1 ${plan.kind === k ? "border-accent bg-accent text-white" : "border-line hover:border-accent"}`}>{SHORT[k]}</button>)}
        {plan.chosen && <button type="button" disabled={busy} onClick={() => void pick(null)} className="text-muted underline underline-offset-4">automatisch</button>}
      </div>}
      {plan && <DayBar blocks={plan.blocks} at={at} />}
      {plan && <Timeline blocks={plan.blocks} at={at} isToday />}
      {plan && <GoalBalance checks={plan.checks} />}
      {done.length > 0 && <div className="mt-3 grid gap-1.5 md:grid-cols-2">{done.map((it, i) => <Item key={i} it={it} />)}</div>}
      {today && <div className="mt-3 border-t border-line pt-2"><WeekTotalsLine totals={today.week.totals} />
        <p className="text-[11px] text-muted">{[today.context.sleep_h != null ? `Schlaf ${de(today.context.sleep_h, 1)} h` : null,
          today.context.energy != null ? `Energie ${today.context.energy}/5` : null, today.form ? `Form ${de0(today.form.tsb)}` : null].filter(Boolean).join(" · ")}</p></div>}
      <div className="mt-2 flex flex-wrap gap-x-4 text-xs">
        <Link href="/plan/woche" className="text-accent underline underline-offset-4">Wochenplan →</Link>
        <Link href="/plan/tag" className="text-accent underline underline-offset-4">Verlauf & Vorlagen →</Link>
      </div>
    </More>
  </Card>;
}

const HISTORY_KEYS: [string, string][] = [["sleep", "7 h"], ["walk", "Spazieren"], ["training", "Training"],
  ["midday", "Mittag"], ["steps", "10k"]];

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
  return <Card className="min-w-0"><details>
    <summary className="cursor-pointer font-display font-semibold">Vorlagen bearbeiten
      <span className="ml-2 text-xs font-normal text-muted">je Tagesart ein Ablauf · Blöcke ohne Ende sind Zeitpunkte</span></summary>
    <div className="mt-3">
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
    </div>
  </details></Card>;
}
