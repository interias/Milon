"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type BodySummary, type WeightPoint } from "@/lib/api";
import { Card, PageTitle, RangeSwitch, Disclosure } from "@/components/ui";
import { Dialog } from "@/components/Dialog";
import { BodyDetails } from "@/components/BodyDetails";
import { EnergyBalance } from "@/components/EnergyBalance";
import { BodyCircumferences } from "@/components/BodyCircumferences";
import { BodyProgress } from "@/components/BodyProgress";
import { BodyComposition } from "@/components/BodyComposition";
import { WeightRate } from "@/components/WeightRate";
import { WeightTube } from "@/components/WeightTube";
import { ScaleWeigh } from "@/components/ScaleWeigh";
import { Info } from "@/components/Info";
import { de, dm } from "@/lib/format";

// Weight chart ranges in days; "Gesamt" asks for far more days than there is history.
const RANGES = [[90, "3 Monate"], [365, "1 Jahr"], [36500, "Gesamt"]] as const;

export default function Koerper() {
  const [summary, setSummary] = useState<BodySummary | null>(null);
  const [weight, setWeight] = useState<WeightPoint[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [rawWeight, setRawWeight] = useState(false);
  const [showCorridor, setShowCorridor] = useState(true);
  const [details, setDetails] = useState(false);
  const [measurementsRevision, setMeasurementsRevision] = useState(0);
  const [phaseRevision, setPhaseRevision] = useState(0);
  const [range, setRange] = useState<number>(90);
  useEffect(() => {
    let active = true;
    const failed = (key: string) => { if (active) setErrors((previous) => [...previous, key]); };
    api.bodySummary().then((value) => { if (active) setSummary(value); }).catch(() => failed("summary"));
    return () => { active = false; };
  }, [phaseRevision]);
  useEffect(() => {
    let active = true;
    setWeight(null);
    api.bodyWeight(range).then((value) => { if (active) setWeight(value); }).catch(() => { if (active) setErrors((previous) => [...previous, "weight"]); });
    return () => { active = false; };
  }, [phaseRevision, range]);
  const delta = summary?.weight_delta7;
  const state = (key: string) => errors.includes(key) ? "Daten konnten nicht geladen werden. Bitte Seite neu laden." : "Wird geladen …";
  return <>
    <PageTitle title="Körper" sub="Körpermaße, Gewicht & Zusammensetzung" />
    <Card className="mb-5 min-w-0"><ScaleWeigh onSaved={() => setPhaseRevision((value) => value + 1)} /></Card>
    <Card className="mb-5 min-w-0">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">Gewicht<Info>
        <p>7-Tage-Mittel · neutral bewertet</p>
        {summary?.weight_date && <p className="mt-1">Letzte Messung: {de(summary.weight_kg, 1)} kg · {dm(summary.weight_date)}</p>}
        {summary?.weight_date && <p className="mt-1">{summary.weight_days7}/7 Messtage · Vergleichsfenster {summary.previous_weight_days7}/7</p>}
        <p className="mt-1">Farbe = Änderungsrate der Wiegungen ±14 Tage · blass = noch unsicher · Lücken bleiben offen</p>
      </Info></h2>
      {summary ? <>
        <p className="mt-3 font-display text-3xl font-extrabold">{de(summary.weight_avg7, 1)} <span className="text-sm font-normal text-muted">kg</span></p>
        <p className="mt-2 text-sm">{delta == null ? "Kein Vergleich verfügbar" : `${delta > 0 ? "+" : ""}${de(delta, 2)} kg gegenüber 7 Tagen zuvor`}</p>
        {!summary.weight_date && <p className="mt-2 text-xs text-muted">Noch keine Gewichtsmessung</p>}
      </> : <p role="status" className="mt-3 text-xs text-muted">{state("summary")}</p>}
      <WeightRate onChange={() => setPhaseRevision((value) => value + 1)} />
      <div className="mt-4"><RangeSwitch value={range} options={RANGES} onChange={setRange} /></div>
      {weight ? <WeightTube points={weight} raw={rawWeight} corridor={showCorridor} /> : <p role="status" className="mt-4 text-xs text-muted">{state("weight")}</p>}
      <div className="mt-2 flex flex-wrap justify-end gap-3 text-xs text-muted">
        <span className="flex gap-4">
          {weight?.some((p) => p.band_low != null) && <label className="flex items-center gap-2"><input type="checkbox" checked={showCorridor} onChange={(e) => setShowCorridor(e.target.checked)} />Zielkorridor</label>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={rawWeight} onChange={(e) => setRawWeight(e.target.checked)} />Rohwerte</label>
        </span>
      </div>
    </Card>
    <BodyComposition revision={measurementsRevision} />
    <section className="mt-4" aria-label="Weitere Auswertungen">
      <Disclosure title="Umfänge" hint="Taille, Bauch, Hüfte … eintragen und Verlauf" anchors={["umfaenge"]}>
        <div id="umfaenge" className="scroll-mt-20"><BodyCircumferences onChange={() => setMeasurementsRevision(value => value + 1)} /></div>
      </Disclosure>
      <Disclosure title="Körperfortschritt" hint="Gewicht, Taille und Kraft gemeinsam"><BodyProgress revision={measurementsRevision} /></Disclosure>
      <Disclosure title="Energiebilanz" hint="Verbrauch und Bilanz · ganz unter Ernährung"><EnergyBalance compact /></Disclosure>
    </section>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
      <button className="py-2 text-accent underline underline-offset-4" onClick={() => setDetails(true)}>Weitere Körperanalysen</button>
      <Link className="py-2 text-muted underline underline-offset-4" href="/koerper/fotos">Foto-Fortschritt ansehen</Link>
    </div>
    {details && <Dialog title="Weitere Körperanalysen" onClose={() => setDetails(false)}><BodyDetails /></Dialog>}
  </>;
}
