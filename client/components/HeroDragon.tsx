"use client";

import type { Hero } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import { de, de0, dm } from "@/lib/format";

const rar = (loot: string) => `var(--rar-${loot})`;
const RARITY: Record<string, string> = { lila: "Epische Beute", orange: "Legendäre Beute", rot: "Artefakt-Beute" };

// --- Raid: Der Speckdrache — Lebensleiste = Fett bis 12 %, Schaden = Defizit, Phasen bestätigt die Taille ---------
export function HeroDragonCard({ data }: { data: Hero }) {
  const d = data.dragon;
  if (!d) return null;
  if (!d.available) return <Card><CardTitle title="Raid: Der Speckdrache" /><p className="text-xs text-muted">{d.reason}</p></Card>;
  const left = d.remaining;
  return <Card>
    <CardTitle title={<>🐉 Raid: Der Speckdrache</>} sub={<>
      <p>Seit Cut-Start {dm(d.start)}. Lebensleiste = Fett von {de(d.weight_start, 1)} kg bis {de(d.weight_goal, 1)} kg (12 % Körperfett, wenn deine fettfreie Masse bleibt).</p>
      <p className="mt-1">Schaden = dein Defizit (Verbrauch − Gegessenes) ÷ 7.700 kcal/kg — vorläufig. Eine Phase fällt erst, wenn eine Taillenmessung (Montag!) die Mitte deiner Körperfett-Spanne darunter zeigt. Dann gibt es EP und Beute.</p>
    </>} />
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <p className="font-display text-2xl font-bold" style={{ color: d.slain ? rar("rot") : "#ff6a5c" }}>
        {d.slain ? "Besiegt!" : `${de0(left * 100)} %`} <span className="text-sm font-normal text-muted">Leben</span></p>
      <p className="text-[12px] text-muted">{de(d.damage_kg, 1)} von {de(d.hp_kg, 1)} kg Schaden · {de0(d.deficit_kcal)} kcal</p>
    </div>
    <div className="relative mt-2 h-5 overflow-hidden rounded border border-black/60 bg-black/50" role="img"
      aria-label={`Speckdrache: ${de0(left * 100)} Prozent Leben`}>
      <div className="h-full transition-all" style={{ width: `${left * 100}%`, background: "linear-gradient(90deg,#7a0d0d,#c41e3a 60%,#ff6a5c)" }} />
      {d.phases.filter((p) => !p.final).map((p) => <span key={p.pct} title={`${p.pct} % · ${p.name}`}
        className="absolute top-0 h-full w-0.5" style={{ left: `${p.at_hp * 100}%`, background: p.defeated ? rar(p.loot) : "#ffd100" }} />)}
    </div>
    <ol className="mt-3 space-y-1.5">
      {d.phases.map((p, i) => {
        const wobbles = !p.defeated && left <= p.at_hp;
        return <li key={p.pct} className="flex items-start gap-2.5">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold"
            style={{ background: p.defeated ? rar(p.loot) : "#1a1510", color: p.defeated ? "#000" : "#9d9d9d", border: "1px solid #4b3a22" }}>{p.final ? "★" : i + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate text-[13px] font-semibold" style={{ color: p.defeated ? rar(p.loot) : "#cfc3a8" }}>{p.name}</p>
              <span className="shrink-0 text-[11px] tabular-nums text-muted">{p.pct} %</span>
            </div>
            <p className="text-[11px] text-muted">
              {p.defeated ? `Bestätigt am ${dm(p.defeated_on!)} · +${p.xp} EP + Beute`
                : wobbles ? "Wankt! Die nächste Taillenmessung kann die Phase bestätigen."
                : <>+{p.xp} EP · <span style={{ color: rar(p.loot) }}>{RARITY[p.loot] ?? "Beute"}</span></>}
            </p>
          </div>
        </li>;
      })}
    </ol>
    {d.last_waist && <p className="mt-2 text-[11px] text-muted">Letzte Taillenmessung: {dm(d.last_waist)}{d.bf_mid != null ? ` · Mitte ${de(d.bf_mid, 1)} %` : ""}</p>}
  </Card>;
}
