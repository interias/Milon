const assert = require('node:assert/strict');
const { test } = require('node:test');
const { applyEquip, applyUnequip, applyEquipBest, applyOutfit } = require('../lib/hero-gear.ts');

const item = (id, slot, ilvl, set) => ({ id, slot, ilvl, set, name: id, rarity: 'blau' });
const hero = () => ({
  inventory: [item('a', 'kopf', 100, 'Eule'), item('b', 'kopf', 120, 'Eule'), item('c', 'brust', 90, 'Eule'), item('d', 'brust', 90)],
  equipment: {}, ilvl_avg: null,
  sets: [{ name: 'Garnitur Eule', suffix: 'Eule', owned: 3, equipped: 0, color: '#fff', bonus: null }],
});

test('equip fills the slot, marks the item and updates the average', () => {
  const h = applyEquip(applyEquip(hero(), 'a'), 'c');
  assert.equal(h.equipment.kopf.id, 'a');
  assert.deepEqual(h.inventory.filter((it) => it.equipped).map((it) => it.id), ['a', 'c']);
  assert.equal(h.ilvl_avg, 95);
  assert.equal(h.sets[0].equipped, 2);
  assert.equal(h.sets[0].bonus, 'Aura');
});

test('equipping into a taken slot replaces the old item', () => {
  const h = applyEquip(applyEquip(hero(), 'a'), 'b');
  assert.equal(h.equipment.kopf.id, 'b');
  assert.equal(h.inventory.find((it) => it.id === 'a').equipped, false);
  assert.equal(h.ilvl_avg, 120);
});

test('unequip empties the slot; unknown ids change nothing', () => {
  const h = applyUnequip(applyEquip(hero(), 'a'), 'kopf');
  assert.deepEqual(h.equipment, {});
  assert.equal(h.ilvl_avg, null);
  const same = hero();
  assert.equal(applyEquip(same, 'x'), same);
  assert.equal(applyUnequip(same, 'kopf'), same);
});

test('equip best takes the highest level per slot, first one on a tie', () => {
  const h = applyEquipBest(hero());
  assert.equal(h.equipment.kopf.id, 'b');
  assert.equal(h.equipment.brust.id, 'c');
});

test('outfit equips known pieces, skips missing ones and keeps other slots', () => {
  const start = applyEquip(hero(), 'd');
  const h = applyOutfit(start, { kopf: 'b', ring: 'weg', brust: 'a' });
  assert.equal(h.equipment.kopf.id, 'b');
  assert.equal(h.equipment.brust.id, 'd');  // 'a' passt nicht auf brust → übersprungen
  assert.equal(h.equipment.ring, undefined);
});

test('set bonus flags follow the worn pieces', () => {
  const base = hero();
  base.inventory = base.inventory.map((it) => it.set ? { ...it, set_bonus: [{ pieces: 2, text: 'x' }, { pieces: 4, text: 'y' }] } : it);
  base.sets[0].bonuses = [{ pieces: 2, text: 'x' }, { pieces: 4, text: 'y' }];
  const h = applyEquip(applyEquip(base, 'a'), 'c');
  const a = h.inventory.find((it) => it.id === 'a');
  assert.deepEqual(a.set_bonus.map((b) => b.active), [true, false]);
  assert.equal(a.set_worn, 2);
  assert.equal(h.equipment.kopf.set_worn, 2);
  assert.deepEqual(h.sets[0].bonuses.map((b) => b.active), [true, false]);
});
