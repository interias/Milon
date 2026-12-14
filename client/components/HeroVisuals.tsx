"use client";

import { useEffect, useState } from "react";
import type { Hero, HeroAttribute, HeroItem } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import { linePath } from "@/components/charts";
import { de0, dm } from "@/lib/format";
import { play } from "@/lib/hero-sound";

const rc = (r: string) => `var(--rar-${r})`;
const TIP_YELLOW = "#ffd100";

// --- Figur wie das Modell im WoW-Charakterfenster ------------------------------------------
// Angelegte Gegenstände leuchten an ihrer Körperstelle (Prozent der 2:3-Figur).
// Ausrüstung am Körper: Bereiche im Koordinatensystem der Silhouette (480×720, front-filled.png).
// Körper-Teile werden mit der Silhouette maskiert, Zubehör (Schultern, Amulett, Ring, Schmuck) liegt obenauf.
const BODY_PARTS: Record<string, string> = {
  kopf: "M190 14h100v48H190z",
  brust: "M110 138h260v162H110z M158 300h165v66H158z",
  handgelenk: "M112 316h58v30h-58z M310 316h58v30h-58z",
  haende: "M112 348h60v70h-60z M308 348h60v70h-60z",
  beine: "M140 368h200v290H140z",
  fuesse: "M120 656h240v50H120z",
};
const POSES: Record<string, string> = {
  jaeger: "/img/run-teal-solid.png", krieger: "/img/kraft-ink-slash.png",
  paladin: "/img/silhouette/front-filled.png", moench: "/img/silhouette/front-filled.png",
};
const SHEEN_R = new Set(["lila", "orange", "rot"]);

function GearOverlay({ equipment }: { equipment: Record<string, HeroItem> }) {
  const has = (slot: string) => equipment[slot];
  const fill = (slot: string) => `url(#gear-${equipment[slot].rarity})`;
  const rarities = Array.from(new Set(Object.values(equipment).map((it) => it.rarity)));
  return (
    <svg viewBox="0 0 480 720" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
      <defs>
        <mask id="gear-body" maskUnits="userSpaceOnUse" x="0" y="0" width="480" height="720">
          <image href="/img/silhouette/front-filled.png" x="0" y="0" width="480" height="720" />
        </mask>
        {rarities.map((r) => (
          <linearGradient key={r} id={`gear-${r}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" style={{ stopColor: `color-mix(in srgb, var(--rar-${r}) 85%, #fff)` }} />
            <stop offset=".55" style={{ stopColor: `var(--rar-${r})` }} />
            <stop offset="1" style={{ stopColor: `color-mix(in srgb, var(--rar-${r}) 45%, #000)` }} />
          </linearGradient>
        ))}
        <pattern id="gear-weave" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <path d="M0 0v10" stroke="#000" strokeOpacity=".18" strokeWidth="3" />
        </pattern>
      </defs>
      <g mask="url(#gear-body)">
        {Object.keys(BODY_PARTS).filter(has).map((slot) => (
          <g key={slot} className={SHEEN_R.has(equipment[slot].rarity) ? "gear-shine" : undefined}>
            <path d={BODY_PARTS[slot]} style={{ fill: fill(slot) }} opacity=".92" />
            <path d={BODY_PARTS[slot]} fill="url(#gear-weave)" />
          </g>
        ))}
        {has("brust") && <path d="M150 300h180" stroke="#000" strokeOpacity=".45" strokeWidth="5" />}
        {has("beine") && <path d="M150 372h180" stroke="#000" strokeOpacity=".45" strokeWidth="6" />}
      </g>
      {has("schultern") && [[166, 162], [314, 162]].map(([cx, cy], i) => (
        <ellipse key={i} cx={cx} cy={cy} rx="40" ry="20" style={{ fill: fill("schultern") }} stroke="#000" strokeOpacity=".6" strokeWidth="3" />
      ))}
      {has("hals") && <>
        <path d="M218 128q22 48 44 0" fill="none" stroke="#3a2a14" strokeWidth="3" />
        <circle cx="240" cy="176" r="11" style={{ fill: fill("hals") }} stroke="#000" strokeWidth="2.5" />
      </>}
      {has("schmuck") && <circle cx="292" cy="362" r="10" style={{ fill: fill("schmuck") }} stroke="#000" strokeWidth="2.5" />}
      {has("ring") && <circle cx="340" cy="402" r="7" style={{ fill: fill("ring") }} stroke="#000" strokeWidth="2" />}
    </svg>
  );
}

export function HeroFigure({ color, equipment, aura, pose }: { color: string; equipment: Record<string, HeroItem>; aura?: { color: string; pulse: boolean } | null; pose?: string | null }) {
  const src = pose ? POSES[pose] ?? POSES.moench : "/img/silhouette/front-filled.png";
  const mask = { maskImage: `url(${src})`, WebkitMaskImage: `url(${src})`,
                 maskSize: "contain", WebkitMaskSize: "contain", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat",
                 maskPosition: "center", WebkitMaskPosition: "center" } as React.CSSProperties;
  return (
    <div className="relative mx-auto h-full w-full max-w-[170px]" aria-hidden="true">
      {aura && <div className={`absolute inset-x-[4%] inset-y-[2%] rounded-[50%] ${aura.pulse ? "wow-aura-pulse" : ""}`}
                    style={{ background: `radial-gradient(ellipse at center, color-mix(in srgb, ${aura.color} 55%, transparent), transparent 70%)`, opacity: aura.pulse ? undefined : 0.6 }} />}
      <div className="absolute inset-x-[6%] bottom-0 h-[9%] rounded-[50%]"
           style={{ background: `radial-gradient(ellipse at center, color-mix(in srgb, ${color} 55%, transparent), transparent 70%)` }} />
      <div className="absolute inset-x-0 bottom-[3%] top-0">
        <div className="wow-figure relative h-full w-full" style={{ ["--fig" as string]: `color-mix(in srgb, ${color} 70%, transparent)` }}>
          <div className="h-full w-full" style={{ ...mask, background: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 30%, #000) 95%)` }} />
          {!pose && <GearOverlay equipment={equipment} />}
        </div>
      </div>
    </div>
  );
}

// --- Spinnennetz der Attribute: jetzt vs. vor 30 Tagen ------------------------------------
export function AttributeRadar({ items, color }: { items: HeroAttribute[]; color: string }) {
  const size = 230, c = size / 2, r = 78;
  const n = items.length;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [c + Math.cos(a) * r * v, c + Math.sin(a) * r * v] as const;
  };
  const poly = (vals: number[]) => vals.map((v, i) => pt(i, v).join(",")).join(" ");
  const now = items.map((a) => (a.score ?? 0) / 100);
  const before = items.map((a) => ((a.score ?? 0) - (a.delta ?? 0)) / 100);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto w-full max-w-[260px]" role="img"
         aria-label={`Attribute: ${items.map((a) => `${a.label} ${a.score ?? "–"}`).join(", ")}`}>
      {[0.25, 0.5, 0.75, 1].map((f) => <polygon key={f} points={poly(Array(n).fill(f))} fill="none" stroke="#4b3a22" strokeWidth={f === 1 ? 1.2 : 0.7} />)}
      {items.map((_, i) => { const [x, y] = pt(i, 1); return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="#4b3a22" strokeWidth="0.7" />; })}
      <polygon points={poly(before)} fill="none" stroke="#9d9d9d" strokeWidth="1.2" strokeDasharray="3 3" />
      <polygon points={poly(now)} fill={`color-mix(in srgb, ${color} 30%, transparent)`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
      {now.map((v, i) => { const [x, y] = pt(i, v); return <circle key={i} cx={x} cy={y} r="2.8" fill={color} stroke="#000" strokeWidth=".8" />; })}
      {items.map((a, i) => {
        const [x, y] = pt(i, 1.24);
        return <text key={a.key} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize="10" fill={TIP_YELLOW}>
          {a.label}<tspan x={x} dy="11" fill="#efe3c8" fontWeight="700">{a.score ?? "–"}</tspan>
        </text>;
      })}
    </svg>
  );
}

// --- Chronik: Stufenverlauf + EP je Woche nach Quelle -------------------------------------
const SOURCES: [keyof Hero["progression"][number], string, string][] = [
  ["laufen", "Laufen", "#aad372"], ["rad", "Rad", "#1fa37a"], ["kraft", "Kraft", "#c69b6d"], ["alltag", "Alltag", "#3fc7eb"],
  ["erfolge", "Erfolge", "#ffd100"], ["ruhebonus", "Ausgeruht", "#3d7bd9"],
  ["buffs", "Buffs", "#ff7d0a"], ["fokus", "Fokus", "#f48cba"], ["talente", "Talente", "#a330c9"], ["auftraege", "Aufträge", "#e6cc80"],
  ["bosse", "Bosse", "#c41e3a"], ["instanzen", "Instanzen", "#0070dd"], ["taeglich", "Tagesaufgaben", "#9d9d9d"], ["event", "Events", "#ff8a3d"], ["duelle", "Duelle", "#a9b8d8"], ["erkundung", "Erkundung", "#d9c08a"], ["events", "Ereignisse", "#8f8fff"], ["gipfel", "Gipfel", "#6fd3e8"], ["ausruestung", "Ausrüstung", "#1eff00"], ["klasse", "Klasse", "#ffd100"],
];

export function HeroChronicle({ data }: { data: Hero }) {
  const prog = data.progression;
  if (prog.length < 2) return null;
  const W = 330, H = 160, L = 26, B = 20, T = 10;
  const lv = prog.map((p) => p.level);
  const lo = Math.floor(Math.min(...lv)), hi = Math.ceil(Math.max(...lv));
  const x = (i: number) => L + (i / (prog.length - 1)) * (W - L - 6);
  const y = (v: number) => T + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - T - B);
  const pts = prog.map((p, i) => [x(i), y(p.level)] as const);
  const line = linePath(pts, true);
  const ticks = Array.from({ length: 5 }, (_, k) => Math.round((k / 4) * (prog.length - 1)));
  const step = Math.max(5, Math.ceil((hi - lo) / 5 / 5) * 5);
  const grid = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, k) => Math.ceil(lo / step) * step + k * step).filter((v) => v <= hi);

  const recent = prog.slice(-12);
  const maxWeek = Math.max(1, ...recent.map((p) => SOURCES.reduce((s, [k]) => s + ((p[k] as number) || 0), 0)));
  const BW = 330, BH = 140;
  const slot = (BW - L) / recent.length;
  return (
    <Card>
      <CardTitle title="Chronik" sub={`Stufenverlauf seit ${dm(prog[0].week)} · EP je Woche nach Quelle (12 Wochen)`} />
      <div className="grid gap-5 @3xl:grid-cols-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Stufe von ${lv[0].toFixed(0)} auf ${lv.at(-1)!.toFixed(1)}`}>
          <defs>
            <linearGradient id="wow-lv" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#b36cf0" stopOpacity=".45" /><stop offset="1" stopColor="#b36cf0" stopOpacity="0" />
            </linearGradient>
          </defs>
          {grid.map((g) => <g key={g}>
            <line x1={L} x2={W - 6} y1={y(g)} y2={y(g)} stroke="#2c2216" />
            <text x={L - 6} y={y(g)} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="#a99c80">{g}</text>
          </g>)}
          <path d={`${line} L ${x(prog.length - 1)} ${H - B} L ${L} ${H - B} Z`} fill="url(#wow-lv)" />
          <path d={line} fill="none" stroke="#b36cf0" strokeWidth="2.4" />
          <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="4" fill={TIP_YELLOW} stroke="#000" />
          {ticks.map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#a99c80">{dm(prog[i].week)}</text>)}
        </svg>
        <div>
          <svg viewBox={`0 0 ${BW} ${BH}`} className="w-full" role="img" aria-label="EP je Woche nach Quelle">
            {recent.map((p, i) => {
              let acc = 0;
              return <g key={p.week}>
                <title>{`Woche ${dm(p.week)}: ${SOURCES.map(([k, l]) => `${l} ${de0((p[k] as number) || 0)}`).join(", ")}`}</title>
                {SOURCES.map(([k, , col]) => {
                  const v = (p[k] as number) || 0;
                  const h = (v / maxWeek) * (BH - B - 18);
                  acc += h;
                  return v > 0 ? <rect key={k} x={L + i * slot + slot * 0.15} width={slot * 0.7} y={BH - B - acc} height={h} fill={col} /> : null;
                })}
                {i % 3 === 0 && <text x={L + i * slot + slot / 2} y={BH - 6} textAnchor="middle" fontSize="10" fill="#a99c80">{dm(p.week)}</text>}
              </g>;
            })}
            <text x={L} y={10} fontSize="10" fill="#a99c80">max. {de0(maxWeek)} EP / Woche</text>
            <line x1={L} x2={BW} y1={BH - B} y2={BH - B} stroke="#4b3a22" />
          </svg>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
            {SOURCES.map(([k, label, col]) => <span key={k}><span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: col }} />{label}</span>)}
          </div>
        </div>
      </div>
    </Card>
  );
}

// --- Stufenaufstieg seit dem letzten Besuch ------------------------------------------------
export function LevelUpBanner({ level, title }: { level: number; title: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      const prev = Number(localStorage.getItem("milon.hero.level") || 0);
      localStorage.setItem("milon.hero.level", String(level));
      if (prev && level > prev) {
        setShow(true);
        play("levelup");
        const t = setTimeout(() => setShow(false), 5000);
        return () => clearTimeout(t);
      }
    } catch { /* ohne Speicher kein Banner */ }
  }, [level]);
  if (!show) return null;
  return (
    <div role="status" className="wow-banner pointer-events-none fixed left-1/2 top-20 z-50 rounded-lg border px-8 py-4 text-center"
         style={{ borderColor: "var(--wow-gold)", background: "radial-gradient(circle at 50% 0%, rgba(120,82,28,.9), rgba(12,9,6,.95))", boxShadow: "0 0 30px rgba(227,182,79,.5)" }}>
      <p className="font-display text-xs uppercase tracking-[.3em] text-muted">Stufenaufstieg</p>
      <p className="font-display text-4xl font-bold" style={{ color: TIP_YELLOW, textShadow: "0 0 18px rgba(255,209,0,.7)" }}>Stufe {level}</p>
      <p className="font-display text-sm" style={{ color: "var(--wow-gold-soft)" }}>&lt;{title}&gt;</p>
    </div>
  );
}
