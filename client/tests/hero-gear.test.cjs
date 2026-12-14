const assert = require('node:assert/strict');
const { test } = require('node:test');
const { applyEquip, applyUnequip, applyEquipBest } = require('../lib/hero-gear.ts');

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
