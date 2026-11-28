const test = require('node:test');
const assert = require('node:assert/strict');
const n = require('../nutrition.js');
const reference = require('../nutrition-reference.js');
const label = (basis, qty, unit, values = {}) => ({ user_confirmed: true, nutrition_basis: basis, consumed_quantity: qty, consumed_unit: unit, energy_kcal: 100, protein_g: 5, ...values });

test('Thai DRI keeps age and sex specific targets rather than adult label RDI', () => {
  assert.equal(n.targets({ age: 6, sex: 'male' }).energy_kcal, 1440);
  assert.equal(n.targets({ age: 8, sex: 'female' }).energy_kcal, 1320);
  assert.equal(n.targets({ age: 9, sex: 'male' }).protein_g, 39);
  assert.equal(n.targets({ age: 12, sex: 'female' }).protein_g, 40);
  assert.equal(n.targets({ age: 12, sex: 'female' }).energy_kcal, 1650);
  assert.equal(n.targets({ age: 13, sex: 'female' }), null);
  assert.equal(n.targets({ age: 35, sex: 'female' }), null, 'adult demo must not reuse child DRI values');
  assert.equal(n.targets({ age: 80, sex: 'male' }), null);
  assert.equal(n.targets({ age: 9, sex: '' }), null);
  assert.equal(n.targets({ age: null, sex: 'male' }), null);
});
test('label quantities scale exactly once across four supported bases', () => {
  assert.equal(n.labelNutrition(label('per_serving', 2, 'serving')).nutrition.energy_kcal, 200);
  assert.equal(n.labelNutrition(label('per_100g', 150, 'g')).nutrition.energy_kcal, 150);
  assert.equal(n.labelNutrition(label('per_100ml', 200, 'ml')).nutrition.protein_g, 10);
  assert.equal(n.labelNutrition(label('per_package', .5, 'package', { servings_per_container: 2 })).nutrition.energy_kcal, 50);
});
test('unreadable numbers remain unknown while a printed zero remains known', () => {
  const out = n.labelNutrition(label('per_serving', 1, 'serving', { protein_g: null, sugars_g: 0, fat_g: '' })).nutrition;
  assert.equal(out.protein_g, null);
  assert.equal(out.sugars_g, 0);
  assert.equal(out.fat_g, null);
  assert.equal(out.fiber_g, null);
});
test('unknown basis, mismatched units, zero amount and unconfirmed label do not silently calculate', () => {
  for (const item of [label('unknown', 1, 'serving'), label('per_100g', 100, 'ml'), label('per_serving', null, 'serving'), label('per_serving', 0, 'serving'), { ...label('per_serving', 1, 'serving'), user_confirmed: false }]) {
    assert.equal(n.labelNutrition(item).nutrition.energy_kcal, null);
    assert.ok(n.labelNutrition(item).reason);
  }
});
test('egg count gets an explicit sourced reference weight and can be overridden', () => {
  const item = n.enrichManualItem({ name: 'ไข่ต้ม', catalogId: 'boiled-egg', quantity: 2, unit: 'ฟอง', grams: null });
  assert.equal(item.grams, 100);
  assert.equal(item.grams_source, 'reference');
  assert.match(item.source_url, /inmu\.mahidol\.ac\.th/);
  const estimated = n.manualNutrition(item);
  assert.equal(estimated.nutrition.energy_kcal, 138);
  assert.equal(estimated.nutrition.protein_g, 13.15);
  assert.equal(estimated.referencePortion, true);
  const override = n.manualNutrition({ ...item, grams: 80, grams_source: 'user' });
  assert.equal(override.nutrition.energy_kcal, 110.4);
  assert.equal(override.referencePortion, false);
});
test('rice reference unit has sourced 60g and total grams are not multiplied twice by count', () => {
  const out = n.manualNutrition({ catalogId: 'rice-cooked', name: 'ข้าวสวย', quantity: 2, unit: 'ทัพพี', grams: null });
  assert.equal(out.grams, 120);
  assert.equal(out.nutrition.energy_kcal, 163.2);
  assert.equal(out.nutrition.protein_g, 2.74);
  const explicit = n.manualNutrition({ catalogId: 'rice-cooked', name: 'ข้าวสวย', quantity: 2, unit: 'ทัพพี', grams: 100 });
  assert.equal(explicit.nutrition.energy_kcal, 136);
});
test('mixed-dish weight stays unknown unless supplied; no invented weight for a plate', () => {
  const unknown = n.manualNutrition({ catalogId: 'chicken-rice', name: 'ข้าวมันไก่', quantity: 1, unit: 'จาน', grams: null });
  assert.equal(unknown.nutrition.energy_kcal, null);
  const known = n.manualNutrition({ catalogId: 'chicken-rice', name: 'ข้าวมันไก่', quantity: 1, unit: 'จาน', grams: 200 });
  assert.equal(known.nutrition.energy_kcal, 396);
  assert.equal(known.nutrition.protein_g, 13.5);
  assert.equal(known.nutrition.sodium_mg, null);
});
test('clearing a reference weight keeps it unknown instead of reinserting a default', () => {
  const item = n.enrichManualItem({ catalogId: 'boiled-egg', name: 'ไข่ต้ม', quantity: 1, unit: 'ฟอง', grams: null });
  item.grams = null; item.grams_source = 'unknown'; item.grams_per_unit = null;
  assert.equal(n.manualNutrition(item).nutrition.energy_kcal, null);
});
test('do not substitute generic milk, fruit or fried egg with a mismatched reference food', () => {
  for (const item of [{ catalogId: 'milk', name: 'นม' }, { catalogId: 'fruit', name: 'ผลไม้' }, { catalogId: 'fried-egg', name: 'ไข่ดาว' }]) {
    assert.equal(n.foodReference(item), null);
    assert.equal(n.manualNutrition({ ...item, grams: 100 }).nutrition.protein_g, null);
  }
});
test('visible area and portions do not turn into nutrient mass', () => {
  const rows = n.entryRows({ id: 'photo1', name: 'ไข่ต้ม', mode: 'food', ai: { userConfirmed: true, visibleItems: [{ name: 'ไข่ต้ม', visibleAreaPercent: 100, portion: 2, grams: null }] } });
  assert.equal(rows[0].nutrition.energy_kcal, null);
  const reviewed = n.entryRows({ id: 'photo2', name: 'ไข่ต้ม', mode: 'food', ai: { userConfirmed: true, visibleItems: [{ name: 'ไข่ต้ม', grams: 50 }] } });
  assert.equal(reviewed[0].nutrition.energy_kcal, 69);
  assert.equal(reviewed[0].estimated, true);
});
test('partial nutrient coverage preserves known subtotal but suppresses remaining amount', () => {
  const day = { meals: { lunch: [{ mode: 'label', name: 'นม', label: label('per_serving', 1, 'serving') }, { mode: 'manual', manualItems: [{ name: 'อาหารใหม่', quantity: 1, unit: 'จาน' }] }] } };
  const out = n.summarizeDay(day, { waterCupMl: 200 }, { water: 6 });
  assert.equal(out.nutrients.energy_kcal.value, 100);
  assert.equal(out.nutrients.energy_kcal.knownCount, 1);
  assert.equal(out.nutrients.energy_kcal.totalCount, 2);
  assert.equal(out.nutrients.energy_kcal.complete, false);
  assert.deepEqual(n.comparison(out.nutrients.energy_kcal, 1000), { percent: 10, remaining: null });
});
test('complete logged amount supports approximate remainder but no negative need', () => {
  assert.deepEqual(n.comparison({ value: 200, complete: true }, 1000), { percent: 20, remaining: 800 });
  assert.deepEqual(n.comparison({ value: 1200, complete: true }, 1000), { percent: 120, remaining: 0 });
  assert.deepEqual(n.comparison({ value: null, complete: false }, 1000), { percent: null, remaining: null });
});
test('demo entries and demo water never count as real consumption; real records on same day still count', () => {
  const out = n.summarizeDay({ water: 7, waterCupMl: 200, waterIsDemo: true, meals: { breakfast: [
    { mode: 'label', isDemo: true, label: label('per_serving', 1, 'serving') },
    { mode: 'label', isDemo: false, label: label('per_serving', 1, 'serving') }
  ] } }, { waterCupMl: 200 }, { water: 6 });
  assert.equal(out.nutrients.energy_kcal.value, 100);
  assert.equal(out.recordCount, 1);
  assert.equal(out.demoEntries, 1);
  assert.equal(out.water.cups, 0);
  assert.equal(out.water.ml, 0);
});
test('historical cup size survives profile change and old unknown sizes stay unknown', () => {
  assert.equal(n.summarizeDay({ water: 3, waterCupMl: 150 }, { waterCupMl: 250 }, { water: 6 }).water.ml, 450);
  const legacy = n.summarizeDay({ water: 3 }, { waterCupMl: 250 }, { water: 6 });
  assert.equal(legacy.water.ml, null);
  assert.equal(legacy.water.legacyCupSize, true);
  assert.equal(legacy.water.goalMl, 1500);
});
test('empty or water-only days do not label nutrient intake zero or deficient', () => {
  for (const day of [undefined, { water: 2, waterCupMl: 200 }]) {
    const out = n.summarizeDay(day);
    assert.equal(out.nutrients.energy_kcal.value, null);
    assert.equal(out.nutrients.protein_g.complete, false);
  }
});
test('seven-day range respects leap day and local calendar strings without timezone shifts', () => {
  assert.deepEqual(n.datesEnding('2024-03-02'), ['2024-02-25', '2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02']);
  assert.deepEqual(n.datesEnding('2026-02-30'), []);
  assert.equal(n.datesEnding('2027-01-02')[0], '2026-12-27');
});
test('all embedded food references are explicit per100g records with source attribution', () => {
  assert.equal(reference.foods.length, 5);
  for (const food of reference.foods) { assert.equal(food.basis, 'per_100g'); assert.match(food.sourceUrl, /selected_id=\d+/); assert.ok(food.nutrition.energy_kcal > 0); }
});
