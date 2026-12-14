"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type TonnagePoint, type Exercise, type StrengthIndex, type StrengthRule } from "@/lib/api";
import { StrengthTrendCard } from "@/components/StrengthTrend";
import { Card, PageTitle, Disclosure, Loading } from "@/components/ui";
import { Dialog } from "@/components/Dialog";
import { StrengthDetails } from "@/components/StrengthDetails";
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
const CATALOG_KEY = "milon.kraft.catalog.open";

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
  const [errors, setErrors] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [details, setDetails] = useState(false);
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
    if (!details || index) return;
    let active = true;
    api.strengthIndex("3m").then((value) => { if (active) setIndex(value); }).catch(() => {});
    return () => { active = false; };
  }, [details, index]);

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
  const status = (key: string, loaded: boolean) => errors.includes(key) ? "Daten konnten nicht geladen werden." : loaded ? "Noch nicht genügend Daten." : "Wird geladen …";

  return <>
    <PageTitle title="Kraft" sub="Stärkeentwicklung & Training" />
    <StrengthGuard />
    <NextTraining />
    <div className="mt-4"><TrainingEntry /></div>
    <StrengthTrendCard onDetails={() => setDetails(true)} />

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
