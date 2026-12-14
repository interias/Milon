// Ausrüstung lokal umstellen, bevor der Server antwortet (optimistisch). Spiegelt hero.equip/unequip/equip_best
// und die abgeleiteten Felder (equipment, inventory[].equipped, ilvl_avg, sets[].equipped/bonus).
// Taschen/Briefkasten rechnet erst der nächste Server-Stand neu.
import type { Hero, HeroItem } from "./api";

function rebuild(hero: Hero, equipment: Record<string, HeroItem>): Hero {
  const ids = new Set(Object.values(equipment).map((it) => it.id));
  const inventory = hero.inventory.map((it) => {
    const equipped = ids.has(it.id);
    return equipped === !!it.equipped ? it : { ...it, equipped, ...(equipped ? { mail: false } : {}) };
  });
  const worn = Object.values(equipment);
  const counts = new Map<string, number>();
  for (const it of inventory) if (it.equipped && it.set) counts.set(it.set, (counts.get(it.set) ?? 0) + 1);
  const sets = (hero.sets ?? []).map((s) => {
    const equipped = counts.get(s.suffix) ?? 0;
    return { ...s, equipped, bonus: equipped >= 4 ? "pulsierende Aura" : equipped >= 2 ? "Aura" : null };
  });
  return {
    ...hero, inventory, sets, equipment: Object.fromEntries(Object.entries(equipment).map(([slot, it]) => [slot, { ...it, equipped: true }])),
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
