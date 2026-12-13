"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type CalorieTarget } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import { de, de0 } from "@/lib/format";

const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

// Tagesziel: Kalorien aus Verbrauchsmodell + Gewichtsphase, Protein gegen das feste Ziel. Lädt jede Minute neu (Tagebuch).
export function TodayKcal({ first = false }: { first?: boolean }) {
  const gap = first ? "mb-4" : "mt-4";
  const [data, setData] = useState<CalorieTarget | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const load = () => api.nutritionTarget().then((d) => { setData(d); setError(false); }).catch(() => setError(true));
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);
  if (!data?.available) {
    return <Card className={gap}><CardTitle title="Kalorien heute" />
      <p className="text-xs text-muted" role="status">{error ? "Ziel konnte nicht geladen werden." : data ? data.reason ?? "Noch kein Ziel." : "Wird geladen …"}</p></Card>;
  }
  const d = data;
  const over = d.remaining < 0;
  const overMaint = d.remaining_maintenance < 0;
  const scale = Math.max(d.maintenance, d.eaten) || 1;
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  const p = d.protein;
  const openMeals = p.meals.filter((m) => m.meal !== "snack" && m.entries === 0).length;
  const phase = d.phase;
  return (
    <Card className={gap}>
      <CardTitle title="Kalorien heute" sub={<>
        {d.fixed
          ? <p>Festes Ziel aus den Einstellungen. Das Tempo dazu rechnet das Verbrauchsmodell zurück: ≈ {Math.abs(d.goal_kg_per_week).toLocaleString("de-DE")} kg/Woche. Erhalt = Zufuhr ohne Abnahme.</p>
          : <p>Ziel = Zufuhr, bei der dein Verbrauchsmodell das Ziel-Tempo der Phase erwartet (Mitte des Korridors). Erhalt = dieselbe Rechnung ohne Abnahme.</p>}
        <p>Grundverbrauch aus dem Modell + Bewegung {de0(d.active)} kcal ({d.active_is_today ? "bisher heute" : `typisch; bisher ${de0(d.active_today)}`}) + Verdauung. Mehr Training heute hebt das Ziel.</p>
        <p>Dynamisch: nimmst du langsamer ab als die Bilanz erwartet, lernt das Modell einen niedrigeren Verbrauch und das Ziel sinkt (und umgekehrt).</p>
        {d.floored && <p>Ziel auf deinen Ruheumsatz ({de0(d.resting)} kcal) angehoben.</p>}
        <p>{d.last_entry ? `letzter Eintrag ${d.last_entry} Uhr` : "heute noch nichts eingetragen"}</p>
      </>} />
      {phase ? (
        <p className="mb-3 text-xs text-muted">
          <span className="rounded-full bg-accent/10 px-2 py-0.5 font-semibold text-accent">{phase.name} · Tag {phase.day}</span>{" "}
          {d.maintenance_day && <><span className="rounded-full bg-warn/15 px-2 py-0.5 font-semibold">Erhaltungstag</span>{" "}</>}
          Ziel {de(d.goal_rate_pct, 2)} %/Woche ≈ {de(d.goal_kg_per_week, 2)} kg
        </p>
      ) : (
        <p className="mb-3 text-xs text-muted">Keine Gewichtsphase gewählt — Ziel = Erhalt. <Link href="/koerper" className="font-semibold text-accent">Phase wählen →</Link></p>
      )}

      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <p><span className="text-xs text-muted">{over ? "Über dem Ziel " : "Noch übrig "}</span>
          <strong className={`text-3xl ${over ? "text-bad" : ""}`}>{de0(Math.abs(d.remaining))}</strong> <span className="text-xs text-muted">kcal</span></p>
        <p><span className="text-xs text-muted">Ziel </span><strong className="text-xl">{de0(d.target)}</strong>
          <span className="text-xs text-muted"> ({de0(d.target_min)}–{de0(d.target_max)})</span></p>
        <p><span className="text-xs text-muted">Gegessen </span><strong className="text-xl">{de0(d.eaten)}</strong></p>
      </div>

      <div className="relative mt-3 h-3 overflow-hidden rounded-full bg-line" role="img"
        aria-label={`${de0(d.eaten)} kcal gegessen, Ziel ${de0(d.target)}, Erhalt ${de0(d.maintenance)}`}>
        <div className={`h-full ${overMaint ? "bg-bad" : over ? "bg-warn" : "bg-accent"}`} style={{ width: pct(d.eaten) }} />
        <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: pct(d.target) }} title={`Ziel ${de0(d.target)}`} />
      </div>
      <div className="mt-1 text-right text-[11px] text-muted">
        <span>Strich = Ziel · Erhalt {de0(d.maintenance)} · Defizit {de0(d.deficit)} kcal{d.uncertainty ? ` · ± ${de0(d.uncertainty)}` : ""}</span>
      </div>

      {d.week && !d.maintenance_day && (() => {
        const w = d.week;
        const over = w.over > 0;
        return (
          <div className="mt-3 border-t border-line pt-3 text-xs">
            <p><span className="font-semibold">Wochenkasse {dm(w.start)}–{dm(w.end)}:</span>{" "}
              {de0(w.budget)} kcal ({de0(w.base)}/Tag){w.logged_days > 0 && <> · bisher Ø <strong>{de0(w.avg_logged ?? 0)}</strong> an {w.logged_days} {w.logged_days === 1 ? "Tag" : "Tagen"}</>}
              {w.logged_days > 0 && <> · <span className={over ? "text-bad" : "text-accent"}>{over ? "+" : "−"}{de0(Math.abs(w.over))} kcal {over ? "drüber" : "Luft"}</span></>}</p>
            <p className="mt-0.5 text-muted">Heute {de0(d.target)} = Rest {de0(w.rest)} ÷ {w.days_left} {w.days_left === 1 ? "Tag" : "Tage"}, Puffer ± {de0(w.flex)} um {de0(w.base)}.
              {w.clamped && <> Rein rechnerisch wären es {de0(w.raw_target)} — der Rest verteilt sich nicht ganz, das zeigt der Wochenschnitt.</>}</p>
          </div>
        );
      })()}

      {d.suggestion && (
        <p className="mt-2 rounded-md bg-warn/15 px-2 py-1 text-xs">
          Waage: {d.suggestion.label}. Vorschlag: festes Ziel auf <strong>{de0(d.suggestion.target)} kcal</strong> ({d.suggestion.kcal_per_day > 0 ? "+" : "−"}{de0(Math.abs(d.suggestion.kcal_per_day))}/Tag) — <Link href="/einstellungen" className="font-semibold text-accent">in den Einstellungen ändern</Link>.
        </p>
      )}

      {d.expenditure && (() => {
        const x = d.expenditure;
        const minus = x.balance < 0;
        return (
          <div className="mt-3 flex flex-wrap items-baseline gap-x-8 gap-y-1 border-t border-line pt-3">
            <p><span className="text-xs text-muted">Verbrauch heute ≈ </span><strong className="text-xl">{de0(x.expected)}</strong>
              <span className="text-xs text-muted"> kcal (Grund {de0(x.base)} + Bewegung {de0(x.active)}{d.active_is_today ? " bisher" : " typisch"} + Verdauung {de0(x.tef)})</span></p>
            <p><span className="text-xs text-muted">Bilanz, wenn nichts mehr dazukommt </span>
              <strong className={`text-xl ${minus ? "text-accent" : "text-bad"}`}>{minus ? "−" : "+"}{de0(Math.abs(x.balance))}</strong>
              <span className="text-xs text-muted"> kcal ≈ {minus ? "−" : "+"}{de0(Math.abs(x.fat_g))} g Fett</span></p>
          </div>
        );
      })()}

      {p.target != null && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <p><span className="text-xs text-muted">Protein </span><strong className="text-xl">{de0(p.eaten)}</strong>
              <span className="text-xs text-muted"> / {de0(p.target)} g</span></p>
            <p className="text-xs">{p.remaining > 0
              ? <>noch <strong>{de0(p.remaining)} g</strong>{openMeals > 0 && ` ≈ ${de0(p.remaining / openMeals)} g je offene Mahlzeit`}</>
              : <strong className="text-accent">✓ Ziel erreicht</strong>}</p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (p.eaten / p.target) * 100)}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {p.meals.map((m) => (
              <span key={m.meal} className={`rounded-md border px-2 py-1 ${m.entries ? "border-accent/40" : "border-line text-muted"}`}>
                {m.label} {m.entries ? <><strong>{de0(m.protein)} g</strong> · {de0(m.kcal)} kcal</> : "–"}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
        <span>Tempo: {d.rate ? `${de(d.rate.pct_per_week, 2)} %/Woche (${de(d.rate.kg_per_week, 2)} kg) · ` : ""}{d.rate_label}</span>
        {d.goal_weight && <span>{de0(d.goal_weight.bf_pct)} % KFA ≈ {de(d.goal_weight.weight_low)}–{de(d.goal_weight.weight_high)} kg
          (bei gleicher Magermasse; jetzt {de0(d.goal_weight.bf_low)}–{de0(d.goal_weight.bf_high)} %, Taille {dm(d.goal_weight.measured)})</span>}
      </div>
      <p className="mt-2 text-xs">
        <Link href="/ernaehrung#energiebilanz" className="font-semibold text-accent">Energiebilanz →</Link>
      </p>
    </Card>
  );
}
