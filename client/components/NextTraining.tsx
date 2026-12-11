"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type NextTraining as Data, type PlanExercise } from "@/lib/api";
import { Card } from "@/components/ui";
import { de, dm } from "@/lib/format";
import { RuleEditor } from "@/components/StrengthRule";
import { Info } from "@/components/Info";

const ACTION: Record<PlanExercise["action"], [string, string]> = {
  increase: ["↑ schwerer", "border-good text-good"],
  hold: ["= halten", "border-line text-muted"],
  decrease: ["↓ leichter", "border-warn text-warn"],
  pause: ["↓ nach Pause", "border-warn text-warn"],
  start: ["Start", "border-accent text-accent"],
  new: ["neu", "border-accent text-accent"],
};
const rir = (rpe: number | null) => rpe == null ? "–" : de(10 - rpe, 0);
const kg = (value: number | null) => value == null ? "– kg" : `${de(value, value % 1 ? 1 : 0)} kg`;

function ExerciseRow({ ex, onChange }: { ex: PlanExercise; onChange: () => void }) {
  const warmup = ex.sets.filter((set) => set.type === "warmup");
  const work = ex.sets.filter((set) => set.type === "normal");
  const [label, tone] = ACTION[ex.action];
  const delta = ex.action === "increase" && ex.last ? ex.reason.match(/\+[\d,]+ kg/)?.[0] : null;
  return <div className="py-2.5">
    <div className="flex items-baseline justify-between gap-3">
      <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold"><span className="truncate">{ex.name}</span><Info>{ex.reason}</Info></p>
      <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${tone}`}>{delta ?? label}</span>
    </div>
    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
      <span className="font-display text-xl font-extrabold text-accent">{ex.bodyweight ? "Körpergewicht" : kg(ex.weight_kg)}</span>
      <span className="text-sm">Ziel {work.length} × {ex.rule.target_reps} Wdh.</span>
      <span className="text-xs text-muted">RIR {work.map((set) => rir(set.rpe)).join(" → ")}</span>
    </div>
    {warmup.length > 0 && <p className="mt-0.5 text-xs text-muted">Aufwärmen {warmup.map((set) => `${kg(set.weight_kg)} × ${set.reps}`).join(", ")}</p>}
    {ex.last && <p className="mt-1 text-xs tabular-nums">
      <span className="text-muted">Letztes Mal: </span>
      {ex.last.reps.map((reps, i) => <span key={i} className={reps >= ex.rule.target_reps ? "font-semibold text-good" : reps < ex.rule.min_reps ? "font-semibold text-warn" : ""}>{i > 0 && " / "}{reps}</span>)}
      <span className="text-muted"> Wdh. · {ex.last.hit} von {work.length} am Ziel</span>
    </p>}
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-accent">Regel{ex.rule.custom ? " (eigene)" : ""}</summary>
      <ul className="mt-2 list-disc space-y-0.5 pl-4 text-muted">{ex.rule.lines.map((line) => <li key={line}>{line}</li>)}</ul>
      <div className="mt-3"><RuleEditor rule={{ ...ex.rule, key: ex.key }} sets={work.length} onSaved={onChange} /></div>
    </details>
  </div>;
}

export function NextTraining() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    api.strengthPlan().then((value) => { if (active) setData(value); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [version]);
  const reload = () => setVersion((v) => v + 1);

  async function write() {
    setWriting(true);
    setMessage(null);
    try {
      await api.writeHevyRoutines();
      setMessage("In Hevy aktualisiert: Ordner „Milon“.");
    } catch (error) {
      setMessage(`Schreiben fehlgeschlagen${error instanceof Error ? `: ${error.message}` : "."}`);
    } finally {
      setWriting(false);
    }
  }

  if (!data) return <Card><h2 className="text-sm font-semibold">Nächstes Training</h2><p className="mt-2 text-sm text-muted" role="status">{failed ? "Plan konnte nicht geladen werden." : "Wird geladen …"}</p></Card>;
  const active = data.plans.find((plan) => plan.key === (tab ?? data.next ?? "ok")) ?? data.plans[0];
  // Übungen in Blöcke fassen: Supersatz-Partner stehen zusammen.
  const blocks: PlanExercise[][] = [];
  for (const ex of active.exercises) {
    const prev = blocks.at(-1);
    if (ex.superset != null && prev?.[0].superset === ex.superset) prev.push(ex);
    else blocks.push([ex]);
  }

  return <Card>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">Nächstes Training<Info>
          <p>Woche ab {dm(data.week_start)}: {data.plans.map((plan) => `${plan.name} ${plan.done}/${plan.per_week}`).join(" · ")}</p>
          <p className="mt-1">~{active.duration_min} min{active.last_date ? ` · zuletzt ${dm(active.last_date)}` : ""} · schaffen alle Sätze die Ziel-Wdh., wird es schwerer · RIR ist die Leitplanke (0 = Versagen erlaubt), zählt aber nicht für die Regel</p>
          <p className="mt-1">Wird nach jedem Hevy-Sync automatisch als Routinen „Milon OK“, „Milon UK“, „Milon Arme A“ und „Milon Arme B“ gesetzt.</p>
        </Info></h2>
      </div>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Trainingsplan">
        {data.plans.map((plan) => <button key={plan.key} type="button" role="tab" aria-selected={active.key === plan.key} onClick={() => setTab(plan.key)}
          className={`rounded border px-3 py-1.5 text-xs font-semibold ${active.key === plan.key ? "border-accent bg-accent text-white" : "border-line text-muted"}`}>
          {plan.name}{plan.key === data.next && <span className="ml-1.5 rounded-sm bg-white/90 px-1 text-[10px] text-accent">dran</span>}
        </button>)}
      </div>
    </div>
    <div className="mt-2 divide-y divide-line">
      {blocks.map((block) => block.length > 1
        ? <div key={block[0].key} className="py-1">
          <p className="pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-accent">Supersatz · {block[0].sets.filter((set) => set.type === "normal").length} Runden</p>
          <div className="border-l-2 border-accent-2 pl-3">{block.map((ex) => <ExerciseRow key={ex.key} ex={ex} onChange={reload} />)}</div>
        </div>
        : <ExerciseRow key={block[0].key} ex={block[0]} onChange={reload} />)}
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <Link href={`/kraft/training?start=plan:${active.key}`} className="rounded bg-accent px-3 py-2 text-sm font-semibold text-white">{active.name} in Milon starten</Link>
      <button type="button" onClick={write} disabled={writing} className="rounded border border-line px-3 py-2 text-sm disabled:opacity-60">{writing ? "Schreibe …" : "Jetzt nach Hevy schreiben"}</button>
      {message && <p className="text-xs text-muted" role="status">{message}</p>}
    </div>
  </Card>;
}
