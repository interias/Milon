"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type BikePlanOverview, type CycSummary, type CycCurve, type CycEftp, type CycHrAtPower, type CycEfficiency, type CycZones, type CycWkgHr, type CycRide, type CycWorlds } from "@/lib/api";
import { Card, CardTitle, Kpi, PageTitle, Loading, ApiError, Disclosure, RangeSwitch, More } from "@/components/ui";
import { AreaTrend, MultiTrend } from "@/components/charts";
import { TrendBadge } from "@/components/RunningMoreAnalyses";
import { CurveTable, EFTP_SOURCE, Empty, LogCurve, RideRow, WeeklyZones, WkgHrChart, hasPower } from "@/components/Cycling";
import { PlanTodayCard } from "@/components/BikePlan";
import { Info } from "@/components/Info";
import dynamic from "next/dynamic";
const ZwiftAtlas = dynamic(() => import("@/components/ZwiftMap").then((m) => m.ZwiftAtlas));
import { de, de0, dm } from "@/lib/format";

const LIST_LIMIT = 5;

function weekStart(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

function EftpCard() {
  const [eftp, setEftp] = useState<CycEftp | null>(null);
  useEffect(() => { api.cycEftp().then(setEftp).catch(() => setEftp(null)); }, []);
  const eftpSeries = eftp?.series ?? [];
  return <>
      <Card>
        <CardTitle title="eFTP-Verlauf" sub={<>
          <p>Wochenwerte der automatischen eFTP (90-Tage-Fenster) in Watt</p>
          {eftp?.setting ? <p className="mt-1">Eingestellte FTP {de0(eftp.setting)} W übersteuert die aktuelle eFTP; der Verlauf zeigt die automatische Schätzung.</p> : null}
          {eftp?.caveat && <p className="mt-1">{eftp.caveat}</p>}
        </>} />
        {eftp ? <>
          {eftpSeries.filter((p) => p.eftp != null).length >= 2
            ? <AreaTrend values={eftpSeries.map((p) => p.eftp)} labels={eftpSeries.map((p) => dm(p.week))} unit="W" format={(n) => de0(n)} height={170} smooth />
            : <Empty height={120}>zu wenig Wochen für einen Verlauf</Empty>}
        </> : <Loading />}
      </Card>
  </>;
}

function HrAtPowerCard() {
  const [hrp, setHrp] = useState<CycHrAtPower | null>(null);
  useEffect(() => { api.cycHrAtPower().then(setHrp).catch(() => setHrp(null)); }, []);
  const hrSeries = hrp?.series ?? [];
  return <>
        <Card>
          <div className="mb-3 flex items-start justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">Puls bei Referenzleistung<Info>
              <p>{hrp?.ref_power ? `Puls bei ca. ${de0(hrp.ref_power)} W je Fahrt — niedriger = fitter` : "Puls bei gleicher Leistung — niedriger = fitter"}</p>
              {hrp?.trend?.delta_bpm != null && hrp.trend.verdict !== "wenig_daten" && <p className="mt-1">Δ über {hrp.trend.days} Tage · {hrp.trend.n} Fahrten</p>}
              {hrp?.caveat && <p className="mt-1">{hrp.caveat}</p>}
            </Info></h3>
            <TrendBadge t={hrp?.trend} />
          </div>
          {hrp ? <>
            {hrSeries.length >= 2 ? <MultiTrend height={170} format={(n) => de0(n)} unit="bpm" labels={hrSeries.map((p) => dm(p.date))}
              series={[
                { values: hrSeries.map((p) => p.hr), label: "je Fahrt", color: "var(--color-accent-2)" },
                { values: hrSeries.map((p) => p.smooth), label: "geglättet (EWMA)", color: "var(--color-accent)", smooth: true },
              ]} /> : <Empty height={130}>noch zu wenige Fahrten mit mind. 5 gleichmäßigen Minuten zwischen Minute 10 und 45 (ab 6)</Empty>}
            {hrp.trend?.delta_bpm != null && hrp.trend.verdict !== "wenig_daten" && <p className="mt-2 text-xs font-semibold tabular-nums">Δ {de(hrp.trend.delta_bpm, 1)} bpm</p>}
          </> : <Loading />}
        </Card>
  </>;
}

function EfficiencyCard() {
  const [eff, setEff] = useState<CycEfficiency | null>(null);
  useEffect(() => { api.cycEfficiency().then(setEff).catch(() => setEff(null)); }, []);
  const effSeries = eff?.series ?? [];
  return <>
        <Card>
          <div className="mb-3 flex items-start justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">Effizienz Leistung / Puls<Info>
              <p>Watt je Herzschlag-Minute in gleichmäßigen Abschnitten je Fahrt + EWMA — höher = fitter</p>
              {eff?.trend?.delta != null && eff.trend.verdict !== "wenig_daten" && <p className="mt-1">Δ über {eff.trend.days} Tage · {eff.rides} Fahrten</p>}
              <p className="mt-1">Entkopplung (Pw:HR): letzte 8 gleichmäßige Fahrten</p>
              {eff?.caveat && <p className="mt-1">{eff.caveat}</p>}
            </Info></h3>
            <TrendBadge t={eff?.trend} />
          </div>
          {eff ? <>
            {effSeries.length >= 2 ? <MultiTrend height={170} format={(n) => de(n, 2)} labels={effSeries.map((p) => dm(p.date))}
              series={[
                { values: effSeries.map((p) => p.ef), label: "je Fahrt", color: "var(--color-accent-2)", width: 1 },
                { values: effSeries.map((p) => p.smooth), label: "geglättet (EWMA)", color: "var(--color-accent)", smooth: true, width: 2.4 },
              ]} /> : <Empty height={130}>erst ab zwei Fahrten mit gültigem Puls</Empty>}
            {eff.trend?.delta != null && eff.trend.verdict !== "wenig_daten" && <p className="mt-2 text-xs font-semibold tabular-nums">Δ {de(eff.trend.delta, 2)} W/bpm</p>}
            <div className="mt-3 border-t border-line pt-3">
              <h4 className="text-xs font-semibold">Entkopplung (Pw:HR)</h4>
              {(eff.decoupling ?? []).length ? <ul className="mt-1 divide-y divide-line text-xs tabular-nums">
                {eff.decoupling!.slice(-8).reverse().map((d) => (
                  <li key={d.activity_id} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate text-muted">{dm(d.date)} · {d.title ?? "Fahrt"} · {de0(d.minutes)} min</span>
                    <span className={`shrink-0 font-semibold ${d.decoupling_pct < 5 ? "text-good" : "text-ink"}`}>{de(d.decoupling_pct, 1)} %</span>
                  </li>
                ))}
              </ul> : <p className="mt-1 text-[11px] text-muted">Noch keine gleichmäßige Fahrt ≥ 20 min mit gültigem Puls.</p>}
            </div>
          </> : <Loading />}
        </Card>
  </>;
}

function WkgCard() {
  const [wkgHr, setWkgHr] = useState<CycWkgHr | null>(null);
  useEffect(() => { api.cycWkgHr().then(setWkgHr).catch(() => setWkgHr(null)); }, []);
  return <>
      <Card>
        <CardTitle title="Puls je W/kg" sub={<>
          <p>Welcher Puls bei welcher Leistung pro kg? Hintergrund = Leistungszonen (aktuelle eFTP), gestrichelt = Puls-Zonen — tiefer bzw. weiter rechts = fitter</p>
          {wkgHr?.caveat && <p className="mt-1">{wkgHr.caveat}</p>}
        </>} />
        {wkgHr ? <WkgHrChart data={wkgHr} /> : <Loading />}
      </Card>
  </>;
}

function ZonesCard() {
  const [zones, setZones] = useState<CycZones | null>(null);
  useEffect(() => { api.cycZones().then(setZones).catch(() => setZones(null)); }, []);
  return <>
      <Card>
        <CardTitle title="Zeit in Leistungszonen" sub={<>
          <p>Minuten je Woche, letzte 12 Wochen — Zonen nach Coggan, bezogen auf die eFTP am Fahrttag</p>
          {zones && zones.unzoned_rides > 0 && <p className="mt-1">{zones.unzoned_rides} {zones.unzoned_rides === 1 ? "Fahrt" : "Fahrten"} ohne Leistungsdaten oder eFTP sind hier nicht enthalten.</p>}
        </>} />
        {zones ? <WeeklyZones data={zones} /> : <Loading />}
      </Card>
  </>;
}

function WorldsCard() {
  const [worlds, setWorlds] = useState<CycWorlds | null>(null);
  useEffect(() => { api.cycWorlds().then(setWorlds).catch(() => setWorlds(null)); }, []);
  return <>
      <Card>
        <CardTitle title="Zwift-Welten & Routen" sub={<>
          <p>Deine Fahrten auf der Zwift-Karte, darunter Welten und Routen mit Zählern</p>
          {worlds && worlds.other_rides > 0 && <p className="mt-1">+ {worlds.other_rides} {worlds.other_rides === 1 ? "Fahrt" : "Fahrten"} ohne Welt (z. B. Workouts)</p>}
        </>} />
        {worlds && <ZwiftAtlas worlds={worlds.worlds} />}
        {worlds ? (worlds.worlds.length ? <div className="divide-y divide-line">
          {worlds.worlds.map((w) => (
            <details key={w.world} className="py-2">
              <summary className="flex cursor-pointer items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-semibold">{w.world}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted">{w.rides} {w.rides === 1 ? "Fahrt" : "Fahrten"} · {de(w.km, 1)} km · {de0(w.elevation_m)} Hm · {de(w.hours, 1)} h</span>
              </summary>
              <ul className="mt-2 space-y-1 pl-3 text-xs tabular-nums text-muted">
                {w.routes.map((r) => <li key={r.route} className="flex justify-between gap-3"><span className="min-w-0 truncate">{r.route === "–" ? "ohne Route" : r.route}</span><span className="shrink-0">{r.rides}× · {de(r.km, 1)} km · {de0(r.elevation_m)} Hm · zuletzt {dm(r.last)}</span></li>)}
              </ul>
            </details>
          ))}
        </div> : <Empty height={80}>Noch keine Fahrt in einer Zwift-Welt.</Empty>) : <Loading />}
      </Card>
  </>;
}

export default function Rad() {
  const [summary, setSummary] = useState<CycSummary | null>(null);
  const [rides, setRides] = useState<CycRide[]>([]);
  const [curve, setCurve] = useState<CycCurve | null>(null);
  const [trend, setTrend] = useState<"eftp" | "hr" | "eff">("eftp");
  const [plan, setPlan] = useState<BikePlanOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [extrasError, setExtrasError] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const soft = () => setExtrasError(true);
    api.cycSummary().then(setSummary).catch((e) => setErr(String(e)));
    api.cycRides(0).then(setRides).catch(soft);
    api.cycPowerCurve().then(setCurve).catch(soft);
    api.bikePlan().then(setPlan).catch(() => setPlan(null));
  }, []);

  if (err) return <><PageTitle title="Rad" /><ApiError error={err} /></>;
  if (!summary) return <><PageTitle title="Rad" /><Loading /></>;
  if (summary.rides === 0) {
    return <>
      <PageTitle title="Rad" sub="Zwift & Indoor-Training" />
      <Card><Empty height={160}>Noch keine Indoor- oder Zwift-Fahrt. Sobald Garmin Connect eine Fahrt liefert und der Daten-Abgleich gelaufen ist, erscheinen hier Leistung, eFTP und Trainingslast.</Empty></Card>
    </>;
  }

  const ws = weekStart();
  const thisWeek = rides.filter((r) => new Date(r.date).getTime() >= ws);
  const weekMin = thisWeek.reduce((a, r) => a + (r.minutes ?? 0), 0);
  const since = Date.now() - 30 * 86400000;
  const powered = rides.filter((r) => hasPower(r) && r.avg_power != null && new Date(r.date).getTime() >= since);
  const pw = powered.reduce((a, r) => a + (r.minutes ?? 0), 0);
  const avgPower = pw > 0 ? powered.reduce((a, r) => a + (r.avg_power as number) * (r.minutes ?? 0), 0) / pw : null;
  const noPower = summary.rides_with_power === 0;
  const listed = showAll ? rides : rides.slice(0, LIST_LIMIT);

  return <>
    <PageTitle title="Rad" sub="Zwift & Indoor-Training — Leistung, Fitness & Last" />

    {plan?.plan ? <Card className="mb-4"><PlanTodayCard data={plan} /></Card>
      : plan && <p className="mb-3 text-xs text-muted">Trainingsplan? <Link href="/plan/rad" className="text-accent underline underline-offset-4">Plan importieren →</Link></p>}

    <section aria-label="Kennzahlen" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label="eFTP" sub={summary.eftp_source ? `Quelle: ${EFTP_SOURCE[summary.eftp_source] ?? summary.eftp_source}` : "noch nicht bestimmbar"}
        value={de0(summary.eftp)} unit="W" delta={summary.wkg != null ? `${de(summary.wkg, 2)} W/kg` : undefined} deltaKind="muted" />
      <Kpi label="Diese Woche" sub={`seit ${dm(new Date(ws).toISOString())}`} value={String(thisWeek.length)} unit={thisWeek.length === 1 ? "Fahrt" : "Fahrten"}
        delta={`${de(weekMin / 60, 1)} h`} deltaKind="muted" />
      <Kpi label="Ø-Leistung" sub="letzte 30 Tage, zeitgewichtet" value={de0(avgPower)} unit="W"
        delta={noPower ? "keine Fahrt mit Leistung" : `${summary.rides_with_power} Fahrten mit Leistung`} deltaKind="muted" />
      <Kpi label="Trainingslast" sub="TSS aus Leistung" value={de0(summary.tss_7d)} unit="TSS / 7 T"
        delta={`${de0(summary.tss_28d)} TSS / 28 T`} deltaKind="muted" />
    </section>
    {noPower && <p role="status" className="mt-3 text-xs text-muted">Bisher keine Fahrt mit Leistungsdaten — Leistungskurve, eFTP und Zonen erscheinen mit der ersten Fahrt am Trainer.</p>}
    {extrasError && <p role="status" className="mt-3 text-xs text-muted">Einige Daten konnten nicht geladen werden. Bitte die Seite neu laden.</p>}

    <div className="mt-4 grid items-start gap-4 [&>*]:min-w-0">
      <Card>
        <CardTitle title="Fahrten" sub={`${summary.rides} insgesamt · ${de(summary.hours, 1)} h · ${de0(summary.km)} km (virtuell) · ${de0(summary.kj)} kJ`} />
        {rides.length ? <>
          <div className="divide-y divide-line">{listed.map((r) => <RideRow key={r.activity_id} r={r} />)}</div>
          {rides.length > LIST_LIMIT && <button type="button" className="mt-2 py-2 text-xs text-muted underline underline-offset-4" onClick={() => setShowAll(!showAll)}>{showAll ? "Weniger anzeigen" : `Alle ${rides.length} Fahrten anzeigen`}</button>}
        </> : <Empty height={80}>Fahrtenliste nicht verfügbar</Empty>}
      </Card>
      <Card>
        <CardTitle title="Leistungskurve" sub={`Beste Leistung je Dauer — letzte ${curve?.window_days ?? 90} Tage gegen die ${curve?.window_days ?? 90} Tage davor; Punkte = Allzeit-Bestwerte`} />
        {curve ? <>
          <LogCurve
            lines={[
              { label: `letzte ${curve.window_days} T`, color: "var(--color-accent)", points: curve.durations.map((d) => ({ seconds: d.seconds, watts: d.recent })) },
              { label: `${curve.window_days} T davor`, color: "var(--color-accent-2)", dash: "4 3", width: 1.6, points: curve.durations.map((d) => ({ seconds: d.seconds, watts: d.previous })) },
            ]}
            dots={{ label: "Allzeit-Bestwert", color: "#b53415", points: curve.durations.map((d) => ({ seconds: d.seconds, watts: d.best, date: d.best_date })) }}
          />
          {curve.durations.length > 0 && <More label="Werte als Tabelle"><CurveTable curve={curve} /></More>}
        </> : <Loading />}
      </Card>
      <section aria-label="Trends">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold">Trends</h2>
          <RangeSwitch label="Kennzahl" value={trend} onChange={setTrend} options={[["eftp", "eFTP"], ["hr", "Puls bei Leistung"], ["eff", "Effizienz"]] as const} />
        </div>
        {trend === "eftp" ? <EftpCard /> : trend === "hr" ? <HrAtPowerCard /> : <EfficiencyCard />}
      </section>
      <section aria-labelledby="rad-analysen">
        <h2 id="rad-analysen" className="mb-1 font-display text-lg font-extrabold">Analysen</h2>
        <Disclosure title="Puls je W/kg" hint="Welcher Puls bei welcher Leistung pro kg"><WkgCard /></Disclosure>
        <Disclosure title="Zeit in Leistungszonen" hint="Minuten je Woche, letzte 12 Wochen"><ZonesCard /></Disclosure>
        <Disclosure title="Zwift-Welten & Routen" hint="Karte, Welten und Routen"><WorldsCard /></Disclosure>
      </section>
    </div>
  </>;
}
