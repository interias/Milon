"use client";

import type { StrengthIndex } from "@/lib/api";
import { RunAnalysisDialog } from "@/components/RunAnalysisDialog";
import { de } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const mon = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const signed = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${de(Math.abs(v), d)}`;

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return <section className="flex gap-3">
    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-white">{n}</span>
    <div className="min-w-0 flex-1 space-y-1.5"><h3 className="text-sm font-semibold">{title}</h3>{children}</div>
  </section>;
}

/** Herleitung des Gesamtstärke-Index mit den echten Zahlen des letzten Monatsschritts. */
export function StrengthIndexDerivation({ index, period, onClose }: { index: StrengthIndex; period: string; onClose: () => void }) {
  const d = index.derivation;
  const link = d?.last_link;
  const chain = d?.chain ?? [];
  const last = chain.at(-1), prev = chain.at(-2);
  const base = chain.find((c) => c.month === d?.base_month);
  const down = Math.round((1 - 1 / (1 + (d?.clip_pct ?? 28) / 100)) * 100);
  return <RunAnalysisDialog title="So wird die Gesamtstärke berechnet" onClose={onClose}>
    <div className="space-y-5 text-sm">
      <p className="text-muted">Bild dazu: ein Korb aus deinen Übungen. Jeden Monat wird geschaut, ob der Korb schwerer geworden ist — aber nur mit Übungen,
        die in beiden Monaten drin waren. Die Monatsschritte werden aneinandergehängt wie Kettenglieder, ab dem Start bei 100.</p>

      <Step n={1} title="Geschätztes Maximum (e1RM) je Satz">
        <p className="rounded bg-surface-alt px-2 py-1 font-mono text-xs">e1RM = Gewicht × (1 + min(Wdh. + RIR, {d?.rep_cap ?? 12}) / 30)</p>
        <p className="text-muted">RIR = Wiederholungen in Reserve = 10 − RPE, höchstens {d?.rir_max ?? 3}; ohne RPE kein RIR. Je Übung und Monat zählt der beste Satz.
          Beispiel: 80 kg × 8 Wdh. bei RPE 9 → 80 × (1 + 9/30) = 104 kg.</p>
      </Step>

      <Step n={2} title="Welche Übungen zählen?">
        <p className="text-muted">Alle Übungen mit mindestens 3 Trainingstagen ({d?.eligible ?? "–"} bei dir). Ein Monatsschritt nutzt nur Übungen, die in <b className="text-ink">beiden</b> Monaten
          trainiert wurden (mindestens 3) — so stört ein Programmwechsel nicht.</p>
      </Step>

      <Step n={3} title="Ein Monatsschritt = gewichteter Schnitt der Veränderungen">
        <p className="text-muted">Jede Muskelgruppe bekommt das gleiche Gewicht, innerhalb der Gruppe teilen sich die Übungen ihr Gewicht. So zählen fünf Schulterübungen nicht fünfmal.
          Eine einzelne Veränderung ist auf +{d?.clip_pct ?? 28} % bzw. −{down} % gedeckelt (Ausreißer, Gerätewechsel). Gemittelt wird geometrisch (über Logarithmen), also wie Zinsen.</p>
        {link && !link.skipped && link.rows.length > 0 && <div className="mt-2 rounded-card border border-line p-2">
          <p className="mb-1.5 text-xs font-semibold">Dein letzter Schritt: {mon(link.from)} → {mon(link.to)} ({link.rows.length} Übungen, {link.groups} Gruppen)</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] text-xs tabular-nums">
              <thead><tr className="text-left text-muted"><th className="py-1 font-normal">Übung</th><th className="font-normal">Gruppe</th>
                <th className="text-right font-normal">Gewicht</th><th className="text-right font-normal">e1RM</th><th className="text-right font-normal">Δ</th><th className="text-right font-normal">Beitrag</th></tr></thead>
              <tbody>{link.rows.map((r) => <tr key={r.exercise} className="border-t border-line">
                <td className="max-w-[10rem] truncate py-1" title={r.exercise}>{r.exercise.split(" (")[0]}</td>
                <td className="text-muted">{r.muscle}</td>
                <td className="text-right">{de(r.weight * 100, 1)} %</td>
                <td className="whitespace-nowrap text-right">{de(r.e1rm_from, 1)} → {de(r.e1rm_to, 1)}{r.with_rir ? "" : "*"}</td>
                <td className={`text-right ${r.change_pct > 0 ? "text-good" : r.change_pct < 0 ? "text-bad" : "text-muted"}`}>{signed(r.change_pct)} %{r.clipped ? " ⛔" : ""}</td>
                <td className="text-right font-semibold">{signed(r.contrib_pct, 2)}</td>
              </tr>)}</tbody>
              <tfoot><tr className="border-t-2 border-line font-semibold"><td colSpan={5} className="py-1">Faktor des Monats</td><td className="text-right">{signed(link.factor_pct, 2)} %</td></tr></tfoot>
            </table>
          </div>
          <p className="mt-1 text-[11px] text-muted">Beitrag = Gewicht × Veränderung (in Log-Punkten ≈ %). {link.rows.some((r) => !r.with_rir) && "* ohne RIR, weil ein Monat kaum RPE hatte. "}
            {link.rows.some((r) => r.clipped) && "⛔ auf die Obergrenze gedeckelt."}</p>
        </div>}
      </Step>

      <Step n={4} title="Kette: Start = 100, jeder Monat = Vormonat × Faktor">
        {last && prev && link && !link.skipped && <p className="rounded bg-surface-alt px-2 py-1 font-mono text-xs">{mon(prev.month)} {de(prev.raw, 1)} × (1 {link.factor_pct < 0 ? "−" : "+"} {de(Math.abs(link.factor_pct), 2)} %) = {mon(last.month)} {de(last.raw, 1)}</p>}
        <details>
          <summary className="cursor-pointer text-xs text-accent">Ganze Kette ({chain.length} Monate)</summary>
          <div className="mt-1 flex flex-wrap gap-1 text-[11px] tabular-nums">
            {chain.map((c) => <span key={c.month} className="rounded border border-line px-1.5 py-0.5"><span className="text-muted">{mon(c.month)}</span> {de(c.raw, 1)}</span>)}
          </div>
        </details>
      </Step>

      <Step n={5} title="Angezeigte Zahl und Veränderung">
        <p className="text-muted">Die große Zahl ist der Mittelwert aus diesem und dem letzten Monat (ein angefangener Monat springt sonst stark):</p>
        {last && prev && <p className="rounded bg-surface-alt px-2 py-1 font-mono text-xs">({de(prev.raw, 1)} + {de(last.raw, 1)}) ÷ 2 = {de(last.shown, 1)} ≈ <b>{de(index.value, 0)}</b></p>}
        {base && last && <p className="text-muted">Veränderung {period === "all" ? "seit Start" : period.toUpperCase()}: gegen {mon(base.month)} ({de(base.shown, 1)}) → {de(last.shown, 1)} / {de(base.shown, 1)} − 1 = <b className="text-ink">{signed(index.window_delta_pct)} %</b>.
          Ab ±3 % heißt es „steigt“ bzw. „fällt“.</p>}
      </Step>

      <Step n={6} title="Die Wochenkurve">
        <p className="text-muted">Sie zeigt nur die Bewegung innerhalb der Monate: Jede Woche wird direkt mit ihrem Monat verglichen (nicht Woche an Woche gekettet, das würde mit der Zeit wegdriften)
          und dann geglättet. Die große Zahl und das Δ kommen immer aus der Monatskette oben.</p>
      </Step>

      <p className="text-[11px] text-muted">Bewusst nicht im Index: Volumen (Sätze, Tonnage) — das steht in „Wochenvolumen“. Der Index misst nur, ob dein Maximum wächst.</p>
    </div>
  </RunAnalysisDialog>;
}
