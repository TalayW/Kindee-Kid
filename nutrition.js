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
    const nutrition = scaleNutrition(label, factor);
    const missing = ["protein_g", "carbohydrate_g"].filter((key) => nutrition[key] === null);
    const reason = missing.length ? "ตรวจช่องตัวเลขโปรตีนและคาร์โบไฮเดรตจากฉลาก ข้อความที่อ่านได้อย่างเดียวยังใช้คำนวณไม่ได้" : "";
    return { nutrition, reason, source: "label", estimated: false };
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
    const MAIN = [
      { key: "energy_kcal", label: "พลังงาน", unit: "kcal" },
      { key: "protein_g", label: "โปรตีน", unit: "กรัม" },
      { key: "carbohydrate_g", label: "คาร์โบไฮเดรต", unit: "กรัม" },
      { key: "fat_g", label: "ไขมัน", unit: "กรัม" },
      { key: "fiber_g", label: "ใยอาหาร", unit: "กรัม" }
    ];
    const EXTRA = [
      { key: "sugars_g", label: "น้ำตาลทั้งหมด", unit: "กรัม" },
      { key: "sodium_mg", label: "โซเดียม", unit: "มก." },
      { key: "saturated_fat_g", label: "ไขมันอิ่มตัว", unit: "กรัม" }
    ];
    let chartMode = "grams";
    function coverage(metric) {
      if (!metric.totalCount) return "ยังไม่มีรายการอาหารในวันที่เลือก";
      return metric.complete ? `มีข้อมูล ${metric.knownCount}/${metric.totalCount} รายการ` : `รวมเฉพาะ ${metric.knownCount}/${metric.totalCount} รายการที่มีข้อมูล`;
    }
    function metricCard(def, metric, target) {
      const info = comparison(metric, target), partial = metric.totalCount > 0 && !metric.complete;
      const value = metric.value === null ? '<span class="kd-nut-missing">ยังไม่มีข้อมูล</span>' : `${fmt(metric.value, 2)} <small>${def.unit}</small>`;
      const targetHtml = target ? `<p>ค่าอ้างอิง ${fmt(target)} ${def.unit}/วัน</p>${info.percent !== null ? `<div class="kd-nut-track" role="progressbar" aria-label="${def.label}เทียบค่าอ้างอิง" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, info.percent)}" aria-valuetext="${fmt(info.percent)} เปอร์เซ็นต์${partial ? " เฉพาะส่วนที่มีข้อมูล" : " จากรายการที่บันทึก"}"><span class="${def.key}" style="width:${Math.min(100, info.percent)}%"></span></div><strong>${fmt(info.percent)}% ${partial ? "เฉพาะส่วนที่มีข้อมูล" : "จากรายการที่บันทึก"}</strong>` : ""}${info.remaining !== null ? `<p class="kd-nut-note">ห่างจากค่าอ้างอิงอีกประมาณ ${fmt(info.remaining)} ${def.unit}</p>` : partial ? '<p class="kd-nut-note">ข้อมูลยังไม่ครบ จึงยังสรุปส่วนที่เหลือไม่ได้</p>' : ""}` : "";
      return `<article class="kd-nut-metric" data-nutrient="${def.key}"><h4>${def.label}</h4><p class="kd-nut-number">${value}</p>${targetHtml}<span class="kd-nut-coverage">${coverage(metric)}</span></article>`;
    }
    function graph(snapshot, day, target) {
      const week = datesEnding(snapshot.dashboardDate).map((date) => ({ label: shortDate(date), ...summarizeDay(snapshot.entries[date], snapshot.profile, snapshot.goals) }));
      const rows = view === "week" ? week : Object.keys(MEALS).map((key) => ({ label: MEALS[key], nutrients: day.meals[key], water: { ml: null, cups: 0 } }));
      const gramsMode = chartMode === "grams";
      const series = gramsMode ? [MAIN[1], MAIN[2]] : [MAIN[0], MAIN[1], ...(view === "week" ? [{ key: "water", label: "น้ำเปล่า" }] : [])];
      const valueFor = (row, def) => {
        if (gramsMode) return row.nutrients[def.key].value;
        if (def.key === "water") return row.water.ml !== null && row.water.goalMl > 0 && row.water.cups > 0 ? row.water.ml / row.water.goalMl * 100 : null;
        return target ? comparison(row.nutrients[def.key], target[def.key]).percent : null;
      };
      const max = Math.max(gramsMode ? 10 : 100, ...rows.flatMap((row) => series.map((def) => valueFor(row, def) || 0)));
      const step = gramsMode ? (max <= 50 ? 10 : 50) : 50;
      const axisMax = Math.ceil(max / step) * step;
      const unit = gramsMode ? " กรัม" : "%";
      const bars = rows.map((row) => `<div class="kd-nut-column"><div class="kd-nut-bars">${series.map((def) => {
        const value = valueFor(row, def);
        return `<div class="kd-nut-bar ${def.key}${value === null ? " no-data" : value === 0 ? " zero-value" : ""}" style="height:${value === null || value === 0 ? 0 : Math.max(2, value / axisMax * 100)}%" title="${escape(row.label)} ${def.label}: ${value === null ? "ยังไม่มีข้อมูล" : fmt(value, 2) + unit}"></div>`;
      }).join("")}</div><span>${escape(row.label)}</span></div>`).join("");
      const tableHead = MAIN.map((def) => `<th>${def.label}<br>(${def.unit})</th>`).join("");
      const tableRows = rows.map((row) => `<tr><th>${escape(row.label)}</th>${MAIN.map((def) => {
        const metric = row.nutrients[def.key];
        return `<td>${metric.value === null ? "ไม่มีข้อมูล" : fmt(metric.value, 2)}<small>${metric.knownCount}/${metric.totalCount} รายการ</small></td>`;
      }).join("")}${view === "week" ? `<td>${row.water.legacyCupSize ? `${fmt(row.water.cups)} แก้ว` : row.water.isDemo ? "ข้อมูลสาธิต" : row.water.cups > 0 ? fmt(row.water.ml, 0) : "ยังไม่บันทึก"}</td>` : ""}</tr>`).join("");
      return `<div class="kd-nut-chart-head"><h4>${view === "week" ? "ย้อนหลัง 7 วันถึงวันที่เลือก" : "มื้ออาหารในวันที่เลือก"}</h4><div class="kd-nut-view" role="group" aria-label="ช่วงเวลาของกราฟ"><button type="button" data-nut-view="day" aria-pressed="${view === "day"}">1 วัน</button><button type="button" data-nut-view="week" aria-pressed="${view === "week"}">7 วัน</button></div></div><label class="kd-nut-chart-select">ข้อมูลในกราฟ<select id="kdNutritionChartMode"><option value="grams"${gramsMode ? " selected" : ""}>โปรตีนและคาร์โบไฮเดรต (กรัม)</option><option value="reference"${!gramsMode ? " selected" : ""}>พลังงาน โปรตีน และน้ำ (% ค่าอ้างอิง)</option></select></label><p class="kd-nut-note">${gramsMode ? "รวมเฉพาะรายการที่มีข้อมูล โปรตีนและคาร์โบไฮเดรตแสดงเป็นกรัม ไม่ใช่คะแนนอาหาร 5 หมู่" : `พลังงานและโปรตีนเทียบค่าอ้างอิงรายวันตามโปรไฟล์ น้ำเปล่าเทียบเป้าที่ครอบครัวตั้ง${target ? "" : " • โปรไฟล์นี้ยังไม่มีค่าอ้างอิงพลังงานและโปรตีน"}`} เส้นสีเทาหมายถึงยังไม่มีข้อมูล</p><div class="kd-nut-legend">${series.map((def) => `<span class="${def.key}">${def.label}</span>`).join("")}</div><div class="kd-nut-chart" role="img" aria-label="กราฟ${view === "week" ? "ย้อนหลัง 7 วัน" : "รายมื้อ"} ${gramsMode ? "โปรตีนและคาร์โบไฮเดรต หน่วยกรัม" : "ร้อยละเทียบค่าอ้างอิง"} ข้อมูลตัวเลขอยู่ในตารางด้านล่าง"><span class="kd-nut-axis">${axisMax}${unit}</span>${!gramsMode ? `<div class="kd-nut-reference-line" style="bottom:calc(28px + ${100 / axisMax * 160}px)"><span>100%</span></div>` : ""}${bars}</div><details class="kd-nut-table-details"><summary>ดูตัวเลขสารอาหารและจำนวนรายการที่มีข้อมูล</summary><div class="kd-nut-table-scroll"><table><thead><tr><th>วัน/มื้อ</th>${tableHead}${view === "week" ? "<th>น้ำเปล่า<br>(มล.)</th>" : ""}</tr></thead><tbody>${tableRows}</tbody></table></div></details>`;
    }
    function render() {
      const snapshot = win.KindeeApp.getSnapshot();
      renderProfile(snapshot);
      if (!mount) return;
      const day = summarizeDay(snapshot.entries[snapshot.dashboardDate], snapshot.profile, snapshot.goals), target = targets(snapshot.profile);
      const water = day.water;
      const missingRows = day.rows.filter((row) => MAIN.some((def) => number(row.nutrition[def.key]) === null));
      const coreMissingRows = day.rows.filter((row) => ["energy_kcal", "protein_g", "carbohydrate_g"].some((key) => number(row.nutrition[key]) === null));
      const waterPercent = water.ml !== null && water.goalMl > 0 && water.cups > 0 ? water.ml / water.goalMl * 100 : null;
      const waterRemaining = water.ml !== null ? Math.max(0, water.goalMl - water.ml) : null;
      const repairItems = missingRows.map((row, index) => {
        const missing = MAIN.filter((def) => number(row.nutrition[def.key]) === null).map((def) => def.label).join(" / ");
        const reason = row.reason || (row.source === "label" ? "เปิดฉลากและตรวจช่องตัวเลขที่ยังว่าง หากฉลากไม่ระบุให้เว้นไว้" : "ข้อมูลอ้างอิงของรายการนี้ยังมีไม่ครบทุกค่า");
        return `<li><strong>${escape(row.name || "รายการอาหาร")}</strong><p>ยังไม่มีข้อมูล: ${missing}</p><p>${escape(reason)}</p>${row.entryId ? `<button type="button" class="button button-secondary" data-nut-repair="${index}">ตรวจและแก้ไข</button>` : ""}</li>`;
      }).join("");
      const sourceFoods = reference.foods.map((food) => escape(food.name)).join(", ");
      mount.innerHTML = `<section class="kd-nutrition" aria-labelledby="kdNutritionTitle"><div class="kd-nut-heading"><div><p class="eyebrow">บันทึกของ ${escape(snapshot.profile.name || "ฉัน")}</p><h3 id="kdNutritionTitle">วันนี้กินไปแล้วเท่าไร</h3></div><span class="kd-nut-date">${escape(snapshot.dashboardDate)}</span></div><p class="kd-nut-note">ค่าประมาณจากปริมาณที่บันทึก ร่วมกับฉลากที่ตรวจแล้วหรือข้อมูลอาหารอ้างอิง ช่องที่ยังไม่มีข้อมูลไม่ใช่ศูนย์</p>${target ? `<p class="kd-nut-target">พลังงานและโปรตีนอ้างอิง Thai DRI 2563 • อายุ ${target.minAge}–${target.maxAge} ปี • ${snapshot.profile.sex === "male" ? "ชาย" : "หญิง"}</p>` : '<p class="kd-nut-note">ดูจำนวนกรัมที่บันทึกได้โดยไม่ต้องตั้งเป้า หากต้องการเทียบพลังงานและโปรตีนกับค่าอ้างอิงเด็ก 6–12 ปี ให้ระบุอายุและเพศในหน้า “ตั้งค่า”</p>'}<div class="kd-nut-cards">${MAIN.map((def) => metricCard(def, day.nutrients[def.key], target?.[def.key])).join("")}<article class="kd-nut-metric" data-nutrient="water"><h4>น้ำเปล่าที่บันทึก</h4><p class="kd-nut-number">${fmt(water.cups)} <small>แก้ว${water.ml !== null ? ` · ${fmt(water.ml, 0)} มล.` : ""}</small></p><p>เป้าที่ครอบครัวตั้ง ${fmt(water.goalMl, 0)} มล./วัน</p>${waterPercent !== null ? `<div class="kd-nut-track"><span class="water" style="width:${Math.min(100, waterPercent)}%"></span></div><strong>${fmt(waterPercent)}% ของเป้าน้ำเปล่า</strong>` : ""}<p class="kd-nut-note">${water.legacyCupSize ? "บันทึกเก่าไม่มีขนาดแก้ว จึงยังแปลงเป็นมิลลิลิตรไม่ได้" : water.cups ? `บันทึกวันนี้ใช้แก้วละ ${fmt(water.cupMl, 0)} มล.` : "ยังไม่มีบันทึกน้ำจริงในวันนี้"}${waterRemaining !== null && water.cups > 0 ? ` · ห่างจากเป้าอีก ${fmt(waterRemaining, 0)} มล.` : ""}</p><p class="kd-nut-note">นับเฉพาะน้ำเปล่า ไม่รวมน้ำในอาหารและเครื่องดื่มอื่น</p></article></div><details class="kd-nut-extra"><summary>น้ำตาล โซเดียม และไขมันอิ่มตัว</summary><p class="kd-nut-note">แสดงเฉพาะข้อมูลที่มีในฉลากหรือแหล่งอ้างอิง ไม่ใช่เป้าหมายให้กินเพิ่ม</p><div class="kd-nut-cards">${EXTRA.map((def) => metricCard(def, day.nutrients[def.key])).join("")}</div></details>${coreMissingRows.length ? `<p class="kd-nut-notice">${coreMissingRows.length} รายการยังมีข้อมูลพลังงาน โปรตีน หรือคาร์โบไฮเดรตไม่ครบ กด “รายการที่ต้องตรวจเพิ่ม” ด้านล่างเพื่อดูวิธีแก้</p>` : ""}${missingRows.length ? `<details class="kd-nut-repair"><summary>รายการที่ต้องตรวจเพิ่ม (${missingRows.length})</summary><ul>${repairItems}</ul><p class="kd-nut-note">อาหารที่มีข้อมูลเริ่มต้น: ${sourceFoods} • รูปอาหารหรือจำนวนส่วนอย่างเดียวยังไม่ใช่น้ำหนักอาหาร หากไม่ทราบน้ำหนัก ให้เลือกเมนูที่มีหน่วยอ้างอิง เช่น ไข่ต้มเป็นฟองหรือข้าวสวยเป็นทัพพี แล้วตรวจปริมาณกับผู้ดูแล</p></details>` : ""}${day.demoEntries || water.isDemo ? '<p class="kd-nut-note">ไม่นำรายการสาธิตมาคิดเป็นอาหารหรือน้ำที่กินจริง</p>' : ""}<div class="kd-nut-graph-panel">${graph(snapshot, day, target)}</div><div class="kd-nut-advice"><h4>บันทึกมื้อถัดไป</h4><p>${!day.rows.length ? "เริ่มจากเลือกหรือพิมพ์อาหาร เช่น ไข่ต้ม 1 ฟอง ข้าวสวย 1 ทัพพี หรือกรอกฉลากพร้อมปริมาณที่กิน" : coreMissingRows.length ? "ตรวจชื่ออาหารและปริมาณกับผู้ดูแล อ่านตัวเลขจากฉลากให้ครบเท่าที่มี และระบุน้ำหนักส่วนที่กินได้เมื่อทราบ" : "บันทึกแล้ว ลองทบทวนความหลากหลายของมื้ออาหารและกินมื้อต่อไปตามปกติ"}</p><p class="kd-nut-note">ใช้เพื่อการเรียนรู้ ไม่ใช้วินิจฉัยภาวะโภชนาการหรือการเจริญเติบโต ไม่ต้องฝืนกินเพิ่ม งดมื้อ หรือดื่มน้ำมากขึ้นเพื่อสะสมคะแนน</p></div><details class="kd-nut-source-details"><summary>วิธีคำนวณและแหล่งข้อมูล</summary><p>ฉลาก: ค่าต่อหน่วย × ปริมาณที่กินจริง อาหารทั่วไป: ค่าต่อ 100 กรัม × น้ำหนักส่วนที่กินได้ ÷ 100 สัดส่วนพื้นที่อาหารในภาพไม่ถูกแปลงเป็นน้ำหนักโดยตรง</p><p>ขนาดอ้างอิงเริ่มต้น: ไข่ไก่ต้ม 50 กรัม/ฟอง และข้าวสวย 60 กรัม/ทัพพี เป็นค่าประมาณที่แก้ไขได้ สูตรอาหาร น้ำมัน ขนาดไข่ และทัพพีอาจแตกต่างกัน</p><p><a href="${escape(reference.dri.url)}" target="_blank" rel="noopener noreferrer">ตารางค่าอ้างอิง Thai DRI 2563 หน้า 26</a> · <a href="${escape(reference.foodCreditUrl)}" target="_blank" rel="noopener noreferrer">Thai Food Composition Database</a></p><p>${escape(reference.foodCredit)}</p><p>มีข้อมูลอ้างอิงเริ่มต้น ${reference.foods.length} รายการ: ${sourceFoods} อาหารอื่นยังบันทึกอาหาร 5 หมู่ได้ แต่ต้องมีฉลากหรือข้อมูลอ้างอิงเพิ่มเติมก่อนคำนวณสารอาหาร</p><p><a href="${escape(reference.waterSource.url)}" target="_blank" rel="noopener noreferrer">น้ำเปล่าและน้ำทั้งหมด (EFSA หน้า 20)</a></p></details></section>`;
      mount.querySelectorAll("[data-nut-view]").forEach((button) => button.addEventListener("click", () => { view = button.dataset.nutView; render(); mount.querySelector(`[data-nut-view="${view}"]`)?.focus(); }));
      mount.querySelector("#kdNutritionChartMode")?.addEventListener("change", (event) => { chartMode = event.target.value === "reference" ? "reference" : "grams"; render(); mount.querySelector("#kdNutritionChartMode")?.focus(); });
      mount.querySelectorAll("[data-nut-repair]").forEach((button) => button.addEventListener("click", () => { const row = missingRows[Number(button.dataset.nutRepair)]; if (row?.entryId) win.KindeeApp.editEntry?.(snapshot.dashboardDate, row.mealType, row.entryId); }));
    }
    win.addEventListener("kindee:data-changed", render);
    render();
  }
  return Object.freeze({ keys: KEYS, targets, foodReference, enrichManualItem, scaleNutrition, labelNutrition, manualNutrition, entryRows, aggregate, summarizeDay, datesEnding, comparison, mountUI });
});
