"use client";

import { useEffect, useState } from "react";
import { api, type WeeklyWeight, type Forecast } from "@/lib/api";
import { RunTrendChart } from "@/components/RunTrendChart";
import { Info } from "@/components/Info";
import { de, dm } from "@/lib/format";
const signed = (value: number | null | undefined) => value == null ? "–" : `${value > 0 ? "+" : ""}${de(value, 2)}`;
const epoch = (date: string) => Date.parse(`${date.slice(0, 10)}T12:00:00Z`);

export function BodyDetails() {
  const [weekly, setWeekly] = useState<WeeklyWeight[] | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    const failed = (key: string) => { if (active) setErrors((values) => [...values, key]); };
    api.bodyWeeklyWeight(12).then((v) => { if (active) setWeekly(v); }).catch(() => failed("weekly"));
    api.bodyWeightForecast().then((v) => { if (active) setForecast(v); }).catch(() => failed("forecast"));
    return () => { active = false; };
  }, []);
  const state = (key: string, loaded: boolean) => errors.includes(key) ? "Daten konnten nicht geladen werden." : loaded ? "Noch nicht genügend Daten." : "Wird geladen …";
  return <div className="space-y-6 text-sm">
    <section>
      <h3 className="flex items-center gap-1.5 font-semibold">Wochenmittel · Gewicht<Info>Wochenende ist Sonntag. Veränderung nur gegenüber einer direkt angrenzenden Kalenderwoche.</Info></h3>
      {weekly?.length ? <table className="mt-3 w-full text-left tabular-nums"><thead><tr className="border-b border-line text-xs text-muted"><th className="py-2">Woche bis</th><th>Gewicht</th><th className="text-right">Änderung</th></tr></thead><tbody>{[...weekly].reverse().map((w, i, rows) => {
        const previous = rows[i + 1];
        const adjacent = previous && epoch(w.week) - epoch(previous.week) === 7 * 86400000;
        return <tr key={w.week} className="border-b border-line"><td className="py-2">{dm(w.week)}</td><td>{de(w.weight, 2)} kg</td><td className="text-right text-muted">{adjacent ? `${signed(w.weight - previous.weight)} kg` : "–"}</td></tr>;
      })}</tbody></table> : <p className="mt-2 text-xs text-muted">{state("weekly", weekly != null)}</p>}
    </section>
    <section className="border-t border-line pt-4">
      <h3 className="flex items-center gap-1.5 font-semibold">Gewicht · Fortschreibung um 30 Tage<Info>
        <p>Lineare Fortsetzung des bisherigen geglätteten Gewichtsverlaufs, kein Ziel und keine sichere Vorhersage.</p>
        {forecast?.observed_days != null && <p className="mt-1">Basis: {forecast.observed_days} Messtage über {forecast.span_days ?? 0} verstrichene Tage im letzten {forecast.fit_days ?? 30}-Tage-Fenster. Diese Abdeckungsregeln sind keine Genauigkeitsgarantie.</p>}
      </Info></h3>
      {forecast?.current != null ? <>
        <div className="mt-3 grid grid-cols-3 gap-3 tabular-nums">
          <div><p className="text-xs text-muted">{forecast.from_date ? `Stand ${dm(forecast.from_date)}` : "Ausgangswert"}</p><p className="mt-1 font-semibold">{de(forecast.current, 1)} kg</p></div>
          <div><p className="text-xs text-muted">+7 Tage</p><p className="mt-1 font-semibold">{de(forecast.per_week == null ? null : forecast.current + forecast.per_week, 1)} kg</p></div>
          <div><p className="text-xs text-muted">+{forecast.horizon_days ?? 30} Tage</p><p className="mt-1 font-semibold">{de(forecast.projected, 1)} kg</p></div>
        </div>
      </> : <p className="mt-2 text-xs text-muted" role="status">{forecast?.available === false ? forecast.reason ?? "Fortschreibung pausiert: noch nicht genügend Messdaten." : state("forecast", forecast != null)}</p>}
    </section>
  </div>;
}
