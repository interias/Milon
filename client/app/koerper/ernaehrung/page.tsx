"use client";

import { useEffect, useState } from "react";
import { api, type NutritionSummary } from "@/lib/api";
import { Card, PageTitle, RangeSwitch, Disclosure, Loading } from "@/components/ui";
import { EnergyBalance } from "@/components/EnergyBalance";
import { FoodInsights, MacrosToday, MealSplit } from "@/components/NutritionInsights";
import { RunTrendChart } from "@/components/RunTrendChart";
import { Dialog } from "@/components/Dialog";
import { de, de0, dm } from "@/lib/format";
import { Info } from "@/components/Info";

const SERIES = [["kcal", "Kalorien"], ["protein", "Protein"], ["carb", "KH"], ["fat", "Fett"]] as const;
type Series = typeof SERIES[number][0];
type HistoryPoint = { date: string; avg7: number | null; days7: number; value: number | null };

/** Ein Verlauf für Kalorien und Makros; lädt nur die gewählte Reihe. */
function NutritionHistory({ summary }: { summary: NutritionSummary | null }) {
  const [series, setSeries] = useState<Series>("kcal");
  const [points, setPoints] = useState<HistoryPoint[] | null>(null);
  const [error, setError] = useState(false);
  const [raw, setRaw] = useState(false);
  useEffect(() => {
    let active = true;
    setPoints(null); setError(false);
    const load: Promise<HistoryPoint[]> = series === "kcal"
      ? api.nutritionKcal(60).then((rows) => rows.map((r) => ({ date: r.date, avg7: r.avg7, days7: r.days7, value: r.kcal })))
      : series === "protein"
        ? api.nutritionProtein(60).then((rows) => rows.map((r) => ({ date: r.date, avg7: r.avg7, days7: r.days7, value: r.protein })))
        : api.nutritionMacro(series, 60).then((rows) => rows.map((r) => ({ date: r.date, avg7: r.avg7, days7: r.days7, value: r.value })));
    load.then((value) => { if (active) setPoints(value); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [series]);
  const label = SERIES.find(([key]) => key === series)![1];
  const unit = series === "kcal" ? "kcal" : "g";
  return <Card className="mt-4 min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">Verlauf · 7-Tage-Mittel<Info>
        <p>Bis zu 60 Tage · fehlende Tage bleiben offen</p>
        {summary && <p className="mt-1">{summary.kcal_days_7} erfasste Kalorientage im 7-Tage-Fenster{summary.last_day ? ` · Stand ${dm(summary.last_day)}` : ""}</p>}
      </Info></h2>
      <RangeSwitch label="Reihe" value={series} options={SERIES} onChange={setSeries} />
    </div>
    {points ? <RunTrendChart label={`${series === "kcal" ? "Kalorien" : label === "KH" ? "Kohlenhydrate" : label} · 7-Tage-Mittel`} unit={unit} showPoints={false}
      points={points.map((point) => ({ date: point.date, value: point.avg7, detail: `${point.days7} erfasste Tage im 7-Tage-Fenster` }))}
      observations={raw ? points.map((point) => ({ date: point.date, value: point.value, detail: "Erfasste Tagesmenge" })) : []} />
      : error ? <p className="mt-4 text-xs text-muted">Daten konnten nicht geladen werden.</p> : <Loading />}
    <div className="mt-2 flex flex-wrap justify-end gap-2 text-xs text-muted"><label className="flex items-center gap-2"><input type="checkbox" checked={raw} onChange={(event) => setRaw(event.target.checked)} />Tageswerte</label></div>
  </Card>;
}

export default function Ernaehrung() {
  const [summary, setSummary] = useState<NutritionSummary | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [details, setDetails] = useState(false);
  useEffect(() => {
    let active = true;
    const failed = (key: string) => { if (active) setErrors((values) => [...values, key]); };
    api.nutritionSummary().then((value) => { if (active) setSummary(value); }).catch(() => failed("summary"));
    return () => { active = false; };
  }, []);
  const state = (key: string) => errors.includes(key) ? "Daten konnten nicht geladen werden." : "Wird geladen …";
  const target = summary?.protein_target;
  return <>
    <PageTitle title="Ernährung" sub="Makros, Lieblingslebensmittel & geschätzte Energiebilanz" />
    <MacrosToday />
    <div className="mt-4 grid items-start gap-4 xl:grid-cols-2">
      <Card>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">Protein · 7-Tage-Mittel<Info>
          {summary?.last_day && <p>{dm(summary.window_start ?? summary.last_day)}–{dm(summary.last_day)} · {summary.protein_days_7} erfasste Proteintage im 7-Tage-Fenster</p>}
          <p className={summary?.last_day ? "mt-1" : ""}>Erfasste Tage können unvollständig sein.</p>
        </Info></h2>
        {summary ? <>
          <p className="mt-3 font-display text-3xl font-extrabold">{de0(summary.protein_avg7)} <span className="text-sm font-normal text-muted">g/Tag</span></p>
          <p className="mt-2 text-sm">{target != null ? `Referenzziel ${de0(target)} g/Tag · ${de(summary.protein_per_kg, 1)} g/kg` : "Kein Referenzziel ohne Gewicht verfügbar"}</p>
          {!summary.last_day && <p className="mt-2 text-xs text-muted">Noch keine Ernährungsdaten.</p>}
        </> : <p className="mt-3 text-xs text-muted" role="status">{state("summary")}</p>}
        <button type="button" onClick={() => setDetails(true)} className="mt-4 rounded border border-line px-3 py-2 text-sm">Makros & Erfassungsdetails</button>
      </Card>
      <EnergyBalance className="min-w-0" />
    </div>
    <NutritionHistory summary={summary} />
    <section className="mt-4" aria-label="Weitere Auswertungen">
      <Disclosure title="Lebensmittel" hint="am häufigsten und größte Quellen je Makro"><FoodInsights /></Disclosure>
      <Disclosure title="Mahlzeiten" hint="Ø je Mahlzeit mit Protein-Anteil"><MealSplit /></Disclosure>
    </section>
    {details && <Dialog title="Makros & Erfassungsdetails" onClose={() => setDetails(false)}>
      {summary?.last_day ? <div className="space-y-4 text-sm">
        <p className="text-xs text-muted">{dm(summary.window_start ?? summary.last_day)}–{dm(summary.last_day)} · {summary.recorded_days_7} Tage mit Ernährungseinträgen im 7-Tage-Fenster. Fehlende Tage zählen nicht als null oder als Zielverfehlung.</p>
        <p>Protein zuletzt: <strong>{de0(summary.protein_today)} g</strong> · {dm(summary.last_day)}</p>
        <p>Referenzziel erreicht: <strong>{summary.on_target_days_7 == null ? "nicht berechenbar" : `${summary.on_target_days_7} von ${summary.protein_days_7} erfassten Proteintagen`}</strong></p>
        <section className="border-t border-line pt-4"><h3 className="font-semibold">Makroverteilung · erfasste Tagesmittel</h3>
          {summary.macro_g && summary.macro_split ? <dl className="mt-3 space-y-2">{([["protein", "Protein"], ["carb", "Kohlenhydrate"], ["fat", "Fett"]] as const).map(([key, label]) => <div key={key} className="flex flex-wrap justify-between gap-2"><dt>{label}</dt><dd>{de0(summary.macro_g![key])} g · {de0(summary.macro_split![key])} %</dd></div>)}</dl> : <p className="mt-2 text-xs text-muted">Noch keine vollständige Makroverteilung verfügbar.</p>}
          <p className="mt-3 text-xs text-muted">Anteile an den aus Makros berechneten Kalorien. Ein protokollierter Tag ist kein Nachweis einer vollständigen Erfassung.</p>
        </section>
      </div> : <p className="text-sm text-muted">{summary ? "Noch keine Ernährungsdaten." : state("summary")}</p>}
    </Dialog>}
  </>;
}
