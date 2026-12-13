"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type BodyComposition as Composition, type BodyFatMilestone } from "@/lib/api";
import { Card } from "@/components/ui";
import { Info } from "@/components/Info";
import { RunTrendChart, type ChartGuide } from "@/components/RunTrendChart";
import { de, dm } from "@/lib/format";

export function BodyComposition({ revision = 0 }: { revision?: number }) {
  const [data, setData] = useState<Composition | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    api.bodyComposition().then((value) => { if (active) setData(value); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [revision]);
  const c = data?.current;
  return <Card className="mt-4 min-w-0">
    <h2 className="flex items-center gap-1.5 text-sm font-semibold">Körperzusammensetzung<Info>
      <p>Aus dem Taillenumfang · als Spanne, keine Messung</p>
      {c && <p className="mt-1">Stand {dm(c.date)} · Taille {de(c.waist, 1)} cm{c.weight != null ? ` · Gewicht ${de(c.weight, 1)} kg · Fettmasse ${de(c.fat_low, 1)}–${de(c.fat_high, 1)} kg` : ""}</p>}
      {c && <p className="mt-1">{data!.caveat} Belastbarer als das Niveau ist der Verlauf der Taille.</p>}
    </Info></h2>
    {c ? <>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-8 gap-y-3">
        <div><p className="text-xs text-muted">Körperfett</p>
          <p className="font-display text-3xl font-extrabold">{de(c.bf_low, 0)}–{de(c.bf_high, 0)} <span className="text-sm font-normal text-muted">%</span></p></div>
        <div><p className="text-xs text-muted">Fettfreie Masse</p>
          <p className="text-lg font-semibold">{c.ffm_low != null ? `${de(c.ffm_low, 1)}–${de(c.ffm_high, 1)} kg` : "–"}</p></div>
        <div><p className="text-xs text-muted">Taille / Größe</p>
          <p className="text-lg font-semibold">{de(c.whtr, 3)}
            {data?.whtr_delta != null && data.first && data.first.date !== c.date && <span className="ml-2 text-xs font-normal text-muted">{data.whtr_delta > 0 ? "+" : ""}{de(data.whtr_delta, 3)} seit {dm(data.first.date)}</span>}</p></div>
      </div>
      {data!.series.length > 1 && <RunTrendChart label="Körperfett · Spanne je Taillenmessung" unit="%" intervalLabel="Spanne Fotobewertung–Taillenformel" maxGapDays={Infinity}
        guides={chartGuides(data!)}
        points={data!.series.map((p) => ({ date: p.date, value: p.bf_mid, low: p.bf_low, high: p.bf_high, detail: `Taille ${de(p.waist, 1)} cm · Taille/Größe ${de(p.whtr, 3)}` }))} />}
      {!!data!.milestones?.length && <Milestones items={data!.milestones} />}
    </> : <p role="status" className="mt-3 text-xs text-muted">{error ? "Daten konnten nicht geladen werden." : data ? <>{data.reason} {data.reason?.includes("Größe") && <Link className="text-accent underline" href="/einstellungen">Einstellungen</Link>}</> : "Wird geladen …"}</p>}
  </Card>;
}

const GRADE: Record<BodyFatMilestone["grade"], { label: string; hint: string }> = {
  studie: { label: "Studie", hint: "an Menschen gemessen" },
  konsens: { label: "Konsens", hint: "Einteilung einer Fachgesellschaft" },
  erfahrung: { label: "Faustregel", hint: "aus Fotoguides und Trainererfahrung, keine Studienschwelle" },
};

/** Lines in the chart: everything up to the top of the data, and the next three milestones still ahead. */
function chartGuides(data: Composition): ChartGuide[] {
  const items = data.milestones ?? [];
  const top = Math.max(...data.series.map((p) => p.bf_high));
  const ahead = items.filter((m) => m.status === "open").slice(0, 3).map((m) => m.pct);
  const floor = ahead.length ? Math.min(...ahead) : -Infinity;
  return items.filter((m) => m.pct <= top + 1 && m.pct >= floor).map((m) => ({
    value: m.pct, label: `${m.pct} % · ${m.title}`,
    tone: m.status === "reached" ? "muted" : m.status === "inside" ? "accent" : "ink",
  }));
}

function Milestones({ items }: { items: BodyFatMilestone[] }) {
  return <div className="mt-4">
    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted">Meilensteine<Info>
      <p>Erreicht = deine ganze Spanne liegt darunter. Im Bereich = die Linie liegt in deiner Spanne.</p>
      <p className="mt-1">Gewicht dort = fettfreie Masse ÷ (1 − Anteil), wenn die Magermasse bleibt; unter ~10 % eher etwas weniger.</p>
      <p className="mt-1">Für sichtbare Bauchmuskeln gibt es keine Studie mit fester Schwelle — die Faustregeln schwanken je Mensch um mehrere Punkte (Fettverteilung, Muskelgröße, Licht, Wasser). Prüf sie am Spiegel und an Fotos.</p>
      <p className="mt-1">Quellen: docs/research/body-fat-milestones.md</p>
    </Info></h3>
    <ul className="mt-2 divide-y divide-line border-y border-line">
      {items.map((m) => <li key={m.pct}>
        <details className="group">
          <summary className={`flex cursor-pointer list-none items-baseline gap-3 py-2 text-sm ${m.status === "reached" ? "text-muted" : ""}`}>
            <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{m.pct} %</span>
            <span className="min-w-0 flex-1 truncate">{m.title}
              <span className="ml-2 hidden rounded border border-line px-1 text-[11px] text-muted sm:inline" title={GRADE[m.grade].hint}>{GRADE[m.grade].label}</span></span>
            <span className="hidden shrink-0 text-xs text-muted tabular-nums sm:inline">{m.weight_low != null ? `≈ ${de(m.weight_low, 0)}–${de(m.weight_high, 0)} kg` : ""}</span>
            <span className={`w-20 shrink-0 text-right text-xs ${m.status === "reached" ? "text-accent" : m.status === "inside" ? "font-semibold text-accent" : "text-muted"}`}>
              {m.status === "reached" ? "✓ erreicht" : m.status === "inside" ? "im Bereich" : "offen"}</span>
          </summary>
          <p className="pb-2 pl-[3.25rem] text-xs text-muted"><span className="sm:hidden">{GRADE[m.grade].label}: </span>{m.text}
            {m.weight_low != null && <span className="sm:hidden"> Gewicht dort ≈ {de(m.weight_low, 0)}–{de(m.weight_high, 0)} kg.</span>}</p>
        </details>
      </li>)}
    </ul>
  </div>;
}
