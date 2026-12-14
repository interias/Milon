"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type StrengthTrend, type StrengthTrendResult } from "@/lib/api";
import { Card, More, RangeSwitch, Loading } from "@/components/ui";
import { MultiTrend } from "@/components/charts";
import { TrendBadge } from "@/components/RunningMoreAnalyses";
import { Info } from "@/components/Info";
import { de, dm } from "@/lib/format";

const PERIODS = [["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["12m", "12M"]] as const;
const SPAN: Record<string, string> = { "1m": "Letzter Monat", "3m": "Letzte 3 Monate", "6m": "Letzte 6 Monate", "12m": "Letzte 12 Monate" };
const signed = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${de(Math.abs(v), d)}`;

/** „+1,6 % (± 5,4 %)“ – Farbe nur, wenn das Intervall die Null ausschließt. */
function Change({ t, big = false }: { t: StrengthTrendResult; big?: boolean }) {
  if (t.pct == null) return <span className="text-sm text-muted">zu wenig Daten</span>;
  const color = !t.significant ? "text-ink" : t.pct > 0 ? "text-good" : "text-bad";
  return <span className="tabular-nums">
    <span className={`${big ? "font-display text-3xl font-extrabold sm:text-4xl" : "text-lg font-bold"} ${color}`}>{signed(t.pct)} %</span>
    <span className="ml-1.5 text-sm text-muted">± {de(t.ci ?? 0, 1)} %</span>
  </span>;
}

function Groups({ data }: { data: StrengthTrend }) {
  return <ul className="mt-3 divide-y divide-line">
    {data.groups.map((g) => <li key={g.group} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
      <span className="min-w-0">
        <span className="text-sm font-semibold">{g.group}</span>
        <span className="block truncate text-xs text-muted">{g.active.map((n) => n.split(" (")[0]).join(", ") || "zurzeit keine Übung"}</span>
      </span>
      <span className="flex items-center gap-2">{g.pct != null && <span className="text-sm tabular-nums">{signed(g.pct)} % <span className="text-muted">± {de(g.ci ?? 0, 1)}</span></span>}<TrendBadge t={g} /></span>
    </li>)}
  </ul>;
}

function Kilos({ data }: { data: StrengthTrend }) {
  const rows = data.exercises.filter((e) => e.then);
  const missing = data.exercises.filter((e) => !e.then);
  return <div className="mt-2 text-sm">
    {rows.map((e) => {
      const diff = e.weight - e.then!.weight_at_reps;
      return <div key={e.exercise} className="flex flex-wrap justify-between gap-x-3 border-b border-line py-2">
        <span className="min-w-0">
          <Link href={`/training/kraft/${encodeURIComponent(e.exercise)}`} className="font-semibold hover:underline">{e.exercise.split(" (")[0]}</Link>
          <span className="block text-xs text-muted">Heute {de(e.weight, 1)} kg × {e.reps}. Vor 3 Monaten bei {e.reps} Wdh. etwa {de(e.then!.weight_at_reps, 1)} kg ({de(e.then!.weight, 1)} kg × {e.then!.reps} am {dm(e.then!.date)})</span>
        </span>
        <span className={`tabular-nums font-semibold ${Math.abs(diff) < 0.5 ? "text-muted" : diff > 0 ? "text-good" : "text-bad"}`}>{Math.abs(diff) < 0.5 ? "gleich" : `${signed(diff, 1)} kg`}</span>
      </div>;
    })}
    {missing.length > 0 && <p className="mt-2 text-xs text-muted">Ohne Vergleich (vor 3 Monaten nicht oder mit anderer Wdh.-Zahl trainiert): {missing.map((e) => e.exercise.split(" (")[0]).join(", ")}.</p>}
  </div>;
}

export function StrengthTrendCard({ onDetails }: { onDetails?: () => void }) {
  const [period, setPeriod] = useState("3m");
  const [data, setData] = useState<StrengthTrend | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null); setFailed(false);
    api.strengthTrend(period).then((v) => { if (active) setData(v); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [period]);

  const h = data?.headline, rel = data?.relative;
  const weeks = Math.round((data?.days ?? 91) / 7);
  const series = (data?.series ?? []).slice(-Math.max(weeks, 8));
  // Beide Linien am Beginn des Zeitraums auf 100 setzen, sonst starten sie auf verschiedener Höhe
  const rebase = (vals: (number | null)[]) => { const first = vals.find((v) => v != null); return vals.map((v) => v == null || !first ? null : (v / first) * 100); };
  return <Card className="mt-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">Gesamtstärke<Info>
        <p>Jeder Trainingstag zählt (bester Satz je Übung, geschätzte Maximalkraft). Verglichen wird jede Übung nur mit sich selbst und nur bei ähnlicher Wiederholungszahl (±3), jede Muskelgruppe zählt gleich.</p>
        <p className="mt-1">Die Zahl ist die Änderung über den Zeitraum, dahinter die Spanne, in der sie mit 95 % Sicherheit liegt. Erst wenn die Spanne die Null nicht einschließt, heißt es „stärker“ oder „schwächer“.</p>
      </Info></h2>
      <RangeSwitch label="Zeitraum der Gesamtstärke" value={period} options={PERIODS} onChange={setPeriod} />
    </div>
    {failed ? <p className="mt-2 text-sm text-muted" role="status">Daten konnten nicht geladen werden.</p>
      : !data ? <Loading />
      : data.empty || !h ? <p className="mt-2 text-sm text-muted">Noch nicht genügend Kraftdaten.</p> : <>
      <p className="mt-2 text-xs text-muted">{SPAN[period]}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><Change t={h} big /><TrendBadge t={h} /></div>
      <p className="mt-1 text-sm">{h.pct == null ? "Zu wenig Trainingstage im Zeitraum." : h.significant ? `Du bist ${h.pct > 0 ? "stärker" : "schwächer"} geworden.` : "Gleich geblieben: der Unterschied ist kleiner als die Schwankung."} <span className="text-muted">{h.n} Trainingseinträge aus {h.exercises} Übungen.</span></p>

      {rel && <div className={`mt-3 rounded-lg border p-3 ${data.cut ? "border-accent bg-accent/5" : "border-line"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">Je kg Körpergewicht{data.cut && <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white">Cut · Ziel: halten</span>}</span>
          <TrendBadge t={rel} />
        </div>
        <div className="mt-1"><Change t={rel} /></div>
        {rel.weight_then != null && rel.weight_now != null && <p className="mt-1 text-xs text-muted">Gewicht {de(rel.weight_then, 1)} → {de(rel.weight_now, 1)} kg (7-Tage-Mittel).{data.cut ? " Im Cut ist gleiche Kraft bei weniger Gewicht ein Erfolg." : ""}</p>}
      </div>}

      {data.near_best.share != null && <p className="mt-3 text-sm"><span className="font-semibold">{data.near_best.count} von {data.near_best.of}</span> <span className="text-muted">aktuellen Übungen liegen nahe an deiner Bestleistung (≥ 97,5 %, letzte 4 Wochen).</span></p>}

      <More label="Muskelgruppen"><Groups data={data} /></More>
      <More label="In Kilo je Übung"><Kilos data={data} /></More>
      <More label="Verlauf">
        <MultiTrend height={200} labels={series.map((p) => dm(p.week))} format={(v) => de(v, 0)} series={[
          { values: rebase(series.map((p) => p.relative_smoothed)), label: "je kg Körpergewicht", color: "var(--color-accent-2)", width: 1.5 },
          { values: rebase(series.map((p) => p.smoothed)), label: "absolut", color: "var(--color-accent)" },
        ]} />
        <p className="mt-1 text-xs text-muted">Geglättete Wochenkurve, Beginn des Zeitraums = 100. Nur zur Anschauung; das Urteil oben kommt aus den einzelnen Trainingstagen.</p>
      </More>
      {onDetails && <div className="mt-4"><button type="button" className="btn btn-secondary" onClick={onDetails}>Weitere Kraftanalysen</button></div>}
    </>}
  </Card>;
}
