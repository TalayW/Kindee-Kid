"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const foodGroups = require("../food-groups.js");
const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\ninit\(\);\s*$/, "");
function harness() {
  const nodes = new Map(), events = [], storage = new Map(), downloads = [], listeners = new Map();
  const makeNode = () => ({
    value: "", textContent: "", innerHTML: "", dataset: {}, files: [], children: [], listeners: new Map(),
    classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} },
    appendChild(child) { this.children.push(child); }, after() {}, setAttribute() {}, removeAttribute() {}, reset() {}, focus() {},
    addEventListener(name, handler) { this.listeners.set(name, handler); }
  });
  const document = { querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, makeNode()); return nodes.get(selector); }, querySelectorAll() { return []; }, createElement: makeNode };
  const context = {
    document, window: { KindeeEntryMode: "food", KindeeFoodGroups: foodGroups,
      localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
      dispatchEvent(event) { events.push(event); (listeners.get(event.type) || []).forEach((handler) => handler(event)); },
      addEventListener(name, handler) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(handler); }, scrollTo() {}
    },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    crypto: webcrypto, console, Date, Map, Set, setTimeout, clearTimeout, URL,
    history: { replaceState() {} }, location: { hash: "#record" }
  };
  vm.createContext(context); vm.runInContext(appSource, context, { filename: "app.js" });
  context.downloadBlob = (name, content, type) => downloads.push({ name, content, type }); context.showToast = () => {};
  return { context, nodes, events, downloads, storage, setEntries(entries) { context.seed = entries; vm.runInContext("state.entries = seed", context); } };
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const legacy = (groups = { protein: 1, dairy: 1, starch: 1, veg: 2 }) => ({ id: "legacy", name: "ข้าวและนม", groups, flags: {}, note: "บันทึกเดิม", photo: "data:image/jpeg;base64,/9j/", createdAt: "2026-11-25T10:00:00Z" });
const day = (entry, water = 0) => ({ water, meals: { breakfast: [entry], lunch: [], dinner: [], snack: [] } });
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const sampleLabel = () => ({ product_name: "นมตัวอย่าง", brand: "", raw_text: "โปรตีน 8 กรัม\nไขมัน อ่านไม่ออก", serving_size_text: "1 กล่อง", nutrition_basis: "per_serving", energy_kcal: 120, protein_g: 8, fat_g: null, sugars_g: 0, unreadable_fields: ["fat_g"], consumed_quantity: null, consumed_unit: "serving", user_confirmed: true, overall_confidence: "medium" });

test("profile patches preserve identity and measuring cup setting without exposing mutable state", () => {
  const h = harness();
  h.context.populateSettings = () => {}; h.context.updateHeaderGreeting = () => {};
  h.context.window.KindeeApp.updateProfile({ name: "เด็กทดสอบ", age: 9, sex: "female", waterCupMl: 250 });
  const result = h.context.window.KindeeApp.updateProfile({ grade: "ป.4" });
  assert.equal(result.name, "เด็กทดสอบ"); assert.equal(result.age, 9); assert.equal(result.sex, "female");
  assert.equal(result.waterCupMl, 250); result.age = 17;
  assert.equal(h.context.window.KindeeApp.getSnapshot().profile.age, 9);
  assert.equal(h.context.normalizeProfile({ waterCupMl: "" }).waterCupMl, 200);
  assert.equal(h.context.normalizeProfile({ waterCupMl: 4000 }).waterCupMl, 200);
  const adult = h.context.window.KindeeApp.updateProfile({ age: 45, grade: "ผู้ใหญ่/กรรมการ" });
  assert.equal(adult.age, 45);
  assert.equal(adult.grade, "ผู้ใหญ่/กรรมการ");
  assert.equal(JSON.parse(h.storage.get("kindee:profile:v1")).age, 45);
  assert.equal(h.context.normalizeProfile({ age: 101 }).age, null);
});

test("demo data never overwrites an existing meal or water log and remains marked through normalization", async () => {
  const h = harness();
  h.context.lastSevenDates = () => ["2026-11-25", "2026-11-26", "2026-11-27"];
  h.context.askConfirm = async () => true;
  h.context.renderDashboard = () => {}; h.context.renderHistory = () => {}; h.context.switchRoute = () => {};
  h.setEntries({ "2026-11-25": day(legacy()), "2026-11-26": { water: 3, meals: {} } });
  await h.context.addDemoData();
  const first = h.context.window.KindeeApp.getSnapshot();
  assert.equal(first.entries["2026-11-25"].meals.breakfast[0].id, "legacy");
  assert.equal(first.entries["2026-11-26"].water, 3);
  assert.equal(first.entries["2026-11-26"].meals.breakfast.length, 0);
  assert.ok(Object.values(first.entries["2026-11-27"].meals).flat().every((entry) => entry.isDemo));
  await h.context.addDemoData();
  assert.deepEqual(plain(h.context.window.KindeeApp.getSnapshot().entries), plain(first.entries));
});

test("legacy milk migrates to protein once, never to fat, retaining history and maximum old totals", () => {
  const { context } = harness();
  const migrated = context.normalizeEntry(legacy());
  assert.equal(migrated.groups.protein, 2); assert.equal(migrated.dairyPortions, 1); assert.equal(migrated.groups.fat, 0);
  assert.equal(Object.hasOwn(migrated.groups, "dairy"), false);
  assert.equal(migrated.photo, legacy().photo); assert.equal(migrated.note, "บันทึกเดิม");
  assert.deepEqual(plain(context.normalizeEntry(plain(migrated))), plain(migrated));
  assert.equal(context.normalizeEntry(legacy({ protein: 6, dairy: 6 })).groups.protein, 12);
  assert.equal(context.normalizeEntry({ groups: { protein: 2, dairy: 1, fat: 0 }, dairyPortions: 1 }).groups.protein, 2);
});

test("label text and nullable nutrients survive entry serialization without creating food groups", () => {
  const { context } = harness();
  const input = { schemaVersion: 3, mode: "label", name: "นม", groups: { protein: 10, fat: 5 }, label: sampleLabel() };
  const entry = context.normalizeEntry(input);
  assert.equal(entry.label.raw_text, sampleLabel().raw_text); assert.equal(entry.label.fat_g, null); assert.equal(entry.label.sugars_g, 0);
  assert.equal(entry.label.consumed_quantity, null); assert.equal(entry.label.protein_g, 8);
  assert.deepEqual(plain(entry.groups), { protein: 0, starch: 0, veg: 0, fruit: 0, fat: 0 });
  assert.equal(entry.ai, null);
  assert.deepEqual(plain(context.normalizeEntry(plain(entry)).label), plain(entry.label));
  const invalid = context.normalizeLabel({ ...sampleLabel(), protein_g: "", energy_kcal: -10, consumed_quantity: "" });
  assert.equal(invalid.protein_g, null); assert.equal(invalid.energy_kcal, null); assert.equal(invalid.consumed_quantity, null);
});

test("legacy structured labels without a valid mode are recovered for review without inferring an amount", () => {
  const { context } = harness();
  const input = { id: "old-label", name: "นมเดิม", label: { ...sampleLabel(), carbohydrate_g: 12, servings_per_container: 2 }, groups: { protein: 3 }, note: "บันทึกเก่า" };
  const migrated = context.normalizeEntry(input);
  assert.equal(migrated.mode, "label"); assert.equal(migrated.source, "label");
  assert.equal(migrated.label.protein_g, 8); assert.equal(migrated.label.carbohydrate_g, 12);
  assert.equal(migrated.label.sugars_g, 0); assert.equal(migrated.label.fat_g, null);
  assert.equal(migrated.label.servings_per_container, 2); assert.equal(migrated.label.consumed_quantity, null);
  assert.equal(migrated.label.user_confirmed, false);
  assert.equal(migrated.note, "บันทึกเก่า"); assert.equal(migrated.label.raw_text, input.label.raw_text);
  assert.deepEqual(plain(migrated.groups), { protein: 0, starch: 0, veg: 0, fruit: 0, fat: 0 });
  assert.deepEqual(plain(context.normalizeEntry(plain(migrated))), plain(migrated));
});

test("legacy OCR text remains reviewable without extracting unverified protein or inventing a serving basis", () => {
  const { context } = harness();
  const entry = context.normalizeEntry({ id: "ocr-text-only", name: "ฉลากเก่า", source: "ocr", label: { raw_text: "โปรตีน 8 กรัม คาร์โบไฮเดรต 12 กรัม", serving_size_text: "200 มล." } });
  assert.equal(entry.mode, "label"); assert.equal(entry.label.raw_text, "โปรตีน 8 กรัม คาร์โบไฮเดรต 12 กรัม");
  assert.equal(entry.label.protein_g, null); assert.equal(entry.label.carbohydrate_g, null);
  assert.equal(entry.label.nutrition_basis, "unknown"); assert.equal(entry.label.consumed_quantity, null);
  assert.equal(entry.label.consumed_unit, ""); assert.equal(entry.label.user_confirmed, false);
});

test("legacy inference never overrides explicit record modes or mistakes a generic caption for a label", () => {
  const { context } = harness();
  for (const mode of ["food", "manual"]) {
    const entry = context.normalizeEntry({ mode, label: sampleLabel() });
    assert.equal(entry.mode, mode); assert.equal(entry.label, null);
  }
  const sourceMode = context.normalizeEntry({ mode: "old-ocr", source: "label", label: { ...sampleLabel(), consumed_quantity: .5 } });
  assert.equal(sourceMode.mode, "label"); assert.equal(sourceMode.label.user_confirmed, true);
  assert.equal(sourceMode.label.consumed_quantity, .5);
  for (const label of [null, [], "ฉลาก", {}, { caption: "รูปอาหาร" }, { product_name: "ข้อความทั่วไป" }]) {
    const entry = context.normalizeEntry({ name: "อาหารเดิม", label });
    assert.equal(entry.mode, "food"); assert.equal(entry.label, null);
  }
});

test("manual nutrient hints retain each known metric, printed zero and source when other nutrients are missing", () => {
  const h = harness(), { context, nodes } = h;
  context.document.getElementById = (id) => context.document.querySelector("#" + id);
  context.window.KindeeNutrition = require("../nutrition.js");
  context.window.KindeeApp.setManualItems([
    { id: "partial-protein", name: "ตัวอย่างโปรตีน", quantity: 1, unit: "ชิ้น", nutrition_basis: "per_unit", nutrition: { energy_kcal: null, protein_g: 8, carbohydrate_g: 12, fat_g: 0, fiber_g: null }, source_url: "https://example.org/label-a", source_label: "ฉลากตัวอย่าง A" },
    { id: "partial-energy", name: "ตัวอย่างพลังงาน", quantity: 1, unit: "ชิ้น", nutrition_basis: "per_unit", nutrition: { energy_kcal: 120, protein_g: null, carbohydrate_g: 20, fat_g: 3, fiber_g: 1 }, source_url: "https://example.org/label-b", source_label: "ฉลากตัวอย่าง B" }
  ]);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "manual-entry.js"), "utf8"), context, { filename: "manual-entry.js" });
  const html = nodes.get("#manualItemsList").innerHTML;
  assert.match(html, /โปรตีน 8 กรัม/); assert.match(html, /คาร์โบไฮเดรต 12 กรัม/); assert.match(html, /ไขมัน 0 กรัม/);
  assert.match(html, /พลังงาน 120 kcal/); assert.match(html, /คาร์โบไฮเดรต 20 กรัม/); assert.match(html, /ใยอาหาร 1 กรัม/);
  assert.match(html, /ยังไม่ทราบ: พลังงาน · ใยอาหาร/); assert.match(html, /ยังไม่ทราบ: โปรตีน/);
  assert.doesNotMatch(html, /พลังงาน 0 kcal|โปรตีน 0 กรัม/);
  assert.match(html, /ค่าประมาณสำหรับปริมาณที่บันทึก/);
  assert.match(html, /href="https:\/\/example\.org\/label-a"/); assert.match(html, /ฉลากตัวอย่าง B/);
});

test("manual group changes keep invalidation semantics and explain clearing a prior AI review", () => {
  const h = harness(), notices = [];
  h.context.showToast = (message) => notices.push(message);
  h.context.document.querySelector("#aiMeta").value = JSON.stringify({ assisted: true, userConfirmed: true });
  h.context.invalidateAiForManualPortions();
  assert.equal(h.nodes.get("#aiMeta").value, "");
  assert.equal(h.events.at(-1).type, "kindee:ai-reset"); assert.equal(h.events.at(-1).detail.reason, "manual-portions");
  assert.match(notices[0], /ผล AI และน้ำหนักเดิมถูกล้าง/); assert.match(notices[0], /ตรวจอาหารและน้ำหนักอีกครั้ง/);
  h.context.invalidateAiForManualPortions(); assert.equal(notices.length, 1);
  h.context.window.KindeeAI = { hasPendingFoodReview: () => true };
  h.context.invalidateAiForManualPortions(); assert.equal(notices.length, 2);
});

test("the public edit action delegates to the existing meal editor without changing stored labels", () => {
  const h = harness();
  assert.equal(h.context.window.KindeeApp.editEntry, h.context.editEntry);
  const label = { ...sampleLabel(), consumed_quantity: 1 };
  h.setEntries({ "2026-11-25": day({ id: "repair-label", mode: "label", name: "นมที่บันทึก", label }) });
  h.context.switchRoute = () => {};
  h.context.window.KindeeApp.editEntry("2026-11-25", "breakfast", "repair-label");
  assert.equal(h.nodes.get("#editingId").value, "repair-label");
  assert.equal(h.context.window.KindeeApp.getLabelDraft().protein_g, 8);
  const loaded = h.events.find((event) => event.type === "kindee:record-loaded");
  assert.equal(loaded.detail.mode, "label"); assert.equal(loaded.detail.label.consumed_quantity, 1);
});

test("manual quantities, optional grams, sources and unknown nutrients survive save/import normalization", () => {
  const { context } = harness();
  const items = [{ id: "egg-1", catalogId: "boiled-egg", name: "ไข่ต้ม", quantity: 2, unit: "ฟอง", groups: { protein: 1 }, groupKeys: ["protein"], group: "protein", grams: null, grams_per_unit: null, nutrition: null, source: "catalog" }];
  const entry = context.normalizeEntry({ schemaVersion: 3, mode: "manual", name: "ไข่ต้ม 2 ฟอง", groups: { protein: 2 }, manualItems: items });
  assert.equal(entry.manualItems[0].quantity, 2); assert.equal(entry.manualItems[0].unit, "ฟอง"); assert.equal(entry.manualItems[0].nutrition, null); assert.equal(entry.manualItems[0].grams, null);
  assert.deepEqual(plain(context.normalizeEntry(plain(entry)).manualItems), plain(entry.manualItems));
  const referenced = context.normalizeManualItems([{ ...items[0], grams: 100, grams_per_unit: 50, grams_source: "user", nutrition: { energy_kcal: 150, protein_g: 12, fat_g: null }, source_url: "https://example.org/reference", source_label: "Reference fixture" }])[0];
  assert.equal(referenced.nutrition.fat_g, null); assert.equal(referenced.grams_source, "user"); assert.equal(referenced.nutrition.protein_g, 12);
  assert.equal(context.normalizeManualItems([{ ...items[0], source_url: "javascript:alert(1)" }])[0].source_url, "");
});

test("AI visible area percentages and uncertain grams survive migration", () => {
  const { context } = harness();
  const normalized = context.normalizeAiMetadata({ assisted: true, schemaVersion: 3, userConfirmed: true, confidence: "medium", items: ["ข้าว"], groups: { starch: 1 }, visibleItems: [{ name: "ข้าว", group: "starch", estimatedGrams: null, visibleAreaPercent: 75, portion: 1, confidence: "medium" }], visualProportions: { starch: 75, protein: 25, fat: null }, proportionBasis: "visible_food_area", fatStatus: "uncertain" });
  assert.equal(normalized.visibleItems[0].estimatedGrams, null); assert.equal(normalized.visibleItems[0].visibleAreaPercent, 75);
  assert.equal(normalized.visualProportions.fat, null); assert.equal(normalized.proportionBasis, "visible_food_area");
});

test("edited food review cannot save stale portions and preserves corrections after reconfirming", () => {
  const h = harness(), { context, nodes } = h, notices = [];
  const input = (value) => Object.assign(context.document.createElement("input"), { value, reportValidity() { return true; } });
  const name = input("ข้าวสวย"), portion = input("1"), itemName = input("ข้าวสวย");
  const group = input("starch"), area = input("100"), grams = input("100");
  const apply = input(""), add = input(""), summary = input("");
  const fields = { "[data-item-name]": itemName, "[data-item-group]": group, "[data-item-portion]": portion, "[data-item-area]": area, "[data-item-grams]": grams };
  const row = { querySelector: (selector) => fields[selector] || null };
  const controls = [name, itemName, group, portion, area, grams];
  const result = context.document.querySelector("#aiResult");
  // Minimal DOM adapter: exercise the real AI event handlers and meal save,
  // while the existing browser suite covers the generated HTML itself.
  result.querySelector = (selector) => ({ "[data-food-name]": name, "#kdFoodSummary": summary, "#applyAiResultButton": apply, "#kdAddFoodItem": add }[selector] || null);
  result.querySelectorAll = (selector) => selector === "[data-food-row]" ? [row] : ["input,select", "input"].includes(selector) ? controls : [];
  context.document.getElementById = (id) => context.document.querySelector("#" + id);
  context.document.querySelector("#photoPreview").querySelector = () => null;
  context.MutationObserver = class { observe() {} };
  Object.assign(context.location, { protocol: "https:", hostname: "talayw.github.io", origin: "https://talayw.github.io" });
  context.renderPlatePreview = () => {};
  context.renderDashboard = () => {}; context.renderHistory = () => {}; context.switchRoute = () => {}; context.resetMealForm = () => {};
  context.showToast = (message) => notices.push(message);
  context.window.showToast = context.showToast;
  context.window.setAllPortions = context.setAllPortions;
  context.window.setDairyPortions = context.setDairyPortions;
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "ai.js"), "utf8"), context, { filename: "ai.js" });
  nodes.get("#mealDate").value = "2026-11-28"; nodes.get("#mealType").value = "breakfast";
  context.window.dispatchEvent(new context.CustomEvent("kindee:ai-load", { detail: {
    assisted: true, mealName: "ข้าวสวย", visibleItems: [{ name: "ข้าวสวย", group: "starch", portion: 1, visibleAreaPercent: 100, estimatedGrams: 100 }], groups: { starch: 1 }
  } }));
  apply.listeners.get("click")();
  assert.equal(JSON.parse(nodes.get("#aiMeta").value).groups.starch, 1);
  portion.value = "2"; grams.value = "200"; name.value = "ข้าวสวยที่แก้แล้ว";
  portion.listeners.get("input")();
  assert.equal(nodes.get("#aiMeta").value, "");
  context.saveMeal({ preventDefault() {} });
  assert.deepEqual(plain(context.window.KindeeApp.getSnapshot().entries), {});
  assert.match(notices.at(-1), /ยืนยันผลอาหาร/);
  assert.equal(portion.value, "2"); assert.equal(grams.value, "200");
  apply.listeners.get("click")();
  context.saveMeal({ preventDefault() {} });
  const saved = context.window.KindeeApp.getSnapshot().entries["2026-11-28"].meals.breakfast;
  assert.equal(saved.length, 1); assert.equal(saved[0].name, "ข้าวสวยที่แก้แล้ว");
  assert.equal(saved[0].groups.starch, 2); assert.equal(saved[0].ai.userConfirmed, true);
  assert.equal(saved[0].ai.visibleItems[0].portion, 2); assert.equal(saved[0].ai.visibleItems[0].estimatedGrams, 200);
  // Explicit manual portion edits clear the AI review and remain savable.
  context.setPortion("starch", 3); context.invalidateAiForManualPortions();
  context.saveMeal({ preventDefault() {} });
  const manual = context.window.KindeeApp.getSnapshot().entries["2026-11-28"].meals.breakfast[1];
  assert.equal(manual.groups.starch, 3); assert.equal(manual.ai, null);
});

test("CSV and JSON keep all three record types; milk aggregates only once", () => {
  const h = harness();
  h.setEntries({ "2026-11-25": { water: 2, meals: { breakfast: [legacy()], lunch: [{ mode: "label", name: "ฉลาก", label: sampleLabel() }], snack: [{ mode: "manual", name: "อาหารพิเศษ", manualItems: [{ name: "อาหารพิเศษ", quantity: 1, unit: "จาน" }] }] } } });
  const summary = h.context.aggregateDay("2026-11-25"); assert.equal(summary.totals.protein, 2); assert.equal(summary.totals.dairy, 1);
  h.context.exportJson();
  const backup = JSON.parse(h.downloads[0].content); assert.equal(backup.version, 3);
  const roundtrip = h.context.normalizeDay(backup.entries["2026-11-25"]);
  assert.equal(roundtrip.meals.lunch[0].label.energy_kcal, 120); assert.equal(roundtrip.meals.snack[0].manualItems[0].quantity, 1);
  h.context.exportCsv();
  const csv = h.downloads[1].content; assert.match(csv, /label_json,manual_items_json/); assert.match(csv, /นมตัวอย่าง/); assert.match(csv, /อาหารพิเศษ/);
});

test("fat quantities do not create a score incentive", () => {
  const h = harness(); h.setEntries({ "2026-11-25": day(legacy(), 2) });
  const before = h.context.calculateScore("2026-11-25").score;
  vm.runInContext('state.entries["2026-11-25"].meals.breakfast[0].groups.fat = 12', h.context);
  assert.equal(h.context.calculateScore("2026-11-25").score, before);
});

test("snapshot copies state and profile age/sex persist with data-changed events", () => {
  const h = harness();
  h.nodes.get("#profileName").value = "เด็กหนึ่ง"; h.nodes.get("#profileAge").value = "10"; h.nodes.get("#profileSex").value = "female";
  h.context.saveProfile({ preventDefault() {} });
  const snapshot = h.context.window.KindeeApp.getSnapshot(); assert.equal(snapshot.profile.age, 10); assert.equal(snapshot.profile.sex, "female");
  snapshot.profile.age = 18; assert.equal(h.context.window.KindeeApp.getSnapshot().profile.age, 10);
  assert.ok(h.events.some((event) => event.type === "kindee:data-changed"));
  assert.equal(JSON.parse(h.storage.get("kindee:profile:v1")).age, 10);
});

test("high resolution analysis stays in memory and only the thumbnail is stored in an entry", async () => {
  const h = harness();
  h.context.preparePhoto = async () => ({ analysis: "data:image/jpeg;base64,YW5hbHlzaXM=", thumbnail: "data:image/jpeg;base64,dGh1bWI=" });
  h.nodes.get("#aiMeta").value = "old"; h.context.window.KindeeApp.setLabelDraft(sampleLabel());
  assert.equal(await h.context.window.KindeeApp.setPhotoFile({ type: "image/jpeg" }), true);
  assert.equal(h.context.window.KindeeApp.getPhotoForAnalysis(), "data:image/jpeg;base64,YW5hbHlzaXM=");
  assert.equal(vm.runInContext("state.currentPhoto", h.context), "data:image/jpeg;base64,dGh1bWI=");
  assert.equal(h.nodes.get("#aiMeta").value, ""); assert.equal(h.context.window.KindeeApp.getLabelDraft(), null);
  h.context.removeCurrentPhoto(); assert.equal(h.context.window.KindeeApp.getPhotoForAnalysis(), "");
});

test("slow photo loads cannot overwrite a newer image or a mode change", async () => {
  const h = harness(), first = deferred();
  let call = 0;
  h.context.preparePhoto = () => ++call === 1 ? first.promise : Promise.resolve({ analysis: "data:image/jpeg;base64,bmV3", thumbnail: "data:image/jpeg;base64,bmV3" });
  const old = h.context.window.KindeeApp.setPhotoFile({ type: "image/jpeg" });
  assert.equal(await h.context.window.KindeeApp.setPhotoFile({ type: "image/jpeg" }), true);
  first.resolve({ analysis: "data:image/jpeg;base64,b2xk", thumbnail: "data:image/jpeg;base64,b2xk" });
  assert.equal(await old, false); assert.equal(h.context.window.KindeeApp.getPhotoForAnalysis(), "data:image/jpeg;base64,bmV3");
  const pending = deferred(); h.context.preparePhoto = () => pending.promise;
  const crossMode = h.context.window.KindeeApp.setPhotoFile({ type: "image/jpeg" }); h.context.window.KindeeEntryMode = "label";
  pending.resolve({ analysis: "data:image/jpeg;base64,b2xk", thumbnail: "data:image/jpeg;base64,b2xk" });
  assert.equal(await crossMode, false);
});

test("failed imageBitmap decoding falls back to standard image decoding for iOS-like browsers", async () => {
  const h = harness(); let revoked = false;
  h.context.window.createImageBitmap = async () => { throw new Error("Unsupported decoder"); };
  h.context.URL = { createObjectURL() { return "blob:test"; }, revokeObjectURL() { revoked = true; } };
  h.context.Image = class { set src(value) { this.width = 400; this.height = 300; Promise.resolve().then(() => this.onload()); } };
  const image = await h.context.fileToImage({ type: "image/jpeg" }); assert.equal(image.width, 400); assert.equal(revoked, true);
});

test("food-group mass helper does not convert unknown mass into measured zero and rounds to100", () => {
  const result = foodGroups.calculateProportions([{ group: "protein", grams: 1 }, { group: "veg", grams: 1 }, { group: "starch", grams: 1 }, { group: "fat", grams: null }]);
  assert.equal(result.groups.reduce((sum, row) => sum + row.percent, 0), 100); assert.equal(result.unknownCount, 1);
  assert.equal(foodGroups.calculateProportions([{ group: "fruit", grams: null }]).hasData, false);
});
