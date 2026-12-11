"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type LogSession } from "@/lib/api";
import { Card } from "@/components/ui";
import { dur } from "@/lib/format";
import { Info } from "@/components/Info";

// Einstieg auf der Kraft-Seite: laufendes Training fortsetzen oder ein neues starten.
export function TrainingEntry() {
  const [session, setSession] = useState<LogSession | null | undefined>(undefined);
  useEffect(() => { api.trainingSession().then((value) => setSession(value.session)).catch(() => setSession(null)); }, []);
  const running = session ? Math.round((Date.now() - new Date(session.started_at).getTime()) / 1000) : 0;
  const done = session ? session.state.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.done).length, 0) : 0;
  return <Card className={session ? "border-accent" : ""}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">{session ? `Training läuft: ${session.title}` : "Training"}{session === null && <Info>Milon-Programm, eigene Vorlage (z. B. Home-Gym) oder leer starten und Sätze loggen</Info>}</h2>
        {session && <p className="mt-1 text-xs text-muted">seit {dur(running)} · {done} Sätze abgehakt</p>}
      </div>
      <Link href="/kraft/training" className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white">{session ? "Weiter →" : "Training starten →"}</Link>
    </div>
  </Card>;
}
