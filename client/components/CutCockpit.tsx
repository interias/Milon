"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, type CutChain, type CutChainDay, type CutCockpit as Cockpit, type WeighComment } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import { de, de0, dm } from "@/lib/format";

const DOT: Record<CutChainDay["state"], string> = {
  hit: "bg-accent", miss: "bg-bad/40", pause: "bg-sick", open: "border border-line bg-surface",
};
const DOT_LABEL: Record<CutChainDay["state"], string> = { hit: "geschafft", miss: "verpasst", pause: "Pause", open: "offen" };

function Chain({ chain }: { chain: CutChain }) {
  return <div className="min-w-0 rounded-card border border-line px-2 py-2 sm:px-3">
    <p className="text-xs text-muted">{chain.label} <span className="whitespace-nowrap">{chain.goal}</span></p>
    <p className="mt-0.5 font-display text-2xl font-extrabold tabular-nums">{chain.streak > 0 ? "🔥 " : ""}{chain.streak}
      <span className="ml-1 text-xs font-normal text-muted">{chain.streak === 1 ? "Tag" : "Tage"}</span></p>
    <div className="mt-1.5 flex flex-wrap gap-[3px]" aria-label={`${chain.label}: letzte Tage`}>
      {chain.history.slice(-14).map((d) => <span key={d.date} title={`${dm(d.date)} · ${DOT_LABEL[d.state]}`}
        className={`h-2.5 w-2.5 rounded-sm ${DOT[d.state]}`} />)}
    </div>
    <p className="mt-1 text-[11px] text-muted">{chain.days ? `${chain.hits}/${chain.days} Tage` : "ab morgen"}
      {chain.best > chain.streak ? <span className="block sm:inline">{` · Rekord ${chain.best}`}</span> : null}</p>
  </div>;
}

function Butter({ count }: { count: number }) {
  const whole = Math.floor(count);
  const shown = Math.min(whole, 24);
  return <span aria-label={`${de(count, 1)} Pakete Butter`} className="text-base leading-none">
    {"🧈".repeat(shown)}{whole > shown ? <span className="ml-1 text-xs text-muted">+{whole - shown}</span> : null}
  </span>;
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
  return <Card className="mb-4 min-w-0">
    <CardTitle title={<>Cut-Cockpit <span className="ml-1 rounded bg-accent/10 px-1.5 py-0.5 text-xs font-medium text-accent">{c.phase.name}</span></>} sub={<>
      <p>Seit {dm(c.start)}: Defizit = Verbrauch des Tages − Gegessenes (Verbrauchsmodell), nur abgeschlossene Tage. 1 kg Fett ≈ 7.700 kcal, ein Paket Butter (250 g) ≈ 1.850 kcal.</p>
      <p className="mt-1">Prognose: Gewicht beim Meilenstein (fettfreie Masse aus der letzten Taillenmessung bleibt) ÷ {c.rate_source === "gemessen" ? "dein gemessenes Tempo der letzten 4 Wochen" : "das geplante Tempo (dein gemessenes fehlt noch: 10 Wiegungen über 14 Tage)"}.</p>
      <p className="mt-1">Serien: Krankheitstage pausieren alle, Erhaltungstage die Kalorien-Serie. Kalorien zählen erst, wenn der Tag vorbei ist.</p>
    </>} />

    {c.reminders.length > 0 && <div className="mb-3 space-y-2">
      {c.reminders.map((r) => <Link key={r.key} href={r.href} className="flex items-start justify-between gap-3 rounded-card border border-warn/40 bg-warn/10 px-3 py-2 text-sm hover:border-warn">
        <span><span className="font-semibold">📏 {r.title}</span><span className="block text-xs text-muted">{r.text}</span></span>
        <span className="text-accent">→</span>
      </Link>)}
    </div>}

    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <p className="font-display text-3xl font-extrabold">Tag {c.day} <span className="text-base font-normal text-muted">von {c.days_total}</span></p>
      <p className="text-xs text-muted">bis {dm(c.end)}{c.maintenance_today ? " · heute Erhaltungstag" : ""}</p>
    </div>
    <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" role="img" aria-label={`Tag ${c.day} von ${c.days_total}`}>
      <div className="h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
    </div>

    <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
      <div><p className="text-xs text-muted">Gewicht (Trend)</p>
        <p className="text-lg font-semibold">{c.weight_lost != null ? `${c.weight_lost > 0 ? "−" : c.weight_lost < 0 ? "+" : "±"}${de(Math.abs(c.weight_lost), 1)} kg` : "–"}</p>
        <p className="text-[11px] text-muted">{c.weight_now != null ? `jetzt ${de(c.weight_now, 1)} kg` : ""}</p></div>
      <div><p className="text-xs text-muted">Fett verbrannt (Defizit)</p>
        <p className="text-lg font-semibold">{de(c.fat_kg, 1)} kg</p>
        <p className="text-[11px] text-muted">{de0(c.deficit_kcal)} kcal in {c.deficit_days} Tagen</p></div>
      <div className="col-span-2 sm:col-span-1"><p className="text-xs text-muted">= Butter</p>
        <p className="text-lg font-semibold">{de(c.butter, 1)} Pakete</p>
        {c.butter >= 1 ? <Butter count={c.butter} /> : <p className="text-[11px] text-muted">das erste Paket kommt bald</p>}</div>
    </div>

    {c.prognosis.length > 0 && <div className="mt-4">
      <p className="text-xs font-semibold text-muted">Wann ist es so weit? <span className="font-normal">({c.rate_source === "gemessen" ? "dein Tempo" : "nach Plan"} {de(c.rate_kg_per_week, 2)} kg/Woche)</span></p>
      <ul className="mt-1 divide-y divide-line text-sm">
        {c.prognosis.map((m) => <li key={m.pct} className="flex items-baseline gap-3 py-1.5">
          <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{m.pct} %</span>
          <span className="min-w-0 flex-1 truncate">{m.title}</span>
          <span className="shrink-0 tabular-nums text-muted">{m.from === m.to ? dm(m.from) : `${dm(m.from)}–${dm(m.to)}`}</span>
        </li>)}
      </ul>
    </div>}

    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Chain chain={c.chains.protein} /><Chain chain={c.chains.steps} /><Chain chain={c.chains.kcal} />
      {c.chains.lights && <Chain chain={c.chains.lights} />}
    </div>

    {c.strength.available && <p className={`mt-3 rounded-card px-3 py-2 text-sm ${c.strength.warn ? "border border-bad/40 bg-bad/10 text-bad" : "bg-accent/5 text-muted"}`}>
      <span className="font-semibold">🛡 Kraftwächter:</span> {c.strength.text}
    </p>}

    {c.hunger.tips.length > 0 && <div className="mt-3 rounded-card bg-warn/10 px-3 py-2 text-sm">
      <p className="font-semibold">Hunger-Check (7 Tage{c.hunger.hunger_avg != null ? `, Ø ${de(c.hunger.hunger_avg, 1)}/5` : ""})</p>
      {c.hunger.tips.map((t) => <p key={t} className="mt-1 text-muted">{t}</p>)}
    </div>}

    <Maintenance days={c.maintenance_days} onChange={load} />

    <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs">
      <Link href="/koerper" className="text-accent underline underline-offset-4">Meilensteine →</Link>
      <Link href="/heldenreise#abenteuer" className="text-accent underline underline-offset-4">🐉 Speckdrache →</Link>
      <Link href="/fortschritt" className="text-accent underline underline-offset-4">Vorher/Nachher →</Link>
    </div>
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
