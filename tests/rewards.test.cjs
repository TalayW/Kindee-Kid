"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { calculate, RULES } = require("../rewards.js");
const options = { today: "2026-11-28" };
const food = (id, patch = {}) => ({ id, mode: "manual", name: "ข้าว ไข่ และผัก", groups: { protein: 1, starch: 1, veg: 1, fruit: 0, fat: 0 }, ...patch });
const day = (meals, water = 0) => ({ water, meals: { breakfast: meals, lunch: [], dinner: [], snack: [] } });
const snap = (entries) => ({ entries, dashboardDate: options.today, profile: { name: "เด็กหนึ่ง" } });
const earned = (result, id) => result.badges.find((badge) => badge.id === id).earned;

test("rewards recalculate identically on reload/edit and cap daily behavior points", () => {
  const reviewed = food("first", { ai: { assisted: true, userConfirmed: true }, mode: "food" });
  const input = snap({ "2026-11-28": day([reviewed]) });
  const before = JSON.stringify(input);
  const once = calculate(input, options);
  assert.equal(once.points, RULES.dailyMaximum);
  assert.deepEqual(calculate(input, options), once);
  assert.equal(JSON.stringify(input), before);
  input.entries["2026-11-28"].meals.lunch = Array.from({ length: 20 }, (_, i) => food("extra" + i));
  assert.equal(calculate(input, options).points, 20);
  input.entries["2026-11-28"].meals.breakfast[0].name = "แก้ชื่อมื้อเดิม";
  assert.equal(calculate(input, options).points, 20);
});

test("fat, water, calories, body weight and larger portions do not earn more rewards", () => {
  const input = snap({ "2026-11-28": day([food("first", { groups: { protein: 1, starch: 1, fat: 0 } })]) });
  const initial = calculate(input, options);
  assert.equal(initial.points, 10);
  input.entries["2026-11-28"].water = 20;
  input.entries["2026-11-28"].meals.breakfast[0].groups = { protein: 12, starch: 12, fat: 12 };
  input.profile.weightKg = 10;
  assert.equal(calculate(input, options).points, initial.points);
  assert.equal(earned(calculate(input, options), "food-explorer"), false);
});

test("a reviewed label earns review rewards without inferring variety from nutrients", () => {
  const label = food("label", { mode: "label", groups: { protein: 2, starch: 2, veg: 2 }, label: { user_confirmed: true, protein_g: 8, fat_g: 4 } });
  const result = calculate(snap({ "2026-11-28": day([label]) }), options);
  assert.equal(result.points, 15);
  assert.equal(earned(result, "label-reader"), true);
  assert.equal(earned(result, "careful-review"), true);
  assert.equal(earned(result, "food-explorer"), false);
});

test("unconfirmed AI suggestions are not treated as reviewed", () => {
  const entry = food("ai", { mode: "food", groups: { protein: 1 }, ai: { assisted: true, userConfirmed: false } });
  const result = calculate(snap({ "2026-11-28": day([entry]) }), options);
  assert.equal(result.points, 10);
  assert.equal(earned(result, "careful-review"), false);
});

test("distinct days earn milestones without requiring a consecutive-day streak", () => {
  const entries = {};
  for (const n of [1, 3, 7, 10, 14, 21, 28]) entries["2026-11-" + String(n).padStart(2, "0")] = day([food("day" + n, { groups: { protein: 1 } })]);
  const result = calculate(snap(entries), options);
  assert.equal(result.loggedDays, 7);
  assert.equal(result.points, 70);
  assert.equal(earned(result, "three-days"), true);
  assert.equal(earned(result, "seven-days"), true);
});

test("deleting records removes their points and milestones instead of farming duplicate awards", () => {
  const entries = { "2026-11-26": day([food("a")]), "2026-11-27": day([food("b")]), "2026-11-28": day([food("c")]) };
  assert.equal(earned(calculate(snap(entries), options), "three-days"), true);
  delete entries["2026-11-27"];
  const result = calculate(snap(entries), options);
  assert.equal(result.points, 30);
  assert.equal(earned(result, "three-days"), false);
  assert.equal(calculate(snap({}), options).points, 0);
});

test("new demo records, water-only days, invalid dates and future records do not earn rewards", () => {
  const entries = {
    "2026-11-25": day([food("demo", { isDemo: true })]),
    "2026-11-26": day([], 8),
    "2026-11-27": { ...day([food("demoDay")]), isDemo: true },
    "2026-11-29": day([food("future")]),
    "2026-02-30": day([food("invalid")]),
    broken: day([food("badKey")])
  };
  const result = calculate(snap(entries), options);
  assert.equal(result.points, 0);
  assert.equal(result.loggedDays, 0);
});

test("duplicate record IDs across imported days are not counted twice", () => {
  const same = food("same", { groups: { protein: 1 } });
  const result = calculate(snap({ "2026-11-26": day([same, same]), "2026-11-28": day([same]) }), options);
  assert.equal(result.points, 10);
  assert.equal(result.totalMeals, 1);
  assert.equal(result.loggedDays, 1);
});
