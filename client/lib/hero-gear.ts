// Ausrüstung lokal umstellen, bevor der Server antwortet (optimistisch). Spiegelt hero.equip/unequip/equip_best
// und die abgeleiteten Felder (equipment, inventory[].equipped, ilvl_avg, sets[].equipped/bonus).
// Taschen/Briefkasten rechnet erst der nächste Server-Stand neu.
import type { Hero, HeroItem } from "./api";

function rebuild(hero: Hero, equipment: Record<string, HeroItem>): Hero {
  const ids = new Set(Object.values(equipment).map((it) => it.id));
  const counts = new Map<string, number>();
  for (const it of hero.inventory) if (ids.has(it.id) && it.set) counts.set(it.set, (counts.get(it.set) ?? 0) + 1);
  const inventory = hero.inventory.map((it) => {
    const equipped = ids.has(it.id);
    const setWorn = it.set ? counts.get(it.set) ?? 0 : 0;
    const bonus = it.set_bonus?.map((b) => ({ ...b, active: setWorn >= b.pieces }));
    return { ...it, equipped, set_worn: setWorn, ...(bonus ? { set_bonus: bonus } : {}), ...(equipped ? { mail: false } : {}) };
  });
  const worn = Object.values(equipment);
  const sets = (hero.sets ?? []).map((s) => {
    const equipped = counts.get(s.suffix) ?? 0;
    return { ...s, equipped, bonus: equipped >= 4 ? "pulsierende Aura" : equipped >= 2 ? "Aura" : null,
             ...(s.bonuses ? { bonuses: s.bonuses.map((b) => ({ ...b, active: equipped >= b.pieces })) } : {}) };
  });
  const byId = new Map(inventory.map((it) => [it.id, it] as const));
  return {
    ...hero, inventory, sets, equipment: Object.fromEntries(Object.entries(equipment).map(([slot, it]) => [slot, { ...(byId.get(it.id) ?? it), equipped: true }])),
    ilvl_avg: worn.length ? Math.round(worn.reduce((sum, it) => sum + it.ilvl, 0) / worn.length) : null,
  };
}

/** Legt einen Gegenstand an (ersetzt seinen Platz); unbekannte Id → unverändert. */
export function applyEquip(hero: Hero, itemId: string): Hero {
  const item = hero.inventory.find((it) => it.id === itemId);
  if (!item) return hero;
  return rebuild(hero, { ...hero.equipment, [item.slot]: item });
}

export function applyUnequip(hero: Hero, slot: string): Hero {
  if (!hero.equipment[slot]) return hero;
  const equipment = { ...hero.equipment };
  delete equipment[slot];
  return rebuild(hero, equipment);
}

/** Je Platz der Gegenstand mit der höchsten Stufe (bei Gleichstand der erste, wie der Server). */
export function applyEquipBest(hero: Hero): Hero {
  const best: Record<string, HeroItem> = { ...hero.equipment };
  const chosen: Record<string, HeroItem> = {};
  for (const it of hero.inventory) {
    if (!chosen[it.slot] || it.ilvl > chosen[it.slot].ilvl) chosen[it.slot] = it;
  }
  return rebuild(hero, { ...best, ...chosen });
}

/** Legt ein gespeichertes Set an (wie hero.wear_outfit): fehlende Teile überspringen, andere Plätze bleiben. */
export function applyOutfit(hero: Hero, slots: Record<string, string>): Hero {
  const equipment = { ...hero.equipment };
  for (const [slot, id] of Object.entries(slots)) {
    const item = hero.inventory.find((it) => it.id === id && it.slot === slot);
    if (item) equipment[slot] = item;
  }
  return rebuild(hero, equipment);
}

export type BagTool = "disenchant" | "sell";
/** Ab hier fragt der Werkzeugmodus nach (Legendär, Artefakt). */
const CONFIRM_RARITIES = new Set(["orange", "rot"]);

/** Was ein Klick mit aktivem Werkzeug tut: gesperrt (angelegt, Erinnerungsstück, archiviert), nachfragen oder sofort. */
export function toolAction(item: HeroItem, tool: BagTool): "equipped" | "memory" | "confirm" | "go" {
  if (item.equipped) return "equipped";
  if (item.archived || item.archivable || (tool === "sell" ? item.price == null : item.dust == null)) return "memory";
  return CONFIRM_RARITIES.has(item.rarity) ? "confirm" : "go";
}

/** Verkaufen/Entzaubern lokal: Gegenstand verschwindet, Gold bzw. Staub kommt dazu.
 *  Der Briefkasten rückt erst mit dem nächsten Server-Stand nach. */
export function applyRemove(hero: Hero, itemId: string, tool: BagTool): Hero {
  const item = hero.inventory.find((it) => it.id === itemId);
  if (!item || toolAction(item, tool) === "equipped" || toolAction(item, tool) === "memory") return hero;
  const inventory = hero.inventory.filter((it) => it.id !== itemId);
  if (tool === "disenchant") return { ...hero, inventory, dust: hero.dust + (item.dust ?? 0) };
  const price = item.price ?? 0;
  return { ...hero, inventory, gold: hero.gold && { ...hero.gold, balance: hero.gold.balance + price, sold: hero.gold.sold + price } };
}

/** Legt einzelne Gegenstände an (Saison-Vorschlag ohne gespeichertes Set). */
export function applyItems(hero: Hero, ids: string[]): Hero {
  return ids.reduce(applyEquip, hero);
}
