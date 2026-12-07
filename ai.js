"use strict";

/* Food image suggestions and label OCR are separate inputs. Neither invents missing nutrients. */
(() => {
  const GROUPS = {
    protein: { label: "หมู่ 1 เนื้อสัตว์ ไข่ นม ถั่ว", short: "เนื้อสัตว์ ไข่ นม ถั่ว", color: "#e27841" },
    starch: { label: "หมู่ 2 ข้าว แป้ง", short: "ข้าว แป้ง", color: "#dbb535" },
    veg: { label: "หมู่ 3 ผัก", short: "ผัก", color: "#39a174" },
    fruit: { label: "หมู่ 4 ผลไม้", short: "ผลไม้", color: "#c86692" },
    fat: { label: "หมู่ 5 น้ำมัน ไขมัน", short: "น้ำมัน ไขมัน", color: "#9b81c4" },
    other: { label: "ยังจำแนกไม่ได้ / น้ำเปล่า", short: "อื่น ๆ", color: "#a4b4b5" }
  };
  const GROUP_KEYS = ["protein", "starch", "veg", "fruit", "fat"];
  const NUTRIENTS = { energy_kcal: ["พลังงาน", "กิโลแคลอรี"], protein_g: ["โปรตีน", "กรัม"], carbohydrate_g: ["คาร์โบไฮเดรต", "กรัม"], sugars_g: ["น้ำตาล", "กรัม"], fat_g: ["ไขมัน", "กรัม"], saturated_fat_g: ["ไขมันอิ่มตัว", "กรัม"], sodium_mg: ["โซเดียม", "มิลลิกรัม"], fiber_g: ["ใยอาหาร", "กรัม"] };
  const PREVIEW_MAIN_KEYS = ["energy_kcal", "protein_g", "carbohydrate_g", "fat_g", "fiber_g"];
  const PREVIEW_EXTRA_KEYS = ["sugars_g", "sodium_mg", "saturated_fat_g"];
  const BASES = { per_serving: "ต่อหนึ่งหน่วยบริโภค", per_100g: "ต่อ 100 กรัม", per_100ml: "ต่อ 100 มิลลิลิตร", per_package: "ต่อบรรจุภัณฑ์", unknown: "ยังอ่านฐานปริมาณไม่ได้" };
  const BASIS_UNITS = { per_serving: "serving", per_100g: "g", per_100ml: "ml", per_package: "package", unknown: "unknown" };
  const UNIT_LABELS = { serving: "หน่วยบริโภค", g: "กรัม", ml: "มิลลิลิตร", package: "บรรจุภัณฑ์", unknown: "ยังไม่ทราบหน่วย" };
  const CONFIDENCE = { low: "ควรตรวจละเอียด", medium: "ตรวจและแก้ได้", high: "ยังต้องตรวจซ้ำ" };
  const el = Object.fromEntries(["photoPreview", "aiPrivacyConsent", "analyzePhotoButton", "clearAiButton", "aiStatus", "aiResult", "mealName", "mealType", "aiMeta", "flagSweetDrink", "flagFried", "flagSweetSnack", "aiAvailability", "manualLabelButton"].map((id) => [id, document.getElementById(id)]));
  let current = null, busy = false, active = null, requestId = 0, lastPhoto = "";
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const n = (value, max = 10000) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
  const half = (value) => Math.round(Math.min(6, Math.max(0, Number(value) || 0)) * 2) / 2;
  const mode = () => ["food", "label", "manual"].includes(window.KindeeEntryMode) ? window.KindeeEntryMode : "food";
  const format = (value) => Number.isFinite(value) ? new Intl.NumberFormat("th-TH", { maximumFractionDigits: 1 }).format(value) : "—";
  function photo() {
    const source = window.KindeeApp?.getPhotoForAnalysis?.() || el.photoPreview?.querySelector("img")?.src || "";
    return typeof source === "string" && /^data:image\/(jpeg|png|webp);base64,/i.test(source) ? source : "";
  }
  function endpoint() {
    const configured = String(window.KINDEE_CONFIG?.aiEndpoint || "").trim();
    if (configured && !configured.includes("YOUR-PROJECT")) {
      try { const url = new URL(configured, location.href); return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)) ? url.href : ""; } catch { return ""; }
    }
    return location.protocol === "file:" || location.hostname.endsWith("github.io") ? "" : location.origin + "/api/analyze-food";
  }
  function status(message, tone = "neutral") { if (el.aiStatus) { el.aiStatus.textContent = message; el.aiStatus.dataset.tone = tone; } }
  function updateButton() {
    if (!el.analyzePhotoButton) return;
    const available = Boolean(endpoint());
    el.analyzePhotoButton.disabled = busy || !available || !photo() || !el.aiPrivacyConsent?.checked || mode() === "manual";
    el.analyzePhotoButton.setAttribute("aria-busy", String(busy));
    el.analyzePhotoButton.textContent = busy ? (mode() === "label" ? "กำลังอ่านฉลาก..." : "กำลังดูภาพอาหาร...") : !available ? "AI ยังไม่เปิดใช้งาน" : (mode() === "label" ? "อ่านฉลากด้วย AI" : "วิเคราะห์อาหาร 5 หมู่");
    if (el.manualLabelButton) el.manualLabelButton.disabled = busy || mode() !== "label";
    if (el.aiAvailability) {
      el.aiAvailability.hidden = available;
      el.aiAvailability.textContent = "บริการ AI ยังไม่ได้เปิดใช้งาน ถ่ายและเก็บรูปได้ หรือเลือกพิมพ์อาหารและกรอกฉลากด้วยตัวเองก่อน";
    }
  }
  function cancel() { requestId++; active?.abort(); active = null; busy = false; updateButton(); }
  function clear({ keepStatus = false, clearMeta = true, clearDraft = true } = {}) {
    cancel(); current = null;
    if (el.aiResult) { el.aiResult.innerHTML = ""; el.aiResult.classList.add("hidden"); }
    el.clearAiButton?.classList.add("hidden");
    if (clearMeta && el.aiMeta) el.aiMeta.value = "";
    if (clearDraft) window.KindeeApp?.setLabelDraft?.(null);
    if (!keepStatus) status(mode() === "manual" ? "เลือกอาหารหรือกรอกข้อมูลได้โดยไม่ใช้กล้อง" : !endpoint() ? (mode() === "label" ? "ถ่ายรูปเก็บไว้ แล้วกดกรอกฉลากเองได้ บริการอ่านฉลากอัตโนมัติยังไม่เปิดใช้งาน" : "ถ่ายรูปเก็บไว้และระบุอาหารที่กินได้ บริการวิเคราะห์ภาพอัตโนมัติยังไม่เปิดใช้งาน") : photo() ? "ตรวจว่ารูปไม่มีข้อมูลส่วนตัว ยืนยันแล้วกดวิเคราะห์" : mode() === "label" ? "ถ่ายฉลากให้เห็นตารางโภชนาการและหน่วยบริโภคชัด ๆ" : "ถ่ายจานอาหารหรือเลือกรูป เพื่อให้ AI ช่วยจำแนกอาหาร 5 หมู่");
  }
  function photoChanged() { const source = photo(); if (source !== lastPhoto) { lastPhoto = source; clear(); } else updateButton(); }
  function normalizeFood(raw) {
    if (!raw || typeof raw.is_food !== "boolean" || !Array.isArray(raw.visible_items)) throw new Error("อ่านผลอาหารไม่ได้ กรุณาลองใหม่");
    const items = raw.visible_items.slice(0, 20).map((item) => ({ name: String(item.name_th || "อาหาร").slice(0, 80), group: GROUPS[item.group] ? item.group : "other", portion: half(item.portion), visibleAreaPercent: n(item.visible_area_percent, 100), estimatedGrams: n(item.estimated_grams, 2000), confidence: CONFIDENCE[item.confidence] ? item.confidence : "low" }));
    return { kind: "food", isFood: raw.is_food, mealName: String(raw.meal_name_th || "อาหารจากภาพ").slice(0, 80), visibleItems: items, groups: raw.groups || {}, dairyServings: half(raw.dairy_servings), flags: { sweetDrink: !!raw.flags?.sweet_drink, fried: !!raw.flags?.fried, sweetSnack: !!raw.flags?.sweet_snack }, confidence: CONFIDENCE[raw.overall_confidence] ? raw.overall_confidence : "low", uncertainties: Array.isArray(raw.uncertainties) ? raw.uncertainties.map(String).slice(0, 8) : [], fatStatus: raw.fat_status === "visible" ? "visible" : "uncertain", childMessage: String(raw.child_message_th || "ตรวจและแก้ให้ตรงกับอาหารจริงก่อนบันทึก"), model: String(raw._meta?.model || ""), analyzedAt: String(raw._meta?.generatedAt || "") };
  }
  function normalizeLabel(raw) {
    if (!raw || typeof raw !== "object") throw new Error("อ่านผลฉลากไม่ได้ กรุณาลองใหม่");
    const out = {};
    for (const key of ["product_name", "brand", "raw_text", "serving_size_text", "ingredients_text", "allergens_text"]) out[key] = String(raw[key] || "").slice(0, key === "raw_text" ? 5000 : 1500);
    for (const key of Object.keys(NUTRIENTS)) out[key] = n(raw[key], key === "sodium_mg" ? 1e6 : 1e5);
    out.servings_per_container = n(raw.servings_per_container, 10000);
    out.nutrition_basis = BASES[raw.nutrition_basis] ? raw.nutrition_basis : "unknown";
    out.unreadable_fields = Array.isArray(raw.unreadable_fields) ? raw.unreadable_fields.map(String).slice(0, 24) : [];
    out.overall_confidence = CONFIDENCE[raw.overall_confidence] ? raw.overall_confidence : "low";
    out.consumed_quantity = n(raw.consumed_quantity, 10000);
    out.consumed_unit = BASIS_UNITS[out.nutrition_basis];
    out.user_confirmed = raw.user_confirmed === true;
    out._meta = raw._meta && typeof raw._meta === "object" ? raw._meta : {};
    return out;
  }
  function totals(analysis) {
    const groups = Object.fromEntries(GROUP_KEYS.map((key) => [key, 0]));
    const areas = Object.fromEntries(GROUP_KEYS.map((key) => [key, 0]));
    let incomplete = false;
    for (const item of analysis.visibleItems) {
      if (!GROUP_KEYS.includes(item.group)) { incomplete = true; continue; }
      groups[item.group] += half(item.portion);
      if (item.visibleAreaPercent === null) incomplete = true; else areas[item.group] += item.visibleAreaPercent;
    }
    const total = Object.values(areas).reduce((a, b) => a + b, 0);
    const percentages = Object.fromEntries(GROUP_KEYS.map((key) => [key, total ? areas[key] / total * 100 : null]));
    return { groups, areas, percentages, total, incomplete };
  }
  function summaryHtml(analysis) {
    const summary = totals(analysis);
    const rows = GROUP_KEYS.map((key) => {
      const value = summary.percentages[key], unknownFat = key === "fat" && analysis.fatStatus === "uncertain" && !summary.areas.fat;
      const label = unknownFat ? "ประเมินไขมันที่ซ่อนอยู่ไม่ได้" : value === null ? "ยังไม่มีสัดส่วน" : "ประมาณ " + format(value) + "%";
      return '<div class="kd-group-summary"><span class="kd-dot" style="background:' + GROUPS[key].color + '"></span><span>' + esc(GROUPS[key].label) + '</span><strong>' + esc(label) + '</strong></div>';
    }).join("");
    return '<h5>สัดส่วนพื้นที่อาหารที่เห็นโดยประมาณ</h5><p class="small-text muted">คิดเฉพาะรายการที่จำแนกหมู่และประเมินพื้นที่ได้ ไม่ใช่สัดส่วนน้ำหนักหรือสารอาหาร</p>' + (summary.total ? '<div class="kd-proportion-bar" role="img" aria-label="สัดส่วนพื้นที่อาหารโดยประมาณ">' + GROUP_KEYS.map((key) => '<span style="background:' + GROUPS[key].color + ';width:' + summary.percentages[key] + '%"></span>').join("") + '</div>' : '<p>ยังประเมินสัดส่วนไม่ได้ ตรวจภาพหรือกรอกส่วนที่ทราบเองได้</p>') + rows + (summary.incomplete ? '<p class="small-text muted">มีรายการที่จำแนกหรือประเมินพื้นที่ไม่ได้ จึงไม่นำมาคิดในแถบสัดส่วน</p>' : '') + '<p class="small-text muted">จำนวนส่วนใช้สำหรับบันทึกมื้ออาหารแยกจากสัดส่วนพื้นที่ ภาพอาจมองไม่เห็นน้ำมันและส่วนผสมที่ซ่อนอยู่</p>';
  }
  function nutrientPreviewHtml(rows, headingId, note, explanation = "") {
    const api = window.KindeeNutrition;
    if (!api?.aggregate) return '<p class="small-text">ยังโหลดการคำนวณสารอาหารไม่ได้ ลองเปิดหน้านี้ใหม่</p>';
    const summary = api.aggregate(rows);
    const cards = (keys) => '<dl class="kd-ai-nutrition-values">' + keys.map((key) => {
      const metric = summary[key], known = Number.isFinite(metric?.value);
      return '<div class="kd-ai-nutrition-value" data-preview-nutrient="' + key + '"><dt>' + esc(NUTRIENTS[key][0]) + '</dt><dd>' + (known ? '<strong>' + metric.value.toLocaleString('th-TH', { maximumFractionDigits: 2 }) + '</strong> <span>' + esc(NUTRIENTS[key][1]) + '</span>' : '<span class="kd-ai-nutrition-unknown">ไม่มีข้อมูล</span>') + '</dd>' + (known && !metric.complete ? '<small>รวมเฉพาะ ' + metric.knownCount + '/' + metric.totalCount + ' รายการที่มีข้อมูล</small>' : '') + '</div>';
    }).join('') + '</dl>';
    return '<section class="kd-ai-nutrition" aria-labelledby="' + headingId + '"><h5 id="' + headingId + '">สารอาหารตามปริมาณที่ระบุ</h5><p class="kd-ai-nutrition-note">' + esc(note) + '</p>' + cards(PREVIEW_MAIN_KEYS) + '<details class="kd-ai-nutrition-extra"><summary>น้ำตาล โซเดียม และไขมันอิ่มตัว</summary>' + cards(PREVIEW_EXTRA_KEYS) + '</details>' + explanation + '<p class="small-text muted">ช่องที่ไม่มีข้อมูลยังไม่ถูกนับเป็นศูนย์ ค่านี้จะรวมในหน้าวันนี้เมื่อบันทึกมื้ออาหารแล้ว</p></section>';
  }
  function foodNutritionHtml(analysis, confirmed = false) {
    const api = window.KindeeNutrition;
    if (!api?.foodReference || !api?.scaleNutrition) return '<p class="small-text">ยังโหลดการคำนวณสารอาหารไม่ได้ ลองเปิดหน้านี้ใหม่</p>';
    // Only exact reference matches and explicit grams are used. Visible area and
    // the food-group portion count never establish an edible weight.
    const rows = analysis.visibleItems.map((item) => {
      const ref = api.foodReference(item), grams = n(item.estimatedGrams, 2000);
      const reason = !ref ? 'ยังไม่พบชื่อที่ตรงกับฐานข้อมูล ให้ตรวจชื่ออาหาร หรือใช้ข้อมูลจากฉลาก' : grams === null ? 'กรอกน้ำหนักส่วนที่กินได้เป็นกรัม เมื่อชั่งหรือทราบน้ำหนักจริง' : '';
      return { name: item.name || 'ยังไม่ได้ระบุชื่ออาหาร', grams, ref, reason, nutrition: reason ? {} : api.scaleNutrition(ref.nutrition, grams / 100) };
    });
    const references = '<ul class="kd-ai-nutrition-sources">' + rows.map((row) => '<li><strong>' + esc(row.name) + '</strong><span>' + (row.reason ? esc(row.reason) : 'ใช้ ' + row.grams.toLocaleString('th-TH', { maximumFractionDigits: 2 }) + ' กรัม เทียบกับ <a href="' + esc(row.ref.sourceUrl) + '" target="_blank" rel="noopener">' + esc(row.ref.sourceName) + '</a>') + '</span></li>').join('') + '</ul>';
    const explanation = '<p class="small-text">คำนวณเฉพาะอาหารที่ชื่อและวิธีปรุงตรงกับข้อมูลอ้างอิง และมีน้ำหนักเป็นกรัม พื้นที่ในภาพและจำนวนส่วนไม่ใช้แทนน้ำหนัก</p>' + (rows.length ? references : '<p class="small-text">เพิ่มชื่ออาหารและน้ำหนักที่ทราบเพื่อคำนวณ</p>');
    return nutrientPreviewHtml(rows, 'kdFoodNutritionTitle', confirmed ? 'ค่าประมาณจากน้ำหนักที่ตรวจแล้ว • พร้อมบันทึกในมื้อนี้' : 'ตัวอย่างค่าประมาณจากน้ำหนักที่กรอก • ตรวจยืนยันก่อนบันทึก', explanation);
  }
  function updateFoodNutrition(confirmed = false) {
    const mount = el.aiResult?.querySelector('#kdFoodNutritionPreview');
    if (mount && current?.kind === 'food') {
      const expanded = mount.querySelector('details')?.open;
      mount.innerHTML = foodNutritionHtml(current, confirmed);
      if (expanded) mount.querySelector('details')?.setAttribute('open', '');
    }
  }
  function labelNutritionHtml(label) {
    const api = window.KindeeNutrition;
    if (!api?.labelNutrition) return '<p class="small-text">ยังโหลดการคำนวณสารอาหารไม่ได้ ลองเปิดหน้านี้ใหม่</p>';
    const quantity = n(label.consumed_quantity, 10000);
    // This copied object permits a preview calculation only; it does not confirm
    // the draft or call setLabelDraft. Missing/invalid bases stay unknown.
    const preview = api.labelNutrition({ ...label, consumed_quantity: quantity !== null && quantity >= 0.01 ? quantity : null, user_confirmed: true });
    const basisKnown = label.nutrition_basis !== 'unknown' && BASIS_UNITS[label.nutrition_basis] === label.consumed_unit;
    const explanation = preview.reason ? '<p class="small-text kd-ai-nutrition-guidance">' + esc(!basisKnown ? 'เลือกฐานปริมาณให้ตรงกับฉลาก แล้วกรอกปริมาณที่กินจริงเพื่อคำนวณ' : quantity === null || quantity < 0.01 ? 'กรอกปริมาณที่กินจริงตั้งแต่ 0.01 ถึง 10,000 ' + (UNIT_LABELS[label.consumed_unit] || '') + ' เพื่อคำนวณ' : preview.reason) + '</p>' : '<p class="small-text">คำนวณสำหรับ ' + quantity.toLocaleString('th-TH', { maximumFractionDigits: 4 }) + ' ' + esc(UNIT_LABELS[label.consumed_unit]) + ' ที่กินจริง จากค่าบนฉลากแบบ ' + esc(BASES[label.nutrition_basis]) + '</p>';
    return nutrientPreviewHtml([preview], 'kdLabelNutritionTitle', label.user_confirmed ? 'ค่าตามปริมาณที่กรอก • ตรวจยืนยันแล้ว พร้อมบันทึกในมื้อนี้' : 'ค่าตามปริมาณที่กรอก • ตรวจยืนยันก่อนบันทึก', explanation);
  }
  function updateLabelNutrition() {
    const mount = el.aiResult?.querySelector('#kdLabelNutritionPreview');
    if (mount && current?.kind === 'label') {
      const expanded = mount.querySelector('details')?.open;
      mount.innerHTML = labelNutritionHtml(current.label);
      if (expanded) mount.querySelector('details')?.setAttribute('open', '');
    }
  }
  function readFoodInputs() {
    if (current?.kind !== "food") return;
    current.mealName = el.aiResult.querySelector('[data-food-name]')?.value.trim().slice(0, 80) || "อาหารจากภาพ";
    el.aiResult.querySelectorAll('[data-food-row]').forEach((row, index) => {
      const item = current.visibleItems[index]; if (!item) return;
      item.name = row.querySelector('[data-item-name]').value.trim().slice(0, 80) || "อาหาร";
      item.group = row.querySelector('[data-item-group]').value;
      item.portion = half(row.querySelector('[data-item-portion]').value);
      const area = row.querySelector('[data-item-area]').value, grams = row.querySelector('[data-item-grams]').value;
      item.visibleAreaPercent = area === "" ? null : n(Number(area), 100);
      item.estimatedGrams = grams === "" ? null : n(Number(grams), 2000);
    });
    current.groups = totals(current).groups;
  }
  function foodChanged() {
    readFoodInputs();
    if (el.aiMeta) el.aiMeta.value = "";
    const summary = el.aiResult?.querySelector('#kdFoodSummary'); if (summary) summary.innerHTML = summaryHtml(current);
    updateFoodNutrition();
    status("แก้ผลแล้ว กดยืนยันผลอาหารอีกครั้งก่อนบันทึก", "neutral");
  }
  function showFood(analysis, saved = false) {
    current = analysis;
    if (!analysis.isFood) {
      el.aiResult.innerHTML = '<div class="ai-empty-result"><strong>ยังไม่เห็นอาหารชัดพอ</strong><p>ลองถ่ายใหม่ให้เห็นจานเต็ม ภาพสว่าง และไม่มีสิ่งอื่นบัง หรือเลือกเพิ่มอาหารเอง</p></div>';
    } else {
      const rows = analysis.visibleItems.map((item, index) => '<fieldset class="kd-ai-food-row" data-food-row="' + index + '"><legend>รายการ ' + (index + 1) + '</legend><label>ชื่ออาหาร<input data-item-name maxlength="80" value="' + esc(item.name) + '"></label><label>หมู่อาหาร<select data-item-group>' + Object.keys(GROUPS).map((key) => '<option value="' + key + '"' + (item.group === key ? ' selected' : '') + '>' + esc(GROUPS[key].label) + '</option>').join('') + '</select></label><label>จำนวนส่วน<input data-item-portion type="number" min="0" max="6" step="0.5" value="' + item.portion + '"></label><label>พื้นที่ในภาพ (%)<input data-item-area type="number" min="0" max="100" step="any" placeholder="ไม่ทราบ" value="' + (item.visibleAreaPercent ?? '') + '"></label><label>น้ำหนัก (กรัม ถ้าทราบ)<input data-item-grams type="number" min="0" max="2000" step="any" placeholder="ไม่ทราบ" value="' + (item.estimatedGrams ?? '') + '"></label><button class="button button-secondary kd-remove-item" type="button" data-remove-item="' + index + '">ลบรายการนี้</button></fieldset>').join('');
      el.aiResult.innerHTML = '<div class="ai-result-header"><div><p class="eyebrow">' + (saved ? 'ผลที่เคยตรวจแล้ว' : 'AI เสนอให้ตรวจ') + '</p><h4>ตรวจอาหาร 5 หมู่</h4></div><span class="ai-confidence">' + esc(CONFIDENCE[analysis.confidence]) + '</span></div><label class="kd-ai-field">ชื่อมื้ออาหาร<input data-food-name maxlength="80" value="' + esc(analysis.mealName) + '"></label><div id="kdFoodSummary" class="ai-result-section">' + summaryHtml(analysis) + '</div><p class="small-text">แก้ชื่อ หมู่ และปริมาณให้ตรงกับอาหารจริงได้ ช่องว่างหมายถึงยังไม่ทราบ</p><div class="kd-food-items">' + rows + '</div><button type="button" class="button button-secondary" id="kdAddFoodItem">เพิ่มอาหารที่ AI มองไม่เห็น</button><ul class="ai-uncertainty-list">' + analysis.uncertainties.map((message) => '<li>' + esc(message) + '</li>').join('') + '</ul><p class="ai-message-box">' + esc(analysis.childMessage) + '</p><button type="button" class="button button-primary" id="applyAiResultButton">ยืนยันผลอาหารและใช้ในมื้อนี้</button>';
      const nutritionPreview = document.createElement('div'); nutritionPreview.id = 'kdFoodNutritionPreview';
      nutritionPreview.innerHTML = foodNutritionHtml(analysis, saved && analysis.userConfirmed === true);
      el.aiResult.querySelector('#kdAddFoodItem')?.after(nutritionPreview);
      const references = window.KindeeNutritionReference?.foods || [];
      if (references.length) {
        const choices = document.createElement('datalist'); choices.id = 'kdKnownFoodNames';
        choices.innerHTML = references.map((ref) => '<option value="' + esc(ref.name) + '"></option>').join('');
        el.aiResult.appendChild(choices);
        el.aiResult.querySelectorAll('[data-item-name]').forEach((input) => input.setAttribute('list', choices.id));
      }
      el.aiResult.querySelectorAll('input,select').forEach((input) => input.addEventListener("input", foodChanged));
      el.aiResult.querySelectorAll('[data-remove-item]').forEach((button) => button.addEventListener("click", () => { readFoodInputs(); current.visibleItems.splice(Number(button.dataset.removeItem), 1); showFood(current); if (el.aiMeta) el.aiMeta.value = ""; }));
      el.aiResult.querySelector('#kdAddFoodItem')?.addEventListener("click", () => { readFoodInputs(); if (current.visibleItems.length >= 20) return; current.visibleItems.push({ name: "", group: "other", portion: 0, visibleAreaPercent: null, estimatedGrams: null, confidence: "low" }); showFood(current); if (el.aiMeta) el.aiMeta.value = ""; });
      el.aiResult.querySelector('#applyAiResultButton')?.addEventListener("click", applyFood);
    }
    el.aiResult.classList.remove("hidden"); el.clearAiButton?.classList.remove("hidden");
    status(analysis.isFood ? "ตรวจชื่อและปริมาณ แล้วกดยืนยันผลอาหารก่อนบันทึก" : "ยังไม่พบอาหารที่ประเมินได้ กรุณาถ่ายใหม่", analysis.isFood ? "success" : "warning");
  }
  function applyFood() {
    if (current?.kind !== "food" || !current.isFood || mode() !== "food") return;
    for (const input of el.aiResult.querySelectorAll('input')) if (!input.reportValidity()) return;
    readFoodInputs();
    if (!current.visibleItems.length) { status("เพิ่มรายการอาหารก่อนยืนยัน หรือเลือกเพิ่มอาหารเอง", "warning"); return; }
    if (el.mealName) el.mealName.value = current.mealName;
    window.setAllPortions?.(current.groups);
    if (typeof window.KindeeApp?.setDairyPortions === "function") window.KindeeApp.setDairyPortions(current.dairyServings);
    else window.setDairyPortions?.(current.dairyServings);
    for (const [id, flag] of [["flagSweetDrink", "sweetDrink"], ["flagFried", "fried"], ["flagSweetSnack", "sweetSnack"]]) if (el[id]) el[id].checked = current.flags[flag];
    const summary = totals(current);
    if (el.aiMeta) el.aiMeta.value = JSON.stringify({ schemaVersion: 3, assisted: true, userConfirmed: true, confidence: current.confidence, mealName: current.mealName, items: current.visibleItems.map((item) => item.name), groups: current.groups, visibleItems: current.visibleItems, visualProportions: summary.percentages, proportionBasis: "visible_food_area", fatStatus: current.fatStatus, dairyServings: current.dairyServings, uncertainties: current.uncertainties, analyzedAt: current.analyzedAt, model: current.model });
    updateFoodNutrition(true);
    status("ใช้ผลที่ตรวจแล้วในมื้อนี้ กดบันทึกมื้ออาหารเพื่อเก็บรายการ", "success");
    window.dispatchEvent(new CustomEvent("kindee:food-analysis-applied", { detail: { groups: current.groups, visibleItems: current.visibleItems } }));
    window.showToast?.("ใช้ผลที่ตรวจแล้ว กดบันทึกมื้ออาหารได้เลย");
  }
  function labelInput(key, title, numeric = false, unit = "") {
    const value = current.label[key];
    return '<label class="kd-ai-field">' + esc(title) + (unit ? ' <small>(' + esc(unit) + ')</small>' : '') + '<input data-label-field="' + key + '" ' + (numeric ? 'type="number" min="0" max="' + (key === "sodium_mg" ? 1000000 : 100000) + '" step="any" inputmode="decimal" placeholder="อ่านไม่ได้ / ไม่ระบุ"' : 'maxlength="1500"') + ' value="' + esc(value ?? '') + '"></label>';
  }
  function collectLabel() {
    const draft = { ...current.label };
    el.aiResult.querySelectorAll('[data-label-field]').forEach((input) => {
      const key = input.dataset.labelField;
      draft[key] = Object.hasOwn(NUTRIENTS, key) || key === "servings_per_container" || key === "consumed_quantity" ? input.value.trim() === "" ? null : n(Number(input.value), key === "sodium_mg" ? 1e6 : 1e5) : input.value.trim();
    });
    draft.consumed_unit = BASIS_UNITS[draft.nutrition_basis] || "unknown";
    draft.unreadable_fields = Object.keys(NUTRIENTS).filter((key) => draft[key] === null);
    draft.user_confirmed = false;
    return draft;
  }
  function labelChanged(event) {
    if (current?.kind !== "label") return;
    const oldBasis = current.label.nutrition_basis;
    current.label = collectLabel();
    const unit = el.aiResult.querySelector('#kdConsumedUnit'); if (unit) unit.textContent = UNIT_LABELS[current.label.consumed_unit];
    if (event?.target?.dataset.labelField === "nutrition_basis" && oldBasis !== current.label.nutrition_basis) {
      const quantity = el.aiResult.querySelector('[data-label-field="consumed_quantity"]'); if (quantity) quantity.value = "";
      current.label.consumed_quantity = null;
    }
    const check = el.aiResult.querySelector('#kdLabelReviewed'); if (check) check.checked = false;
    const apply = el.aiResult.querySelector('#applyLabelResultButton'); if (apply) apply.disabled = true;
    window.KindeeApp?.setLabelDraft?.(null);
    updateLabelNutrition();
    status("แก้ข้อมูลแล้ว ตรวจเทียบฉลากและระบุปริมาณที่กินจริงก่อนยืนยัน", "neutral");
  }
  function showLabel(label, saved = false) {
    current = { kind: "label", label };
    el.aiResult.innerHTML = '<div class="ai-result-header"><div><p class="eyebrow">' + (saved ? 'ฉลากที่บันทึกไว้' : label._meta?.inputMethod === 'manual' ? 'กรอกตามฉลากด้วยตัวเอง' : 'AI อ่านฉลากให้ตรวจ') + '</p><h4>ตรวจตัวเลขจากฉลาก</h4></div><span class="ai-confidence">' + esc(CONFIDENCE[label.overall_confidence]) + '</span></div><p>ตรวจทุกช่องเทียบกับรูปฉลาก ช่องว่างหมายถึงอ่านไม่ได้หรือไม่ระบุ และจะไม่ถูกนับเป็นศูนย์</p><div class="kd-label-grid">' + labelInput("product_name", "ชื่อสินค้า") + labelInput("brand", "ยี่ห้อ") + labelInput("serving_size_text", "ขนาดหนึ่งหน่วยบริโภคตามฉลาก") + labelInput("servings_per_container", "จำนวนหน่วยต่อบรรจุภัณฑ์", true) + '<label class="kd-ai-field">ตัวเลขในตารางนี้เป็นค่า<select data-label-field="nutrition_basis">' + Object.keys(BASES).map((key) => '<option value="' + key + '"' + (label.nutrition_basis === key ? ' selected' : '') + '>' + esc(BASES[key]) + '</option>').join('') + '</select></label></div><div class="kd-label-grid kd-nutrient-fields">' + Object.entries(NUTRIENTS).map(([key, info]) => labelInput(key, info[0], true, info[1])).join('') + '</div><div class="kd-label-amount"><label class="kd-ai-field">ปริมาณที่กินจริง <span id="kdConsumedUnit">' + esc(UNIT_LABELS[label.consumed_unit]) + '</span><input data-label-field="consumed_quantity" type="number" min="0.01" max="10000" step="any" inputmode="decimal" placeholder="กรอกปริมาณที่กินจริง" value="' + esc(label.consumed_quantity ?? '') + '"></label><p class="small-text">ใช้ปริมาณที่กินจริง ไม่ใช่ปริมาณทั้งซองโดยอัตโนมัติ ถ้ายังไม่ทราบฐานปริมาณ ระบบจะไม่คำนวณสารอาหารที่ได้รับ</p></div><details><summary>ข้อความฉลาก ส่วนประกอบ และสารก่อภูมิแพ้</summary><label class="kd-ai-field">ข้อความที่อ่านได้<textarea data-label-field="raw_text" rows="5" maxlength="5000">' + esc(label.raw_text) + '</textarea></label><label class="kd-ai-field">ส่วนประกอบที่ฉลากระบุ<textarea data-label-field="ingredients_text" rows="3" maxlength="1500">' + esc(label.ingredients_text) + '</textarea></label><label class="kd-ai-field">ข้อความสารก่อภูมิแพ้ที่ฉลากระบุ<textarea data-label-field="allergens_text" rows="3" maxlength="1500">' + esc(label.allergens_text) + '</textarea></label></details><p class="small-text muted">การอ่านฉลากอาจผิดพลาด โดยเฉพาะตัวเลขเล็กและภาพสะท้อน อย่าใช้ผล OCR ยืนยันว่าอาหารปลอดสารก่อภูมิแพ้</p><label class="checkbox-label kd-label-check"><input id="kdLabelReviewed" type="checkbox">ฉันตรวจเทียบฉลากและปริมาณที่กินจริงแล้ว</label><button type="button" class="button button-primary" id="applyLabelResultButton" disabled>ยืนยันฉลากและใช้ในมื้อนี้</button>';
    const nutritionPreview = document.createElement('div'); nutritionPreview.id = 'kdLabelNutritionPreview';
    nutritionPreview.innerHTML = labelNutritionHtml(label);
    el.aiResult.querySelector('.kd-label-amount')?.after(nutritionPreview);
    el.aiResult.querySelectorAll('[data-label-field]').forEach((input) => input.addEventListener("input", labelChanged));
    el.aiResult.querySelector('#kdLabelReviewed')?.addEventListener("change", (event) => { el.aiResult.querySelector('#applyLabelResultButton').disabled = !event.target.checked; });
    el.aiResult.querySelector('#applyLabelResultButton')?.addEventListener("click", applyLabel);
    el.aiResult.classList.remove("hidden"); el.clearAiButton?.classList.remove("hidden");
    status("ตรวจฉลาก กรอกปริมาณที่กินจริง แล้วกดยืนยันก่อนบันทึก", "success");
  }
  function applyLabel() {
    if (current?.kind !== "label" || mode() !== "label" || !el.aiResult.querySelector('#kdLabelReviewed')?.checked) return;
    for (const input of el.aiResult.querySelectorAll('input')) if (!input.reportValidity()) return;
    const draft = collectLabel();
    if (draft.consumed_quantity === null || draft.consumed_quantity <= 0) { status("กรอกปริมาณที่กินจริงก่อนยืนยันฉลาก", "warning"); el.aiResult.querySelector('[data-label-field="consumed_quantity"]')?.focus(); return; }
    if (!draft.product_name) { status("กรอกชื่อสินค้าเพื่อเก็บรายการนี้", "warning"); el.aiResult.querySelector('[data-label-field="product_name"]')?.focus(); return; }
    draft.user_confirmed = true; current.label = draft;
    if (el.mealName) el.mealName.value = draft.product_name;
    if (el.aiMeta) el.aiMeta.value = "";
    window.KindeeApp?.setLabelDraft?.(draft);
    updateLabelNutrition();
    status(draft.nutrition_basis === "unknown" ? "ยืนยันฉลากแล้ว แต่ยังคำนวณสารอาหารที่กินไม่ได้เพราะไม่ทราบฐานปริมาณ" : "ใช้ข้อมูลฉลากที่ตรวจแล้ว กดบันทึกมื้ออาหารเพื่อเก็บรายการ", "success");
    window.showToast?.("ยืนยันฉลากแล้ว กดบันทึกมื้ออาหารได้เลย");
  }
  async function analyze() {
    if (busy || mode() === "manual") return;
    const image = photo(), requestedMode = mode();
    if (!image || !el.aiPrivacyConsent?.checked) { status("เพิ่มรูปและยืนยันว่ารูปไม่มีข้อมูลส่วนตัวก่อนวิเคราะห์", "warning"); return; }
    const url = endpoint();
    if (!url) { status("ยังไม่ได้เปิดบริการ AI ของเว็บนี้ ให้ผู้ดูแลเชื่อมบริการก่อน ระหว่างนี้เลือกเพิ่มอาหารเองได้", "warning"); return; }
    clear({ keepStatus: true });
    const id = ++requestId, controller = new AbortController(); active = controller; busy = true; updateButton();
    status(requestedMode === "label" ? "กำลังอ่านข้อความจากฉลาก..." : "กำลังจำแนกอาหารและประเมินสัดส่วนพื้นที่ในภาพ...", "working");
    const timer = setTimeout(() => controller.abort(), Math.max(10000, Math.min(90000, Number(window.KINDEE_CONFIG?.aiRequestTimeoutMs) || 45000)));
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, mode: requestedMode, mealType: el.mealType?.value || "" }), signal: controller.signal, cache: "no-store" });
      const data = await response.json().catch(() => { throw new Error("บริการ AI ยังไม่พร้อมตอบ กรุณาลองใหม่ภายหลัง"); });
      if (!response.ok) throw new Error(String(data.error || "วิเคราะห์ไม่สำเร็จ").slice(0, 280));
      if (id !== requestId || requestedMode !== mode() || photo() !== image) return;
      if (data.mode && data.mode !== requestedMode) throw new Error("ผลไม่ตรงกับวิธีที่เลือก กรุณาวิเคราะห์ใหม่");
      if (requestedMode === "label") showLabel(normalizeLabel(data.analysis)); else showFood(normalizeFood(data.analysis));
    } catch (error) {
      if (id !== requestId) return;
      status(error.name === "AbortError" ? "ใช้เวลานานเกินไป ลองใหม่ด้วยภาพชัด ๆ หรือกรอกข้อมูลเองได้" : String(error.message || "วิเคราะห์ไม่สำเร็จ"), "error");
    } finally { clearTimeout(timer); if (id === requestId) { busy = false; active = null; updateButton(); } }
  }
  function loadFood(detail) {
    if (mode() !== "food") return;
    cancel(); lastPhoto = photo();
    if (!detail?.assisted) { clear({ clearMeta: false, clearDraft: false }); return; }
    const items = Array.isArray(detail.visibleItems) ? detail.visibleItems.map((i) => ({ name: String(i.name || "อาหาร"), group: GROUPS[i.group] ? i.group : "other", portion: half(i.portion), visibleAreaPercent: n(i.visibleAreaPercent, 100), estimatedGrams: n(i.estimatedGrams, 2000), confidence: CONFIDENCE[i.confidence] ? i.confidence : "low" })) : GROUP_KEYS.filter((key) => detail.groups?.[key] > 0).map((key) => ({ name: GROUPS[key].short, group: key, portion: half(detail.groups[key]), visibleAreaPercent: null, estimatedGrams: null, confidence: "low" }));
    showFood({ kind: "food", isFood: true, userConfirmed: detail.userConfirmed === true, mealName: String(detail.mealName || el.mealName?.value || "อาหารจากภาพ"), visibleItems: items, groups: detail.groups || {}, dairyServings: half(detail.dairyServings), flags: { sweetDrink: !!el.flagSweetDrink?.checked, fried: !!el.flagFried?.checked, sweetSnack: !!el.flagSweetSnack?.checked }, confidence: CONFIDENCE[detail.confidence] ? detail.confidence : "low", uncertainties: detail.uncertainties || ["ผลที่บันทึกไว้ ควรตรวจเทียบกับภาพอีกครั้ง"], fatStatus: detail.fatStatus === "visible" ? "visible" : "uncertain", childMessage: "ตรวจและแก้ไขรายการที่บันทึกไว้ได้", model: String(detail.model || ""), analyzedAt: String(detail.analyzedAt || "") }, true);
  }
  function initStyles() {
    if (document.getElementById("kindeeAiReviewStyles")) return;
    const style = document.createElement("style"); style.id = "kindeeAiReviewStyles";
    style.textContent = '.kd-ai-field{display:flex;flex-direction:column;gap:.35rem;font-weight:600}.kd-ai-field input,.kd-ai-field select,.kd-ai-field textarea,.kd-ai-food-row input,.kd-ai-food-row select{width:100%;min-height:44px;border:1px solid #cbded5;border-radius:10px;padding:.6rem;background:#fff;color:#163b32;font:inherit;box-sizing:border-box}.kd-label-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;margin:1rem 0}.kd-label-amount{background:#eaf7f1;padding:1rem;border-radius:14px;margin:1rem 0}.kd-label-check{display:flex;align-items:flex-start;gap:.6rem;margin:1rem 0}.kd-label-check input{width:22px;height:22px;flex-shrink:0}.kd-ai-food-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.7rem;border:1px solid #d6e5de;border-radius:12px;padding:.8rem;margin:.8rem 0}.kd-ai-food-row label{display:flex;flex-direction:column;gap:.3rem;font-size:.9rem}.kd-ai-food-row legend{font-weight:700;padding:0 .35rem}.kd-remove-item{align-self:end;min-height:44px}.kd-group-summary{display:grid;grid-template-columns:12px 1fr auto;align-items:center;gap:.6rem;margin:.6rem 0}.kd-group-summary strong{font-size:.9rem;text-align:right}.kd-dot{height:12px;width:12px;border-radius:50%}.kd-proportion-bar{display:flex;overflow:hidden;height:24px;border-radius:14px;background:#e1ebe5;margin:1rem 0}.kd-proportion-bar span{height:100%}#aiResult details{margin:1rem 0}#aiResult summary{cursor:pointer;min-height:44px;font-weight:700}#aiResult textarea{white-space:pre-wrap}#aiResult .button{white-space:normal} @media(max-width:520px){.kd-label-grid{grid-template-columns:1fr}.kd-ai-food-row{grid-template-columns:1fr}.kd-group-summary{grid-template-columns:12px 1fr}.kd-group-summary strong{grid-column:2;text-align:left}.kd-ai-food-row label{font-size:1rem}}';
    style.textContent += '.kd-ai-nutrition{margin:1rem 0;padding:1rem;border:1px solid #bcded0;border-radius:14px;background:#f2faf6;color:#163b32}.kd-ai-nutrition h5{margin:0 0 .4rem;font-size:1.1rem}.kd-ai-nutrition-note{margin:.35rem 0 1rem;font-size:.9rem}.kd-ai-nutrition-values{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.65rem;margin:0}.kd-ai-nutrition-value{min-width:0;padding:.7rem;background:#fff;border:1px solid #dbece3;border-radius:10px;overflow-wrap:anywhere}.kd-ai-nutrition-value dt{font-size:.88rem;font-weight:600}.kd-ai-nutrition-value dd{margin:.3rem 0 0;font-size:.85rem}.kd-ai-nutrition-value dd strong{font-size:1.3rem}.kd-ai-nutrition-value small{display:block;margin-top:.3rem;font-size:.75rem;color:#536d62}.kd-ai-nutrition-unknown{color:#536d62}.kd-ai-nutrition-sources{padding-left:1.2rem;font-size:.85rem}.kd-ai-nutrition-sources li{margin:.6rem 0;overflow-wrap:anywhere}.kd-ai-nutrition-sources li span{display:block;margin-top:.2rem}.kd-ai-nutrition-sources a{color:#12664d;text-decoration:underline}.kd-ai-nutrition-guidance{font-weight:600}@media(max-width:520px){.kd-ai-nutrition-values{grid-template-columns:repeat(2,minmax(0,1fr))}.kd-ai-nutrition>.kd-ai-nutrition-values>div:first-child{grid-column:1/-1}}';
    document.head.appendChild(style);
  }
  if (!el.analyzePhotoButton || !el.photoPreview || !el.aiResult) return;
  initStyles();
  el.analyzePhotoButton.addEventListener("click", analyze);
  el.clearAiButton?.addEventListener("click", () => clear());
  el.manualLabelButton?.addEventListener("click", () => {
    if (mode() !== "label" || busy) return;
    clear();
    showLabel(normalizeLabel({ nutrition_basis: "unknown", overall_confidence: "low", _meta: { inputMethod: "manual" } }));
    status("กรอกตามฉลากด้วยตัวเอง ช่องที่ไม่ทราบเว้นว่าง แล้วตรวจปริมาณที่กินจริงก่อนยืนยัน", "neutral");
  });
  el.aiPrivacyConsent?.addEventListener("change", () => { if (!el.aiPrivacyConsent.checked && busy) clear(); else updateButton(); });
  new MutationObserver(photoChanged).observe(el.photoPreview, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  for (const name of ["kindee:photochange", "kindee:photo-changed", "kindee:photo-ready"]) window.addEventListener(name, photoChanged);
  window.addEventListener("kindee:mode-change", (event) => {
    lastPhoto = photo();
    clear({ clearDraft: false, clearMeta: !event.detail?.preserveDraft });
  });
  window.addEventListener("kindee:ai-reset", () => { lastPhoto = photo(); clear(); });
  window.addEventListener("kindee:ai-load", (event) => loadFood(event.detail));
  window.addEventListener("kindee:record-loaded", (event) => {
    cancel(); lastPhoto = photo();
    // The mode controller may listen after this script. Restore after it finishes.
    const detail = event.detail;
    queueMicrotask(() => {
      if (detail?.mode === "label" && detail.label && mode() === "label") showLabel(normalizeLabel(detail.label), true);
    });
  });
  window.addEventListener("hashchange", () => { if (!location.hash.includes("record") && busy) clear({ keepStatus: true }); });
  lastPhoto = photo(); clear({ clearMeta: false, clearDraft: false });
  window.KindeeAI = { clear, analyze, getMode: mode,
    hasPendingFoodReview: () => Boolean(current?.kind === "food" && current.isFood && !el.aiMeta?.value)
  };
})();
