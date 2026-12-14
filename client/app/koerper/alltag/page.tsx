"use client";

import { useEffect, useState } from "react";
import { api, type HealthOverview, type StepsTrendPoint } from "@/lib/api";
import { Card, PageTitle, Disclosure } from "@/components/ui";
import { RunTrendChart } from "@/components/RunTrendChart";
import { Dialog } from "@/components/Dialog";
import { HealthDetails } from "@/components/HealthDetails";
import { SleepPanel } from "@/components/SleepPanel";
import { GarminRecovery } from "@/components/GarminRecovery";
import { GarminNights } from "@/components/GarminNights";
import { GymCardioCard } from "@/components/GymCardioCard";
import { ActiveKcalChart } from "@/components/ActiveKcalChart";
import { Info } from "@/components/Info";
import { de, de0, dm } from "@/lib/format";

export default function Gesundheit() {
  const [overview, setOverview] = useState<HealthOverview | null>(null);
  const [steps, setSteps] = useState<StepsTrendPoint[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [raw, setRaw] = useState(false);
  const [details, setDetails] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("milon:data-refresh", refresh);
    return () => window.removeEventListener("milon:data-refresh", refresh);
  }, []);
  useEffect(() => {
    let active = true;
    setErrors([]);
    const failed = (key: string) => { if (active) setErrors((values) => [...values, key]); };
    api.healthOverview().then((value) => { if (active) setOverview(value); }).catch(() => failed("overview"));
    api.healthSteps(30).then((value) => { if (active) setSteps(value); }).catch(() => failed("steps"));
    return () => { active = false; };
  }, [revision]);
  const state = (key: string) => errors.includes(key) ? "Daten konnten nicht geladen werden." : "Wird geladen …";
  const summary = overview?.steps;
  const cycling = overview?.cycling;
  return <>
    <PageTitle title="Alltag & Schlaf" sub="Schlaf, Schritte, Alltagsbewegung & Erholung" />
    <SleepPanel />
    <Card className="mt-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">Schritte · 7-Tage-Mittel{summary && <Info>
        {summary.last_day && <>
          <p>{dm(summary.window_start ?? summary.last_day)}–{dm(summary.last_day)} · {summary.days7} erfasste Tage im 7-Tage-Fenster</p>
          <p>Letzter erfasster Wert: {de0(summary.last)} Schritte · {new Date(`${summary.last_day}T12:00:00`).toLocaleDateString("de-DE")}</p>
          {summary.provisional_day && <p>Heute · noch unvollständig</p>}
        </>}
        <p>Bis zu 30 Tage · fehlende Tage bleiben unbekannt</p>
        <p>{summary.source_label}</p>
      </Info>}</h2>
      {summary ? <>
        <p className="mt-3 font-display text-3xl font-extrabold">{de0(summary.avg7)} <span className="text-sm font-normal text-muted">Schritte/Tag</span></p>
        {!summary.last_day && <p className="mt-2 text-xs text-muted">Noch keine Schritte erfasst.</p>}
      </> : <p className="mt-3 text-xs text-muted" role="status">{state("overview")}</p>}
      {steps ? <RunTrendChart label="Schritte · 7-Tage-Mittel" unit="Schritte" showPoints={false} points={steps.map((point) => ({ date: point.date, value: point.avg7, detail: `${point.days7} erfasste Tage im 7-Tage-Fenster` }))} observations={raw ? steps.map((point) => ({ date: point.date, value: point.steps, detail: "Erfasster Tageswert" })) : []} /> : <p className="mt-4 text-xs text-muted" role="status">{state("steps")}</p>}
      <div className="mt-2 flex flex-wrap justify-end gap-2 text-xs text-muted"><label className="flex items-center gap-2"><input type="checkbox" checked={raw} onChange={(event) => setRaw(event.target.checked)} />Tageswerte</label></div>
    </Card>
    <ActiveKcalChart revision={revision} />
    <GarminRecovery />
    <section className="mt-4" aria-label="Weitere Auswertungen">
      <Disclosure title="Garmin-Nächte" hint="Schlafphasen je Nacht"><GarminNights /></Disclosure>
      <Disclosure title="Radfahren draußen" hint="letzte 30 Tage">
    <Card>
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">Radfahren · letzte 30 Tage{cycling && <Info>
        <p>{dm(cycling.window_start)}–{dm(cycling.to_date)} · aufgezeichnete Fahrten (Health Connect, Garmin)</p>
        {cycling.detected && cycling.detected.rides > 0 && <p>Von der Uhr erkannt: ohne Strecke (Move IQ, ab ~10 min) – zählen bei den aktiven Kalorien mit{cycling.detected.last ? `, zuletzt ${new Date(cycling.detected.last.date).toLocaleDateString("de-DE")} (${cycling.detected.last.dur_min} min)` : ""}</p>}
      </Info>}</h2>
      {cycling ? <>
        <p className="mt-3 font-display text-2xl font-extrabold">{de(cycling.km_30d, 1)} <span className="text-sm font-normal text-muted">km erfasst</span></p>
        {cycling.last_ride ? <p className="mt-3 text-sm">Letzte Fahrt: {de(cycling.last_ride.km, 1)} km · {cycling.last_ride.dur_min} min · {new Date(cycling.last_ride.date).toLocaleDateString("de-DE")}</p> : <p className="mt-3 text-xs text-muted">Noch keine geeignete Fahrt erfasst.</p>}
        {cycling.detected && cycling.detected.rides > 0 && <p className="mt-2 text-sm">
          Von der Uhr erkannt: {cycling.detected.rides} {cycling.detected.rides === 1 ? "Fahrt" : "Fahrten"} · {cycling.detected.minutes} min
        </p>}
      </> : <p className="mt-3 text-xs text-muted" role="status">{state("overview")}</p>}
    </Card>
      </Disclosure>
      <Disclosure title="Laufband im Gym" hint="aus Hevy"><GymCardioCard onChange={() => setRevision((r) => r + 1)} /></Disclosure>
    </section>
    <button type="button" onClick={() => setDetails(true)} className="mt-4 rounded border border-line px-3 py-2 text-sm">Historie & Details</button>
    {details && <Dialog title="Bewegung · Historie & Details" onClose={() => setDetails(false)}><HealthDetails overview={overview} /></Dialog>}
  </>;
}
