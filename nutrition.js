(function (root, factory) {
  "use strict";
  const reference = root ? root.KindeeNutritionReference : require("./nutrition-reference.js");
  const api = factory(reference);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.KindeeNutrition = api;
    const start = () => api.mountUI(root);
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  }
})(typeof window !== "undefined" ? window : null, function (reference) {
  "use strict";
  const KEYS = ["energy_kcal", "protein_g", "carbohydrate_g", "fat_g", "sugars_g", "saturated_fat_g", "sodium_mg", "fiber_g"];
  const MEALS = { breakfast: "เช้า", lunch: "กลางวัน", dinner: "เย็น", snack: "อาหารว่าง" };
  const number = (v) => v === null || v === undefined || String(v).trim() === "" ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
  const round = (v) => Math.round(v * 100) / 100;
  const emptyNutrition = () => Object.fromEntries(KEYS.map((k) => [k, null]));
  const escape = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (v, digits = 1) => v === null || v === undefined ? "—" : Number(v).toLocaleString("th-TH", { maximumFractionDigits: digits });
  function targets(profile = {}) {
    const age = number(profile.age);
    if (age === null) return null;
    return reference?.dri.rows.find((row) => age >= row.minAge && age < row.maxAge + 1 && row.sex === profile.sex) || null;
  }
  function foodReference(item = {}) {
    const name = String(item.name || item.name_th || "").trim();
    return reference?.foods.find((row) => item.catalogId ? row.catalogId === item.catalogId : row.aliases.includes(name)) || null;
  }
  function enrichManualItem(item) {
    const result = { ...item };
    const ref = foodReference(result);
    if (!ref || result.nutrition) return result;
    result.nutrition = { ...emptyNutrition(), ...ref.nutrition };
    result.nutrition_basis = ref.basis;
    result.source_url = ref.sourceUrl;
    result.source_label = ref.sourceName;
    const grams = number(result.grams);
    const quantity = number(result.quantity) ?? 1;
    if (grams !== null) {
      result.grams = grams;
      result.grams_per_unit = quantity > 0 ? grams / quantity : null;
      result.grams_source = result.grams_source === "reference" ? "reference" : "user";
    } else if (result.unit === "กรัม") {
      result.grams = quantity; result.grams_per_unit = 1; result.grams_source = "user";
    } else if (ref.portion && result.unit === ref.portion.unit) {
      result.grams = round(quantity * ref.portion.grams);
      result.grams_per_unit = ref.portion.grams;
      result.grams_source = "reference";
    }
    return result;
  }
  function scaleNutrition(values, factor) {
    const out = emptyNutrition();
    if (number(factor) === null) return out;
    for (const key of KEYS) { const value = number(values?.[key]); out[key] = value === null ? null : round(value * factor); }
    return out;
  }
  function labelNutrition(label) {
    if (!label?.user_confirmed) return { nutrition: emptyNutrition(), reason: "ยังไม่ได้ตรวจยืนยันฉลาก", source: "label" };
    const qty = number(label.consumed_quantity);
    if (qty === null || qty <= 0) return { nutrition: emptyNutrition(), reason: "ยังไม่ทราบปริมาณที่กินจริง", source: "label" };
    const units = { per_serving: "serving", per_100g: "g", per_100ml: "ml", per_package: "package" };
    const basis = label.nutrition_basis;
    if (!units[basis] || label.consumed_unit !== units[basis]) return { nutrition: emptyNutrition(), reason: "ฐานปริมาณหรือหน่วยฉลากยังไม่ตรงกัน", source: "label" };
    const factor = basis === "per_100g" || basis === "per_100ml" ? qty / 100 : qty;
    return { nutrition: scaleNutrition(label, factor), reason: "", source: "label", estimated: false };
  }
  function manualNutrition(rawItem = {}) {
    const item = enrichManualItem(rawItem);
    if (!item.nutrition) return { nutrition: emptyNutrition(), reason: "ยังไม่มีค่าสารอาหารอ้างอิงของอาหารนี้", source: "manual" };
    let factor = null;
    if (item.nutrition_basis === "per_unit") factor = number(item.quantity);
    if (item.nutrition_basis === "per_100g" && number(item.grams) !== null) factor = number(item.grams) / 100;
    if (item.nutrition_basis === "per_100ml" && ["มล.", "มิลลิลิตร", "ml"].includes(item.unit)) factor = number(item.quantity) / 100;
    if (factor === null) return { nutrition: emptyNutrition(), reason: "กรอกน้ำหนักส่วนที่กินได้หรือปริมาตรตามฐานข้อมูล", source: "manual" };
    return { nutrition: scaleNutrition(item.nutrition, factor), reason: "", source: "manual", estimated: true, referencePortion: item.grams_source === "reference", grams: number(item.grams), sourceLabel: item.source_label, sourceUrl: item.source_url };
  }
  function entryRows(entry, mealType = "") {
    if (!entry || entry.isDemo) return [];
    const common = { entryId: entry.id, mealType };
    if (entry.mode === "label") return [{ ...common, name: entry.name, ...labelNutrition(entry.label) }];
    if (entry.mode === "manual" && entry.manualItems?.length) return entry.manualItems.map((item) => ({ ...common, name: item.name, ...manualNutrition(item) }));
    // Photographs do not establish edible mass. Reviewed, exact named foods may
    // use their explicitly retained gram estimate; visible area is never mass.
    if (entry.ai?.userConfirmed && entry.ai?.visibleItems?.length) return entry.ai.visibleItems.map((item) => {
      const ref = foodReference(item), grams = number(item.grams ?? item.estimatedGrams);
      if (!ref || grams === null) return { ...common, name: item.name, nutrition: emptyNutrition(), reason: !ref ? "ยังไม่พบอาหารตรงกับฐานข้อมูล" : "ภาพยังไม่ให้ข้อมูลน้ำหนักที่ตรวจแล้ว", source: "photo" };
      return { ...common, name: item.name, nutrition: scaleNutrition(ref.nutrition, grams / 100), reason: "", source: "photo", estimated: true, sourceLabel: ref.sourceName, sourceUrl: ref.sourceUrl, grams };
    });
    return [{ ...common, name: entry.name || "มื้ออาหาร", nutrition: emptyNutrition(), reason: "ยังไม่มีฉลากหรือน้ำหนักและค่าสารอาหารที่ตรวจแล้ว", source: "photo" }];
  }
  function aggregate(rows) {
    return Object.fromEntries(KEYS.map((key) => {
      const values = rows.map((row) => number(row.nutrition?.[key])).filter((v) => v !== null);
      return [key, { value: values.length ? round(values.reduce((a, b) => a + b, 0)) : null, knownCount: values.length, totalCount: rows.length, complete: rows.length > 0 && values.length === rows.length }];
    }));
  }
  function summarizeDay(day = {}, profile = {}, goals = {}) {
    const rows = [], meals = {}, entries = [];
    let demoEntries = 0;
    for (const key of Object.keys(MEALS)) {
      const records = Array.isArray(day.meals?.[key]) ? day.meals[key] : [];
      const mealRows = [];
      for (const entry of records) { if (entry?.isDemo) { demoEntries++; continue; } entries.push(entry); mealRows.push(...entryRows(entry, key)); }
      rows.push(...mealRows); meals[key] = aggregate(mealRows);
    }
    const cupMl = number(day.waterCupMl);
    const cups = day.waterIsDemo ? 0 : (number(day.water) ?? 0);
    const targetCupMl = number(profile.waterCupMl) || 200;
    const goalCups = number(goals.water) || 6;
    return {
      rows, nutrients: aggregate(rows), meals, recordCount: entries.length, demoEntries,
      estimated: rows.some((row) => row.estimated),
      water: { cups, cupMl, ml: cups === 0 ? 0 : cupMl ? round(cups * cupMl) : null,
        goalCups, goalMl: round(goalCups * targetCupMl), targetCupMl, legacyCupSize: cups > 0 && cupMl === null, isDemo: !!day.waterIsDemo }
    };
  }
  function datesEnding(date, count = 7) {
    const match = String(date).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return [];
    const end = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (end.toISOString().slice(0, 10) !== date) return [];
    return Array.from({ length: count }, (_, i) => { const d = new Date(end); d.setUTCDate(d.getUTCDate() - count + 1 + i); return d.toISOString().slice(0, 10); });
  }
  function comparison(metric, target) {
    const known = number(metric?.value), goal = number(target);
    return { percent: known !== null && goal > 0 ? round(known / goal * 100) : null, remaining: metric?.complete && known !== null && goal > 0 ? round(Math.max(0, goal - known)) : null };
  }
  function shortDate(date) { return `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`; }

  function mountUI(win) {
    const doc = win.document;
    if (!win.KindeeApp || !reference) return;
    const mount = doc.getElementById("nutritionMount"), profileMount = doc.getElementById("nutritionProfileMount");
    if (!mount && !profileMount) return;
    let view = "week";
    if (profileMount) {
      profileMount.innerHTML = `<section class="kd-nut-profile" aria-labelledby="kdNutritionProfileTitle"><p class="eyebrow">สำหรับนักเรียนและผู้ทดลองใช้</p><h3 id="kdNutritionProfileTitle">ข้อมูลโภชนาการส่วนบุคคล</h3><p class="kd-nut-note">ใช้โปรไฟล์คนเดียวกับชื่อที่บันทึกไว้ กรอกอายุ 1–100 ปีได้ โดยค่าอ้างอิง Thai DRI ในรุ่นนี้รองรับเด็กอายุ 6–12 ปีเท่านั้น ผู้ใหญ่ทดลองดูค่าที่บันทึกได้โดยไม่เทียบเป้า</p><div class="kd-nut-fields"><label>อายุเต็มปี<input id="kdNutritionAge" type="number" min="1" max="100" step="1" inputmode="numeric" placeholder="เช่น 10 หรือ 35"></label><label>เพศ (สำหรับค่าอ้างอิงที่รองรับ)<select id="kdNutritionSex"><option value="">ยังไม่ระบุ</option><option value="male">ชาย</option><option value="female">หญิง</option></select></label><label>ขนาดแก้วน้ำที่ใช้ (มล.)<input id="kdNutritionCup" type="number" min="50" max="1000" step="10" inputmode="numeric" value="200"></label><label>เป้าน้ำเปล่าที่ครอบครัวตั้ง (แก้ว)<input id="kdNutritionWaterGoal" type="number" min="1" max="12" step="1" inputmode="numeric" value="6"></label></div><p class="kd-nut-note">200 มล. เป็นขนาดแก้วเริ่มต้น ปรับให้ตรงแก้วจริง เป้าน้ำเปล่านี้ตั้งร่วมกับผู้ดูแล แยกจากน้ำทั้งหมดที่ได้รับจากอาหารและเครื่องดื่ม</p><button type="button" class="button button-primary" id="kdSaveNutritionProfile">บันทึกข้อมูลอ้างอิง</button><p id="kdNutritionProfileStatus" role="status" aria-live="polite" class="kd-nut-note"></p></section>`;
      profileMount.querySelector("#kdSaveNutritionProfile").addEventListener("click", () => {
        const age = doc.getElementById("kdNutritionAge"), cup = doc.getElementById("kdNutritionCup"), goal = doc.getElementById("kdNutritionWaterGoal");
        if (![age, cup, goal].every((el) => el.reportValidity())) return;
        win.KindeeApp.updateProfile?.({ age: age.value === "" ? null : Number(age.value), sex: doc.getElementById("kdNutritionSex").value, waterCupMl: Number(cup.value) });
        win.KindeeApp.updateGoals?.({ water: Number(goal.value) });
        doc.getElementById("kdNutritionProfileStatus").textContent = "บันทึกแล้ว ขนาดแก้วใหม่ใช้กับวันที่เริ่มบันทึกน้ำครั้งถัดไป";
        render();
      });
    }
    function renderProfile(snapshot) {
      if (!profileMount || profileMount.contains(doc.activeElement)) return;
      doc.getElementById("kdNutritionAge").value = snapshot.profile.age ?? "";
      doc.getElementById("kdNutritionSex").value = snapshot.profile.sex || "";
      doc.getElementById("kdNutritionCup").value = snapshot.profile.waterCupMl || 200;
      doc.getElementById("kdNutritionWaterGoal").value = snapshot.goals.water || 6;
    }
    function metricCard(title, key, unit, metric, target) {
      const info = comparison(metric, target), partial = metric.totalCount > 0 && !metric.complete;
      return `<article class="kd-nut-metric"><h4>${title}</h4><p class="kd-nut-number">${fmt(metric.value)} <small>${unit}</small></p><p>${target ? `ค่าอ้างอิง ${fmt(target)} ${unit}/วัน` : "ยังไม่มีค่าอ้างอิงสำหรับโปรไฟล์นี้"}</p>${info.percent !== null ? `<div class="kd-nut-track" role="progressbar" aria-label="${title}เทียบค่าอ้างอิง" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, info.percent)}" aria-valuetext="${fmt(info.percent)} เปอร์เซ็นต์${partial ? "เฉพาะส่วนที่คำนวณได้" : "จากรายการที่บันทึก"}"><span class="${key}" style="width:${Math.min(100, info.percent)}%"></span></div><strong>${fmt(info.percent)}% ${partial ? "เฉพาะส่วนที่คำนวณได้" : "จากรายการที่บันทึก"}</strong>` : '<p class="kd-nut-note">ยังคำนวณร้อยละไม่ได้</p>'}<p class="kd-nut-note">${info.remaining !== null ? `ห่างจากค่าอ้างอิงอีกประมาณ ${fmt(info.remaining)} ${unit}` : partial ? "ยังบอกส่วนที่เหลือไม่ได้ เพราะข้อมูลไม่ครบ" : "เริ่มบันทึกอาหารพร้อมปริมาณที่กิน"}</p><span class="kd-nut-coverage">มีข้อมูล ${metric.knownCount}/${metric.totalCount} รายการ</span></article>`;
    }
    function graph(snapshot, day, target) {
      const week = datesEnding(snapshot.dashboardDate).map((date) => ({ label: shortDate(date), ...summarizeDay(snapshot.entries[date], snapshot.profile, snapshot.goals) }));
      const rows = view === "week" ? week : Object.keys(MEALS).map((key) => ({ label: MEALS[key], nutrients: day.meals[key], water: { ml: null, cups: 0 } }));
      const max = Math.max(100, ...rows.flatMap((row) => [target ? comparison(row.nutrients.energy_kcal, target.energy_kcal).percent || 0 : 0, target ? comparison(row.nutrients.protein_g, target.protein_g).percent || 0 : 0, view === "week" && row.water.goalMl > 0 && row.water.ml !== null && row.water.cups > 0 ? row.water.ml / row.water.goalMl * 100 : 0]));
      const axisMax = Math.ceil(max / 50) * 50;
      const bars = rows.map((row) => {
        const values = [
          { key: "energy_kcal", label: "พลังงาน", pct: target ? comparison(row.nutrients.energy_kcal, target.energy_kcal).percent : null },
          { key: "protein_g", label: "โปรตีน", pct: target ? comparison(row.nutrients.protein_g, target.protein_g).percent : null },
          ...(view === "week" ? [{ key: "water", label: "น้ำเปล่า", pct: row.water.ml !== null && row.water.goalMl > 0 && row.water.cups > 0 ? row.water.ml / row.water.goalMl * 100 : null }] : [])
        ];
        return `<div class="kd-nut-column"><div class="kd-nut-bars">${values.map((v) => `<div class="kd-nut-bar ${v.key}${v.pct === null ? " no-data" : ""}" style="height:${v.pct === null ? 3 : Math.max(2, v.pct / axisMax * 100)}%" title="${escape(row.label)} ${v.label}: ${v.pct === null ? "ไม่มีข้อมูลสำหรับกราฟ" : fmt(v.pct) + "%"}"></div>`).join("")}</div><span>${escape(row.label)}</span></div>`;
      }).join("");
      return `<div class="kd-nut-chart-head"><h4>${view === "week" ? "ย้อนหลัง 7 วันถึงวันที่เลือก" : "มื้ออาหารในวันที่เลือก"}</h4><div class="kd-nut-view" role="group" aria-label="ช่วงเวลาของกราฟ"><button type="button" data-nut-view="day" aria-pressed="${view === "day"}">1 วัน</button><button type="button" data-nut-view="week" aria-pressed="${view === "week"}">7 วัน</button></div></div><p class="kd-nut-note">พลังงานและโปรตีนเทียบค่าอ้างอิง 1 วันตามโปรไฟล์ปัจจุบัน • น้ำเปล่าเทียบเป้าที่ครอบครัวตั้ง${target ? "" : " • ยังไม่มีค่าอ้างอิงสำหรับโปรไฟล์นี้ จึงไม่แสดงร้อยละพลังงาน/โปรตีน"}</p><div class="kd-nut-legend"><span class="energy_kcal">พลังงาน</span><span class="protein_g">โปรตีน</span>${view === "week" ? '<span class="water">น้ำเปล่า</span>' : ""}</div><div class="kd-nut-chart" role="img" aria-label="กราฟ${view === "week" ? "ย้อนหลัง 7 วัน" : "รายมื้อ"} ข้อมูลตัวเลขอยู่ในตารางด้านล่าง"><span class="kd-nut-axis">${axisMax}%</span><div class="kd-nut-reference-line" style="bottom:calc(28px + ${100 / axisMax * 160}px)"><span>100%</span></div>${bars}</div><details class="kd-nut-table-details"><summary>ดูค่าตัวเลขและความครบถ้วน</summary><div class="kd-nut-table-scroll"><table><thead><tr><th>วัน/มื้อ</th><th>พลังงาน (kcal)</th><th>โปรตีน (กรัม)</th>${view === "week" ? "<th>น้ำเปล่า (มล.)</th>" : ""}<th>ข้อมูลพลังงาน/โปรตีน</th></tr></thead><tbody>${rows.map((r) => `<tr><th>${escape(r.label)}</th><td>${fmt(r.nutrients.energy_kcal.value)}</td><td>${fmt(r.nutrients.protein_g.value)}</td>${view === "week" ? `<td>${r.water.legacyCupSize ? `${fmt(r.water.cups)} แก้ว (ไม่ทราบขนาด)` : r.water.isDemo ? "ข้อมูลสาธิต" : r.water.cups > 0 ? fmt(r.water.ml, 0) : "ยังไม่บันทึก"}</td>` : ""}<td>${r.nutrients.energy_kcal.knownCount}/${r.nutrients.energy_kcal.totalCount} และ ${r.nutrients.protein_g.knownCount}/${r.nutrients.protein_g.totalCount} รายการ</td></tr>`).join("")}</tbody></table></div></details>`;
    }
    function render() {
      const snapshot = win.KindeeApp.getSnapshot();
      renderProfile(snapshot);
      if (!mount) return;
      const day = summarizeDay(snapshot.entries[snapshot.dashboardDate], snapshot.profile, snapshot.goals), target = targets(snapshot.profile);
      const water = day.water, unknown = day.rows.filter((row) => number(row.nutrition.energy_kcal) === null || number(row.nutrition.protein_g) === null);
      const waterPercent = water.ml !== null && water.goalMl > 0 ? water.ml / water.goalMl * 100 : null;
      const waterRemaining = water.ml !== null ? Math.max(0, water.goalMl - water.ml) : null;
      mount.innerHTML = `<section class="kd-nutrition" aria-labelledby="kdNutritionTitle"><div class="kd-nut-heading"><div><p class="eyebrow">บันทึกของ ${escape(snapshot.profile.name || "ฉัน")}</p><h3 id="kdNutritionTitle">วันนี้กินไปแล้วเท่าไร</h3></div><span class="kd-nut-date">${escape(snapshot.dashboardDate)}</span></div><p class="kd-nut-note">รวมเฉพาะรายการที่บันทึกในวันที่เลือก ค่าสารอาหารเป็นค่าประมาณจากฉลากที่ตรวจแล้วหรือฐานข้อมูลอาหาร ไม่ใช่ผลตรวจภาวะโภชนาการ</p>${target ? `<p class="kd-nut-target">อ้างอิง Thai DRI 2563 • อายุ ${target.minAge}–${target.maxAge} ปี • ${snapshot.profile.sex === "male" ? "ชาย" : "หญิง"}</p>` : snapshot.profile.age >= 18
      ? '<p class="kd-nut-notice">โหมดสาธิตสำหรับผู้ใหญ่: แสดงพลังงาน โปรตีน และสารอาหารจากรายการที่บันทึกได้ แต่ยังไม่เทียบร้อยละกับ Thai DRI เพราะรุ่นนี้มีค่าอ้างอิงที่ตรวจสอบแล้วเฉพาะเด็ก 6–12 ปี</p>'
      : '<p class="kd-nut-notice">ตั้งอายุและเพศที่หน้า “ตั้งค่า” เพื่อเทียบพลังงานและโปรตีนกับตารางเด็กอายุ 6–12 ปี สำหรับอายุอื่นระบบยังไม่แสดงเป้าอ้างอิง</p>'}<div class="kd-nut-cards">${metricCard("พลังงาน", "energy_kcal", "kcal", day.nutrients.energy_kcal, target?.energy_kcal)}${metricCard("โปรตีน", "protein_g", "กรัม", day.nutrients.protein_g, target?.protein_g)}<article class="kd-nut-metric"><h4>น้ำเปล่าที่บันทึก</h4><p class="kd-nut-number">${fmt(water.cups)} <small>แก้ว${water.ml !== null ? ` · ${fmt(water.ml, 0)} มล.` : ""}</small></p><p>เป้าที่ครอบครัวตั้ง ${fmt(water.goalMl, 0)} มล./วัน</p>${waterPercent !== null ? `<div class="kd-nut-track"><span class="water" style="width:${Math.min(100, waterPercent)}%"></span></div><strong>${fmt(waterPercent)}% ของเป้าน้ำเปล่า</strong>` : ""}<p class="kd-nut-note">${water.legacyCupSize ? "บันทึกเก่ายังไม่มีขนาดแก้ว จึงไม่แปลงเป็นมิลลิลิตร" : water.cups ? `บันทึกวันนี้ใช้แก้วละ ${fmt(water.cupMl, 0)} มล.` : "ยังไม่มีบันทึกน้ำจริงในวันนี้"}${waterRemaining !== null && water.cups > 0 ? ` · ห่างจากเป้าอีก ${fmt(waterRemaining, 0)} มล.` : ""}</p><p class="kd-nut-note">นับเฉพาะน้ำเปล่าที่ดื่ม ไม่รวมน้ำในอาหารและเครื่องดื่มอื่น</p></article></div>${unknown.length ? `<p class="kd-nut-notice">ยังมี ${unknown.length} รายการที่ข้อมูลพลังงานหรือโปรตีนไม่ครบ ตรวจฉลากหรือเพิ่มน้ำหนักอาหารกับผู้ดูแลได้ ช่องว่างไม่ใช่ศูนย์</p>` : ""}${day.demoEntries || water.isDemo ? '<p class="kd-nut-note">ไม่นำรายการสาธิตมาคิดเป็นอาหารหรือน้ำที่กินจริง</p>' : ""}<div class="kd-nut-graph-panel">${graph(snapshot, day, target)}</div><div class="kd-nut-advice"><h4>คำแนะนำสำหรับบันทึกถัดไป</h4><p>${!day.rows.length ? "เริ่มจากบันทึกมื้อที่กินแล้ว เลือกชื่ออาหารและตรวจปริมาณกับผู้ใหญ่" : unknown.length ? "ตรวจชื่ออาหาร สูตรอาหาร และปริมาณก่อนสรุปข้อมูล ถ่ายฉลากให้ชัด หรือระบุน้ำหนักส่วนที่กินได้เมื่อทราบ" : "บันทึกได้ต่อเนื่องแล้ว ลองเลือกอาหารหลากหลายและกินมื้อต่อไปตามปกติ"}</p><p class="kd-nut-note">ค่าอ้างอิงเป็นภาพรวมตามวัย ความต้องการแต่ละคนต่างกัน ไม่ต้องฝืนกินเพิ่ม งดมื้อ หรือดื่มน้ำให้มากขึ้นเพื่อสะสมคะแนน</p></div><details class="kd-nut-source-details"><summary>วิธีคำนวณและแหล่งข้อมูล</summary><p>ฉลาก: ค่าต่อหน่วย × ปริมาณที่กินจริง อาหารทั่วไป: ค่าต่อ 100 กรัม × น้ำหนักส่วนที่กินได้ ÷ 100 ภาพอาหารใช้พื้นที่ที่มองเห็นเพื่อแสดงสัดส่วนอาหาร 5 หมู่ และจะไม่แปลงพื้นที่เป็นน้ำหนักโดยตรง</p><p>ขนาดอ้างอิงเริ่มต้น: ไข่ไก่ต้ม 50 กรัม/ฟอง และข้าวสวย 60 กรัม/ทัพพี เป็นค่าประมาณที่แก้ไขได้ สูตรอาหาร น้ำมัน ขนาดไข่ และทัพพีอาจแตกต่างกัน</p><p><a href="${escape(reference.dri.url)}" target="_blank" rel="noopener noreferrer">ตารางค่าอ้างอิง Thai DRI 2563 หน้า 26</a> · <a href="${escape(reference.foodCreditUrl)}" target="_blank" rel="noopener noreferrer">Thai Food Composition Database</a></p><p>${escape(reference.foodCredit)}</p><p>ชุดข้อมูลเริ่มต้นมี ${reference.foods.length} รายการที่ตรวจแหล่งข้อมูลแล้ว: ${reference.foods.map((f) => escape(f.name)).join(", ")} อาหารอื่นยังบันทึกได้ แต่ต้องมีฉลากหรือข้อมูลอ้างอิงเพิ่มเติมก่อนคำนวณสารอาหาร</p><p><a href="${escape(reference.waterSource.url)}" target="_blank" rel="noopener noreferrer">ความแตกต่างของน้ำเปล่ากับน้ำทั้งหมด (EFSA หน้า 20)</a></p></details></section>`;
      mount.querySelectorAll("[data-nut-view]").forEach((button) => button.addEventListener("click", () => { view = button.dataset.nutView; render(); mount.querySelector(`[data-nut-view="${view}"]`)?.focus(); }));
    }
    win.addEventListener("kindee:data-changed", render);
    render();
  }
  return Object.freeze({ keys: KEYS, targets, foodReference, enrichManualItem, scaleNutrition, labelNutrition, manualNutrition, entryRows, aggregate, summarizeDay, datesEnding, comparison, mountUI });
});
