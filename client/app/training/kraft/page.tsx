"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type TonnagePoint, type Exercise, type StrengthIndex, type StrengthRule } from "@/lib/api";
import { Card, PageTitle, More, RangeSwitch, Disclosure, Loading } from "@/components/ui";
import { RunTrendChart } from "@/components/RunTrendChart";
import { Dialog } from "@/components/Dialog";
import { StrengthDetails } from "@/components/StrengthDetails";
import dynamic from "next/dynamic";
const StrengthIndexDerivation = dynamic(() => import("@/components/StrengthIndexDerivation").then((m) => m.StrengthIndexDerivation));
import { NextTraining } from "@/components/NextTraining";
import { WeeklyVolume } from "@/components/WeeklyVolume";
import { EgymCard } from "@/components/EgymCard";
import { TrainingEntry } from "@/components/TrainingEntry";
import { RULES_EVENT, ruleChip } from "@/components/StrengthRule";
import { de, dm } from "@/lib/format";
import { Info } from "@/components/Info";
import { StrengthGuard } from "@/components/CutCockpit";

const MUSCLE_ICON: Record<string, string> = {
  Beine: "beine", Brust: "brust", Rücken: "ruecken", Schultern: "schultern",
  Bizeps: "bizeps", Trizeps: "trizeps", Core: "core",
};
const PERIODS = [["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["12m", "12M"], ["all", "Gesamt"]] as const;
const CATALOG_KEY = "milon.kraft.catalog.open";
const month = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { month: "short", year: "numeric" });

function Tonnage() {
  const [tonnage, setTonnage] = useState<TonnagePoint[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.strengthTonnage(12).then(setTonnage).catch(() => setFailed(true)); }, []);
  if (failed) return <p className="text-sm text-muted">Daten konnten nicht geladen werden.</p>;
  if (!tonnage) return <Loading />;
  const last = tonnage.at(-1);
  if (!last) return <p className="text-sm text-muted">Noch nicht genügend Daten.</p>;
  return <div className="space-y-1 text-sm tabular-nums">
    {tonnage.slice(-6).reverse().map((t) => <div key={t.week} className="flex justify-between border-b border-line py-1"><span className="text-muted">Woche ab {dm(t.week)}</span><span className="font-semibold">{de(t.tonnage_kg / 1000, 1)} t</span></div>)}
  </div>;
}

export default function Kraft() {
  const [exercises, setExercises] = useState<Exercise[] | null>(null);
  const [records, setRecords] = useState<Set<string>>(new Set());
  const [index, setIndex] = useState<StrengthIndex | null>(null);
  const [period, setPeriod] = useState("3m");
  const [indexLoading, setIndexLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [details, setDetails] = useState(false);
  const [howto, setHowto] = useState(false);
  const [rules, setRules] = useState<Map<string, StrengthRule>>(new Map());
  const [catalogOpen, setCatalogOpen] = useState(false);
  useEffect(() => {
    if (!catalogOpen) return;
    let active = true;
    const load = () => api.strengthRules().then((value) => { if (active) setRules(new Map(value.flatMap((r) => [r.name, ...r.names].map((n) => [n, r] as const)))); }).catch(() => {});
    load();
    window.addEventListener(RULES_EVENT, load);
    return () => { active = false; window.removeEventListener(RULES_EVENT, load); };
  }, [catalogOpen]);
  useEffect(() => {
    try { setCatalogOpen(localStorage.getItem(CATALOG_KEY) === "1"); } catch { /* ohne Speicher eingeklappt */ }
  }, []);
  const toggleCatalog = () => setCatalogOpen((open) => {
    try { localStorage.setItem(CATALOG_KEY, open ? "0" : "1"); } catch { /* nur Komfort */ }
    return !open;
  });
  useEffect(() => {
    let active = true;
    const failed = (key: string) => { if (active) setErrors((values) => [...values, key]); };
    if (!catalogOpen || exercises) return () => { active = false; };
    api.strengthExercises().then((value) => { if (active) setExercises(value); }).catch(() => failed("exercises"));
    api.strengthRecords(30, 200).then((value) => { if (active) setRecords(new Set(value.map((r) => r.exercise))); }).catch(() => {});
    return () => { active = false; };
  }, [catalogOpen, exercises]);
  useEffect(() => {
    let active = true;
    setIndexLoading(true);
    setIndex(null);
    setErrors((values) => values.filter((value) => value !== "index"));
    api.strengthIndex(period).then((value) => { if (active) setIndex(value); })
      .catch(() => { if (active) setErrors((values) => [...values, "index"]); })
      .finally(() => { if (active) setIndexLoading(false); });
    return () => { active = false; };
  }, [period]);

  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const cutoff = new Date(today);
  cutoff.setDate(cutoff.getDate() - 89);
  cutoff.setHours(0, 0, 0, 0);
  const filtered = (exercises ?? []).filter((exercise) => {
    const last = new Date(`${exercise.last}T12:00:00`);
    return (showAll || (last >= cutoff && last <= today))
      && exercise.exercise.toLocaleLowerCase("de-DE").includes(query.trim().toLocaleLowerCase("de-DE"));
  });
  const groups = new Map<string, Exercise[]>();
  for (const exercise of filtered) groups.set(exercise.muscle, [...(groups.get(exercise.muscle) ?? []), exercise]);
  const latestWeek = index?.series?.at(-1)?.week;
  const chartStart = latestWeek && period !== "all" ? new Date(`${latestWeek}T12:00:00Z`) : null;
  if (chartStart && period !== "all") chartStart.setUTCMonth(chartStart.getUTCMonth() - parseInt(period));
  const series = (index?.series ?? []).filter((point) => !chartStart || new Date(`${point.week}T12:00:00Z`) >= chartStart);
  const status = (key: string, loaded: boolean) => errors.includes(key) ? "Daten konnten nicht geladen werden." : loaded ? "Noch nicht genügend Daten." : "Wird geladen …";

  return <>
    <PageTitle title="Kraft" sub="Stärkeentwicklung & Training" />
    <StrengthGuard />
    <NextTraining />
    <div className="mt-4"><TrainingEntry /></div>
    <Card className="mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">Gesamtstärke{index?.value != null && <Info>Basis 100 = {month(index.base_week)}{latestWeek ? ` · zuletzt Woche ab ${dm(latestWeek)}` : ""}</Info>}</h2>
        <RangeSwitch label="Zeitraum der Gesamtstärke" value={period} options={PERIODS} onChange={setPeriod} />
      </div>
      {index?.value != null ? <>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
          <span className="font-display text-4xl font-extrabold text-accent">{de(index.value, 0)}</span>
          <span className={`text-sm font-semibold ${index.trend === "steigt" ? "text-good" : index.trend === "faellt" ? "text-bad" : "text-muted"}`}>{index.window_delta_pct > 0 ? "+" : ""}{de(index.window_delta_pct, 1)} % · {period === "all" ? "seit Start" : period.toUpperCase()}</span>
        </div>
        <More label="Verlauf & Treiber">
        <RunTrendChart label="Gesamtstärke · geglätteter Wochenverlauf" unit="Index" showPoints={false} points={series.map((point) => ({ date: point.week, value: point.smoothed }))} />
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
          {([["Steigende Beiträge", index.drivers_up, "text-good"], ["Fallende Beiträge", index.drivers_down, "text-bad"]] as const).map(([label, drivers, color]) => drivers?.length > 0 && <div key={label}><span className="text-muted">{label}: </span>{drivers.slice(0, 2).map((driver, i) => <span key={driver.exercise}>{i > 0 && " · "}<Link href={`/training/kraft/${encodeURIComponent(driver.exercise)}`} className={`${color} hover:underline`}>{driver.exercise.split(" (")[0]} {driver.pct > 0 ? "+" : ""}{de(driver.pct, 1)} %</Link></span>)}</div>)}
        </div>
        </More>
      </> : <Loading />}
      {errors.includes("index") && <p className="mt-2 text-sm text-muted" role="status">{status("index", true)}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {index?.derivation && <button type="button" className="rounded border border-accent px-3 py-2 text-sm font-semibold text-accent" onClick={() => setHowto(true)}>So wird gerechnet</button>}
        <button type="button" className="btn btn-secondary" onClick={() => setDetails(true)}>Weitere Kraftanalysen</button>
      </div>
      {howto && index && <StrengthIndexDerivation index={index} period={period} onClose={() => setHowto(false)} />}
    </Card>

    <div className="mt-4"><WeeklyVolume /></div>


    <Card className="mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={toggleCatalog} aria-expanded={catalogOpen} className="text-left">
            <h2 className="text-sm font-semibold">Übungen <span className="font-normal text-muted">{exercises ? `${filtered.length} ` : ""}{catalogOpen ? "▾" : "▸"}</span></h2>
          </button>
          <Info>{showAll ? "Gesamte Historie" : "In den letzten 90 Tagen trainiert"} · {catalogOpen ? `${filtered.length} angezeigt` : "aufklappen"} · Wert rechts = geschätztes 1RM</Info>
        </div>
        {catalogOpen && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />Alle Übungen</label>}
      </div>
      {catalogOpen && <><input aria-label="Übung suchen" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Übung suchen …" className="my-4 w-full rounded border border-line bg-surface-alt px-3 py-2 text-base sm:text-sm" />
      {exercises == null ? <p className="text-sm text-muted" role="status">{status("exercises", false)}</p> : groups.size === 0 ? <p className="text-sm text-muted">Keine passende Übung. Über „Alle Übungen“ ist auch die ältere Historie erreichbar.</p> : <div className="space-y-4">{Array.from(groups, ([muscle, items]) => <section key={muscle}>
        <h3 className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
          {MUSCLE_ICON[muscle] && <img src={`/img/muscle/${MUSCLE_ICON[muscle]}.png`} alt="" className="h-5 w-5 object-contain" />}{muscle}
        </h3>
        {items.map((exercise) => <Link key={exercise.exercise} href={`/training/kraft/${encodeURIComponent(exercise.exercise)}`} className="flex items-center justify-between gap-3 border-b border-line py-2 hover:bg-surface-alt">
          <div className="min-w-0"><p className="text-sm">{records.has(exercise.exercise) && <span title="Bestleistung in den letzten 30 Tagen">🏆 </span>}{exercise.exercise}</p><p className="mt-0.5 text-xs text-muted">Zuletzt {new Date(`${exercise.last}T12:00:00`).toLocaleDateString("de-DE")}{rules.get(exercise.exercise) && <span className="text-accent"> · {ruleChip(rules.get(exercise.exercise)!)}</span>}</p></div>
          <div className="shrink-0 text-right"><p className="text-sm font-semibold tabular-nums" title="geschätztes 1RM">{de(exercise.e1rm, 1)} kg <span className="font-normal text-muted">›</span></p></div>
        </Link>)}
      </section>)}</div>}</>}
    </Card>
    <section className="mt-4 space-y-2" aria-label="Weiteres">
      <Disclosure title="Trainingsumfang" hint="bewegte Last je Woche"><Tonnage /></Disclosure>
      <Disclosure title="eGym" hint="Pauschale je Tag"><EgymCard /></Disclosure>
    </section>
    {details && <Dialog title="Weitere Kraftanalysen" onClose={() => setDetails(false)}><StrengthDetails index={index} /></Dialog>}
  </>;
}
