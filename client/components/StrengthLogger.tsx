"use client";

// Krafttraining in Milon loggen — Bedienung wie in Hevy: Sätze mit „Vorher“-Spalte, abhaken startet
// den Pausen-Timer, Satzart über die Satznummer (Aufwärmen/Versagen/Drop-Satz/löschen).
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  api, type CatalogExercise, type LogExercise, type LogSession, type LogSet, type LogSetValues, type LogState,
  type SetType, type TemplateExercise, type TrainingTemplate,
} from "@/lib/api";
import { RunAnalysisDialog } from "@/components/RunAnalysisDialog";
import { de, de0, dur } from "@/lib/format";
import { Info } from "@/components/Info";

const REST_KEY = "milon.training.rest";
const RPE_VALUES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const REST_CHOICES = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
const SET_LABEL: Record<SetType, string> = { warmup: "W", normal: "", failure: "F", dropset: "D" };
const SET_NAME: Record<SetType, string> = { warmup: "Aufwärmsatz", normal: "Normaler Satz", failure: "Bis zum Versagen", dropset: "Drop-Satz" };
const SET_TONE: Record<SetType, string> = { warmup: "text-warn", normal: "text-ink", failure: "text-bad", dropset: "text-accent" };

type Field = { key: "weight_kg" | "reps" | "distance_m" | "duration_s"; label: string; unit: "kg" | "km" | "m" | "time" | "reps" };
// Eingabefelder je Hevy-Übungsart.
export function fieldsOf(type: string): Field[] {
  const kg: Field = { key: "weight_kg", label: type === "bodyweight_assisted" ? "-kg" : type === "bodyweight_weighted" ? "+kg" : "kg", unit: "kg" };
  const reps: Field = { key: "reps", label: "Wdh.", unit: "reps" };
  const time: Field = { key: "duration_s", label: "Zeit", unit: "time" };
  switch (type) {
    case "reps_only": return [reps];
    case "duration": return [time];
    case "distance_duration": return [{ key: "distance_m", label: "km", unit: "km" }, time];
    case "weight_duration": return [kg, time];
    case "short_distance_weight": return [kg, { key: "distance_m", label: "m", unit: "m" }];
    default: return [kg, reps];
  }
}

const parseTime = (text: string): number | null => {
  const parts = text.trim().split(":").map(Number);
  if (!text.trim() || parts.some(Number.isNaN)) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
};
const parseNum = (text: string): number | null => {
  const value = Number(text.replace(",", "."));
  return text.trim() === "" || Number.isNaN(value) ? null : value;
};
const show = (field: Field, value: number | null): string => {
  if (value == null) return "";
  if (field.unit === "time") return dur(value);
  if (field.unit === "km") return de(value / 1000, value % 1000 ? 2 : 0);
  return String(value).replace(".", ",");
};
const parse = (field: Field, text: string): number | null => {
  if (field.unit === "time") return parseTime(text);
  const value = parseNum(text);
  if (value == null) return null;
  return field.unit === "km" ? Math.round(value * 1000) : field.unit === "reps" ? Math.round(value) : value;
};
const target = (set: LogSet, field: Field): number | null =>
  field.key === "weight_kg" ? set.target_weight : field.key === "reps" ? set.target_reps : null;
const summary = (type: string, set: LogSetValues): string =>
  fieldsOf(type).map((field) => field.unit === "reps" ? `${set.reps ?? "–"}` : `${show(field, set[field.key]) || "–"}${field.unit === "kg" ? " kg" : field.unit === "km" ? " km" : field.unit === "m" ? " m" : ""}`).join(" × ");
// Kurzform für die Spalte „Vorher“: „40 × 12“, „1,7 km · 20:00“.
const compact = (type: string, set: LogSetValues): string =>
  fieldsOf(type).map((field) => show(field, set[field.key]) || "–").join(fieldsOf(type).some((f) => f.unit === "time") ? " · " : " × ");
// Suche wortweise, deutsch/englisch gleichgesetzt: „overhead tricep sz“ findet „Überkopf-Trizepsstrecken (SZ)“.
const SYNONYMS: [RegExp, string][] = [[/überkopf|ueberkopf/g, "overhead"], [/trizeps/g, "triceps"], [/bizeps/g, "biceps"],
  [/\bez\b|ez-|sz-/g, "sz "], [/kurzhantel/g, "dumbbell"], [/langhantel/g, "barbell"], [/kabel|seilzug/g, "cable"], [/maschine/g, "machine"]];
const norm = (text: string) => SYNONYMS.reduce((t, [re, to]) => t.replace(re, to), text.toLocaleLowerCase("de-DE"));
export const matches = (query: string, ...texts: (string | null | undefined)[]) => {
  const hay = norm(texts.filter(Boolean).join(" | "));
  return norm(query).split(/[\s()/,-]+/).filter(Boolean).every((word) => hay.includes(word));
};
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const since = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.25].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.2);
    });
  } catch { /* ohne Ton */ }
}

// ---------- Übungsauswahl ----------

export function ExercisePicker({ onPick, onClose }: { onPick: (items: CatalogExercise[]) => void; onClose: () => void }) {
  const [data, setData] = useState<CatalogExercise[] | null>(null);
  const [meta, setMeta] = useState<{ hevy: boolean; count: number; error: string | null }>({ hevy: false, count: 0, error: null });
  const [query, setQuery] = useState("");
  const [muscle, setMuscle] = useState<string | null>(null);
  const [chosen, setChosen] = useState<CatalogExercise[]>([]);
  const [loading, setLoading] = useState(false);
  const load = (refresh = false) => {
    setLoading(true);
    api.trainingCatalog(refresh).then((value) => { setData(value.exercises); setMeta({ hevy: value.hevy, count: value.hevy_count, error: value.error }); })
      .catch(() => setMeta((m) => ({ ...m, error: "Übungen konnten nicht geladen werden." })))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);
  const muscles = useMemo(() => Array.from(new Set((data ?? []).map((item) => item.muscle))).sort(), [data]);
  const q = query.trim().toLocaleLowerCase("de-DE");
  const items = (data ?? []).filter((item) => (!muscle || item.muscle === muscle)
    && (!q || matches(q, item.name, item.alt, ...(item.aliases ?? []))));
  const key = (item: CatalogExercise) => item.template_id ?? `name:${item.name}`;
  const toggle = (item: CatalogExercise) => setChosen((list) => list.some((c) => key(c) === key(item)) ? list.filter((c) => key(c) !== key(item)) : [...list, item]);
  const custom: CatalogExercise | null = q && !items.some((item) => item.name.toLocaleLowerCase("de-DE") === q)
    ? { template_id: null, name: query.trim(), alt: null, type: "weight_reps", muscle: "Sonstige", equipment: null, last: null, count: 0, plan: false } : null;

  return <RunAnalysisDialog title="Übung hinzufügen" onClose={onClose}>
    <input autoFocus aria-label="Übung suchen" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Übung suchen …"
      className="w-full rounded border border-line bg-surface-alt px-3 py-2 text-base sm:text-sm" />
    <div className="mt-2 flex flex-wrap gap-1">
      {[null, ...muscles].map((m) => <button key={m ?? "alle"} type="button" onClick={() => setMuscle(m)} aria-pressed={muscle === m}
        className={`rounded border px-2 py-1 text-xs ${muscle === m ? "border-accent bg-accent text-white" : "border-line text-muted"}`}>{m ?? "Alle"}</button>)}
    </div>
    <div className="mt-3 max-h-[45dvh] divide-y divide-line overflow-y-auto">
      {data == null ? <p className="py-3 text-sm text-muted" role="status">{loading ? "Wird geladen …" : meta.error}</p> : <>
        {custom && <button type="button" onClick={() => toggle(custom)} className={`block w-full px-1 py-2 text-left text-sm ${chosen.some((c) => key(c) === key(custom)) ? "bg-surface-alt" : ""}`}>
          <span className="font-semibold">+ Eigene Übung „{custom.name}“</span>
          <span className="block text-xs text-muted">Ohne Hevy-Vorlage — ein Training damit bleibt nur in Milon.</span>
        </button>}
        {items.slice(0, 150).map((item) => {
          const on = chosen.some((c) => key(c) === key(item));
          return <button key={key(item)} type="button" onClick={() => toggle(item)} aria-pressed={on}
            className={`flex w-full items-center justify-between gap-3 px-1 py-2 text-left ${on ? "bg-surface-alt" : ""}`}>
            <span className="min-w-0">
              <span className="block truncate text-sm">{on && <span className="text-accent">✓ </span>}{item.name}{item.plan && <span className="ml-1 text-[10px] font-semibold text-accent">PLAN</span>}</span>
              <span className="block truncate text-xs text-muted">{item.muscle}{item.alt ? ` · ${item.alt}` : ""}{item.last ? ` · zuletzt ${new Date(`${item.last}T12:00:00`).toLocaleDateString("de-DE")}` : ""}</span>
            </span>
          </button>;
        })}
        {items.length === 0 && !custom && <p className="py-3 text-sm text-muted">Keine passende Übung.</p>}
      </>}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-1.5 text-xs text-muted"><Info>{meta.hevy ? `${meta.count} Übungen aus Hevy` : "Ohne Hevy-Key: Übungen aus Plan und Historie"}</Info>{meta.error && data ? meta.error : ""}
        {meta.hevy && <button type="button" onClick={() => load(true)} disabled={loading} className="text-accent underline disabled:opacity-60">{loading ? "lädt …" : "aktualisieren"}</button>}</p>
      <button type="button" disabled={!chosen.length} onClick={() => onPick(chosen)} className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        Hinzufügen{chosen.length ? ` (${chosen.length})` : ""}</button>
    </div>
  </RunAnalysisDialog>;
}

// ---------- Vorlagen-Editor ----------

export function TemplateEditor({ initial, onSaved, onClose }: { initial: Partial<TrainingTemplate>; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(initial.name ?? "");
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [exercises, setExercises] = useState<TemplateExercise[]>(initial.exercises ?? []);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = (i: number, value: Partial<TemplateExercise>) => setExercises((list) => list.map((ex, j) => j === i ? { ...ex, ...value } : ex));
  const move = (i: number, d: number) => setExercises((list) => {
    const next = [...list];
    const j = i + d;
    if (j < 0 || j >= next.length) return list;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.trainingTemplateSave({ name, notes: notes || null, exercises }, initial.id);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : "Speichern fehlgeschlagen."); } finally { setBusy(false); }
  }
  async function remove() {
    if (!initial.id) return;
    setBusy(true);
    try { await api.trainingTemplateDelete(initial.id); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Löschen fehlgeschlagen."); setBusy(false); }
  }
  const num = "w-14 rounded border border-line bg-surface-alt px-1.5 py-1 text-center text-base tabular-nums sm:text-sm";
  return <RunAnalysisDialog title={initial.id ? "Vorlage bearbeiten" : "Neue Vorlage"} onClose={onClose}>
    <label className="block text-xs text-muted">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Home Push" className="mt-1 w-full rounded border border-line bg-surface-alt px-3 py-2 text-base text-ink sm:text-sm" /></label>
    <label className="mt-2 block text-xs text-muted">Notiz<input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-alt px-3 py-2 text-base text-ink sm:text-sm" /></label>
    <div className="mt-4 divide-y divide-line">
      {exercises.map((ex, i) => {
        const time = fieldsOf(ex.type).every((f) => f.key !== "reps");
        return <div key={`${ex.template_id ?? ex.name}-${i}`} className="py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-semibold">{ex.name}</p>
            <div className="flex shrink-0 gap-1 text-xs">
              <button type="button" onClick={() => move(i, -1)} aria-label="nach oben" className="rounded border border-line px-2 py-1">↑</button>
              <button type="button" onClick={() => move(i, 1)} aria-label="nach unten" className="rounded border border-line px-2 py-1">↓</button>
              <button type="button" onClick={() => setExercises((list) => list.filter((_, j) => j !== i))} aria-label="entfernen" className="rounded border border-line px-2 py-1 text-bad">✕</button>
            </div>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
            <label className="flex items-center gap-1">Sätze<input type="number" inputMode="numeric" min={1} max={20} value={ex.sets} onChange={(e) => patch(i, { sets: Number(e.target.value) || 1 })} className={num} /></label>
            {!time && <label className="flex items-center gap-1">Wdh.<input type="number" inputMode="numeric" min={1} value={ex.reps_min ?? ""} onChange={(e) => patch(i, { reps_min: parseNum(e.target.value) })} className={num} />–<input type="number" inputMode="numeric" min={1} value={ex.reps_max ?? ""} onChange={(e) => patch(i, { reps_max: parseNum(e.target.value) })} className={num} /></label>}
            <label className="flex items-center gap-1">Pause<select value={ex.rest_s} onChange={(e) => patch(i, { rest_s: Number(e.target.value) })} className="rounded border border-line bg-surface-alt px-1 py-1 text-base sm:text-sm">
              {REST_CHOICES.map((s) => <option key={s} value={s}>{s ? dur(s) : "aus"}</option>)}</select></label>
            <label className="flex items-center gap-1">Supersatz<select value={ex.superset ?? ""} onChange={(e) => patch(i, { superset: e.target.value === "" ? null : Number(e.target.value) })} className="rounded border border-line bg-surface-alt px-1 py-1 text-base sm:text-sm">
              <option value="">–</option>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{"ABCD"[n]}</option>)}</select></label>
          </div>
        </div>;
      })}
    </div>
    <button type="button" onClick={() => setPicking(true)} className="mt-2 w-full rounded border border-dashed border-accent px-3 py-2 text-sm font-semibold text-accent">+ Übung</button>
    {error && <p className="mt-3 text-sm text-bad" role="alert">{error}</p>}
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
      {initial.id ? (confirmDelete
        ? <button type="button" onClick={remove} disabled={busy} className="rounded border border-bad px-3 py-2 text-sm text-bad">Sicher? Löschen</button>
        : <button type="button" onClick={() => setConfirmDelete(true)} className="rounded border border-line px-3 py-2 text-sm text-bad">Vorlage löschen</button>) : <span />}
      <button type="button" onClick={save} disabled={busy || !name.trim() || !exercises.length} className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Speichere …" : "Speichern"}</button>
    </div>
    {picking && <ExercisePicker onClose={() => setPicking(false)} onPick={(items) => {
      setExercises((list) => [...list, ...items.map((item) => ({ template_id: item.template_id, name: item.name, type: item.type, sets: 3, reps_min: 8, reps_max: 12, rest_s: 90, superset: null, notes: null }))]);
      setPicking(false);
    }} />}
  </RunAnalysisDialog>;
}

// ---------- Laufendes Training ----------

function SetRow({ ex, set, index, number, onChange, onRemove, onDone }: {
  ex: LogExercise; set: LogSet; index: number; number: number;
  onChange: (value: Partial<LogSet>) => void; onRemove: () => void; onDone: () => void;
}) {
  const fields = fieldsOf(ex.type);
  const prev = ex.previous?.sets[index];
  const [menu, setMenu] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const text = (field: Field) => drafts[field.key] ?? show(field, set[field.key]);
  const placeholder = (field: Field) => show(field, target(set, field) ?? prev?.[field.key] ?? null);
  function check() {
    if (set.done) return onChange({ done: false });
    const filled: Partial<LogSet> = {};
    for (const field of fields) {
      if (set[field.key] == null) filled[field.key] = target(set, field) ?? prev?.[field.key] ?? null;
    }
    const merged = { ...set, ...filled };
    if (fields.some((field) => field.key !== "weight_kg" && merged[field.key] == null)) return;  // Wdh./Zeit fehlt
    onChange({ ...filled, done: true });  // eine Änderung — zwei hintereinander überschrieben sich
    onDone();
  }
  return <div className={`grid grid-cols-[2rem_minmax(0,1fr)_repeat(var(--n),3.6rem)_2.9rem_2.5rem] items-center gap-1 rounded px-1 py-1 ${set.done ? "bg-[#e3f1ef]" : ""}`}
    style={{ ["--n" as string]: fields.length }}>
    <div className="relative">
      <button type="button" onClick={() => setMenu((m) => !m)} aria-label={`Satz ${SET_LABEL[set.type] || number}: ${SET_NAME[set.type]}`} className={`w-8 rounded py-1 text-sm font-bold ${SET_TONE[set.type]}`}>{SET_LABEL[set.type] || number}</button>
      {menu && <div className="absolute left-0 top-8 z-20 w-44 rounded border border-line bg-surface p-1 shadow-lg">
        {(Object.keys(SET_NAME) as SetType[]).map((type) => <button key={type} type="button" onClick={() => { onChange({ type }); setMenu(false); }}
          className={`block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-surface-alt ${SET_TONE[type]}`}><b className="inline-block w-5">{SET_LABEL[type] || "1"}</b>{SET_NAME[type]}</button>)}
        <button type="button" onClick={() => { setMenu(false); onRemove(); }} className="block w-full rounded px-2 py-1.5 text-left text-sm text-bad hover:bg-surface-alt">✕ Satz löschen</button>
      </div>}
    </div>
    <button type="button" disabled={!prev} onClick={() => onChange(Object.fromEntries(fields.map((f) => [f.key, prev?.[f.key] ?? null])))}
      className="truncate text-left text-xs text-muted tabular-nums" title={prev ? `Vorher übernehmen: ${summary(ex.type, prev)}${prev.rpe ? ` @ RPE ${de(prev.rpe, prev.rpe % 1 ? 1 : 0)}` : ""}` : undefined}>{prev ? compact(ex.type, prev) : "–"}</button>
    {fields.map((field) => <input key={field.key} aria-label={field.label} inputMode={field.unit === "time" ? "text" : "decimal"}
      value={text(field)} placeholder={placeholder(field)}
      onChange={(e) => setDrafts((d) => ({ ...d, [field.key]: e.target.value }))}
      onBlur={() => { if (field.key in drafts) { onChange({ [field.key]: parse(field, drafts[field.key]) }); setDrafts(({ [field.key]: _, ...rest }) => rest); } }}
      className="w-full rounded bg-surface-alt px-1 py-1.5 text-center text-base font-semibold tabular-nums placeholder:font-normal placeholder:text-muted/60 sm:text-sm" />)}
    <select aria-label="RPE" value={set.rpe ?? ""} onChange={(e) => onChange({ rpe: e.target.value === "" ? null : Number(e.target.value) })}
      className="w-full rounded bg-surface-alt px-0 py-1.5 text-center text-sm tabular-nums">
      <option value="">{set.target_rpe ? `(${de(set.target_rpe, set.target_rpe % 1 ? 1 : 0)})` : "–"}</option>
      {RPE_VALUES.map((v) => <option key={v} value={v}>{de(v, v % 1 ? 1 : 0)}</option>)}
    </select>
    <button type="button" onClick={check} aria-pressed={set.done} aria-label="Satz abhaken"
      className={`h-8 w-9 rounded text-base font-bold ${set.done ? "bg-accent text-white" : "bg-surface-alt text-muted"}`}>✓</button>
  </div>;
}

function ExerciseCard({ ex, first, last, onChange, onMove, onRemove, onSetDone }: {
  ex: LogExercise; first: boolean; last: boolean; onChange: (ex: LogExercise) => void;
  onMove: (d: number) => void; onRemove: () => void; onSetDone: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const fields = fieldsOf(ex.type);
  let n = 0;
  const numbers = ex.sets.map((s) => s.type === "warmup" ? 0 : ++n);
  const setAt = (i: number, value: Partial<LogSet>) => onChange({ ...ex, sets: ex.sets.map((s, j) => j === i ? { ...s, ...value } : s) });
  const addSet = () => {
    const lastSet = ex.sets.at(-1);
    onChange({ ...ex, sets: [...ex.sets, {
      uid: uid(), type: "normal", done: false, weight_kg: null, reps: null, rpe: null, distance_m: null, duration_s: null, custom_metric: null,
      target_weight: lastSet?.weight_kg ?? lastSet?.target_weight ?? null, target_reps: lastSet?.reps ?? lastSet?.target_reps ?? ex.reps_max, target_rpe: null,
    }] });
  };
  return <section className="rounded-card border border-line bg-surface p-3 sm:p-4">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <Link href={`/kraft/${encodeURIComponent(ex.name)}`} className="block truncate text-sm font-semibold text-accent hover:underline">{ex.superset != null && <span className="mr-1 rounded bg-accent-2 px-1 text-[10px] text-white">Supersatz {"ABCD"[ex.superset] ?? ex.superset}</span>}{ex.name}</Link>
        <p className="text-xs text-muted">{ex.reps_min && ex.reps_max ? `Ziel ${ex.reps_min}–${ex.reps_max} Wdh. · ` : ""}Pause {ex.rest_s ? dur(ex.rest_s) : "aus"}{ex.previous ? ` · vorher ${new Date(`${ex.previous.date}T12:00:00`).toLocaleDateString("de-DE")}` : ""}</p>
      </div>
      <div className="relative shrink-0">
        <button type="button" onClick={() => setMenu((m) => !m)} aria-label="Übungsmenü" className="rounded border border-line px-2.5 py-1 text-sm">⋯</button>
        {menu && <div className="absolute right-0 top-9 z-20 w-52 rounded border border-line bg-surface p-1 text-sm shadow-lg">
          <label className="flex items-center justify-between gap-2 px-2 py-1.5">Pause<select value={ex.rest_s} onChange={(e) => onChange({ ...ex, rest_s: Number(e.target.value) })} className="rounded border border-line bg-surface-alt px-1 py-1">
            {REST_CHOICES.map((s) => <option key={s} value={s}>{s ? dur(s) : "aus"}</option>)}</select></label>
          {!first && <button type="button" onClick={() => { setMenu(false); onMove(-1); }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-surface-alt">↑ nach oben</button>}
          {!last && <button type="button" onClick={() => { setMenu(false); onMove(1); }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-surface-alt">↓ nach unten</button>}
          <button type="button" onClick={() => { setMenu(false); onRemove(); }} className="block w-full rounded px-2 py-1.5 text-left text-bad hover:bg-surface-alt">✕ Übung entfernen</button>
        </div>}
      </div>
    </div>
    {ex.notes && <details className="mt-1 text-xs text-muted"><summary className="cursor-pointer">Notiz</summary><p className="mt-1">{ex.notes}</p></details>}
    <div className="mt-2 grid grid-cols-[2rem_minmax(0,1fr)_repeat(var(--n),3.6rem)_2.9rem_2.5rem] gap-1 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted" style={{ ["--n" as string]: fields.length }}>
      <span className="text-center">Satz</span><span>Vorher</span>{fields.map((f) => <span key={f.key} className="text-center">{f.label}</span>)}<span className="text-center">RPE</span><span className="text-center">✓</span>
    </div>
    <div className="mt-0.5 space-y-0.5">
      {ex.sets.map((set, i) => <SetRow key={set.uid} ex={ex} set={set} index={i} number={numbers[i]}
        onChange={(value) => setAt(i, value)} onRemove={() => onChange({ ...ex, sets: ex.sets.filter((_, j) => j !== i) })}
        onDone={onSetDone} />)}
    </div>
    <button type="button" onClick={addSet} className="mt-2 w-full rounded bg-surface-alt py-1.5 text-sm font-semibold">+ Satz</button>
  </section>;
}

function RestTimer({ end, total, onChange }: { end: number; total: number; onChange: (end: number | null, total?: number) => void }) {
  const [now, setNow] = useState(Date.now());
  const fired = useRef(false);
  useEffect(() => { fired.current = false; }, [end]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  useEffect(() => {
    if (left > 0 || fired.current) return;
    fired.current = true;
    beep();
    navigator.vibrate?.([200, 100, 200]);
    const t = setTimeout(() => onChange(null), 4000);
    return () => clearTimeout(t);
  }, [left, onChange]);
  return <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_12px_rgba(0,0,0,0.08)]">
    <div className="mx-auto max-w-3xl">
      <div className="h-1 overflow-hidden rounded bg-surface-alt"><div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${total ? (left / total) * 100 : 0}%` }} /></div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="font-display text-2xl font-extrabold tabular-nums text-accent">{left ? dur(left) : "Weiter!"}</span>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => onChange(Math.max(Date.now(), end - 15000), total)} className="rounded border border-line px-3 py-2 text-sm">−15</button>
          <button type="button" onClick={() => onChange(Math.max(Date.now(), end) + 15000, total + 15)} className="rounded border border-line px-3 py-2 text-sm">+15</button>
          <button type="button" onClick={() => onChange(null)} className="rounded bg-accent px-3 py-2 text-sm font-semibold text-white">Überspringen</button>
        </div>
      </div>
    </div>
  </div>;
}

function FinishDialog({ session, state, onClose, onSaved }: { session: LogSession; state: LogState; onClose: () => void; onSaved: (result: LogSession) => void }) {
  const [title, setTitle] = useState(session.title);
  const [notes, setNotes] = useState(state.notes);
  const [toHevy, setToHevy] = useState(true);
  const [asTemplate, setAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState(session.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = state.exercises.flatMap((ex) => ex.sets.filter((s) => s.done));
  const open = state.exercises.flatMap((ex) => ex.sets.filter((s) => !s.done)).length;
  const volume = state.exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.done && s.type !== "warmup").reduce((t, s) => t + (s.weight_kg ?? 0) * (s.reps ?? 0), 0), 0);
  const noTemplate = state.exercises.filter((ex) => !ex.template_id && ex.sets.some((s) => s.done)).map((ex) => ex.name);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.trainingFinish({ title, notes, to_hevy: toHevy, template_name: asTemplate ? templateName : null }));
    } catch (e) { setError(e instanceof Error ? e.message : "Speichern fehlgeschlagen."); setBusy(false); }
  }
  return <RunAnalysisDialog title="Training beenden" onClose={onClose}>
    <p className="text-sm tabular-nums">{dur(since(session.started_at))} · {done.length} Sätze · {de0(volume)} kg Volumen</p>
    {open > 0 && <p className="mt-1 text-xs text-warn">{open} {open === 1 ? "Satz ist" : "Sätze sind"} nicht abgehakt und {open === 1 ? "wird" : "werden"} nicht gespeichert.</p>}
    <label className="mt-3 block text-xs text-muted">Titel<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-alt px-3 py-2 text-base text-ink sm:text-sm" /></label>
    <label className="mt-2 block text-xs text-muted">Notiz<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="mt-1 w-full rounded border border-line bg-surface-alt px-3 py-2 text-base text-ink sm:text-sm" /></label>
    <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={toHevy} onChange={(e) => setToHevy(e.target.checked)} className="mt-1" />
      <span>Auch in Hevy speichern{noTemplate.length ? <span className="block text-xs text-muted">Geht nicht: {noTemplate.join(", ")} hat keine Hevy-Vorlage — das Training bleibt in Milon.</span> : <> <Info>Ohne Hevy-Key bleibt es nur in Milon. Der Hevy-Sync legt es nicht doppelt an.</Info></>}</span></label>
    <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={asTemplate} onChange={(e) => setAsTemplate(e.target.checked)} />Als neue Vorlage speichern</label>
    {asTemplate && <input aria-label="Name der Vorlage" value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-alt px-3 py-2 text-base sm:text-sm" />}
    {error && <p className="mt-3 text-sm text-bad" role="alert">{error}</p>}
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" onClick={onClose} className="rounded border border-line px-3 py-2 text-sm">Weiter trainieren</button>
      <button type="button" onClick={save} disabled={busy || !done.length} className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Speichere …" : "Speichern"}</button>
    </div>
  </RunAnalysisDialog>;
}

export function Logger({ session, onEnded }: { session: LogSession; onEnded: (result: LogSession | null) => void }) {
  const [state, setState] = useState<LogState>(session.state);
  const [title, setTitle] = useState(session.title);
  const [saved, setSaved] = useState<"ok" | "pending" | "error">("ok");
  const [picking, setPicking] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [rest, setRest] = useState<{ end: number; total: number } | null>(null);
  const [, tick] = useState(0);
  const first = useRef(true);
  const latest = useRef({ state, title });
  latest.current = { state, title };

  // Uhr der Trainingsdauer; Pausen-Timer überlebt ein Neuladen.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    try { const r = JSON.parse(localStorage.getItem(REST_KEY) ?? "null"); if (r?.end > Date.now()) setRest(r); } catch { /* egal */ }
    return () => clearInterval(t);
  }, []);
  // Bildschirm anlassen, solange das Training offen ist.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const take = () => { if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {}); };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, []);
  // Zwischenstand laufend speichern.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaved("pending");
    const t = setTimeout(() => {
      api.trainingSave(latest.current.state, latest.current.title).then(() => setSaved("ok")).catch(() => setSaved("error"));
    }, 700);
    return () => clearTimeout(t);
  }, [state, title]);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === "hidden") api.trainingSave(latest.current.state, latest.current.title).catch(() => {}); };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, []);

  const restChange = (end: number | null, total?: number) => {
    const value = end == null ? null : { end, total: total ?? rest?.total ?? 0 };
    setRest(value);
    try { if (value) localStorage.setItem(REST_KEY, JSON.stringify(value)); else localStorage.removeItem(REST_KEY); } catch { /* egal */ }
  };
  const setExercise = (i: number, ex: LogExercise) => setState((s) => ({ ...s, exercises: s.exercises.map((e, j) => j === i ? ex : e) }));
  const move = (i: number, d: number) => setState((s) => {
    const list = [...s.exercises];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    return { ...s, exercises: list };
  });
  async function add(items: CatalogExercise[]) {
    setPicking(false);
    const added = await Promise.all(items.map((item) => api.trainingExercise({ template_id: item.template_id, name: item.name, type: item.type, sets: 3 })));
    setState((s) => ({ ...s, exercises: [...s.exercises, ...added] }));
  }
  async function discard() {
    await api.trainingDiscard().catch(() => {});
    restChange(null);
    onEnded(null);
  }

  const doneSets = state.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.done).length, 0);
  const volume = state.exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.done && s.type !== "warmup").reduce((t, s) => t + (s.weight_kg ?? 0) * (s.reps ?? 0), 0), 0);

  return <div className={rest ? "pb-28" : ""}>
    <div className="sticky top-[61px] z-20 -mx-4 mb-3 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur md:top-0 md:-mx-10 md:px-10">
      <div className="flex items-center justify-between gap-2">
        <input aria-label="Titel" value={title} onChange={(e) => setTitle(e.target.value)} className="min-w-0 flex-1 truncate bg-transparent font-display text-lg font-extrabold" />
        <button type="button" onClick={() => setFinishing(true)} className="shrink-0 rounded bg-accent px-4 py-2 text-sm font-semibold text-white">Beenden</button>
      </div>
      <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs tabular-nums text-muted">
        <span><b className="text-ink">{dur(since(session.started_at))}</b> Dauer</span>
        <span><b className="text-ink">{de0(volume)}</b> kg</span>
        <span><b className="text-ink">{doneSets}</b> Sätze</span>
        <span className={saved === "error" ? "text-bad" : ""}>{saved === "ok" ? "gespeichert" : saved === "pending" ? "speichert …" : "nicht gespeichert – Verbindung?"}</span>
      </p>
    </div>
    <div className="space-y-3">
      {state.exercises.map((ex, i) => <ExerciseCard key={ex.uid} ex={ex} first={i === 0} last={i === state.exercises.length - 1}
        onChange={(value) => setExercise(i, value)} onMove={(d) => move(i, d)}
        onRemove={() => setState((s) => ({ ...s, exercises: s.exercises.filter((_, j) => j !== i) }))}
        onSetDone={() => { if (ex.rest_s) restChange(Date.now() + ex.rest_s * 1000, ex.rest_s); }} />)}
      {state.exercises.length === 0 && <p className="rounded-card border border-dashed border-line p-6 text-center text-sm text-muted">Noch keine Übung. Füge die erste hinzu.</p>}
    </div>
    <button type="button" onClick={() => setPicking(true)} className="mt-3 w-full rounded bg-accent px-3 py-2.5 text-sm font-semibold text-white">+ Übung hinzufügen</button>
    <div className="mt-6 flex justify-center">
      {confirmDiscard
        ? <span className="flex gap-2"><button type="button" onClick={discard} className="rounded border border-bad px-3 py-2 text-sm text-bad">Sicher? Training verwerfen</button><button type="button" onClick={() => setConfirmDiscard(false)} className="rounded border border-line px-3 py-2 text-sm">Nein</button></span>
        : <button type="button" onClick={() => setConfirmDiscard(true)} className="text-sm text-bad underline">Training verwerfen</button>}
    </div>
    {rest && <RestTimer end={rest.end} total={rest.total} onChange={restChange} />}
    {picking && <ExercisePicker onClose={() => setPicking(false)} onPick={add} />}
    {finishing && <FinishDialog session={{ ...session, title }} state={state} onClose={() => setFinishing(false)}
      onSaved={(result) => { restChange(null); onEnded(result); }} />}
  </div>;
}
