"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Achievement, Hero, HeroAttribute, HeroBuff, HeroItem, HeroVault, Rarity, Weather } from "@/lib/api";
import { Card, CardTitle, More } from "@/components/ui";
import { Dialog } from "@/components/Dialog";
import { de0, dm } from "@/lib/format";
import { CLASS_COLOR, CLASS_NAME, ClassChooser, ClassMap, ClassMastery, ClassReading } from "@/components/HeroClassMap";
import { AttributeRadar, HeroFigure } from "@/components/HeroVisuals";
import { Companion, HeroScene, SoundToggle } from "@/components/HeroLife";
import { play } from "@/lib/hero-sound";
import { toolAction, type BagTool } from "@/lib/hero-gear";

// Farben/Tokens kommen aus dem .wow-Thema in globals.css.
const rc = (r: Rarity) => `var(--rar-${r})`;
const GOLD = "var(--wow-gold)";
const TIP_YELLOW = "#ffd100";

// Linien-Icons (lucide-Pfade, currentColor) für Ausrüstungs-Plätze und Klassen-Wappen.
const SLOT_ICON: Record<string, React.ReactNode> = {
  kopf: <><path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" /><path d="M5 21h14" /></>,
  schultern: <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />,
  brust: <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />,
  haende: <><path d="M18 11V6a2 2 0 0 0-4 0v5" /><path d="M14 10V4a2 2 0 0 0-4 0v6" /><path d="M10 10.5V6a2 2 0 0 0-4 0v8" /><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" /></>,
  handgelenk: <><circle cx="12" cy="12" r="6" /><path d="M12 10v2l1 1" /><path d="m16.13 7.66-.81-4.05a2 2 0 0 0-2-1.61h-2.68a2 2 0 0 0-1.96 1.61l-.81 4.05" /><path d="m7.88 16.36.8 4a2 2 0 0 0 1.96 1.61h2.72a2 2 0 0 0 1.96-1.61l.81-4.05" /></>,
  beine: <path d="M7 3h10l1 18h-4l-2-11-2 11H6Z" />,
  fuesse: <><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" /><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" /></>,
  hals: <><path d="M7 3l5 7 5-7" /><circle cx="12" cy="15" r="5" /></>,
  ring: <><path d="M6 3h12l4 6-10 13L2 9Z" /><path d="M11 3 8 9l4 13 4-13-3-6" /><path d="M2 9h20" /></>,
  schmuck: <><line x1="10" x2="14" y1="2" y2="2" /><line x1="12" x2="15" y1="14" y2="11" /><circle cx="12" cy="14" r="8" /></>,
};
const CLASS_ICON: Record<string, React.ReactNode> = {
  krieger: <><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" /><line x1="13" x2="19" y1="19" y2="13" /><line x1="16" x2="20" y1="16" y2="20" /><line x1="19" x2="21" y1="21" y2="19" /></>,
  paladin: SLOT_ICON.schultern,
  jaeger: <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>,
  moench: SLOT_ICON.fuesse,
  todesritter: <><path d="M12 2a7 7 0 0 0-7 7v4l2 2v5h10v-5l2-2V9a7 7 0 0 0-7-7z" /><circle cx="9.5" cy="10" r="1.5" /><circle cx="14.5" cy="10" r="1.5" /><path d="M10 16h4" /></>,
  druide: <><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" /><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" /></>,
  schurke: <><path d="m14.5 12.5-8 8a2.12 2.12 0 1 1-3-3l8-8" /><path d="m16 16 6-6" /><path d="m8 8 6-6" /><path d="m9 7 8 8" /><path d="m21 11-8-8" /></>,
  schamane: <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />,
};
const CHEST = <><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M3 12h18" /><path d="M12 12v3" /><path d="M7 8V6a5 5 0 0 1 10 0v2" /></>;
const LOCK = <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>;
const LEFT_SLOTS = ["kopf", "hals", "schultern", "brust", "handgelenk"];
const RIGHT_SLOTS = ["haende", "beine", "fuesse", "ring", "schmuck"];
const SLOT_NAME: Record<string, string> = {
  kopf: "Kopf", hals: "Hals", schultern: "Schultern", brust: "Brust", handgelenk: "Handgelenk",
  haende: "Hände", beine: "Beine", fuesse: "Füße", ring: "Finger", schmuck: "Schmuckstück",
};

// Geld wie in WoW: Gold / Silber / Kupfer mit farbigen Münzen.
export function Money({ copper, className = "" }: { copper: number; className?: string }) {
  const neg = copper < 0;
  const v = Math.abs(Math.round(copper));
  const g = Math.floor(v / 10000), sv = Math.floor((v % 10000) / 100), c = v % 100;
  const coin = (n: number, col: string, key: string) => (
    <span key={key} className="inline-flex items-center gap-0.5 tabular-nums">
      {n}<span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: `radial-gradient(circle at 35% 35%, #fff8, ${col} 60%)`, boxShadow: "0 0 0 1px #0008" }} />
    </span>
  );
  const parts = [g ? coin(g, "#e8b923", "g") : null, g || sv ? coin(sv, "#c7c7cf", "s") : null, coin(c, "#c8763a", "c")].filter(Boolean);
  return <span className={`inline-flex items-center gap-1.5 font-semibold text-white ${className}`} title={`${g} Gold ${sv} Silber ${c} Kupfer`}>{neg ? "−" : ""}{parts}</span>;
}

function ItemIcon({ slot, size }: { slot: string; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Icon size={size * 0.5}>{SLOT_ICON[slot]}</Icon>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/img/hero/items/${slot}.png`} alt="" width={size - 6} height={size - 6} draggable={false}
              className="pointer-events-none select-none object-contain" onError={() => setFailed(true)} />;
}

// Porträt im Einheitenrahmen: gemaltes Klassenbild, sonst Wappen.
function Portrait({ cls, color }: { cls: string; color: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Icon size={38}>{CLASS_ICON[cls]}</Icon>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/img/hero/portraits/${cls}.png`} alt="" className="h-full w-full rounded-full object-cover object-top"
              style={{ filter: `drop-shadow(0 0 6px ${color})` }} onError={() => setFailed(true)} />;
}

export function Icon({ children, size = 20 }: { children: React.ReactNode; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

// --- Tooltip (WoW-Stil): beim Überfahren schwebend, beim Klicken als Dialog -----------------
export type Gear = {
  equipment: Record<string, HeroItem>;
  equip: (itemId: string) => Promise<void>;
  unequip: (slot: string) => Promise<void>;
  equipBest: () => Promise<void>;
  disenchant: (itemId: string) => Promise<void>;
  upgrade: (itemId: string) => Promise<void>;
  sell: (itemId: string) => Promise<void>;
  archive: (itemId: string) => Promise<void>;
  repair: (itemId: string) => Promise<void>;
  repairAll: () => Promise<void>;
  unarchive: (itemId: string) => Promise<void>;
  dust: number;
  dragging: string | null;
  setDragging: (slot: string | null) => void;
  isNew: (itemId: string) => boolean;
  markSeen: (itemId: string) => void;
};
const DRAG_TYPE = "application/x-hero-item";
const DUR_COLOR = { ok: "#1eff00", damaged: "#ffd100", broken: "#ff3b3b" } as const;
const SHEEN = new Set<Rarity>(["lila", "orange", "rot"]);
const BTN = "rounded border px-3 py-1.5 font-display text-xs font-bold";
const BTN_STYLE = { background: "linear-gradient(180deg, #3b2c18, #1d150c)", borderColor: "#6b5230", color: TIP_YELLOW };

function ItemTooltipBody({ item, worn = false }: { item: HeroItem; worn?: boolean }) {
  const SOURCE: Record<HeroItem["source"], string> = { beute: "Beute nach einem Lauf", truhe: "Aus der Wochentruhe", veteran: "Aus der Veteranentruhe", auftrag: "Auftragsbeute", boss: "Hort eines Monatsbosses", instanz: "Schatz einer Instanz", taeglich: "Fleißbelohnung", event: "Festtagsbeute", auktion: "Auktionshaus", gipfel: "Von einem Zwift-Gipfel", drache: "Hort des Speckdrachen", fest: "Festtagsgewand" };
  return <>
    {worn && <p className="mb-0.5 text-[11px] text-wow-poor">Derzeit angelegt</p>}
    <p className="text-[15px] font-bold leading-snug" style={{ color: rc(item.rarity) }}>{item.name}</p>
    <p style={{ color: TIP_YELLOW }}>Gegenstandsstufe {item.ilvl + (item.glanz ?? 0)}{item.upgrades ? <span style={{ color: "#1eff00" }}> · Aufwertung {item.upgrades}/3</span> : null}
      {item.glanz ? <span style={{ color: "#ffe9a8" }}> · Jahresglanz +{item.glanz}</span> : null}</p>
    <p className="flex justify-between gap-6"><span>{item.slot_label}</span><span>{item.rarity_label}</span></p>
    {item.durability != null && item.durability < 100 && <p style={{ color: DUR_COLOR[item.durability_state ?? "ok"] }}>
      Haltbarkeit {item.durability} / 100{item.durability_state === "broken" ? " – kaputt: keine Wirkung, bis repariert" : item.durability_state === "damaged" ? " – beschädigt" : ""}</p>}
    {item.effect && <p style={{ color: item.durability_state === "broken" ? "#9d9d9d" : "#1eff00" }}>{item.effect}</p>}
    <p style={{ color: "#1eff00" }}>Verdient: {item.reason}</p>
    {item.lucky && <p style={{ color: "#1eff00" }}>Glücksfund: eine Stufe besser als verdient</p>}
    {item.anniversary && <p style={{ color: "#ffe9a8" }}>✦ Heute ist sein Jahrestag</p>}
    {item.archived && <p style={{ color: "#9d9d9d" }}>Im Archiv der Trophäenhalle</p>}
    {item.set && <p className="mt-1" style={{ color: TIP_YELLOW }}>Garnitur {item.set}{item.set_worn ? ` (${item.set_worn} angelegt)` : ""}</p>}
    {item.set_bonus?.map((b) => <p key={b.pieces} className="text-[12px]" style={{ color: b.active ? "#1eff00" : "#9d9d9d" }}>({b.pieces}) Set: {b.text}</p>)}
    <p className="mt-1 italic" style={{ color: TIP_YELLOW }}>„{item.flavor}“</p>
    <p className="mt-1 text-[12px] text-wow-poor">{item.ride_min ? "Beute nach einer Radfahrt" : SOURCE[item.source]} · {dm(item.date)}{item.run_km ? ` · ${item.run_km.toLocaleString("de-DE")} km` : ""}{item.ride_min ? ` · ${item.ride_min} min` : ""}</p>
    {item.price != null && <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-white">Verkaufspreis: <Money copper={item.price} /></p>}
    {!!item.repair_cost && <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-white">Reparatur: <Money copper={item.repair_cost} /></p>}
  </>;
}

function IlvlDiff({ item, worn }: { item: HeroItem; worn?: HeroItem }) {
  if (!worn || worn.id === item.id || item.equipped) return null;
  const d = item.ilvl - worn.ilvl;
  const color = d > 0 ? "#1eff00" : d < 0 ? "#ff3b3b" : "#9d9d9d";
  const text = d > 0 ? `▲ ${d} Stufen besser als angelegt` : d < 0 ? `▼ ${-d} Stufen schlechter als angelegt` : "gleiche Stufe wie angelegt";
  return <p className="mt-1 text-[12px]" style={{ color }}>{text}</p>;
}

export function useItemTip(gear?: Gear) {
  const [tip, setTip] = useState<{ item: HeroItem; x: number; y: number } | null>(null);
  const [open, setOpen] = useState<HeroItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDe, setConfirmDe] = useState(false);
  const [confirmSell, setConfirmSell] = useState(false);
  const worn = (item: HeroItem) => gear?.equipment[item.slot];
  const canEquip = (item: HeroItem) => !!gear && !item.equipped && !item.archived;
  const bind = (item: HeroItem) => ({
    onMouseEnter: (e: React.MouseEvent) => { setTip({ item, x: e.clientX, y: e.clientY }); gear?.markSeen(item.id); },
    onMouseMove: (e: React.MouseEvent) => setTip({ item, x: e.clientX, y: e.clientY }),
    onMouseLeave: () => setTip(null),
    onClick: () => { setTip(null); setOpen(item); setConfirmDe(false); setConfirmSell(false); gear?.markSeen(item.id); },
    // Rechtsklick legt an wie in WoW.
    onContextMenu: canEquip(item) ? (e: React.MouseEvent) => { e.preventDefault(); setTip(null); gear!.equip(item.id); } : undefined,
    draggable: canEquip(item),
    onDragStart: canEquip(item) ? (e: React.DragEvent) => {
      setTip(null);
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ id: item.id, slot: item.slot }));
      e.dataTransfer.effectAllowed = "move";
      gear!.setDragging(item.slot);
    } : undefined,
    onDragEnd: gear ? () => gear.setDragging(null) : undefined,
  });
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); setOpen(null); } finally { setBusy(false); }
  }
  const compare = tip && !tip.item.equipped ? worn(tip.item) : undefined;
  const node = <>
    {tip && typeof window !== "undefined" && (
      <div className="pointer-events-none fixed z-50 flex items-start gap-1.5"
           style={{ left: Math.max(12, Math.min(tip.x + 16, window.innerWidth - (compare ? 600 : 300))), top: Math.max(12, Math.min(tip.y + 16, window.innerHeight - 240)) }}>
        <div className="wow-tip w-72"><ItemTooltipBody item={tip.item} /><IlvlDiff item={tip.item} worn={worn(tip.item)} /></div>
        {compare && compare.id !== tip.item.id && <div className="wow-tip w-72 opacity-95"><ItemTooltipBody item={compare} worn /></div>}
      </div>
    )}
    {open && <Dialog title={open.name} onClose={() => setOpen(null)}>
      <div className="flex flex-wrap justify-center gap-2">
        <div className="wow-tip w-full max-w-sm"><ItemTooltipBody item={open} /><IlvlDiff item={open} worn={worn(open)} /></div>
        {!open.equipped && worn(open) && worn(open)!.id !== open.id && <div className="wow-tip w-full max-w-sm"><ItemTooltipBody item={worn(open)!} worn /></div>}
      </div>
      {gear && open.archived && <div className="mt-4 flex justify-center">
        <button type="button" disabled={busy} className={BTN} style={BTN_STYLE} onClick={() => act(() => gear.unarchive(open.id))}>Aus dem Archiv holen</button>
      </div>}
      {gear && !open.archived && <div className="mt-4 flex flex-wrap justify-center gap-2">
        {open.equipped
          ? <button type="button" disabled={busy} className={BTN} style={BTN_STYLE} onClick={() => act(() => gear.unequip(open.slot))}>Ablegen</button>
          : <button type="button" disabled={busy} className={BTN} style={BTN_STYLE} onClick={() => act(() => gear.equip(open.id))}>{worn(open) ? "Anlegen (tauschen)" : "Anlegen"}</button>}
        {!!open.repair_cost && (
          <button type="button" disabled={busy} className={BTN} style={BTN_STYLE} onClick={() => act(() => gear.repair(open.id))}>
            Reparieren · <Money copper={open.repair_cost} />
          </button>
        )}
        {open.upgrade_cost != null && (
          <button type="button" disabled={busy || gear.dust < open.upgrade_cost} className={BTN} style={{ ...BTN_STYLE, color: "#1eff00" }}
                  title={gear.dust < open.upgrade_cost ? `Du hast ${gear.dust} Arkanstaub` : undefined}
                  onClick={() => act(() => gear.upgrade(open.id))}>Aufwerten +4 · {open.upgrade_cost} Staub</button>
        )}
        {!open.equipped && open.price != null && (
          <button type="button" disabled={busy} className={BTN}
                  style={confirmSell ? { background: "linear-gradient(180deg, #b8131a, #6e0b0f)", borderColor: GOLD, color: TIP_YELLOW } : { ...BTN_STYLE, color: "#e8b923" }}
                  onClick={() => confirmSell ? act(() => gear.sell(open.id)) : setConfirmSell(true)}>
            {confirmSell ? <>Wirklich verkaufen? <Money copper={open.price} /></> : <>Verkaufen · <Money copper={open.price} /></>}
          </button>
        )}
        {!open.equipped && open.archivable && (
          <button type="button" disabled={busy} className={BTN} style={{ ...BTN_STYLE, color: "#ffe9a8" }}
                  title="Erinnerungsstück: kein Taschenplatz, zählt weiter für die Trophäenhalle"
                  onClick={() => act(() => gear.archive(open.id))}>Ins Archiv legen</button>
        )}
        {!open.equipped && !open.archivable && (
          <button type="button" disabled={busy} className={BTN}
                  style={confirmDe ? { background: "linear-gradient(180deg, #b8131a, #6e0b0f)", borderColor: GOLD, color: TIP_YELLOW } : { ...BTN_STYLE, color: "#b552f7" }}
                  onClick={() => confirmDe ? act(() => gear.disenchant(open.id)) : setConfirmDe(true)}>
            {confirmDe ? `Wirklich zerlegen? (+${open.dust} Staub)` : `Entzaubern · +${open.dust} Staub`}
          </button>
        )}
      </div>}
      {gear && !open.archived && open.archivable && !open.equipped && <p className="mt-2 text-center text-[11px] text-muted">Ab Episch und Bestzeiten sind Erinnerungen: nicht verkauf- oder zerlegbar.</p>}
      {gear && <p className="mt-2 text-center text-[11px] text-muted">Arkanstaub: {gear.dust}</p>}
    </Dialog>}
  </>;
  return { bind, node };
}

export function Slot({ item, slot, bind, size = 44, upgrade = false, isNew = false, locked = false }: { item?: HeroItem; slot?: string; bind?: ReturnType<ReturnType<typeof useItemTip>["bind"]>; size?: number; upgrade?: boolean; isNew?: boolean; locked?: boolean }) {
  if (!item) {
    return <span className="wow-slot text-wow-edge" style={{ width: size, height: size }} title={slot ? `${SLOT_NAME[slot]} – leer` : undefined}>
      {slot && <Icon size={size * 0.45}>{SLOT_ICON[slot]}</Icon>}
    </span>;
  }
  const col = rc(item.rarity);
  return <button type="button" {...bind} aria-label={item.name}
                 className={`wow-slot wow-slot-filled relative shrink-0 focus:outline-none focus-visible:ring-2 ${SHEEN.has(item.rarity) ? "wow-sheen" : ""} ${isNew ? "wow-new" : ""} ${item.anniversary ? "wow-anniv" : ""}`}
                 style={{ width: size, height: size, color: col, ["--glow" as string]: col, ...(locked ? { opacity: 0.35, filter: "grayscale(.7)" } : {}) }}>
    <ItemIcon slot={item.slot} size={size} />
    {locked && <span className="absolute bottom-0 right-0.5 text-wow-muted" aria-hidden="true"><Icon size={12}>{LOCK}</Icon></span>}
    {item.durability_state && item.durability_state !== "ok" && <>
      <span className="pointer-events-none absolute inset-0 rounded-[inherit]" aria-hidden="true"
            style={{ boxShadow: `inset 0 0 0 2px ${DUR_COLOR[item.durability_state]}`, background: item.durability_state === "broken" ? "rgba(196,30,30,.28)" : "rgba(255,209,0,.12)" }} />
      <span className="sr-only">{item.durability_state === "broken" ? "kaputt" : "beschädigt"}</span>
    </>}
    {upgrade && <span className="absolute left-0.5 top-0 text-[11px] font-bold leading-none text-[#1eff00]" style={{ textShadow: "0 1px 1px #000" }} title="Verbesserung">▲</span>}
  </button>;
}

// --- Einheitenrahmen ----------------------------------------------------------------------
function XpBar({ data, fromXp }: { data: Hero; fromXp?: number | null }) {
  const h = data.hero;
  const span = h.next - h.floor;
  const start = fromXp != null && fromXp < h.xp ? Math.max(0, (fromXp - h.floor) / span) : h.progress;
  const [shown, setShown] = useState(start);
  useEffect(() => { const t = setTimeout(() => setShown(h.progress), 350); return () => clearTimeout(t); }, [h.progress]);
  const rested = Math.min(1 - h.progress, h.rested / span);
  return (
    <div className="relative h-4 w-full overflow-hidden rounded-[3px] border border-[#000] bg-wow-ink" style={{ boxShadow: "0 0 0 1px #5b4526" }}>
      {rested > 0 && <div className="absolute inset-y-0" style={{ left: `${h.progress * 100}%`, width: `${rested * 100}%`, background: "var(--wow-rested)", opacity: .55 }} />}
      <div className="absolute inset-y-0 left-0 transition-[width] duration-[1600ms] ease-out"
           style={{ width: `${shown * 100}%`, background: "linear-gradient(180deg, #b36cf0, var(--wow-xp) 55%, #5c2391)" }} />
      <div className="absolute inset-0" style={{ background: "repeating-linear-gradient(90deg, transparent 0 calc(5% - 1px), rgba(0,0,0,.65) calc(5% - 1px) 5%)" }} />
      <p className="absolute inset-0 grid place-items-center text-[11px] font-semibold text-white" style={{ textShadow: "0 1px 2px #000" }}>
        EP {de0(h.xp - h.floor)} / {de0(span)}{h.rested > 0 ? ` · Ausgeruht +${de0(h.rested)}` : ""}
      </p>
    </div>
  );
}

// --- Buffs & Debuffs am Einheitenrahmen ----------------------------------------------------
const BUFF_ICON: Record<string, React.ReactNode> = {
  food: <><path d="M15.4 15.63a7.875 6 135 1 1 6.23-6.23 4.5 3.43 135 0 0-6.23 6.23" /><path d="m8.29 12.71-2.6 2.6a2.5 2.5 0 1 0-1.65 4.65A2.5 2.5 0 1 0 8.7 18.3l2.59-2.59" /></>,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
  eye: <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  bed: <><path d="M2 4v16" /><path d="M2 8h18a2 2 0 0 1 2 2v10" /><path d="M2 17h20" /><path d="M6 8v9" /></>,
  thermo: <path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" />,
  zap: <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />,
  battery: <><rect x="2" y="7" width="16" height="10" rx="2" /><path d="M22 11v2" /><path d="M6 11v2" /></>,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  target: <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>,
  potion: <><path d="M10 2v7.31" /><path d="M14 9.3V1.99" /><path d="M8.5 2h7" /><path d="M14 9.3a6.5 6.5 0 1 1-4 0" /><path d="M5.52 16h12.96" /></>,
};

function BuffBar({ buffs }: { buffs: HeroBuff[] }) {
  const [tip, setTip] = useState<{ b: HeroBuff; x: number; y: number } | null>(null);
  const [pinned, setPinned] = useState<HeroBuff | null>(null);
  if (!buffs.length) return null;
  const show = tip ?? (pinned ? { b: pinned, x: 0, y: 0 } : null);
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Buffs und Debuffs">
      {buffs.map((b) => {
        const debuff = b.kind === "debuff";
        return <button key={b.key} type="button" aria-label={`${b.name}: ${b.effect}`}
                       onMouseEnter={(e) => setTip({ b, x: e.clientX, y: e.clientY })}
                       onMouseMove={(e) => setTip({ b, x: e.clientX, y: e.clientY })}
                       onMouseLeave={() => setTip(null)}
                       onClick={() => setPinned(pinned?.key === b.key ? null : b)}
                       className="grid h-8 w-8 place-items-center rounded-[4px] border"
                       style={{ borderColor: debuff ? "#c41e1e" : "#6b5230", color: debuff ? "#ff6a5c" : TIP_YELLOW,
                                background: debuff ? "radial-gradient(circle, #3a0e0c, #120605)" : "radial-gradient(circle, #2e2414, #0b0907)",
                                boxShadow: "inset 0 0 0 1px #000" }}>
          <Icon size={17}>{BUFF_ICON[b.icon]}</Icon>
        </button>;
      })}
      {show && (
        <div className={`wow-tip z-50 w-64 ${tip ? "pointer-events-none fixed" : "absolute right-4 mt-10"}`}
             style={tip ? { left: Math.max(12, Math.min(tip.x + 14, (typeof window !== "undefined" ? window.innerWidth : 800) - 280)), top: tip.y + 14 } : undefined}>
          <p className="font-bold" style={{ color: show.b.kind === "debuff" ? "#ff6a5c" : TIP_YELLOW }}>{show.b.name}</p>
          <p className="text-white">{show.b.effect}</p>
          <p className="mt-1 text-[12px] text-wow-poor">{show.b.kind === "debuff" ? "Debuff" : "Buff"} · {show.b.source}</p>
        </div>
      )}
    </div>
  );
}

// --- Spezialisierung wählen -----------------------------------------------------------------
function SpecChooser({ data, onChoose, onClose }: { data: Hero; onChoose: (spec: string | null) => Promise<void>; onClose: () => void }) {
  const h = data.hero;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pick(spec: string | null) {
    setBusy(true); setError(null);
    try { await onChoose(spec); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "Fehlgeschlagen."); } finally { setBusy(false); }
  }
  const autoLabel = data.specs.find((s) => s.key === h.spec_auto)?.label ?? "noch offen";
  return (
    <Dialog title="Spezialisierung wählen" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">Die Spezialisierung wählst du als <b className="text-ink">Trainingsfokus</b> aus der Familie deiner Klasse
        ({h.class_label}): passende Einheiten geben ab heute +10 % EP, mit dem Klassenbonus zusammen höchstens +15 %. Die Neigung zeigt, wie gut dein bisheriges Training dazu passt.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {data.specs.filter((sp) => sp.available !== false).map((sp) => {
          const active = h.spec_chosen === sp.key;
          return <button key={sp.key} type="button" disabled={busy || active} onClick={() => pick(sp.key)}
                         className="rounded-md border p-3 text-left transition hover:brightness-110"
                         style={{ borderColor: active ? h.class_color : "#4b3a22", background: active ? `color-mix(in srgb, ${h.class_color} 14%, #120e0a)` : "#120e0a" }}>
            <p className="font-display text-sm font-bold" style={{ color: active ? h.class_color : TIP_YELLOW }}>{sp.label}{active ? " · aktiv" : ""}</p>
            <p className="text-xs text-muted">{sp.desc}</p>
            <p className="mt-1 text-xs" style={{ color: "#1eff00" }}>{sp.focus}</p>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
              <span>Neigung</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wow-ink"><div className="h-full rounded-full" style={{ width: `${(sp.score ?? 0) * 100}%`, background: h.class_color }} /></div>
              <span className="tabular-nums">{sp.score != null ? Math.round(sp.score * 100) : "–"}</span>
            </div>
          </button>;
        })}
      </div>
      <button type="button" disabled={busy || h.spec_chosen == null} onClick={() => pick(null)}
              className="mt-3 w-full rounded-md border border-wow-edge p-2.5 text-left text-xs text-muted hover:brightness-110">
        <b style={{ color: TIP_YELLOW }}>Automatisch</b> – folgt deiner Neigung (aktuell {autoLabel}), ohne Fokus-Bonus{h.spec_chosen == null ? " · aktiv" : ""}
      </button>
      {error && <p role="alert" className="mt-2 text-xs text-bad">{error}</p>}
    </Dialog>
  );
}

/** Warum diese Klasse? Regel, Klassenkarte, Abstand zur Nachbarklasse und Wechsel der letzten Wochen. */
function ClassBreakdown({ data, onClose, onClass }: { data: Hero; onClose: () => void; onClass?: (cls: string | null) => Promise<void> }) {
  const h = data.hero;
  const d = h.class_detail;
  const hist = h.class_history ?? [];
  const affinity = h.affinity ?? h.class;
  const col = (k: string) => (["krieger", "todesritter"].includes(k) ? "kraft" : ["jaeger", "schurke"].includes(k) ? "ausdauer" : "hybrid");
  return (
    <Dialog title={h.class_chosen ? `Klasse ${h.class_label}` : `Warum ${h.class_label}?`} onClose={onClose}>
      {!d ? <p className="text-sm text-muted">{h.class_desc}</p> : <div className="space-y-4 text-sm">
        <p className="text-muted">Die Klasse folgt deinen <b className="text-ink">Trainings-EP der letzten 90 Tage</b> ({dm(d.from)}–{dm(d.to)}):
          links–rechts, wie viel aus Ausdauer (Laufen + Rad) statt Kraft kommt; unten–oben, wie hart du trainierst. Alltag zählt nur für den Mönch.</p>

        {d.monk_reason ? <p className="rounded-md border px-3 py-2" style={{ borderColor: CLASS_COLOR.moench }}>
          <b style={{ color: CLASS_COLOR.moench }}>Mönch</b>, weil: {d.monk_reason}.</p> : null}

        <ClassMap detail={d} history={hist} affinity={affinity} chosen={h.class_chosen} />
        <ClassReading detail={d} affinity={affinity} />
        {h.class_choice && onClass && <ClassChooser choice={h.class_choice} onChoose={onClass} />}
        {h.mastery && <ClassMastery mastery={h.mastery} />}

        {d.endurance_share != null && <p className="text-[12px]">
          {col(affinity) !== "ausdauer" && d.to_jaeger_xp ? <> Bis zur Ausdauer-Spalte (Jäger/Schurke) fehlen ≈ {de0(d.to_jaeger_xp)} EP Ausdauer (≈ {de0(d.to_jaeger_xp / 2.4)} min lockeres Laufen).</> : null}
          {col(affinity) !== "kraft" && d.to_krieger_xp ? <> Bis zur Kraft-Spalte (Krieger/Todesritter) fehlen ≈ {de0(d.to_krieger_xp)} EP Kraft (≈ {de0(d.to_krieger_xp / 6)} Arbeitssätze).</> : null}
          <span className="text-muted"> Ältere Tage fallen nach 90 Tagen heraus — das verschiebt die Werte auch ohne neues Training.</span></p>}

        <div>
          <p className="mb-1.5 font-display text-[11px] uppercase tracking-wider text-muted">EP der letzten 90 Tage</p>
          <table className="w-full text-sm tabular-nums">
            <tbody>
              {([["Laufen", d.xp.laufen, "#aad372", "Ausdauer"], ["Rad", d.xp.rad, "#7fbf3f", "Ausdauer"], ["Kraft", d.xp.kraft, "#c69b6d", "Kraft"], ["Alltag", d.xp.alltag, "#00ff98", "nur Mönch-Regel"]] as const).map(([k, v, c, side]) =>
                <tr key={k} className="border-b border-[#2a2118]">
                  <td className="py-1"><span className="mr-1.5 inline-block h-2 w-2 rounded-sm" style={{ background: c }} />{k}</td>
                  <td className="py-1 text-right font-semibold">{de0(v)} EP</td>
                  <td className="py-1 pl-3 text-right text-[11px] text-muted">{side}</td>
                </tr>)}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11px] text-muted">Einheiten: {d.sessions} (mind. {d.min_sessions}) {d.sessions >= d.min_sessions ? "✓" : "✗"} · Alltag ≤ Training {d.xp.alltag <= d.xp.laufen + d.xp.rad + d.xp.kraft ? "✓" : "✗"}</p>
        </div>

        {(() => {
          const changes = hist.filter((p, i, a) => i > 0 && p.class !== a[i - 1].class);
          return changes.length ? <p className="text-[11px] text-muted">Wechsel: {changes.map((p) => `${dm(p.date)} → ${CLASS_NAME[p.class] ?? p.class}`).join(" · ")}</p> : null;
        })()}
      </div>}
    </Dialog>
  );
}

export function HeroHeader({ data, onSpec, onClass, onTitle, fromXp }: { data: Hero; onSpec: (spec: string | null) => Promise<void>; onClass?: (cls: string | null) => Promise<void>; onTitle: () => void; fromXp?: number | null }) {
  const [choosing, setChoosing] = useState(false);
  const [details, setDetails] = useState(false);
  const [why, setWhy] = useState(false);
  const h = data.hero;
  const shares: [string, number, string][] = [
    ["Laufen", h.shares.laufen, "#aad372"], ["Rad", h.shares.rad ?? 0, "#7fbf3f"], ["Kraft", h.shares.kraft, "#c69b6d"], ["Alltag", h.shares.alltag, "#00ff98"],
  ];
  return (
    <Card className="relative">
      <div className="absolute right-3 top-3 sm:hidden"><SoundToggle /></div>
      <div className="flex flex-wrap items-center gap-3 sm:gap-4">
        <div className="relative shrink-0 scale-[.8] sm:scale-100" style={{ margin: "-6px" }}>
          <div className="grid h-20 w-20 place-items-center rounded-full"
               style={{ color: h.class_color, background: `radial-gradient(circle at 50% 35%, ${h.class_color}55, #0b0907 72%)`,
                        boxShadow: `0 0 0 2px #000, 0 0 0 4px ${h.class_color}, 0 0 0 5px #000, 0 0 0 7px var(--wow-gold), 0 0 18px ${h.class_color}66` }}>
            <Portrait key={h.class} cls={h.class} color={h.class_color} />
          </div>
          {h.mastery?.frame && <div aria-hidden className="pointer-events-none absolute -inset-1.5 rounded-full border-2 border-dashed" title="Meisterschaft Rang 6"
                                    style={{ borderColor: h.class_color, boxShadow: `0 0 12px ${h.class_color}` }} />}
          <span className="absolute -bottom-1 -left-1 grid h-8 w-8 place-items-center rounded-full border-2 bg-[#120e0a] font-display text-sm font-bold"
                style={{ borderColor: GOLD, color: TIP_YELLOW }} title="Level">{h.level}</span>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="pr-9 text-2xl font-bold leading-none sm:pr-0 sm:text-3xl" style={{ color: h.class_color, textShadow: "0 2px 6px #000" }}>
            <button type="button" onClick={() => setWhy(true)} title={h.affinity && h.affinity !== h.class ? `Gewählt: ${h.class_label} · Neigung ◆ ${h.affinity_label}` : `${h.class_label} · deine Neigung ◆`} className="decoration-dotted underline-offset-4 hover:underline">{h.class_label}</button>
            <button type="button" onClick={() => setWhy(true)} aria-label="Klasse: warum und wählen" className="ml-2 align-middle text-xs font-normal underline decoration-dotted underline-offset-4" style={{ color: "var(--wow-gold-soft)", textShadow: "none" }}>{h.class_chosen ? "wählen" : "warum?"}</button>
            {h.affinity && h.affinity !== h.class ? <span className="ml-2 align-middle text-xs font-normal" style={{ color: CLASS_COLOR[h.affinity], textShadow: "none" }} title="Deine Neigung aus den Daten">◆ {h.affinity_label}</span> : null}</h2>
          <p className="mt-1 font-display text-sm" style={{ color: "var(--wow-gold-soft)" }}>
            <button type="button" onClick={onTitle} className="underline decoration-dotted underline-offset-4" title="Titel wählen">&lt;{h.title_chosen ?? h.title}&gt;</button> · Stufe {h.level}
          </p>
          <p className="text-xs text-muted">
            <button type="button" onClick={() => setChoosing(true)} className="font-semibold underline decoration-dotted underline-offset-4" style={{ color: "var(--wow-gold-soft)" }}>
              {h.spec_label ?? "Spezialisierung wählen"}
            </button>
            {h.spec_chosen ? " · Fokus" : " · automatisch"}<span className="hidden sm:inline"> — {h.class_desc}</span>
          </p>
          <div className="relative mt-2"><BuffBar buffs={data.buffs} /></div>
        </div>
        <div className="hidden text-right tabular-nums sm:block">
          <div className="mb-1 flex justify-end"><SoundToggle /></div>
          <p className="font-display text-[11px] uppercase tracking-wider text-muted">Diese Woche</p>
          <p className="font-display text-2xl font-bold" style={{ color: TIP_YELLOW }}>+{de0(h.week_xp)} EP</p>
          <p className="text-[11px] text-muted">noch {de0(h.next - h.xp)} bis Stufe {h.level + 1}</p>
          {data.gold && <p className="mt-1 flex justify-end"><Money copper={data.gold.balance} className="text-[13px]" /></p>}
        </div>
      </div>
      <div className="mt-3 sm:mt-4"><XpBar data={data} fromXp={fromXp} /></div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted sm:hidden">
        <span className="flex flex-wrap items-center gap-x-2"><span><b style={{ color: TIP_YELLOW }}>+{de0(h.week_xp)} EP</b> diese Woche</span>{data.gold && <Money copper={data.gold.balance} />}</span>
        <button type="button" onClick={() => setDetails((v) => !v)} aria-expanded={details} className="shrink-0 underline decoration-dotted underline-offset-4">
          {details ? "weniger ▴" : "Klasse ▾"}
        </button>
      </div>
      <div className={`wow-rule my-4 ${details ? "" : "hidden sm:block"}`} />
      <div className={`gap-4 sm:grid sm:grid-cols-2 ${details ? "grid" : "hidden"}`}>
        <div>
          <p className="mb-1.5 flex justify-between font-display text-[11px] uppercase tracking-wider text-muted">Klasse · Anteil der EP (90 T)
            <button type="button" onClick={() => setWhy(true)} className="normal-case tracking-normal underline decoration-dotted underline-offset-4" style={{ color: "var(--wow-gold-soft)" }}>Aufschlüsselung →</button></p>
          <div className="flex h-2.5 overflow-hidden rounded-full border border-black">
            {shares.map(([k, v, c]) => <div key={k} style={{ width: `${v * 100}%`, background: c }} title={`${k} ${Math.round(v * 100)} %`} />)}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-3 text-[11px] text-muted">
            {shares.map(([k, v, c]) => <span key={k}><span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: c }} />{k} {Math.round(v * 100)} %</span>)}
          </div>
        </div>
        <div>
          <p className="mb-1.5 font-display text-[11px] uppercase tracking-wider text-muted">Spezialisierung · Neigung</p>
          {Object.keys(h.spec_scores).length ? (
            <div className="space-y-1">
              {Object.entries(h.spec_scores).map(([k, v]) => (
                <div key={k} className="flex items-center gap-2 text-[11px]">
                  <span className={`w-16 shrink-0 ${k === h.spec ? "font-bold" : "text-muted"}`} style={k === h.spec ? { color: TIP_YELLOW } : undefined}>{SPEC_SHORT[k] ?? k}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wow-ink">
                    <div className="h-full rounded-full" style={{ width: `${v * 100}%`, background: k === h.spec ? h.class_color : "#4b3a22" }} />
                  </div>
                  <span className="w-8 text-right tabular-nums text-muted">{Math.round(v * 100)}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-xs text-muted">{h.spec_desc}</p>}
        </div>
      </div>
      {choosing && <SpecChooser data={data} onChoose={onSpec} onClose={() => setChoosing(false)} />}
      {why && <ClassBreakdown data={data} onClose={() => setWhy(false)} onClass={onClass} />}
    </Card>
  );
}
const SPEC_SHORT: Record<string, string> = { ausdauer: "Grundlage", tempo: "Tempo", last: "Last", strecke: "Strecke", rad: "Rad",
  ober: "Oberkörper", unter: "Unterkörper", ganz: "Ganzkörper" };

// --- Charakterfenster: Ausrüstung links/rechts, Werte in der Mitte --------------------------
/** Kleine Werte-Kachel: Wert + Δ zu vor 30 Tagen, Quelle im Tooltip. */
function StatTile({ a }: { a: HeroAttribute }) {
  return (
    <div className="rounded border border-wow-line bg-black/30 px-2 py-1" title={`${a.label}: ${a.value} · ${a.source}`}>
      <p className="truncate text-[10.5px]" style={{ color: TIP_YELLOW }}>{a.label}</p>
      <p className="font-display text-[15px] font-bold leading-tight tabular-nums text-white">
        {a.score ?? "–"}
        {a.delta != null && a.delta !== 0 && <span className={`ml-1 text-[10px] ${a.delta > 0 ? "text-good" : "text-bad"}`}>{a.delta > 0 ? "+" : "−"}{Math.abs(a.delta)}</span>}
      </p>
    </div>
  );
}

function StatRow({ a }: { a: HeroAttribute }) {
  return (
    <div className="py-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px]" style={{ color: TIP_YELLOW }}>{a.label}</span>
        <span className="font-display text-[15px] font-bold tabular-nums text-white">
          {a.score ?? "–"}
          {a.delta != null && a.delta !== 0 && <span className={`ml-1.5 text-[11px] ${a.delta > 0 ? "text-good" : "text-bad"}`}>{a.delta > 0 ? "+" : "−"}{Math.abs(a.delta)}</span>}
        </span>
      </div>
      <p className="truncate text-[10.5px] text-muted" title={a.source}>{a.value}</p>
    </div>
  );
}

export function HeroCharacter({ data, gear, weather }: { data: Hero; gear: Gear; weather?: Weather | null }) {
  const { bind, node } = useItemTip(gear);
  const [busy, setBusy] = useState(false);
  const [posed, setPosed] = useState(false);
  const upgrades = data.inventory.filter((it) => !it.equipped && it.ilvl > (gear.equipment[it.slot]?.ilvl ?? 0));
  const upgradeSlots = new Set(upgrades.map((it) => it.slot)).size;
  function target(slot: string) {
    const item = gear.equipment[slot];
    return <div key={slot} className="rounded-md transition"
                style={gear.dragging === slot ? { boxShadow: `0 0 0 2px ${GOLD}, 0 0 12px ${GOLD}` } : undefined}
                onDragOver={(e) => { if (gear.dragging === slot) e.preventDefault(); }}
                onDrop={(e) => {
                  e.preventDefault();
                  const raw = e.dataTransfer.getData(DRAG_TYPE);
                  gear.setDragging(null);
                  if (!raw) return;
                  const dropped = JSON.parse(raw) as { id: string; slot: string };
                  if (dropped.slot === slot) gear.equip(dropped.id);
                }}>
      <Slot slot={slot} item={item} bind={item && bind(item)} />
    </div>;
  }
  const column = (slots: string[]) => <div className="flex flex-col gap-1.5">{slots.map(target)}</div>;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <CardTitle title="Charakter" sub="Anlegen: antippen, ziehen oder Rechtsklick · Werte 0–100, ± zu vor 30 T" />
        <span className="flex flex-wrap justify-end gap-1.5">
        {!!data.repair_all_cost && <RepairAll data={data} gear={gear} />}
        {upgradeSlots > 0 && (
          <button type="button" disabled={busy} className={`${BTN} shrink-0`} style={{ ...BTN_STYLE, color: "#1eff00" }}
                  onClick={async () => { setBusy(true); try { await gear.equipBest(); } finally { setBusy(false); } }}>
            ▲ Beste anlegen ({upgradeSlots})
          </button>
        )}
        </span>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-stretch gap-3">
        {column(LEFT_SLOTS)}
        <div className="relative min-w-0 rounded-md border border-wow-line"
             style={{ background: `radial-gradient(ellipse at 50% 85%, color-mix(in srgb, ${data.hero.class_color} 22%, transparent), rgba(0,0,0,.35) 70%)` }}>
          <p className="absolute inset-x-0 top-1.5 z-10 text-center font-display text-[11px] uppercase tracking-wider text-muted">
            Ø Gegenstandsstufe <b className="text-sm" style={{ color: TIP_YELLOW }}>{data.ilvl_avg ?? "–"}</b>
          </p>
          <HeroScene weather={weather ?? null} effect={data.festival?.scene_on ? data.festival.scene : data.event?.effect} />
          <Companion pet={data.companion} />
          {(() => {
            const m = (data.mounts ?? []).find((x) => x.chosen);
            return m ? <span className="pet-stolz absolute bottom-2 right-3 z-10 text-[34px] leading-none" title={`${m.name} – dein Reittier`}
                             style={{ filter: "drop-shadow(0 0 6px rgba(255,209,0,.45))" }}>{m.glyph}</span> : null;
          })()}
          <button type="button" onClick={() => setPosed((v) => !v)} className="absolute bottom-1 left-1/2 z-10 -translate-x-1/2 rounded border border-wow-edge bg-black/50 px-2 py-0.5 text-[10px] text-muted hover:text-wow-gold">
            {posed ? "Ausrüstung zeigen" : "Pose zeigen"}
          </button>
          <div className="relative h-[244px] px-2 pb-5 pt-7"><HeroFigure color={data.hero.class_color} equipment={gear.equipment} pose={posed ? data.hero.class : null}
            aura={(() => { const s = data.sets.find((x) => x.bonus); return s ? { color: s.color, pulse: s.equipped >= 4 } : data.hero.mastery?.aura ? { color: data.hero.class_color, pulse: true } : null; })()} /></div>
        </div>
        {column(RIGHT_SLOTS)}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5 @2xl:grid-cols-6" aria-label="Werte">
        {data.attributes.map((a) => <StatTile key={a.key} a={a} />)}
      </div>
      {(() => {
        const sets = data.sets.filter((x) => x.owned >= 2 || x.equipped >= 1);
        const active = sets.filter((x) => x.bonus);
        const chip = (x: Hero["sets"][number]) => (
          <span key={x.suffix} className="rounded border px-2 py-1 text-[11px]"
                style={{ borderColor: x.bonus ? x.color : "#3a2d1a", color: x.bonus ? x.color : "var(--color-muted)" }}>
            {x.name} · {x.equipped}/{x.owned}{x.bonus ? ` · ${x.bonus}` : ""}
            {x.bonuses?.filter((b) => b.active).map((b) => <span key={b.pieces} className="block" style={{ color: "#1eff00" }}>({b.pieces}) {b.text}</span>)}
          </span>);
        return <>
          {active.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Aktive Garnituren">{active.map(chip)}</div>}
          <div className="mt-1 flex flex-wrap gap-x-4">
            <More label="Radar & Quellen" className="mt-1">
              <div className="grid items-center gap-3 sm:grid-cols-2">
                <div>
                  <AttributeRadar items={data.attributes} color={data.hero.class_color} />
                  <p className="text-center text-[10px] text-muted">gestrichelt: vor 30 Tagen</p>
                </div>
                <div className="rounded-md border border-wow-line bg-black/30 px-3 py-1">
                  {data.attributes.map((a) => <StatRow key={a.key} a={a} />)}
                </div>
              </div>
            </More>
            {sets.length > active.length && <More label={`Alle Garnituren (${sets.length})`} className="mt-1">
              <p className="mb-1.5 text-[11px] text-muted">Ab 2 angelegten Teilen Bonus + Aura, ab 4 mehr.</p>
              <div className="flex flex-wrap gap-1.5">{sets.filter((x) => !x.bonus).map(chip)}</div>
            </More>}
          </div>
        </>;
      })()}
      {node}
    </Card>
  );
}

// --- Wochentruhe --------------------------------------------------------------------------
function VaultChoice({ vault, title, onClaim }: { vault: HeroVault; title: string; onClaim: (week: string, slot: number) => Promise<void> }) {
  const { bind, node } = useItemTip();
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function take(slot: number) {
    if (pending !== slot) { setPending(slot); return; }
    setBusy(true); setErr(null);
    try { await onClaim(vault.week, slot); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  return (
    <div className="rounded-md border border-wow-edge-dim bg-black/25 p-3">
      <p className="mb-2 font-display text-sm" style={{ color: "var(--wow-gold-soft)" }}>{title}</p>
      <div className="space-y-2">
        {vault.slots.map((s) => (
          <div key={s.slot} className="flex min-w-0 items-center gap-2.5">
            {s.unlocked ? <>
              <Slot item={s.item} bind={bind(s.item)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold" style={{ color: rc(s.item.rarity) }}>{s.item.name}</span>
                <span className="block text-[11px] text-muted">{s.item.slot_label} · Stufe {s.item.ilvl}</span>
              </span>
              <button type="button" disabled={busy} onClick={() => take(s.slot)}
                      className="w-24 shrink-0 rounded border px-2 py-1.5 font-display text-xs font-bold"
                      style={pending === s.slot
                        ? { background: "linear-gradient(180deg, #b8131a, #6e0b0f)", borderColor: GOLD, color: TIP_YELLOW }
                        : { background: "linear-gradient(180deg, #3b2c18, #1d150c)", borderColor: "#6b5230", color: TIP_YELLOW }}>
                {pending === s.slot ? "Sicher?" : "Wählen"}
              </button>
            </> : <>
              <span className="wow-slot text-wow-edge"><Icon size={20}>{LOCK}</Icon></span>
              <span className="text-[11px] text-muted">gesperrt · ab {s.threshold} Läufen</span>
            </>}
          </div>
        ))}
      </div>
      {err && <p className="mt-2 text-xs text-bad">{err}</p>}
      {node}
    </div>
  );
}

export function HeroVaultCard({ data, onClaim }: { data: Hero; onClaim: (week: string, slot: number) => Promise<void> }) {
  const cur = data.vault.current;
  return (
    <Card>
      <CardTitle title="Wochentruhe" sub="Slots bei 1 · 3 · 4 Läufen · Wahl ab Montag · Krankheitstage senken die Schwellen" />
      <div className="grid grid-cols-3 gap-2">
        {cur.slots.map((s) => {
          const col = rc(s.item.rarity);
          return (
            <div key={s.slot} className={`grid h-28 place-items-center rounded-md border text-center ${s.unlocked ? "wow-pulse" : ""}`}
                 style={s.unlocked
                   ? { borderColor: col, background: `radial-gradient(circle at 50% 40%, color-mix(in srgb, ${col} 28%, transparent), #0b0907 75%)`, color: col, ["--glow" as string]: col }
                   : { borderColor: "#3a2d1a", background: "radial-gradient(circle at 50% 40%, #1d1712, #0b0907 75%)", color: "#5b4526" }}>
              <div>
                <Icon size={30}>{s.unlocked ? CHEST : LOCK}</Icon>
                <p className="mt-1 font-display text-[11px] font-bold">{s.unlocked ? s.item.rarity_label : `${Math.min(cur.runs, s.threshold)} / ${s.threshold}`}</p>
                <p className="text-[10px] text-muted">{s.threshold} {s.threshold === 1 ? "Einheit" : "Einheiten"}</p>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted">{cur.runs - (cur.rides ?? 0)} {cur.runs - (cur.rides ?? 0) === 1 ? "Lauf" : "Läufe"}{cur.rides ? ` + ${cur.rides} ${cur.rides === 1 ? "Fahrt" : "Fahrten"} ab 30 min` : ""} diese Woche{cur.sick_days > 0 ? ` · ${cur.sick_days} Krankheitstage, Schwellen gesenkt` : ""}{cur.stone_level ? ` · höchster Stein +${cur.stone_level} bestimmt Slot 1` : ""}</p>
      {(data.vault.veteran || data.vault.claimable.length > 0) && (
        <div className="mt-4 space-y-3">
          {data.vault.veteran && <VaultChoice vault={data.vault.veteran} title="Veteranentruhe · für deine bisherige Reise" onClaim={onClaim} />}
          {data.vault.claimable.map((v) => <VaultChoice key={v.week} vault={v} title={`Woche vom ${dm(v.week)} · ${v.runs} ${v.rides ? "Einheiten" : "Läufe"}`} onClaim={onClaim} />)}
        </div>
      )}
    </Card>
  );
}

// --- Taschen ------------------------------------------------------------------------------
const BAG_ICON = <><path d="M6 8V6a6 6 0 0 1 12 0v2" /><path d="M4 8h16l-1.5 12.5a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5Z" /></>;

// Werkzeug-Mauszeiger (SVG), Spitze oben links.
const cursor = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 3, pointer`;
const TOOL: Record<BagTool, { label: string; verb: string; color: string; icon: React.ReactNode; cursor: string }> = {
  disenchant: {
    label: "Entzaubern", verb: "entzaubert", color: "#b552f7",
    icon: <><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" /><path d="m14 7 3 3" /><path d="M5 6v4" /><path d="M19 14v4" /><path d="M10 2v2" /><path d="M7 8H3" /><path d="M21 16h-4" /><path d="M11 3H9" /></>,
    cursor: cursor('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M5 5 L24 24" stroke="#000" stroke-width="6" stroke-linecap="round"/><path d="M5 5 L24 24" stroke="#b552f7" stroke-width="3" stroke-linecap="round"/><circle cx="5" cy="5" r="3.5" fill="#ffe9a8" stroke="#000"/></svg>'),
  },
  sell: {
    label: "Verkaufen", verb: "verkauft", color: "#e8b923",
    icon: <><circle cx="8" cy="8" r="6" /><path d="M18.09 10.37A6 6 0 1 1 10.34 18" /><path d="M7 6h1v4" /></>,
    cursor: cursor('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><circle cx="11" cy="11" r="8.5" fill="#e8b923" stroke="#000" stroke-width="2"/><circle cx="11" cy="11" r="5" fill="none" stroke="#8a6a12" stroke-width="1.5"/></svg>'),
  },
};

export function HeroBags({ items, gear, data }: { items: HeroItem[]; gear: Gear; data?: Hero }) {
  const { bind, node } = useItemTip(gear);
  // Werkzeugmodus wie im Spiel: aktiv → jeder Klick entzaubert bzw. verkauft sofort; Esc oder erneuter Klick beendet.
  const [tool, setTool] = useState<BagTool | null>(null);
  const [ask, setAsk] = useState<HeroItem | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!tool) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !ask) setTool(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, ask]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 3500); return () => clearTimeout(t); }, [note]);
  const sent = useRef(new Set<string>());  // Doppelklick auf dasselbe Teil schickt nur eine Anfrage
  function run(item: HeroItem, t: BagTool) {
    if (sent.current.has(item.id)) return;
    sent.current.add(item.id);
    void (t === "sell" ? gear.sell(item.id) : gear.disenchant(item.id));
  }
  function applyTool(item: HeroItem) {
    if (!tool) return;
    const what = toolAction(item, tool);
    if (what === "equipped") setNote(`${item.name} ist angelegt – erst ablegen.`);
    else if (what === "memory") setNote(`${item.name} ist ein Erinnerungsstück – nur fürs Archiv, nicht ${TOOL[tool].verb === "verkauft" ? "verkaufbar" : "zerlegbar"}.`);
    else if (what === "confirm") setAsk(item);
    else { setNote(null); run(item, tool); }
  }
  const slotBind = (it: HeroItem) => tool
    ? { ...bind(it), onClick: () => applyTool(it), onContextMenu: undefined, draggable: false, onDragStart: undefined }
    : bind(it);
  const locked = (it: HeroItem) => !!tool && toolAction(it, tool) !== "go" && toolAction(it, tool) !== "confirm";
  const loose = items.filter((it) => !it.equipped && !it.mail);
  const mail = items.filter((it) => it.mail);
  const bags = data?.bags;
  const size = bags?.capacity ?? Math.max(16, Math.ceil(loose.length / 8) * 8);
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <CardTitle title={`Taschen · ${loose.length} / ${size}`} sub="Jeder Lauf droppt Beute – Seltenheit verdient, Gegenstand zufällig. ▲ = besser als angelegt." />
        <span className="flex shrink-0 flex-col items-end gap-1">
          {data?.gold && <Money copper={data.gold.balance} className="text-[12px]" />}
          <span className="flex flex-wrap justify-end gap-1">
            {bags && (
              <span className="flex items-center gap-1 rounded border border-wow-edge-mid bg-black/30 px-2 py-0.5 text-[11px]" aria-label="Taschenplätze"
                    title={[`Rucksack · ${bags.backpack} Plätze`, ...bags.used.map((b) => `${b.name} · ${b.slots} Plätze · ${b.source}`),
                            ...Array.from({ length: Math.max(0, bags.max_bags - bags.used.length) }, () => "Leerer Taschenplatz – Taschen gibt es in Instanzen und bei Bossen")].join("\n")}>
                <Icon size={14}>{BAG_ICON}</Icon>{bags.backpack}
                {bags.used.map((b) => <span key={b.id} style={{ color: TIP_YELLOW }}>+{b.slots}</span>)}
                {bags.used.length < bags.max_bags && <span className="text-wow-edge">+{bags.max_bags - bags.used.length} leer</span>}
              </span>
            )}
            <span className="rounded border border-wow-edge-dim px-2 py-0.5 text-[11px]" style={{ color: "#b552f7" }} title="Aus entzauberten Gegenständen; wertet Gegenstände auf">✦ {gear.dust} Staub</span>
          </span>
        </span>
      </div>
      <div role="toolbar" aria-label="Werkzeug" className="mb-2 flex flex-wrap items-center gap-1.5">
        {(Object.keys(TOOL) as BagTool[]).map((k) => {
          const t = TOOL[k], on = tool === k;
          return <button key={k} type="button" aria-pressed={on} onClick={() => { setTool(on ? null : k); setNote(null); play("click"); }}
                         title={on ? "Werkzeug ablegen (Esc)" : `${t.label}: jeder Klick auf einen Gegenstand ${t.verb} ihn sofort`}
                         className="flex items-center gap-1.5 rounded border px-2.5 py-1 font-display text-xs font-bold transition"
                         style={on ? { borderColor: t.color, color: "#120e0a", background: t.color, boxShadow: `0 0 10px ${t.color}` }
                                   : { borderColor: "#6b5230", color: t.color, background: "linear-gradient(180deg, #3b2c18, #1d150c)" }}>
            <Icon size={14}>{t.icon}</Icon>{t.label}
          </button>;
        })}
        {tool && <span className="text-[11px] text-muted">Klick {TOOL[tool].verb} sofort · ab Legendär mit Rückfrage · <span className="hidden sm:inline"><kbd className="rounded border border-wow-edge-dim px-1">Esc</kbd> beendet</span><span className="sm:hidden">erneut tippen beendet</span></span>}
      </div>
      {note && <p role="status" className="mb-2 rounded border border-wow-edge-dim bg-black/40 px-2 py-1 text-[11px] text-wow-muted">{note}</p>}
      <div className="flex flex-wrap gap-1 rounded-md transition [&_button]:cursor-[inherit]"
           style={tool ? { cursor: TOOL[tool].cursor, boxShadow: `0 0 0 1px ${TOOL[tool].color}, 0 0 14px color-mix(in srgb, ${TOOL[tool].color} 35%, transparent)`, padding: 4, margin: -4 } : undefined}>
        {Array.from({ length: size }, (_, i) => loose[i]
          ? <Slot key={loose[i].id} item={loose[i]} size={40} bind={slotBind(loose[i])} upgrade={!tool && loose[i].ilvl > (gear.equipment[loose[i].slot]?.ilvl ?? 0)} isNew={gear.isNew(loose[i].id)} locked={locked(loose[i])} />
          : <span key={`empty-${i}`} className="wow-slot" style={{ width: 40, height: 40 }} />)}
      </div>
      {mail.length > 0 && (
        <div className="mt-3 rounded-md border border-wow-edge-mid bg-black/30 px-2.5 py-2">
          <p className="mb-1.5 text-[11px] text-muted"><b className="font-display text-sm" style={{ color: TIP_YELLOW }}>✉ Briefkasten · {mail.length}</b> · Taschen voll – verkaufen oder entzaubern, dann rückt die Post nach.</p>
          <div className="flex flex-wrap gap-1 [&_button]:cursor-[inherit]" style={tool ? { cursor: TOOL[tool].cursor } : undefined}>{mail.map((it) => <Slot key={it.id} item={it} size={40} bind={slotBind(it)} locked={locked(it)} />)}</div>
        </div>
      )}
      {ask && tool && <Dialog title={`${ask.name} ${tool === "sell" ? "verkaufen" : "entzaubern"}?`} onClose={() => setAsk(null)}>
        <div className="wow-tip mx-auto w-full max-w-sm"><ItemTooltipBody item={ask} /></div>
        <p className="mt-3 text-center text-sm text-muted">{ask.rarity_label} – das lässt sich nicht rückgängig machen.</p>
        <div className="mt-3 flex justify-center gap-2">
          <button type="button" className={BTN} style={BTN_STYLE} onClick={() => setAsk(null)}>Behalten</button>
          <button type="button" className={BTN} style={{ background: "linear-gradient(180deg, #b8131a, #6e0b0f)", borderColor: GOLD, color: TIP_YELLOW }}
                  onClick={() => { run(ask, tool); setAsk(null); }}>
            {tool === "sell" ? <>Verkaufen · <Money copper={ask.price ?? 0} /></> : `Entzaubern · +${ask.dust} Staub`}
          </button>
        </div>
      </Dialog>}
      {node}
    </Card>
  );
}

// --- Geldbörse ----------------------------------------------------------------------------
/** „Alles reparieren“ mit Kosten; gesperrt, wenn das Gold nicht reicht. */
export function RepairAll({ data, gear }: { data: Hero; gear: Gear }) {
  const [busy, setBusy] = useState(false);
  const cost = data.repair_all_cost ?? 0;
  const worst = Object.values(data.equipment).some((it) => it.durability_state === "broken") ? "broken"
    : Object.values(data.equipment).some((it) => it.durability_state === "damaged") ? "damaged" : "ok";
  if (!cost) return null;
  const short = (data.gold?.balance ?? 0) < cost;
  return <button type="button" disabled={busy || short} className={`${BTN} flex shrink-0 items-center gap-1.5`}
                 style={{ ...BTN_STYLE, ...(worst !== "ok" ? { borderColor: DUR_COLOR[worst] } : {}) }}
                 title={short ? "Zu wenig Gold" : "Alle beschädigten Gegenstände auf 100 % reparieren"}
                 onClick={async () => { setBusy(true); try { await gear.repairAll(); } finally { setBusy(false); } }}>
    Alles reparieren · <Money copper={cost} />
  </button>;
}

export function HeroPurse({ data, gear }: { data: Hero; gear?: Gear }) {
  const g = data.gold;
  if (!g) return null;
  const rates: [string, string][] = [["km", "je Lauf-km"], ["kraft", "je Krafttraining"], ["taeglich", "je Tagesaufgabe"], ["auftrag", "je Auftrag"],
    ["instanz", "je Instanz"], ["boss", "je Boss"], ["event", "je Event"], ["duell", "je Duell"]];
  return (
    <Card>
      <CardTitle title="Geldbörse" sub="Gold verdienst du ab deinem Starttag durch Training und Abenteuer" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-2xl"><Money copper={g.balance} className="text-xl" /></p>
        {gear && <RepairAll data={data} gear={gear} />}
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[12px] text-muted">
        <span>diese Woche +<Money copper={g.week} /></span><span>verkauft <Money copper={g.sold} /></span><span>ausgegeben <Money copper={g.spent} /></span>
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
        {Object.entries(g.sources).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right"><Money copper={v} /></dd></div>)}
      </dl>
      <details className="mt-3 border-t border-wow-edge-dim pt-2">
        <summary className="cursor-pointer text-[11px] font-semibold text-muted">Was bringt wie viel? ▾</summary>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
          {rates.map(([k, label]) => <div key={k} className="contents"><dt className="text-muted">{label}</dt><dd className="text-right"><Money copper={g.rates[k]} /></dd></div>)}
        </dl>
      </details>
    </Card>
  );
}

// --- Kampflog im Chat-Stil ----------------------------------------------------------------
// --- Verweise in eckigen Klammern: Tooltip beim Überfahren, Rechtsklick kopiert zum Posten ----
export const HeroLinkContext = createContext<{ items: Map<string, HeroItem>; achievements: Map<string, Achievement> }>(
  { items: new Map(), achievements: new Map() });

const ACH_RARITY: Record<string, string> = { grau: "Schrott", weiss: "Gewöhnlich", gruen: "Ungewöhnlich", blau: "Selten", lila: "Episch", orange: "Legendär", rot: "Artefakt" };

function linkText(name: string, item?: HeroItem, ach?: Achievement, lines?: string[] | null): string {
  if (item) return `[${item.name}] (${item.rarity_label}, ${item.slot_label}, Stufe ${item.ilvl}) – verdient: ${item.reason}`;
  if (ach) return `[${ach.name}] (Erfolg · ${ACH_RARITY[ach.rarity] ?? ach.rarity} · ${ach.points} Punkte) – ${ach.desc}`;
  return lines?.length ? `[${name}] – ${lines.join(" · ")}` : `[${name}]`;
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* Fallback unten */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}

function LinkTooltipBody({ name, color, item, ach, lines }: { name: string; color: string; item?: HeroItem; ach?: Achievement; lines?: string[] | null }) {
  if (item) return <ItemTooltipBody item={item} />;
  if (ach) {
    const col = rc(ach.rarity);
    return <>
      <p className="text-[15px] font-bold leading-snug" style={{ color: col }}>{ach.icon} {ach.name}</p>
      <p style={{ color: TIP_YELLOW }}>Erfolg · {ACH_RARITY[ach.rarity] ?? ach.rarity} · {ach.points} Punkte</p>
      <p className="text-white">{ach.desc}</p>
      {ach.flavor && <p className="mt-1 italic" style={{ color: TIP_YELLOW }}>„{ach.flavor}“</p>}
      <p className="mt-1 text-[12px] text-wow-poor">{ach.earned ? `Errungen${ach.earned_date ? ` am ${dm(ach.earned_date)}` : ""}` : "Noch nicht errungen"}</p>
    </>;
  }
  return <>
    <p className="text-[15px] font-bold leading-snug" style={{ color }}>{name}</p>
    {(lines ?? []).map((l, i) => <p key={i} style={{ color: i === 0 ? TIP_YELLOW : "#fff" }}>{l}</p>)}
  </>;
}

export function HeroLink({ name, color, item, ach, lines }: { name: string; color: string; item?: HeroItem; ach?: Achievement; lines?: string[] | null }) {
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(null), 2000); return () => clearTimeout(t); }, [copied]);
  const text = linkText(name, item, ach, lines);
  return <>
    <span role="button" tabIndex={0} title="Rechtsklick: zum Posten kopieren"
          className="cursor-pointer hover:underline focus:outline-none focus-visible:underline" style={{ color }}
          onMouseEnter={(e) => setTip({ x: e.clientX, y: e.clientY })}
          onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY })}
          onMouseLeave={() => setTip(null)}
          onClick={(e) => { e.stopPropagation(); setTip(null); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); } }}
          onContextMenu={async (e) => {
            e.preventDefault(); e.stopPropagation();
            const pos = { x: e.clientX, y: e.clientY };
            if (await copyText(text)) { setCopied(pos); play("click"); }
          }}>
      [{name}]
    </span>
    {tip && typeof window !== "undefined" && (
      <div className="wow-tip pointer-events-none fixed z-50 w-72"
           style={{ left: Math.max(12, Math.min(tip.x + 16, window.innerWidth - 300)), top: Math.max(12, Math.min(tip.y + 16, window.innerHeight - 220)) }}>
        <LinkTooltipBody name={name} color={color} item={item} ach={ach} lines={lines} />
        <p className="mt-1.5 border-t border-[#2c3550] pt-1 text-[11px] text-wow-poor">Rechtsklick: zum Posten kopieren</p>
      </div>
    )}
    {copied && (
      <span className="wow-tip pointer-events-none fixed z-50 px-2 py-1 text-[12px]" role="status"
            style={{ left: copied.x + 12, top: copied.y - 30, color: "#1eff00" }}>In die Zwischenablage kopiert</span>
    )}
    {open && (
      <Dialog title={name} onClose={() => setOpen(false)}>
        <div className="wow-tip mx-auto max-w-sm"><LinkTooltipBody name={name} color={color} item={item} ach={ach} lines={lines} /></div>
        <div className="mt-3 text-center">
          <button type="button" className={BTN} style={BTN_STYLE}
                  onClick={async () => { if (await copyText(text)) { setOpen(false); setCopied({ x: window.innerWidth / 2 - 80, y: window.innerHeight - 60 }); } }}>
            Zum Posten kopieren
          </button>
          <p className="mt-2 text-[11px] text-muted">{text}</p>
        </div>
      </Dialog>
    )}
  </>;
}

function LogLine({ e, linkable = true }: { e: Hero["log"][number]; linkable?: boolean }) {
  const ctx = useContext(HeroLinkContext);
  const name = (color: string) => linkable
    ? <HeroLink name={e.name ?? ""} color={color} lines={e.tip}
                item={e.item_id ? ctx.items.get(e.item_id) : undefined}
                ach={e.kind === "erfolg" && e.name ? ctx.achievements.get(e.name) : undefined} />
    : <span style={{ color }}>[{e.name}]</span>;
  switch (e.kind) {
    case "level": return <span style={{ color: TIP_YELLOW }}>Glückwunsch! Ihr habt Stufe {e.level} erreicht{e.name ? ` – ${e.name}` : ""}.</span>;
    case "klasse": return <span style={{ color: "#ff7d0a" }}>Ihr folgt nun dem Pfad: {e.name}.</span>;
    case "erfolg": return <span style={{ color: "#ffff00" }}>Ihr habt den Erfolg {name("#ffff00")} errungen!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "beute": return <span style={{ color: "#00aa00" }}>Ihr erhaltet Beute: {name(e.rarity ? rc(e.rarity) : "#fff")}.</span>;
    case "auftrag": return <span style={{ color: "#ffd100" }}>Auftrag abgeschlossen: {name("#ffd100")}{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "boss": return <span style={{ color: "#ff6a5c" }}>Boss besiegt: {name("#ff6a5c")}!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "instanz": return <span style={{ color: "#3d95ff" }}>Instanz bezwungen: {name("#3d95ff")}{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "gipfel": return <span style={{ color: "#6fd3e8" }}>Gipfel bezwungen: {name("#6fd3e8")}!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "drache": return <span style={{ color: "#ff8000" }}>Speckdrache: {name("#ff8000")}!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "event": return <span style={{ color: "#ff8a3d" }}>Event abgeschlossen: {name("#ff8a3d")}!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "duell": return <span style={{ color: "#a9b8d8" }}>Duell gewonnen gegen {name("#a9b8d8")}{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "reittier": return <span style={{ color: "#ffd100" }}>Neues Reittier: {name("#ff8000")}!</span>;
    case "fahrt": return <span style={{ color: "#d9c08a" }}>{name("#ff8000")} trabte {String(e.km ?? "").replace(".", ",")} km</span>;
    case "tasche": return <span style={{ color: "#00aa00" }}>Ihr erhaltet eine Tasche: {name("#ffffff")}.</span>;
    case "erkundung": return <span style={{ color: "#d9c08a" }}>Neues Gebiet entdeckt: {name("#d9c08a")}!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "verlies": return <span style={{ color: "#c08cff" }}>Verlies bezwungen: {name("#c08cff")}!{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "abschnitt": return <span style={{ color: "#c08cff" }}>Abschnittsboss besiegt: {name("#c08cff")}{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "schrein": return <span style={{ color: "#6fd3e8" }}>Schrein entdeckt: {name("#6fd3e8")}{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "schatz": return <span style={{ color: "#ffd100" }}>Schatz gefunden: {name("#ffd100")}{e.xp ? ` (+${e.xp} EP)` : ""}</span>;
    case "truhe": return <span style={{ color: "#00aa00" }}>Ihr wählt aus der Truhe: {name(e.rarity ? rc(e.rarity) : "#fff")}.</span>;
    case "jahrestag": return <span style={{ color: "#ffe9a8" }}>✦ {e.text.split(":")[0]}: {name(e.rarity ? rc(e.rarity) : "#fff")} – {e.text.split(" – ").slice(1).join(" – ")}</span>;
    default: return <span>{e.text}</span>;
  }
}

export function HeroLog({ data, listClass = "max-h-96" }: { data: Hero; listClass?: string }) {
  return (
    <Card>
      <CardTitle title="Log" sub="Stufenaufstiege, Klassenwechsel, Beute und Erfolge · Namen in [Klammern] überfahren oder antippen, Rechtsklick kopiert zum Posten" />
      <ol className={`wow-chat space-y-0.5 overflow-y-auto p-2.5 ${listClass}`}>
        {data.log.map((e, i) => (
          <li key={i}><span className="mr-1.5 tabular-nums text-wow-gray">[{dm(e.date)}]</span><LogLine e={e} /></li>
        ))}
      </ol>
    </Card>
  );
}

export function HeroRules({ data }: { data: Hero }) {
  const x = data.xp_sources;
  const rows: [string, number][] = [["Laufen", x.laufen], ["Rad", x.rad ?? 0], ["Kraft", x.kraft], ["Alltag", x.alltag], ["Erfolge", x.erfolge], ["Ausgeruht-Bonus", x.ruhebonus], ["Buffs", x.buffs], ["Fokus", x.fokus], ["Talente", x.talente], ["Aufträge", x.auftraege], ["Bosse", x.bosse], ["Instanzen", x.instanzen], ["Tagesaufgaben", x.taeglich], ["Events", x.event], ["Duelle", x.duelle], ["Erkundung", x.erkundung], ["Ereignisse", x.events ?? 0], ["Gipfel", x.gipfel ?? 0], ["Ausrüstung", x.ausruestung ?? 0], ["Klasse", x.klasse ?? 0]];
  return (
    <Card>
      <CardTitle title="Woher deine EP stammen" sub={`Gesamt ${de0(data.hero.xp)} EP seit Beginn deiner Daten`} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums">
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold" style={{ color: TIP_YELLOW }}>{de0(v)}</dd></div>)}
      </dl>
      <details className="mt-3 border-t border-wow-edge-dim pt-2">
        <summary className="cursor-pointer text-[11px] font-semibold text-muted">Wie entstehen EP? ▾</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-muted">
        <li>Lauf: 2 EP je Minute × Puls-Zone (Z1 1,0 · Z2 1,2 · Z3 1,5 · Z4 1,8).</li>
        <li>Kraft: 6 EP je Arbeitssatz, höchstens 180 je Training.</li>
        <li>Ab dem {data.rules.runs_full_xp + 1}. Lauf bzw. {data.rules.workouts_full_xp + 1}. Krafttraining einer Woche nur halbe EP – Erholung zählt.</li>
        <li>Ruhe- und Krankheitstage laden {data.rules.rest_per_day} EP „Ausgeruht“, das die nächsten Trainings-EP verdoppelt.</li>
        <li>Alltag: Schritte über 5.000, Rad und Gehen. Erfolge zählen mit ihren Punkten.</li>
        <li>Buffs: Protein-Ziel am Vortag (Wohlgenährt) und eine Nacht ab 7 h (Erholt) geben je +5 % Trainings-EP.</li>
        <li>Fokus: Läufe passend zur gewählten Spezialisierung geben ab dem Tag der Wahl +10 %.</li>
        <li>Talente wirken ab dem Tag der Wahl; Wochenaufträge geben je 150 EP.</li>
        <li>Monatsbosse geben 400 EP, jeder Instanz-Boss 50 EP.</li>
        <li>Tagesaufgaben geben 50 EP, ein abgeschlossenes Saison-Event 300 EP.</li>
        <li>Ausrüstung wirkt erst ab dem Tag, an dem du sie anlegst, und höchstens +10 % auf Trainings-EP (nach der Halbierung). Umziehen ändert nie vergangene EP.</li>
        <li>Namenszusatz: Zeitfenster (z. B. „des Morgengrauens“) +3 %, Zone (z. B. „der Grundlage“) +5 %; „der Nacht“ wirkt nie. Garnituren geben ab 2 bzw. 4 angelegten Teilen mehr – siehe Tooltip.</li>
      </ul>
      </details>
    </Card>
  );
}

// --- Truhe öffnen: Lichtstrahlen, Gegenstand springt heraus --------------------------------
export function LootReveal({ item, onClose }: { item: HeroItem; onClose: () => void }) {
  useEffect(() => {
    play("chest");
    const t = setTimeout(() => play("loot", item.rarity), 450);
    return () => clearTimeout(t);
  }, [item.rarity]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const col = rc(item.rarity);
  return (
    <div role="dialog" aria-modal="true" aria-label={`Beute: ${item.name}`} onClick={onClose}
         className="ach-fade fixed inset-0 z-50 grid place-items-center overflow-hidden bg-black/75 p-4">
      <div className="relative grid w-full max-w-sm place-items-center" onClick={(e) => e.stopPropagation()}>
        <div className="wow-rays pointer-events-none absolute left-1/2 top-[48px] h-[420px] w-[420px] -ml-[210px] -mt-[210px] rounded-full"
             style={{ ["--ray" as string]: `color-mix(in srgb, ${col} 45%, transparent)` }} />
        <div className="wow-pop relative"><Slot item={item} size={96} /></div>
        <div className="wow-rise relative mt-5 w-full">
          <p className="mb-2 text-center font-display text-xs uppercase tracking-[.3em] text-muted">Ihr erhaltet Beute</p>
          <div className="wow-tip"><ItemTooltipBody item={item} /></div>
          <div className="mt-4 text-center">
            <button type="button" autoFocus onClick={onClose} className={BTN} style={BTN_STYLE}>Einsacken</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Kampflog als Ticker (Handy): neuester Eintrag immer sichtbar, antippen klappt auf -------
export function HeroLogTicker({ data, onOpen }: { data: Hero; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const latest = data.log[0];
  if (!latest) return null;
  return (
    <div className="wow-chat">
      <button type="button" onClick={() => (onOpen ? onOpen() : setOpen((v) => !v))} aria-expanded={onOpen ? undefined : open}
              className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-[12px]">
        <span className="shrink-0 font-display text-[10px] font-bold uppercase tracking-wider" style={{ color: TIP_YELLOW }}>Log</span>
        <span className="min-w-0 flex-1 truncate"><LogLine e={latest} linkable={!onOpen} /></span>
        <span className="shrink-0 text-[11px] text-muted">{onOpen ? "alle ›" : open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <ol className="max-h-64 space-y-0.5 overflow-y-auto border-t border-wow-line px-2.5 py-2 text-[12px]">
          {data.log.map((e, i) => <li key={i}><span className="mr-1.5 tabular-nums text-wow-gray">[{dm(e.date)}]</span><LogLine e={e} /></li>)}
        </ol>
      )}
    </div>
  );
}

// --- Trophäenhalle: Punkte, Stufe, Vitrinen (Archiv + Erinnerungen in den Taschen) -----------
export function HeroTrophyHall({ data, gear }: { data: Hero; gear: Gear }) {
  const { bind, node } = useItemTip(gear);
  const [open, setOpen] = useState(false);  // Vitrinen erst auf Wunsch
  const h = data.hall;
  if (!h) return null;
  const all = new Map([...data.inventory, ...(data.archive ?? [])].map((it) => [it.id, it] as const));
  const pct = ((h.points % h.step) / h.step) * 100;
  return (
    <Card>
      <CardTitle title="Trophäenhalle" sub={`Punkte je Gegenstand nach Seltenheit, je Grund einmal · alle ${h.step} Punkte eine Hallenstufe: +1 % Gold, +1 Taschenplatz`} />
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-display text-2xl font-bold" style={{ color: TIP_YELLOW }}>Stufe {h.level}</span>
        <span className="text-sm tabular-nums">{h.points.toLocaleString("de-DE")} Punkte · nächste Stufe bei {h.next_at.toLocaleString("de-DE")}</span>
        <span className="text-sm" style={{ color: "#1eff00" }}>+{h.gold_pct} % Gold · +{h.bag_slots} Taschenplätze</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-wow-ink"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: TIP_YELLOW }} /></div>
      <p className="mt-1 text-[11px] text-muted">{h.archived} im Archiv · Archivieren: Gegenstand antippen → „Ins Archiv legen“ (ab Episch oder Bestzeit).</p>
      {h.cases.length > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="mt-2 text-[11px] font-semibold text-wow-gold">
        {open ? "Vitrinen zuklappen ▴" : `Vitrinen zeigen · ${h.cases.map((c) => `${c.label} ${c.items.length}`).join(" · ")} ▾`}</button>}
      {open && <div className="mt-3 space-y-3">
        {h.cases.map((c) => (
          <div key={c.key}>
            <p className="mb-1 font-display text-[11px] uppercase tracking-wider text-muted">{c.label} · {c.items.length}</p>
            <div className="flex flex-wrap gap-1.5">
              {c.items.map((id) => all.get(id)).filter(Boolean).map((it) => (
                <span key={it!.id} className={it!.archived ? "opacity-90" : ""}><Slot item={it!} bind={bind(it!)} size={40} /></span>
              ))}
            </div>
          </div>
        ))}
      </div>}
      {h.cases.length === 0 && <p className="mt-3 text-sm text-muted">Noch keine Erinnerungsstücke – epische Beute und Bestzeiten landen hier.</p>}
      {node}
    </Card>
  );
}
