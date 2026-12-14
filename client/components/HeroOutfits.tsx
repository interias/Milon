"use client";
// Ausrüstungs-Sets (gespeicherte Outfits) + Saison-Vorschlag. Wechseln wirkt sofort lokal (optimistisch).
import { useEffect, useState } from "react";
import type { Hero, HeroOutfit } from "@/lib/api";

const GOLD = "#ffd100";
const BTN = "rounded border px-2.5 py-1 font-display text-xs font-bold";
const BTN_STYLE = { background: "linear-gradient(180deg, #3b2c18, #1d150c)", borderColor: "#6b5230", color: GOLD };

export type OutfitActions = {
  wear: (o: HeroOutfit) => void;
  wearItems: (ids: string[]) => void;
  save: (name: string, season: string | null) => Promise<void>;
  update: (id: number, body: { name?: string; season?: string | null; set_season?: boolean; resave?: boolean }) => Promise<void>;
  remove: (id: number) => Promise<void>;
};

function isWorn(data: Hero, o: HeroOutfit) {
  return Object.entries(o.slots).every(([slot, id]) => data.equipment[slot]?.id === id);
}

export function HeroOutfits({ data, act }: { data: Hero; act: OutfitActions }) {
  const outfits = data.outfits ?? [];
  const seasons = data.outfit_seasons ?? {};
  const [name, setName] = useState("");
  const [season, setSeason] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (f: () => Promise<void>) => {
    setError(null);
    try { await f(); } catch (e) { setError(String(e).replace(/^Error:\s*/, "")); }
  };
  const nothing = Object.keys(data.equipment).length === 0;
  return (
    <div className="rounded-md border border-wow-line bg-black/30 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 font-display text-[11px] uppercase tracking-wider text-muted">Ausrüstungs-Sets</span>
        {outfits.map((o) => {
          const on = isWorn(data, o);
          return (
            <button key={o.id} type="button" onClick={() => act.wear(o)} onContextMenu={(e) => { e.preventDefault(); setEditing(o.id); }}
                    className={BTN} title={`${Object.keys(o.slots).length} Plätze${o.season_label ? ` · ${o.season_label}` : ""} · Rechtsklick: bearbeiten`}
                    style={{ ...BTN_STYLE, ...(on ? { borderColor: GOLD, boxShadow: `0 0 6px ${GOLD}` } : {}) }}>
              {on ? "✓ " : ""}{o.name}{o.season_label ? <span className="ml-1 font-normal text-muted">· {o.season_label}</span> : null}
            </button>
          );
        })}
        {outfits.length > 0 && <button type="button" className="text-[11px] text-muted underline" onClick={() => setEditing(editing === null ? outfits[0].id : null)}>
          {editing === null ? "bearbeiten" : "fertig"}</button>}
        <button type="button" className="text-[11px] text-muted underline" aria-expanded={saving} onClick={() => setSaving((v) => !v)}>
          {saving ? "schließen" : "+ speichern"}</button>
      </div>
      {editing !== null && (() => {
        const o = outfits.find((x) => x.id === editing);
        if (!o) return null;
        return (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-wow-line pt-2 text-xs">
            <select value={o.id} onChange={(e) => setEditing(Number(e.target.value))} className="rounded border border-wow-edge-dim bg-black/40 px-1.5 py-1 text-base sm:text-xs">
              {outfits.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <input defaultValue={o.name} key={`n${o.id}`} aria-label="Name" maxLength={40}
                   onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== o.name) void run(() => act.update(o.id, { name: v })); }}
                   className="w-32 rounded border border-wow-edge-dim bg-black/40 px-1.5 py-1 text-base sm:text-xs" />
            <select value={o.season ?? ""} aria-label="Saison" onChange={(e) => void run(() => act.update(o.id, { season: e.target.value || null, set_season: true }))}
                    className="rounded border border-wow-edge-dim bg-black/40 px-1.5 py-1 text-base sm:text-xs">
              <option value="">keine Saison</option>
              {Object.entries(seasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button type="button" className={BTN} style={BTN_STYLE} disabled={nothing} onClick={() => void run(() => act.update(o.id, { resave: true }))}>Mit aktueller überschreiben</button>
            <DeleteButton onDelete={() => run(async () => { await act.remove(o.id); setEditing(null); })} />
          </div>
        );
      })()}
      {saving && <form className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" onSubmit={(e) => {
        e.preventDefault();
        const v = name.trim();
        if (!v) return;
        void run(async () => { await act.save(v, season || null); setName(""); setSeason(""); setSaving(false); });
      }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Aktuelle Ausrüstung speichern als …" maxLength={40}
               className="min-w-0 basis-full rounded border border-wow-edge-dim bg-black/40 px-2 py-1 text-base sm:flex-1 sm:basis-auto sm:text-xs" aria-label="Name des Sets" />
        <select value={season} onChange={(e) => setSeason(e.target.value)} aria-label="Saison des Sets"
                className="rounded border border-wow-edge-dim bg-black/40 px-1.5 py-1 text-base sm:text-xs">
          <option value="">keine Saison</option>
          {Object.entries(seasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="submit" disabled={nothing || !name.trim()} className={BTN} style={BTN_STYLE}>Speichern</button>
      </form>}
      {error && <p role="alert" className="mt-1.5 text-xs text-[#ff3b3b]">{error}</p>}
    </div>
  );
}

function DeleteButton({ onDelete }: { onDelete: () => void }) {
  const [sure, setSure] = useState(false);
  return <button type="button" className={BTN} style={{ ...BTN_STYLE, color: sure ? "#ff3b3b" : "#9d9d9d" }}
                 onClick={() => (sure ? onDelete() : setSure(true))}>{sure ? "Sicher? Löschen" : "Löschen"}</button>;
}

const DISMISS = "milon.hero.outfit.dismissed";

/** Banner „Osterzeit: [Set] anziehen?“ — einmal je Fenster wegklickbar (localStorage). */
export function OutfitSuggestion({ data, act }: { data: Hero; act: OutfitActions }) {
  const s = data.outfit_suggestion;
  const [hidden, setHidden] = useState<string[] | null>(null);
  useEffect(() => {
    try { setHidden(JSON.parse(localStorage.getItem(DISMISS) || "[]")); } catch { setHidden([]); }
  }, []);
  if (!s || hidden === null || hidden.includes(s.window)) return null;
  const dismiss = () => {
    const next = [...hidden, s.window].slice(-20);
    setHidden(next);
    try { localStorage.setItem(DISMISS, JSON.stringify(next)); } catch { /* ohne Speicher */ }
  };
  const outfit = s.outfit_id != null ? (data.outfits ?? []).find((o) => o.id === s.outfit_id) : null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm" style={{ borderColor: GOLD, background: "rgba(255,209,0,.07)" }}>
      <span className="font-display font-bold" style={{ color: GOLD }}>{s.name}:</span>
      <span>{outfit ? <>[{outfit.name}] anziehen?</> : <>{s.items.length} passende Teile in deinen Taschen – anziehen?</>}</span>
      <span className="ml-auto flex gap-1.5">
        <button type="button" className={BTN} style={BTN_STYLE} onClick={() => { if (outfit) act.wear(outfit); else act.wearItems(s.items); dismiss(); }}>Anziehen</button>
        <button type="button" className={BTN} style={{ ...BTN_STYLE, color: "#9d9d9d" }} onClick={dismiss}>Später</button>
      </span>
    </div>
  );
}
