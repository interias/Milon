"use client";

import type { HeroClassDetail, HeroClassPoint } from "@/lib/api";
import { dm } from "@/lib/format";

export const CLASS_COLOR: Record<string, string> = { krieger: "#c69b6d", todesritter: "#c41e3a", druide: "#ff7c0a", paladin: "#f48cba",
  jaeger: "#aad372", schurke: "#fff468", moench: "#00ff98", schamane: "#0070dd" };
export const CLASS_NAME: Record<string, string> = { krieger: "Krieger", todesritter: "Todesritter", druide: "Druide", paladin: "Paladin",
  jaeger: "Jäger", schurke: "Schurke", moench: "Mönch", schamane: "Schamane" };
// Raster: Spalte (x) × Zeile (y), Intensiv oben
const GRID: [string, number, number, number, number][] = [
  ["krieger", 0, 0.35, 0, 0.45], ["druide", 0.35, 0.65, 0, 0.45], ["jaeger", 0.65, 1, 0, 0.45],
  ["todesritter", 0, 0.35, 0.45, 1], ["paladin", 0.35, 0.65, 0.45, 1], ["schurke", 0.65, 1, 0.45, 1],
];
const YELLOW = "#ffd100";
const pct = (v: number) => `${Math.round(v * 100)} %`;
const de2 = (v: number) => v.toFixed(2).replace(".", ",");

/** Klassenkarte: 6 Felder aus Ausdauer-Anteil (x) und Intensität (y), Bänder, Verlauf und ◆ für die Neigung. */
export function ClassMap({ detail: d, history, affinity, chosen }: {
  detail: HeroClassDetail; history: HeroClassPoint[]; affinity: string; chosen?: string | null;
}) {
  const W = 320, H = 200;
  const sx = (x: number) => x * W;
  const sy = (y: number) => H - Math.min(1, Math.max(0, y)) * H;
  const xb = d.x_band ?? 0.03, yb = d.y_band ?? 0.05, ym = d.intensity_min ?? 0.45;
  const trail = history.filter((p) => p.share != null && p.intensity != null);
  const x = d.endurance_share, y = d.intensity;
  return (
    <figure>
      <svg viewBox={`-2 -2 ${W + 4} ${H + 4}`} className="h-auto w-full" role="img"
           aria-label={`Klassenkarte: Ausdauer-Anteil ${x != null ? pct(x) : "–"}, Intensität ${y != null ? de2(y) : "–"}, Neigung ${CLASS_NAME[affinity] ?? affinity}`}>
        {GRID.map(([k, x0, x1, y0, y1]) => <g key={k}>
          <rect x={sx(x0)} y={sy(y1)} width={sx(x1) - sx(x0)} height={sy(y0) - sy(y1)} fill={CLASS_COLOR[k]}
                opacity={k === affinity ? 0.38 : 0.13} stroke={k === chosen ? CLASS_COLOR[k] : "#000"} strokeWidth={k === chosen ? 2.5 : 1} />
          <text x={(sx(x0) + sx(x1)) / 2} y={y0 === 0 ? sy(y0) - 8 : sy(y1) + 16} textAnchor="middle" fontSize={11} fontWeight={700}
                fill={k === affinity || k === chosen ? CLASS_COLOR[k] : "#a89a80"}>{CLASS_NAME[k]}</text>
        </g>)}
        {/* Bänder: hier ändert sich die Klasse erst, wenn man sie ganz durchquert */}
        {[d.krieger_max, d.jaeger_min].map((v) => <rect key={v} x={sx(v - xb)} width={sx(2 * xb)} y={0} height={H} fill="#fff" opacity={0.06} />)}
        <rect x={0} width={W} y={sy(ym + yb)} height={sy(ym - yb) - sy(ym + yb)} fill="#fff" opacity={0.06} />
        {[d.krieger_max, d.jaeger_min].map((v) => <line key={`l${v}`} x1={sx(v)} x2={sx(v)} y1={0} y2={H} stroke="#6b5636" strokeDasharray="3 3" />)}
        <line x1={0} x2={W} y1={sy(ym)} y2={sy(ym)} stroke="#6b5636" strokeDasharray="3 3" />
        {trail.length > 1 && <polyline fill="none" stroke={YELLOW} strokeOpacity={0.45} strokeWidth={1.2}
          points={trail.map((p) => `${sx(p.share!)},${sy(p.intensity!)}`).join(" ")} />}
        {trail.slice(0, -1).map((p) => <circle key={p.date} cx={sx(p.share!)} cy={sy(p.intensity!)} r={2.5}
          fill={CLASS_COLOR[p.class] ?? "#888"} stroke="#000" strokeWidth={0.6}>
          <title>{`${dm(p.date)} · ${CLASS_NAME[p.class] ?? p.class} · Ausdauer ${pct(p.share!)} · Intensität ${de2(p.intensity!)}`}</title></circle>)}
        {x != null && y != null && <g transform={`translate(${sx(x)},${sy(y)})`}>
          <path d="M0 -8 L7 0 L0 8 L-7 0 Z" fill={YELLOW} stroke="#000" strokeWidth={1.2} />
          <title>{`Heute · Ausdauer ${pct(x)} · Intensität ${de2(y)}`}</title>
        </g>}
      </svg>
      <figcaption className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
        <span>← Kraft</span><span>Ausdauer-Anteil · {pct(d.krieger_max)} | {pct(d.jaeger_min)}</span><span>Ausdauer →</span>
      </figcaption>
      <p className="mt-0.5 text-[11px] text-muted">Oben intensiv (ab {de2(ym)}), unten Grundlage. Helle Streifen = Band: Dort bleibt deine bisherige Klasse.
        <span style={{ color: YELLOW }}> ◆</span> = heute, Punkte = Sonntage.</p>
    </figure>
  );
}

/** Kurzerklärung der Neigung: Achsenwerte, Band, ausstehender Wechsel, Schamane. */
export function ClassReading({ detail: d, affinity }: { detail: HeroClassDetail; affinity: string }) {
  const name = (k?: string | null) => (k ? CLASS_NAME[k] ?? k : "–");
  const color = (k?: string | null) => (k ? CLASS_COLOR[k] : undefined);
  const parts = d.parts;
  return (
    <div className="space-y-1.5">
      <p>Neigung: <b style={{ color: color(affinity) }}>{name(affinity)}</b>
        {d.evaluated_on ? <span className="text-muted"> · ausgewertet am Sonntag {dm(d.evaluated_on)}</span> : null}</p>
      {d.endurance_share != null && <p>
        <b style={{ color: YELLOW }}>{pct(d.endurance_share)}</b> deiner Trainings-EP kommen aus Ausdauer.
        {d.intensity != null && <> Intensität <b style={{ color: YELLOW }}>{de2(d.intensity)}</b>:
          {" "}{pct(d.hard_minutes_share ?? 0)} der Ausdauer-Minuten in Zone 3–4 ({d.hard_min} von {d.end_min} min),
          {" "}{pct(d.hard_sets_share ?? 0)} der Sätze mit RPE ≥ 9,5 ({d.hard_sets} von {d.sets}).</>}</p>}
      {d.raw && d.raw !== affinity && d.raw !== "moench" && <p className="text-muted">
        Ohne Band lägest du bei <b style={{ color: color(d.raw) }}>{name(d.raw)}</b>. Das Band hält deine Klasse,
        bis du es ganz durchquerst (± {Math.round((d.x_band ?? 0.03) * 100)} Pkt. bzw. ± {de2(d.y_band ?? 0.05)}).</p>}
      {d.pending && <p className="rounded-md border px-3 py-2" style={{ borderColor: color(d.pending) }}>
        Wechsel zu <b style={{ color: color(d.pending) }}>{name(d.pending)}</b> angezeigt: Er muss {d.hold_weeks ?? 2} Sonntage in Folge halten.</p>}
      {parts && <p className="text-[11px] text-muted">
        Schamane {d.shaman_ok ? "✓ wählbar" : "✗ nicht wählbar"} · Laufen {pct(parts.laufen)}, Rad {pct(parts.rad)}, Kraft {pct(parts.kraft)}
        {" "}(je ≥ 20 % nötig, bleibt bis unter 15 %)</p>}
    </div>
  );
}
