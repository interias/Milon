"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type CalorieTarget, type StepsToday, type WeighComment } from "@/lib/api";
import { Card, CardTitle, More } from "@/components/ui";
import { de, de0 } from "@/lib/format";
import { pollVisible } from "@/lib/poll";

const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Spalte der Tagesbilanz: Hauptzahl, Bezug und Balken. */
function Column({ label, value, of, unit, share, tone = "bg-accent", note }: {
  label: string; value: string; of: string; unit: string; share: number; tone?: string; note?: React.ReactNode;
}) {
  return <div className="min-w-0">
    <p className="truncate text-[11px] text-muted">{label}</p>
    <p className="truncate"><strong className="font-display text-xl tabular-nums sm:text-2xl">{value}</strong> <span className="text-[11px] text-muted">{unit}</span></p>
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} /></div>
    {note && <p className="mt-1 truncate text-[11px] text-muted">{note}</p>}
  </div>;
}

/**
 * Tagesbilanz (Übersicht): Kalorien übrig, Protein und Schritte nebeneinander, darunter die Wiege-Notiz
 * als eine Zeile. Rechenweg, Wochenkasse, Mahlzeiten, Tempo und Schritt-Verlauf unter „Mehr“.
 * Lädt jede Minute neu (Tagebuch, Garmin-Schritte ~15 min).
 */
export function TodayBalance({ weighRevision = 0 }: { weighRevision?: number }) {
  const [data, setData] = useState<CalorieTarget | null>(null);
  const [steps, setSteps] = useState<StepsToday | null>(null);
  const [weigh, setWeigh] = useState<WeighComment | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const load = () => {
      api.nutritionTarget().then((d) => { setData(d); setError(false); }).catch(() => setError(true));
      api.stepsToday().then(setSteps).catch(() => {});
    };
    return pollVisible(load, 60_000);
  }, []);
  useEffect(() => { api.weighComment().then(setWeigh).catch(() => setWeigh(null)); }, [weighRevision]);
  if (!data && !steps) {
    return <Card className="mb-4"><CardTitle title="Tagesbilanz" />
      {error ? <p className="text-xs text-muted" role="status">Konnte nicht geladen werden.</p> : <div className="h-16 animate-pulse rounded bg-line/40" aria-hidden />}</Card>;
  }
  const d = data?.available ? data : null;
  const p = d?.protein;
  const openMeals = p ? p.meals.filter((m) => m.meal !== "snack" && m.entries === 0).length : 0;
  const phase = d?.phase;
  const x = d?.expenditure;
  const w = d?.week;
  const over = d ? d.remaining < 0 : false;
  const overMaint = d ? d.remaining_maintenance < 0 : false;
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle title="Tagesbilanz" sub={<>
          {d && (d.mode === "deficit"
            ? <p>Kalorienziel = Verbrauch heute − {de0(d.deficit_goal ?? 0)} kcal Defizit (± {de0(d.deficit_band ?? 100)}). Mehr Bewegung hebt das Ziel; die Wochenkasse rechnet vergangene Tage mit ihrem echten Verbrauch. ≈ {Math.abs(d.goal_kg_per_week).toLocaleString("de-DE")} kg/Woche.</p>
            : d.fixed
            ? <p>Kalorienziel fest aus den Einstellungen; das Tempo dazu rechnet das Verbrauchsmodell zurück: ≈ {Math.abs(d.goal_kg_per_week).toLocaleString("de-DE")} kg/Woche. Erhalt = Zufuhr ohne Abnahme.</p>
            : <p>Kalorienziel = Zufuhr, bei der dein Verbrauchsmodell das Ziel-Tempo der Phase erwartet (Mitte des Korridors).</p>)}
          {d && <p>Grundverbrauch aus dem Modell + Bewegung {de0(d.active)} kcal ({d.active_is_today ? "bisher heute" : `typisch; bisher ${de0(d.active_today)}`}) + Verdauung. Mehr Training heute hebt das Ziel.</p>}
          {d?.floored && <p>Ziel auf deinen Ruheumsatz ({de0(d.resting)} kcal) angehoben.</p>}
          <p>Schritte der Uhr (Garmin) + Laufband-Schritte, die die Uhr nicht gezählt hat{steps?.fetched_at ? `; zuletzt abgeholt ${steps.fetched_at} Uhr` : ""}.</p>
          {d && <p>{d.last_entry ? `Letzter Tagebuch-Eintrag ${d.last_entry} Uhr.` : "Heute noch nichts eingetragen."}</p>}
        </>} />
        <div className="flex flex-wrap gap-1.5 text-xs">
          {phase && <span className="rounded-full bg-accent/10 px-2 py-0.5 font-semibold text-accent">{phase.name} · Tag {phase.day}</span>}
          {d?.maintenance_day && <span className="rounded-full bg-warn/15 px-2 py-0.5 font-semibold">Erhaltungstag</span>}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {d ? <Column label={over ? "kcal über Ziel" : "kcal übrig"} value={de0(Math.abs(d.remaining))} of="" unit=""
          share={d.eaten / (d.target || 1)} tone={overMaint ? "bg-bad" : over ? "bg-warn" : "bg-accent"}
          note={d.mode === "deficit" && x ? `${de0(d.eaten)} von ${de0(d.target)} · Defizit bisher ${de0(-x.balance)}` : `${de0(d.eaten)} von ${de0(d.target)}`} />
          : <p className="text-xs text-muted">{data?.reason ?? "Kein Kalorienziel."}</p>}
        {p?.target != null ? <Column label="Protein" value={de0(p.eaten)} of="" unit="g" share={p.eaten / p.target}
          note={p.remaining > 0 ? `von ${de0(p.target)} · noch ${de0(p.remaining)}` : "✓ erreicht"} />
          : <p className="text-xs text-muted">Kein Protein-Ziel.</p>}
        {steps ? <Column label="Schritte" value={de0(steps.steps)} of="" unit="" share={steps.steps / steps.goal}
          note={steps.reached ? "✓ erreicht" : `von ${de0(steps.goal / 1000)}k · noch ${de0(steps.remaining)}`} /> : <p className="text-xs text-muted">Schritte fehlen.</p>}
      </div>

      {weigh?.lines.length ? <p className="mt-3 border-t border-line pt-2 text-xs"><strong>Heute {de(weigh.weight, 1)} kg</strong>
        <span className="text-muted"> · {weigh.lines[0]}</span></p> : null}

      {d?.suggestion && (
        <p className="mt-2 rounded-md bg-warn/15 px-2 py-1 text-xs">
          Waage: {d.suggestion.label}. Vorschlag: {d.suggestion.deficit != null ? <>Defizit auf <strong>{de0(d.suggestion.deficit)} kcal</strong></> : <>festes Ziel auf <strong>{de0(d.suggestion.target ?? 0)} kcal</strong></>} ({d.suggestion.kcal_per_day > 0 ? "+" : "−"}{de0(Math.abs(d.suggestion.kcal_per_day))}/Tag) — <Link href="/einstellungen" className="font-semibold text-accent">in den Einstellungen ändern</Link>.
        </p>
      )}

      <More>
        <div className="space-y-3 text-xs">
          {weigh && weigh.lines.length > 1 && <div className="text-muted">{weigh.lines.slice(1).map((line) => <p key={line}>{line}</p>)}</div>}
          {d && p && <>
          <p className="text-muted">Ziel {de0(d.target)} ({de0(d.target_min)}–{de0(d.target_max)}) · Erhalt {de0(d.maintenance)} · Defizit {de0(d.deficit)} kcal{d.mode === "deficit" ? ` (Ziel ${de0(d.deficit_goal ?? 0)} ± ${de0(d.deficit_band ?? 100)})` : ""}{d.uncertainty ? ` · ± ${de0(d.uncertainty)}` : ""}
            {phase && <> · Ziel {de(d.goal_rate_pct, 2)} %/Woche ≈ {de(d.goal_kg_per_week, 2)} kg</>}</p>
          {x && <p className="text-muted">Verbrauch heute ≈ {de0(x.expected)} kcal = Grund {de0(x.base)} + Bewegung {de0(x.active)}{d.active_is_today ? " bisher" : " typisch"} + Verdauung {de0(x.tef)}.
            Kommt nichts mehr dazu: {x.balance < 0 ? "−" : "+"}{de0(Math.abs(x.balance))} kcal ≈ {x.balance < 0 ? "−" : "+"}{de0(Math.abs(x.fat_g))} g Fett.</p>}
          {w && !d.maintenance_day && <div>
            <p><span className="font-semibold">Wochenkasse {dm(w.start)}–{dm(w.end)}:</span>{" "}
              {de0(w.budget)} kcal ({de0(w.base)}/Tag){w.logged_days > 0 && <> · bisher Ø <strong>{de0(w.avg_logged ?? 0)}</strong> an {w.logged_days} {w.logged_days === 1 ? "Tag" : "Tagen"}</>}
              {w.logged_days > 0 && <> · <span className={w.over > 0 ? "text-bad" : "text-accent"}>{w.over > 0 ? "+" : "−"}{de0(Math.abs(w.over))} kcal {w.over > 0 ? "drüber" : "Luft"}</span></>}</p>
            <p className="mt-0.5 text-muted">Heute {de0(d.target)} = Rest {de0(w.rest)} ÷ {w.days_left} {w.days_left === 1 ? "Tag" : "Tage"}, Puffer ± {de0(w.flex)} um {de0(w.base)}.
              {w.clamped && <> Rein rechnerisch wären es {de0(w.raw_target)} — der Rest verteilt sich nicht ganz, das zeigt der Wochenschnitt.</>}</p>
          </div>}
          {p.target != null && p.remaining > 0 && openMeals > 0 && <p className="text-muted">Protein: noch {de0(p.remaining)} g ≈ {de0(p.remaining / openMeals)} g je offene Mahlzeit.</p>}
          {p.target != null && <div className="flex flex-wrap gap-2">
            {p.meals.map((m) => (
              <span key={m.meal} className={`rounded-md border px-2 py-1 ${m.entries ? "border-accent/40" : "border-line text-muted"}`}>
                {m.label} {m.entries ? <><strong>{de0(m.protein)} g</strong> · {de0(m.kcal)} kcal</> : "–"}
              </span>
            ))}
          </div>}
          <p className="text-muted">Tempo: {d.rate ? `${de(d.rate.pct_per_week, 2)} %/Woche (${de(d.rate.kg_per_week, 2)} kg) · ` : ""}{d.rate_label}
            {d.goal_weight && <> · {de0(d.goal_weight.bf_pct)} % KFA ≈ {de(d.goal_weight.weight_low)}–{de(d.goal_weight.weight_high)} kg
              (bei gleicher Magermasse; jetzt {de0(d.goal_weight.bf_low)}–{de0(d.goal_weight.bf_high)} %, Taille {dm(d.goal_weight.measured)})</>}</p>
          </>}
          {steps && <p className="text-muted">Schritte: {[steps.yesterday != null ? `gestern ${de0(steps.yesterday)}` : null, steps.avg7 != null ? `Ø 7 Tage ${de0(steps.avg7)}` : null,
            steps.days7 > 0 ? `Ziel an ${steps.goal_days7} von ${steps.days7} Tagen` : null, steps.streak > 0 ? `Serie ${steps.streak} ${steps.streak === 1 ? "Tag" : "Tage"}` : null].filter(Boolean).join(" · ")}</p>}
          <div className="flex flex-wrap gap-x-4">
            <Link href="/koerper/ernaehrung#energiebilanz" className="font-semibold text-accent">Energiebilanz →</Link>
            <Link href="/koerper/alltag" className="font-semibold text-accent">Schritte-Verlauf →</Link>
            {!phase && <Link href="/koerper" className="font-semibold text-accent">Keine Phase · Ziel = Erhalt →</Link>}
          </div>
        </div>
      </More>
    </Card>
  );
}
