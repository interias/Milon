"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, type CutChain, type CutChainDay, type CutCockpit as Cockpit, type CutWeighed, type WeighComment } from "@/lib/api";
import { Card, CardTitle, More } from "@/components/ui";
import { de, de0, dm } from "@/lib/format";
import { Info } from "@/components/Info";

const DOT: Record<CutChainDay["state"], string> = {
  hit: "bg-accent", miss: "bg-bad/40", pause: "bg-sick", open: "border border-line bg-surface",
};
const DOT_LABEL: Record<CutChainDay["state"], string> = { hit: "geschafft", miss: "verpasst", pause: "Pause", open: "offen" };

function Chain({ chain }: { chain: CutChain }) {
  const tip = `${chain.label} ${chain.goal} · ${chain.days ? `${chain.hits}/${chain.days} Tage` : "ab morgen"}${chain.best > chain.streak ? ` · Rekord ${chain.best}` : ""}`;
  return <div className="min-w-0 rounded-card border border-line px-2 py-1.5" title={tip}>
    <p className="truncate text-[11px] text-muted">{chain.label}</p>
    <p className="font-display text-xl font-extrabold tabular-nums leading-tight">{chain.streak > 0 ? "🔥" : ""}{chain.streak}</p>
    <div className="mt-1 flex gap-[2px]" aria-label={`${chain.label}: letzte Tage`}>
      {chain.history.slice(-7).map((d) => <span key={d.date} title={`${dm(d.date)} · ${DOT_LABEL[d.state]}`}
        className={`h-1.5 min-w-0 flex-1 rounded-sm ${DOT[d.state]}`} />)}
    </div>
  </div>;
}

function Butter({ count }: { count: number }) {
  const whole = Math.floor(count);
  const shown = Math.min(whole, 24);
  return <span aria-label={`${de(count, 1)} Pakete Butter`} className="text-base leading-none">
    {"🧈".repeat(shown)}{whole > shown ? <span className="ml-1 text-xs text-muted">+{whole - shown}</span> : null}
  </span>;
}

const signed = (v: number, unit: string) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${de(Math.abs(v), 1)} ${unit}`;

function Tile({ label, value, sub, tip, bad }: { label: string; value: string; sub: string; tip?: string; bad?: boolean }) {
  return <div className={`min-w-0 rounded-card border px-3 py-2 ${bad ? "border-bad/40 bg-bad/10" : "border-line"}`} title={tip}>
    <p className="text-xs text-muted">{label}</p>
    <p className={`font-display text-xl font-extrabold leading-tight tabular-nums ${bad ? "text-bad" : ""}`}>{value}</p>
    <p className="text-xs text-muted">{sub}</p>
  </div>;
}

/** Die vier Kernzahlen: Defizit, daraus gerechnetes Fett, Waage, Kraft. */
function KeyFigures({ c }: { c: Extract<Cockpit, { active: true }> }) {
  const w = c.weighed;
  const g = c.strength;
  return <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
    <Tile label="Defizit" value={`${de(c.deficit_kcal / 1000, 1)} kkcal`}
      sub={c.deficit_days ? `Ø ${de0(c.deficit_kcal / c.deficit_days)} kcal am Tag` : "ab morgen"}
      tip={`${de0(c.deficit_kcal)} kcal in ${c.deficit_days} abgeschlossenen Tagen seit ${dm(c.start)}`} />
    <Tile label="Fett, gerechnet" value={signed(-c.fat_kg, "kg")} sub={`${de(c.butter, 1)} Pakete Butter`}
      tip="Aus dem Defizit: 1 kg Fett ≈ 7.700 kcal, ein Paket Butter ≈ 1.850 kcal" />
    {w.available
      ? <Tile label="Waage" value={signed(-(w.kg ?? 0), "kg")} sub={w.water_phase ? "inkl. Wasser" : "Wochenmittel"}
          tip={`${de(w.base_mean!, 2)} kg (Woche vor dem Cut) → ${de(w.cur_mean!, 2)} kg (Cut-Woche ${w.week}${w.cur_running ? ", läuft" : ""})`} />
      : <Tile label="Waage" value={c.weight_lost != null ? signed(-c.weight_lost, "kg") : "–"} sub="Trend" tip={w.reason} />}
    <Tile label="🛡️ Kraftwächter" value={g.available && g.weeks_since && g.delta_pct != null ? signed(g.delta_pct, "%") : "–"} bad={g.warn}
      sub={!g.available || !g.weeks_since ? "noch kein Vergleich" : g.warn ? "Kraft sinkt" : (g.delta_pct ?? 0) < 0 ? "noch im Rahmen" : "Kraft gehalten"} tip={g.text ?? g.reason} />
  </div>;
}

/** Ein Satz: passen Rechnung und Waage zusammen? In der Wasserphase bewusst ohne Prozentzahl. */
function ScaleCheck({ w }: { w: CutWeighed }) {
  if (!w.available) return <p className="mt-2 text-xs text-muted">{w.reason}</p>;
  if (w.water_phase) return <p className="mt-2 text-xs text-muted">{w.note} Ob Rechnung und Waage zusammenpassen, zeigt sich in der Woche ab {dm(w.compare_from!)}</p>;
  return <p className="mt-2 text-xs text-muted">{w.ratio != null && <span title={`Gleiche Spanne: ${de0(w.span_deficit_kcal ?? 0)} kcal Defizit in ${w.span_days} Tagen`}>
    <strong className="text-ink">Von 1 kg gerechnetem Fett zeigt die Waage {de(w.ratio, 1)} kg.</strong> </span>}{w.note}</p>;
}

function WeekTable({ w }: { w: CutWeighed }) {
  return <div className="mt-3">
    <p className="text-xs font-semibold text-muted">Wochenmittel der Waage <span className="font-normal">(je 7 Tage ab Cut-Start, zählt ab {w.min_days} Wiegungen)</span></p>
    <table className="mt-1 w-full text-sm tabular-nums">
      <tbody className="divide-y divide-line">
        {w.blocks.map((b) => <tr key={b.week} className={b.valid ? "" : "text-muted"}>
          <td className="py-1 pr-2">{b.week === 0 ? "Vor dem Cut" : `Woche ${b.week}`}{b.running ? " · läuft" : ""}</td>
          <td className="py-1 pr-2 text-xs text-muted">{dm(b.from)}–{dm(b.to)}</td>
          <td className="py-1 pr-2 text-right">{b.mean != null ? `${de(b.mean, 2)} kg` : "–"}</td>
          <td className="py-1 pr-2 text-right text-xs">{b.delta != null ? `${b.delta > 0 ? "+" : b.delta < 0 ? "−" : "±"}${de(Math.abs(b.delta), 2)}` : ""}</td>
          <td className="py-1 text-right text-xs text-muted">{b.n}×</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function Maintenance({ days, onChange }: { days: string[]; onChange: () => void }) {
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  async function toggle(value: string, on: boolean) {
    setBusy(true);
    try { await api.cutMaintenance(value, on); setDay(""); onChange(); } finally { setBusy(false); }
  }
  return <div className="mt-3 text-xs">
    <p className="text-muted">Erhaltungstage <span className="text-muted/80">— geplant auf Erhalt essen; pausiert die Kalorien-Serie.</span></p>
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {days.map((d) => <span key={d} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1">
        {dm(d)}<button type="button" disabled={busy} onClick={() => void toggle(d, false)} aria-label={`Erhaltungstag ${dm(d)} entfernen`} className="text-muted hover:text-bad">×</button>
      </span>)}
      <input type="date" value={day} min={new Date().toLocaleDateString("sv-SE")} onChange={(e) => setDay(e.target.value)}
        aria-label="Erhaltungstag wählen" className="rounded border border-line bg-surface px-2 py-1 text-base sm:text-xs" />
      <button type="button" disabled={!day || busy} onClick={() => void toggle(day, true)}
        className="rounded border border-accent px-2 py-1 font-semibold text-accent disabled:opacity-40">Planen</button>
    </div>
  </div>;
}

/** Kurzkommentar zur heutigen Wiegung (Wasser vs. Fett, Plateau, Tiefstwert); nichts, solange nicht gewogen. */
export function WeighNote({ revision = 0 }: { revision?: number }) {
  const [c, setC] = useState<WeighComment | null>(null);
  useEffect(() => { api.weighComment().then(setC).catch(() => setC(null)); }, [revision]);
  if (!c?.lines.length) return null;
  return <section aria-label="Kommentar zur Wiegung" className="mb-4 rounded-card border border-accent/15 bg-accent/5 px-4 py-3 text-sm">
    <p className="font-semibold">Heute {de(c.weight, 1)} kg</p>
    {c.lines.map((line) => <p key={line} className="mt-1 text-muted">{line}</p>)}
  </section>;
}

export function CutCockpit({ revision = 0 }: { revision?: number }) {
  const [c, setC] = useState<Cockpit | null>(null);
  const load = useCallback(() => { api.cut().then(setC).catch(() => setC(null)); }, []);
  useEffect(load, [load, revision]);
  if (!c || !c.active) return null;
  const share = Math.min(1, c.day / c.days_total);
  const next = c.prognosis[0];
  const chains = [c.chains.protein, c.chains.steps, c.chains.kcal, c.chains.sleep].filter(Boolean);
  return <Card className="min-w-0">
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm tabular-nums">
      <span className="font-display font-semibold">Cut</span>
      <strong className="font-display text-lg">Tag {c.day}<span className="text-xs font-normal text-muted">/{c.days_total}</span></strong>
      <Info label="Infos zum Cut"><p className="font-semibold text-ink">{c.phase.name}</p>
      <p>Seit {dm(c.start)}: Defizit = Verbrauch des Tages − Gegessenes (Verbrauchsmodell), nur abgeschlossene Tage. 1 kg Fett ≈ 7.700 kcal, ein Paket Butter (250 g) ≈ 1.850 kcal.</p>
      <p className="mt-1">Gewogen: Mittel der Wiegungen je 7 Tage ab Cut-Start gegen die 7 Tage davor, nicht nur Fett, auch Wasser. Der Vergleich mit der Rechnung startet in Cut-Woche 3 und nimmt das Defizit derselben Spanne (Wochenmitte zu Wochenmitte). Bleibt die Waage unter 70 % der Rechnung, steckt vermutlich mehr im Essen als erfasst.</p>
      <p className="mt-1">Prognose: Gewicht beim Meilenstein (fettfreie Masse aus der letzten Taillenmessung bleibt) ÷ {c.rate_source === "gemessen" ? "dein gemessenes Tempo der letzten 4 Wochen" : "das geplante Tempo (dein gemessenes fehlt noch: 10 Wiegungen über 14 Tage)"}.</p>
      <p className="mt-1">Serien: Krankheitstage pausieren alle, Erhaltungstage die Kalorien-Serie. Kalorien zählen erst, wenn der Tag vorbei ist.</p>
    </Info>
    </p>
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line" role="img" aria-label={`Tag ${c.day} von ${c.days_total}`}>
      <div className="h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
    </div>
    <KeyFigures c={c} />
    {c.butter >= 1 && <p className="mt-2"><Butter count={c.butter} /></p>}
    <ScaleCheck w={c.weighed} />
    {c.strength.available && c.strength.warn && <p className="mt-2 text-sm text-bad">{c.strength.text}</p>}
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {chains.map((ch) => <span key={ch.label} title={`${ch.label} ${ch.goal}: Tage in Folge`}><span className="text-muted">{ch.label}</span> <strong className="tabular-nums">{ch.streak > 0 ? "🔥" : ""}{ch.streak}</strong></span>)}
    </p>
    {next && <p className="mt-1 text-sm"><span className="text-muted">Nächster Meilenstein</span> <strong>{next.pct} % Körperfett</strong> <span className="text-muted">≈ {dm(next.mid)}</span></p>}

    {c.hunger.tips.length > 0 && <div className="mt-3 rounded-card bg-warn/10 px-3 py-2 text-sm">
      <p className="font-semibold">Hunger-Check (7 Tage{c.hunger.hunger_avg != null ? `, Ø ${de(c.hunger.hunger_avg, 1)}/5` : ""})</p>
      {c.hunger.tips.map((t) => <p key={t} className="mt-1 text-muted">{t}</p>)}
    </div>}

    <More label="Serien, Prognose & mehr">
    <div className="mt-3 grid grid-cols-4 gap-1.5">
      <Chain chain={c.chains.protein} /><Chain chain={c.chains.steps} /><Chain chain={c.chains.kcal} />
      {c.chains.sleep && <Chain chain={c.chains.sleep} />}
    </div>

      <p className="mt-2 text-[11px] text-muted">Serien (letzte 7 Tage als Striche): Protein, 10.000 Schritte, Kalorien im Korridor ±5 % (mit Defizit-Ziel: Defizit ± 100 kcal, dazu ±5 %), Schlaf ≥ 7 h.</p>

      {c.weight_now != null && <p className="mt-3 text-xs"><span className="text-muted">Gewichtstrend</span> {de(c.weight_now, 1)} kg{c.weight_lost != null && ` (${signed(-c.weight_lost, "kg")})`} <span className="text-muted">· Cut bis {dm(c.end)}{c.maintenance_today ? " · heute Erhaltungstag" : ""}</span></p>}
      <WeekTable w={c.weighed} />

      {c.prognosis.length > 0 && <div className="mt-3">
        <p className="text-xs font-semibold text-muted">Wann ist es so weit? <span className="font-normal">({c.rate_source === "gemessen" ? "dein Tempo" : "nach Plan"} {de(c.rate_kg_per_week, 2)} kg/Woche)</span></p>
        <ul className="mt-1 divide-y divide-line text-sm">
          {c.prognosis.map((m) => <li key={m.pct} className="flex items-baseline gap-3 py-1.5">
            <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{m.pct} %</span>
            <span className="min-w-0 flex-1 truncate">{m.title}</span>
            <span className="shrink-0 tabular-nums text-muted" title={m.from === m.to ? undefined : `Spanne ${dm(m.from)}–${dm(m.to)}`}>≈ {dm(m.mid)}</span>
          </li>)}
        </ul>
      </div>}

      {c.strength.available && !c.strength.warn && <p className="mt-3 rounded-card bg-accent/5 px-3 py-2 text-sm text-muted">
        <span className="font-semibold">🛡 Kraftwächter:</span> {c.strength.text}
      </p>}

      <Maintenance days={c.maintenance_days} onChange={load} />

      <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs">
        <Link href="/koerper" className="text-accent underline underline-offset-4">Meilensteine →</Link>
        <Link href="/heldenreise#ab-drache" className="text-accent underline underline-offset-4">🐉 Speckdrache →</Link>
        <Link href="/koerper/fotos" className="text-accent underline underline-offset-4">Vorher/Nachher →</Link>
      </div>
    </More>
  </Card>;
}

/** Kraftwächter allein (Kraft-Seite): nur während eines Cuts und nur mit Warnung oder Vergleich. */
export function StrengthGuard() {
  const [c, setC] = useState<Cockpit | null>(null);
  useEffect(() => { api.cut().then(setC).catch(() => setC(null)); }, []);
  if (!c?.active || !c.strength.available || !c.strength.weeks_since) return null;
  return <p className={`mb-4 rounded-card px-4 py-3 text-sm ${c.strength.warn ? "border border-bad/40 bg-bad/10 text-bad" : "border border-line bg-surface text-muted"}`}>
    <span className="font-semibold">🛡 Kraftwächter (Cut):</span> {c.strength.text}
  </p>;
}
