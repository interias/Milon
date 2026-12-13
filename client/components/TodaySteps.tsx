"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type StepsToday } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import { de0 } from "@/lib/format";

// Schritte heute gegen das Tagesziel; lädt jede Minute neu (Garmin holt die heutigen Schritte alle ~15 min).
export function TodaySteps() {
  const [d, setD] = useState<StepsToday | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const load = () => api.stepsToday().then((v) => { setD(v); setError(false); }).catch(() => setError(true));
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);
  if (!d) {
    return <Card className="mb-4"><CardTitle title="Schritte heute" />
      <p className="text-xs text-muted" role="status">{error ? "Schritte konnten nicht geladen werden." : "Wird geladen …"}</p></Card>;
  }
  const share = Math.min(1, d.steps / d.goal);
  return (
    <Card className="mb-4">
      <CardTitle title="Schritte heute" sub={<>
        <p>Schritte der Uhr (Garmin) + Laufband-Schritte, die die Uhr nicht gezählt hat.</p>
        <p>Garmin kennt nur, was die Uhr ans Handy übertragen hat; Milon fragt tagsüber etwa alle 15 Minuten nach.</p>
        <p>{d.fetched_at ? `zuletzt abgeholt ${d.fetched_at} Uhr` : "heute noch nicht abgeholt"}</p>
      </>} />
      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <p><strong className="text-3xl">{de0(d.steps)}</strong> <span className="text-xs text-muted">/ {de0(d.goal)}</span></p>
        <p className="text-sm">{d.reached
          ? <strong className="text-accent">✓ Ziel erreicht</strong>
          : <>noch <strong>{de0(d.remaining)}</strong> <span className="text-xs text-muted">Schritte</span></>}</p>
        {d.streak > 0 && <p className="text-xs text-muted">Serie <strong className="text-ink">{d.streak} {d.streak === 1 ? "Tag" : "Tage"}</strong></p>}
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-line" role="img" aria-label={`${de0(d.steps)} von ${de0(d.goal)} Schritten`}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
        {d.yesterday != null && <span>gestern {de0(d.yesterday)}</span>}
        {d.avg7 != null && <span>Ø 7 Tage {de0(d.avg7)}</span>}
        {d.days7 > 0 && <span>Ziel an {d.goal_days7} von {d.days7} Tagen</span>}
        <Link href="/gesundheit" className="font-semibold text-accent">Verlauf →</Link>
      </div>
    </Card>
  );
}
