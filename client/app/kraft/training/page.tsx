"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type LogRecent, type LogSession, type TrainingTemplate, type TrainingTemplates } from "@/lib/api";
import { Card, PageTitle } from "@/components/ui";
import { Logger, TemplateEditor } from "@/components/StrengthLogger";
import { de0 } from "@/lib/format";

const when = (iso: string) => new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function Training() {
  const [session, setSession] = useState<LogSession | null | undefined>(undefined);
  const [recent, setRecent] = useState<LogRecent[]>([]);
  const [templates, setTemplates] = useState<TrainingTemplates | null>(null);
  const [editing, setEditing] = useState<Partial<TrainingTemplate> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTemplates = () => api.trainingTemplates().then(setTemplates).catch(() => setError("Vorlagen konnten nicht geladen werden."));
  const loadSession = () => api.trainingSession().then((value) => { setSession(value.session); setRecent(value.recent); })
    .catch(() => { setSession(null); setError("Training konnte nicht geladen werden."); });
  useEffect(() => {
    loadTemplates();
    loadSession().then(() => {
      // ?start=plan:ok aus der Karte „Nächstes Training“
      const origin = new URLSearchParams(window.location.search).get("start");
      if (origin) {
        window.history.replaceState(null, "", "/kraft/training");
        api.trainingSession().then((value) => { if (!value.session) start(origin === "leer" ? null : origin); });
      }
    });
  }, []);

  async function start(origin: string | null) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setSession(await api.trainingStart(origin));
      window.scrollTo({ top: 0 });
    } catch (e) { setError(e instanceof Error ? e.message : "Start fehlgeschlagen."); } finally { setBusy(false); }
  }
  async function sendToHevy(id: number) {
    try {
      const result = await api.trainingSendToHevy(id);
      setMessage(result.hevy_id ? "In Hevy gespeichert." : `Nicht gesendet: ${result.hevy_error}`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Senden fehlgeschlagen."); }
    loadSession();
  }
  function ended(result: LogSession | null) {
    setSession(null);
    if (result) {
      setMessage(result.hevy_id ? "Training gespeichert – auch in Hevy." : result.hevy_error
        ? `Training in Milon gespeichert. Hevy: ${result.hevy_error}` : "Training in Milon gespeichert.");
      if (result.template) loadTemplates();
    } else setMessage("Training verworfen.");
    loadSession();
  }

  if (session === undefined) return <><PageTitle title="Training" /><p className="text-sm text-muted" role="status">Wird geladen …</p></>;
  if (session) return <Logger session={session} onEnded={ended} />;

  return <>
    <PageTitle title="Training" sub="Krafttraining starten und loggen – wie in Hevy" />
    <p className="-mt-4 mb-4 text-xs"><Link href="/kraft" className="text-accent hover:underline">← Kraft</Link></p>
    {message && <p className="mb-4 rounded border border-line bg-surface-alt px-3 py-2 text-sm" role="status">{message}</p>}
    {error && <p className="mb-4 text-sm text-bad" role="alert">{error}</p>}

    <button type="button" disabled={busy} onClick={() => start(null)} className="mb-4 w-full rounded bg-accent px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">Leeres Training starten</button>

    <Card>
      <h2 className="text-sm font-semibold">Milon-Programme</h2>
      <p className="mt-1 text-xs text-muted">Mit den Gewichten aus „Nächstes Training“. Dieselben Programme stehen als Routinen in Hevy.</p>
      <div className="mt-2 divide-y divide-line">
        {(templates?.plans ?? []).map((plan) => <div key={plan.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{plan.name}{plan.dran && <span className="ml-1.5 rounded bg-accent px-1 text-[10px] text-white">dran</span>}</p>
            <p className="text-xs text-muted">{plan.sub} · {plan.exercises.length} Übungen · ~{plan.duration_min} min · diese Woche {plan.done}/{plan.per_week}</p>
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setEditing({ name: `${plan.name} (eigene)`, exercises: plan.exercises.map(({ weight_kg: _, ...ex }) => ex) })} className="rounded border border-line px-3 py-1.5 text-xs">Kopieren</button>
            <button type="button" disabled={busy} onClick={() => start(`plan:${plan.key}`)} className="rounded bg-accent px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">Starten</button>
          </div>
        </div>)}
        {!templates && <p className="py-2 text-sm text-muted" role="status">Wird geladen …</p>}
      </div>
    </Card>

    <Card className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Eigene Vorlagen</h2>
        <button type="button" onClick={() => setEditing({ name: "", exercises: [] })} className="rounded border border-accent px-3 py-1.5 text-xs font-semibold text-accent">+ Neue Vorlage</button>
      </div>
      <div className="mt-2 divide-y divide-line">
        {(templates?.own ?? []).map((tpl) => <div key={tpl.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{tpl.name}</p>
            <p className="truncate text-xs text-muted">{tpl.exercises.map((ex) => ex.name).join(" · ")}</p>
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setEditing(tpl)} className="rounded border border-line px-3 py-1.5 text-xs">Bearbeiten</button>
            <button type="button" disabled={busy} onClick={() => start(`tpl:${tpl.id}`)} className="rounded bg-accent px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">Starten</button>
          </div>
        </div>)}
        {templates && !templates.own.length && <p className="py-2 text-sm text-muted">Noch keine eigene Vorlage – z. B. fürs Home-Gym anlegen oder ein Milon-Programm kopieren.</p>}
      </div>
    </Card>

    {recent.length > 0 && <Card className="mt-4">
      <h2 className="text-sm font-semibold">Zuletzt in Milon geloggt</h2>
      <div className="mt-2 divide-y divide-line">
        {recent.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <p className="text-sm">{r.title}</p>
            <p className="text-xs text-muted tabular-nums">{when(r.started_at)} · {r.minutes} min · {r.exercises} Übungen · {r.sets} Sätze · {de0(r.volume_kg)} kg</p>
          </div>
          {r.hevy_id ? <span className="text-xs text-good">✓ in Hevy</span>
            : <button type="button" onClick={() => sendToHevy(r.id)} title={r.hevy_error ?? undefined} className="rounded border border-line px-3 py-1.5 text-xs">An Hevy senden</button>}
        </div>)}
      </div>
    </Card>}

    {editing && <TemplateEditor initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadTemplates(); }} />}
  </>;
}
