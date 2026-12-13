"use client";

import { useEffect, useState } from "react";
import { CHECKINS_CHANGED } from "@/components/CheckIn";

type Entry = {
  day: string; energy: number | null; training_effort: number | null; note: string | null;
  session_kind: string | null; session_external_id: string | null; hunger: number | null; extra_food: number | null;
};
const BASE = process.env.NEXT_PUBLIC_API_URL || "/api";
const HUNGER = [{ value: 1, label: "Kaum" }, { value: 3, label: "Normal" }, { value: 5, label: "Stark" }];
const EXTRA = [{ value: 0, label: "Nein" }, { value: 1, label: "Etwas" }, { value: 2, label: "Viel" }];

async function load(): Promise<{ day: string; entry: Entry | null }> {
  const r = await fetch(`${BASE}/checkins?days=2`, { cache: "no-store" });
  if (!r.ok) throw new Error("Check-in konnte nicht geladen werden.");
  const data = await r.json() as { today: string; entries: Entry[] };
  const day = new Date(Date.parse(`${data.today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return { day, entry: data.entries.find((e) => e.day === day) ?? null };
}

/** Rückblick am Morgen: Hunger und Extra-Essen von gestern. Verschwindet, sobald beides beantwortet ist. */
export function YesterdayCheck() {
  const [state, setState] = useState<{ day: string; entry: Entry | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { load().then(setState).catch((e) => setError(String(e.message ?? e))); }, []);
  if (!state) return error ? <p role="alert" className="text-xs text-bad">{error}</p> : null;
  const { day, entry } = state;
  if (entry?.hunger != null && entry?.extra_food != null) return null;

  async function save(field: "hunger" | "extra_food", value: number) {
    setBusy(true); setError(null);
    try {
      const fresh = (await load()).entry;  // übrige Felder des Tages unverändert mitschicken (PUT ersetzt sie)
      const body = { energy: fresh?.energy ?? null, training_effort: fresh?.training_effort ?? null, note: fresh?.note ?? null,
        session_kind: fresh?.session_kind ?? null, session_external_id: fresh?.session_external_id ?? null, [field]: value };
      const r = await fetch(`${BASE}/checkins/${day}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error("Konnte nicht speichern.");
      setState({ day, entry: await r.json() as Entry });
      window.dispatchEvent(new Event(CHECKINS_CHANGED));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  const button = (active: boolean) => `min-h-11 flex-1 rounded-card border px-2 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${active ? "border-accent bg-accent text-white" : "border-accent/15 bg-surface text-accent hover:border-accent"}`;
  return <section aria-label="Rückblick auf gestern" className="rounded-card border border-accent/15 bg-accent/5 p-4 sm:p-5">
    <h2 className="font-display text-lg font-semibold">Wie war gestern?</h2>
    <p className="mt-1 text-xs text-muted">Hilft, Hunger und Ausrutscher früh zu erkennen — und gegenzusteuern.</p>
    <p className="mt-3 text-xs font-semibold">Hattest du Hunger?</p>
    <div className="mt-1 flex gap-2" role="group" aria-label="Hunger gestern">
      {HUNGER.map((o) => <button key={o.value} type="button" disabled={busy} aria-pressed={entry?.hunger === o.value}
        onClick={() => void save("hunger", o.value)} className={button(entry?.hunger === o.value)}>{o.label}</button>)}
    </div>
    <p className="mt-3 text-xs font-semibold">Mehr gegessen als geplant?</p>
    <div className="mt-1 flex gap-2" role="group" aria-label="Mehr gegessen gestern">
      {EXTRA.map((o) => <button key={o.value} type="button" disabled={busy} aria-pressed={entry?.extra_food === o.value}
        onClick={() => void save("extra_food", o.value)} className={button(entry?.extra_food === o.value)}>{o.label}</button>)}
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-bad">{error}</p>}
  </section>;
}
