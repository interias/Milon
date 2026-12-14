"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type RunWeekOverview, type VolPoint, type BestEfforts, type Achievements, type RecentRun } from "@/lib/api";
import { Card, CardTitle, PageTitle, Loading, ApiError, More, Disclosure, RangeSwitch } from "@/components/ui";
import { Bars } from "@/components/charts";
import { StandardizedRunHr } from "@/components/StandardizedRunHr";
import { RunAnalysisSettings } from "@/components/RunAnalysisSettings";
import { RunningFitness } from "@/components/RunningFitness";
import { Info } from "@/components/Info";
import { RunningMoreAnalyses } from "@/components/RunningMoreAnalyses";
import { Dialog } from "@/components/Dialog";
import { RunZones } from "@/components/RunZones";
import { RunRoutes } from "@/components/RunRoutes";
import { RacePrediction } from "@/components/RacePrediction";
import { RunReferenceCard } from "@/components/RunReference";
import { RunningLoad } from "@/components/RunningLoad";
import { EnduranceFitnessCard } from "@/components/EnduranceFitness";
import { de, de0, dm, dur } from "@/lib/format";

type Panel = "analyses" | "records" | null;
const linkClass = "py-2 text-xs text-muted underline underline-offset-4";
const delta = (current: number, previous: number, digits = 0) => `${current > previous ? "+" : ""}${de(current - previous, digits)}`;

function WeeklyKm({ week, vol, load, failed }: { week: RunWeekOverview; vol: VolPoint[] | null; load: () => void; failed: boolean }) {
  useEffect(() => load(), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vol) return <p className="text-xs text-muted">{failed ? "Wochenkilometer nicht verfügbar." : "Wochenkilometer werden geladen …"}</p>;
  return <Bars data={Array.from({ length: 12 }, (_, i) => {
    const date = new Date(`${week.week_start}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (11 - i) * 7);
    const key = date.toISOString().slice(0, 10);
    return { label: dm(key), value: vol.find((v) => v.week === key)?.km ?? 0 };
  })} unit="km" height={150} />;
}

export default function Laufen() {
  const [week, setWeek] = useState<RunWeekOverview | null>(null);
  const [vol, setVol] = useState<VolPoint[] | null>(null);
  const [best, setBest] = useState<BestEfforts | null>(null);
  const [ach, setAch] = useState<Achievements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [extrasError, setExtrasError] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [recent, setRecent] = useState<RecentRun[] | null>(null);
  const [trend, setTrend] = useState<"pace" | "vo2">("pace");
  useEffect(() => {
    api.runWeekOverview().then(setWeek).catch((e) => setErr(String(e)));
    api.runRecent(3).then(setRecent).catch(() => setRecent([]));
    api.runBestEfforts().then(setBest).catch(() => setExtrasError(true));
    api.runAchievements().then(setAch).catch(() => setExtrasError(true));
  }, []);
  const loadVolume = () => { if (!vol) api.runVolume(12).then(setVol).catch(() => setExtrasError(true)); };
  useEffect(() => {
    if (!week || !["#running-fitness", "#strecken", "#referenzrunde"].includes(window.location.hash)) return;
    const hash = window.location.hash;
    const target = document.getElementById(hash.slice(1));
    const training = document.querySelector('[aria-labelledby="running-analyses"]');
    if (!target || !training) return;
    // Async cards change page height; keep the anchor stable until user input.
    const previousAnchor = document.documentElement.style.overflowAnchor;
    document.documentElement.style.overflowAnchor = "none";
    const observer = new ResizeObserver(() => target.scrollIntoView({ block: "start" }));
    const events = ["wheel", "touchstart", "pointerdown", "keydown"];
    const stop = () => {
      observer.disconnect();
      document.documentElement.style.overflowAnchor = previousAnchor;
      events.forEach(event => window.removeEventListener(event, stop));
      window.removeEventListener("hashchange", changedHash);
    };
    const changedHash = () => { if (window.location.hash !== hash) stop(); };
    observer.observe(training);
    const main = target.closest("main");
    if (main) observer.observe(main);
    events.forEach(event => window.addEventListener(event, stop, { once: true, passive: true }));
    window.addEventListener("hashchange", changedHash);
    return stop;
  }, [week]);
  if (err) return <><PageTitle title="Laufen" /><ApiError error={err} /></>;
  if (!week) return <><PageTitle title="Laufen" /><Loading /></>;
  const { current } = week;
  const previous = week.previous_to_date ?? week.previous;
  return <>
    <PageTitle title="Laufen" sub="Woche, letzte Läufe, Fitness & Bestleistungen" />
    {/* 1. Status: Woche + letzte Läufe */}
    <Card>
      <p className="flex items-center gap-1.5 text-sm font-semibold">Diese Woche<Info>Seit {dm(week.week_start)} · Veränderung gegenüber der Vorwoche bis zum selben Wochentag und Uhrzeit (ganze Vorwoche: {de(week.previous.km, 1)} km)</Info></p>
      <div className="mt-2 grid grid-cols-3 gap-3 tabular-nums">
        {[
          { label: "Kilometer", value: de(current.km, 1), change: `${delta(current.km, previous.km, 1)} km` },
          { label: "Läufe", value: de0(current.runs), change: `${delta(current.runs, previous.runs)} Läufe` },
          { label: "Laufzeit", value: `${de0(current.minutes)} min`, change: `${delta(current.minutes, previous.minutes)} min` },
        ].map((item) => <div key={item.label}><p className="text-xs text-muted">{item.label}</p><p className="mt-0.5 font-display text-xl font-extrabold sm:text-3xl">{item.value}</p><p className="text-xs text-muted">{item.change}</p></div>)}
      </div>
      <div className="mt-4 border-t border-line pt-3">
        <h2 className="text-sm font-semibold">Letzte Läufe</h2>
        {recent == null ? <div className="mt-2 h-20 animate-pulse rounded bg-line/40" aria-hidden />
          : recent.length === 0 ? <p className="mt-1 text-xs text-muted">Noch keine Läufe.</p>
          : <ul className="mt-1 divide-y divide-line text-sm tabular-nums">{recent.map((r) => {
            const row = <span className="flex items-baseline gap-3 py-2">
              <span className="w-16 shrink-0 text-muted">{new Date(r.started_at).toLocaleDateString("de-DE", { weekday: "short" })} {dm(r.started_at)}</span>
              <strong className="w-16 shrink-0">{de(r.distance_km, 1)} km</strong>
              <span className="w-14 shrink-0">{dur(r.pace_sec)}</span>
              <span className="min-w-0 flex-1 text-right text-muted">{r.avg_hr ? `Ø ${r.avg_hr} bpm` : ""}</span>
              {r.activity_id && <span className="text-accent" aria-hidden>›</span>}
            </span>;
            return <li key={r.started_at}>{r.activity_id ? <Link href={`/training/laufen/${encodeURIComponent(r.activity_id)}`} className="block hover:bg-surface-alt">{row}</Link> : row}</li>;
          })}</ul>}
      </div>
      <More label="Wochenkilometer (12 Wochen)">
        <WeeklyKm week={week} vol={vol} load={loadVolume} failed={extrasError} />
      </More>
    </Card>

    {/* 2. Fitness-Trend: eine Karte, Umschalter */}
    <section id="running-fitness" className="mt-4 scroll-mt-20" aria-label="Fitness-Trend">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold">Fitness-Trend</h2>
        <RangeSwitch label="Kennzahl" value={trend} onChange={setTrend} options={[["pace", "Puls bei Pace"], ["vo2", "VO₂-Äquivalent"]] as const} />
      </div>
      <div className="[&>*]:mt-2">{trend === "pace" ? <StandardizedRunHr /> : <RunningFitness />}</div>
    </section>

    {/* 3. Bestzeiten + Prognose */}
    <Card className="mt-4">
      <div className="mb-3 flex items-center justify-between gap-3"><h2 className="flex items-center gap-1.5 text-sm font-semibold">Bestzeiten<Info>Schnellster Abschnitt innerhalb eines Laufs</Info></h2><button className={linkClass} onClick={() => setPanel("records")}>Rekorddetails</button></div>
      {best?.distances.some((d) => d.entries.length > 0) ? <>
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th scope="col" className="pb-2 text-left font-medium">Reichweite</th>
                <th scope="col" className="pb-2 text-right font-medium">Zeit</th>
                <th scope="col" className="pb-2 text-right font-medium">Datum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {best.distances.filter((d) => d.entries.length > 0).map((d) => {
                const entry = d.entries[0];
                return (
                  <tr key={d.distance_m}>
                    <th scope="row" className="py-2 text-left font-semibold">{d.label}</th>
                    <td className="py-2 text-right font-semibold text-accent">{dur(Math.round(entry.seconds))}</td>
                    <td className="py-2 text-right text-muted">{dm(entry.date)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
      </> : best ? <p className="text-xs text-muted">Noch keine Bestzeiten verfügbar.</p> : <div className="h-24 animate-pulse rounded bg-line/40" aria-hidden />}
      <More label="Prognose Wettkampf"><RacePrediction /></More>
      {ach && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="text-sm"><strong>{ach.summary.earned} Erfolge</strong><span className="text-muted"> · {de0(ach.summary.points)} Punkte</span> <Info>Level, Beute & Truhe in der Heldenreise</Info></p>
        <Link className={linkClass} href="/heldenreise#sammlung">Zur Heldenreise</Link>
      </div>}
    </Card>

    {/* 4. Analysen: zu, laden erst beim Öffnen */}
    <section className="mt-6" aria-labelledby="running-analyses">
      <h2 id="running-analyses" className="mb-1 font-display text-lg font-extrabold">Analysen</h2>
      <Disclosure title="Mechanische Belastung" hint="Kilometer & Belastung je Woche"><RunningLoad /></Disclosure>
      <Disclosure title="Fitness & Frische" hint="Form (TSB), Fitness, Ermüdung · Lauf + Rad"><EnduranceFitnessCard /></Disclosure>
      <Disclosure title="Pulszonen & Tempo" hint="Pace je Pulszone"><RunZones /></Disclosure>
      <Disclosure title="Streckenatlas" hint="Deine Strecken und Wiederholungen" anchors={["strecken"]}><RunRoutes /></Disclosure>
      <Disclosure title="Referenzrunde" hint="Gleiche Runde, Puls im Vergleich" anchors={["referenzrunde"]}><RunReferenceCard /></Disclosure>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <button className={linkClass} onClick={() => setPanel("analyses")}>Weitere Analysen</button>
        <RunAnalysisSettings />
      </div>
    </section>
    {extrasError && <p role="status" className="mt-3 text-xs text-muted">Einige Zusatzdaten konnten nicht geladen werden. Bitte die Seite neu laden.</p>}
    {panel === "analyses" && <Dialog title="Weitere Laufanalysen" onClose={() => setPanel(null)}><RunningMoreAnalyses /></Dialog>}
    {panel === "records" && <Dialog title="Rekorddetails" onClose={() => setPanel(null)}>
      <dl className="space-y-4 text-sm">
        <div><dt className="text-muted">Längster Lauf</dt><dd>{best?.records?.longest_run ? `${de(best.records.longest_run.km, 1)} km · ${dm(best.records.longest_run.date)}` : "Noch kein Wert"}</dd></div>
        <div><dt className="text-muted">Größte Woche</dt><dd>{best?.records?.biggest_week ? `${de(best.records.biggest_week.km, 1)} km · ${best.records.biggest_week.runs} Läufe · Woche vom ${dm(best.records.biggest_week.week)}` : "Noch kein Wert"}</dd></div>
        <div><dt className="text-muted">Beste aerobe Effizienz</dt><dd>{best?.records?.best_ef ? `${de(best.records.best_ef.ef, 2)} m/Herzschlag · ${dm(best.records.best_ef.date)}` : "Noch kein Wert"}</dd></div>
      </dl>
    </Dialog>}
  </>;
}
