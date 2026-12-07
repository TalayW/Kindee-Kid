(function () {
  "use strict";
  const mount = document.getElementById("manualEntryMount");
  if (!mount || !window.KindeeApp || !window.KindeeFoodGroups) return;
  const definitions = window.KindeeFoodGroups.definitions;
  const blankGroups = () => window.KindeeFoodGroups.emptyGroups();
  // Classification examples only. No guessed energy, nutrient values, or food weights.
  const catalog = [
    { id: "boiled-egg", name: "ไข่ต้ม", icon: "🥚", unit: "ฟอง", groups: { protein: 1 } },
    { id: "fried-egg", name: "ไข่ดาว", icon: "🍳", unit: "ฟอง", groups: { protein: 1 }, note: "น้ำมันขึ้นอยู่กับวิธีทอด ระบุเฉพาะปริมาณที่ทราบ" },
    { id: "rice-cooked", name: "ข้าวสวย", aliases: ["ข้าว", "ข้าวทัพพี"], icon: "🍚", unit: "ทัพพี", groups: { starch: 1 } },
    { id: "chicken-rice", name: "ข้าวมันไก่", icon: "🍗", unit: "จาน", groups: { starch: 1, protein: 1 }, note: "ตรวจผักและน้ำมันตามจานจริง" },
    { id: "rice-veg-egg", name: "ข้าว + ผัดผัก + ไข่ต้ม", icon: "🍳", unit: "จาน", groups: { veg: 2, starch: 1, protein: 1 } },
    { id: "rice-tofu-soup", name: "ข้าว + แกงจืดเต้าหู้หมูสับ", icon: "🍲", unit: "จาน", groups: { veg: 1, starch: 1, protein: 1 } },
    { id: "basil-chicken-rice", name: "ข้าวกะเพราไก่", icon: "🍛", unit: "จาน", groups: { starch: 1, protein: 1 } },
    { id: "noodle-soup", name: "ก๋วยเตี๋ยวน้ำ", icon: "🍜", unit: "ชาม", groups: { starch: 1, protein: 1, veg: .5 } },
    { id: "fish-congee", name: "ข้าวต้มปลา", icon: "🥣", unit: "ชาม", groups: { starch: 1, protein: 1 } },
    { id: "papaya-salad-meal", name: "ส้มตำ + ไก่ย่าง + ข้าวเหนียว", icon: "🥗", unit: "ชุด", groups: { veg: 1, starch: 1, protein: 1 } },
    { id: "fried-rice", name: "ข้าวผัด", icon: "🍚", unit: "จาน", groups: { starch: 1, protein: .5, veg: .5 } },
    { id: "fruit", name: "ผลไม้", icon: "🍊", unit: "ส่วน", groups: { fruit: 1 } },
    { id: "milk", name: "นม", icon: "🥛", unit: "แก้ว", groups: { protein: 1 }, dairyPortions: 1 },
    { id: "yogurt-fruit", name: "โยเกิร์ต + ผลไม้", icon: "🥣", unit: "ถ้วย", groups: { protein: 1, fruit: 1 }, dairyPortions: 1 },
    { id: "sweet-drink", name: "น้ำหวาน", icon: "🧋", unit: "แก้ว", groups: {}, note: "ส่วนผสมแต่ละสูตรต่างกัน ตรวจฉลากได้ในโหมดถ่ายฉลาก" },
    { id: "sweet-snack", name: "ขนมหวาน", icon: "🍰", unit: "ชิ้น", groups: {}, note: "เลือกหมู่อาหารตามส่วนผสมที่ทราบ" }
  ];
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
  const number = (value) => value === "" || value === null ? null : Number.isFinite(Number(value)) ? Number(value) : null;
  const display = (value) => Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
  const quantityLimit = (unit) => ["กรัม", "ก.", "g", "มิลลิลิตร", "มล.", "ml"].includes(unit) ? 5000 : 100;
  let lastAutoName = "";

  mount.innerHTML = `
    <section class="manual-entry-card" aria-labelledby="manualEntryTitle">
      <p class="eyebrow">ไม่ต้องใช้กล้อง</p>
      <h3 id="manualEntryTitle">พิมพ์หรือเลือกอาหารที่กิน</h3>
      <p class="muted">เพิ่มได้หลายอย่าง เช่น ข้าว 1 ทัพพี และไข่ต้ม 2 ฟอง แล้วตรวจหมู่อาหารก่อนบันทึก</p>
      <div class="manual-search-row">
        <label class="field"><span>ค้นหาอาหาร หรือพิมพ์อาหารของคุณ</span><input id="manualFoodSearch" type="search" maxlength="100" placeholder="เช่น ไข่ต้ม 2 ฟอง หรือข้าวมันไก่" autocomplete="off"></label>
        <button class="button button-secondary" type="button" id="addCustomFood">เพิ่มรายการนี้</button>
      </div>
      <div id="manualCatalogResults" class="manual-catalog-results" aria-label="เมนูตัวอย่าง"></div>
      <p class="manual-help tiny muted">เมนูตัวอย่างช่วยเริ่มจำแนกหมู่ ค่าจำนวนส่วนปรับได้ตามอาหารจริง น้ำหนักและสารอาหารที่ยังไม่ทราบจะไม่ถูกเติมขึ้นเอง</p>
      <div id="manualItemsList" class="manual-items-list"></div>
      <p id="manualEntryStatus" class="tiny muted" role="status" aria-live="polite">ยังไม่มีรายการอาหาร</p>
    </section>`;
  const search = document.getElementById("manualFoodSearch");
  const results = document.getElementById("manualCatalogResults");
  const list = document.getElementById("manualItemsList");
  const status = document.getElementById("manualEntryStatus");

  function parseTyped(text) {
    const arabic = String(text).trim().replace(/[๐-๙]/g, (digit) => String("๐๑๒๓๔๕๖๗๘๙".indexOf(digit)));
    const match = arabic.match(/^(.*?)\s*(\d+(?:\.\d+)?)\s*(ฟอง|ทัพพี|จาน|ชิ้น|แก้ว|ถ้วย|ชาม|ชุด|ส่วน|กรัม|มิลลิลิตร)\s*$/);
    return match && match[1].trim() ? { name: match[1].trim(), quantity: Math.min(quantityLimit(match[3]), Math.max(.25, Number(match[2]))), unit: match[3] } : { name: arabic, quantity: 1, unit: "" };
  }
  function findCatalog(text) {
    return catalog.find((item) => item.name === text || item.aliases?.includes(text));
  }
  function renderCatalog() {
    const typed = parseTyped(search.value);
    const term = typed.name.toLowerCase();
    const filtered = catalog.filter((item) => !term || item.name.toLowerCase().includes(term) || item.aliases?.some((alias) => alias.includes(term)));
    results.innerHTML = filtered.map((item) => `<button type="button" class="manual-catalog-button" data-catalog-id="${item.id}"><span aria-hidden="true">${item.icon}</span>${escape(item.name)}<small>ต่อ ${escape(item.unit)}</small></button>`).join("");
    if (!filtered.length) results.innerHTML = '<p class="tiny muted">ไม่พบในเมนูตัวอย่าง กด “เพิ่มรายการนี้” เพื่อบันทึกชื่อและปริมาณเองได้</p>';
  }
  function applyItems(items, { updateName = true, updateGroups = true } = {}) {
    window.KindeeApp.setManualItems(items);
    const saved = window.KindeeApp.getManualItems();
    if (updateGroups) {
      const groups = blankGroups(); let dairy = 0;
      saved.forEach((item) => {
        const multiplier = item.groups_basis === "per_entry" ? 1 : item.quantity;
        definitions.forEach(({ key }) => { groups[key] += (Number(item.groups[key]) || 0) * multiplier; });
        dairy += item.dairyPortions * multiplier;
      });
      window.setAllPortions?.(groups);
      window.setDairyPortions?.(dairy);
      const aiMeta = document.getElementById("aiMeta"); if (aiMeta) aiMeta.value = "";
    }
    if (updateName) {
      const name = document.getElementById("mealName");
      const suggested = saved.map((item) => `${item.name} ${display(item.quantity)} ${item.unit}`).join(" + ").slice(0, 80);
      if (name && (!name.value.trim() || name.value === lastAutoName || saved.length === 1)) name.value = suggested;
      lastAutoName = suggested;
    }
    renderItems(saved);
  }
  function addItem(chosen = null) {
    const parsed = parseTyped(search.value);
    const selected = chosen || findCatalog(parsed.name);
    const name = selected?.name || parsed.name;
    if (!name) { status.textContent = "พิมพ์ชื่ออาหารก่อนเพิ่มรายการ"; search.focus(); return; }
    const groups = { ...blankGroups(), ...(selected?.groups || {}) };
    const keys = definitions.filter(({ key }) => groups[key] > 0).map(({ key }) => key);
    const item = {
      id: typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `manual-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      catalogId: selected?.id || "", name, quantity: parsed.quantity, unit: parsed.unit || selected?.unit || "หน่วย",
      grams: null, grams_per_unit: null, grams_source: "unknown", groups, groupKeys: keys, group: keys.length === 1 ? keys[0] : "other",
      dairyPortions: selected?.dairyPortions || 0, source: selected ? "catalog" : "custom", nutrition: null, source_url: "", source_label: ""
    };
    item.groups_basis = item.unit === selected?.unit ? "per_unit" : "per_entry";
    const enriched = window.KindeeNutrition?.enrichManualItem?.(item) || item;
    applyItems([...window.KindeeApp.getManualItems(), enriched]);
    search.value = ""; renderCatalog(); status.textContent = `เพิ่ม ${name} ${display(item.quantity)} ${item.unit} แล้ว`;
  }
  function nutritionHint(item) {
    const info = window.KindeeNutrition?.manualNutrition?.(item);
    const ref = window.KindeeNutrition?.foodReference?.(item);
    const metrics = [
      ["energy_kcal", "พลังงาน", "kcal"], ["protein_g", "โปรตีน", "กรัม"],
      ["carbohydrate_g", "คาร์โบไฮเดรต", "กรัม"], ["fat_g", "ไขมัน", "กรัม"], ["fiber_g", "ใยอาหาร", "กรัม"]
    ];
    const known = [], missing = [];
    for (const [key, name, unit] of metrics) {
      const value = number(info?.nutrition?.[key]);
      if (value !== null && value >= 0) known.push(`${name} ${display(value)} ${unit}`);
      else missing.push(name);
    }
    const sourceUrl = info?.sourceUrl || item.source_url || ref?.sourceUrl || "";
    const sourceLabel = info?.sourceLabel || item.source_label || ref?.sourceName || "";
    const sourceLink = /^https?:\/\//.test(sourceUrl)
      ? `<a href="${escape(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escape(sourceLabel || "ดูแหล่งอ้างอิง")}</a>`
      : escape(sourceLabel);
    const sourceNote = sourceLink ? `<p class="tiny muted">อ้างอิง ${sourceLink}</p>` : "";
    const portionNote = info?.referencePortion ? `<p class="tiny muted">${escape(ref?.portion?.note || "ใช้ขนาดอ้างอิงโดยประมาณ ปรับน้ำหนักให้ตรงอาหารจริง")}</p>` : "";
    if (!known.length) {
      return `<p class="tiny muted">${escape(info?.reason || "ยังไม่มีค่าสารอาหารที่ยืนยันจากฉลากหรือแหล่งอ้างอิงสำหรับรายการนี้")}${ref ? ` • มีข้อมูลอ้างอิง ${escape(ref.name)} แต่ยังต้องระบุปริมาณที่กินจริง` : ""}</p>${sourceNote}${portionNote}`;
    }
    const missingNote = missing.length ? `<p class="tiny muted">ยังไม่ทราบ: ${escape(missing.join(" · "))} — ข้อมูลที่ขาดไม่ใช่ศูนย์</p>` : "";
    return `<p class="tiny"><strong>ค่าประมาณสำหรับปริมาณที่บันทึก: ${escape(known.join(" · "))}</strong></p>${missingNote}${sourceNote}${portionNote}`;
  }
  function renderItems(items = window.KindeeApp.getManualItems()) {
    list.innerHTML = items.map((item, index) => `<article class="manual-item" data-manual-id="${escape(item.id)}">
      <div class="manual-item-heading"><strong>${index + 1}. ${escape(item.name)}</strong><button type="button" class="icon-button danger" data-remove-manual="${escape(item.id)}" aria-label="ลบ ${escape(item.name)}">ลบ</button></div>
      <div class="manual-item-fields">
        <label class="field"><span>จำนวน</span><input data-manual-field="quantity" type="number" min=".25" max="${quantityLimit(item.unit)}" step=".25" inputmode="decimal" value="${item.quantity}"></label>
        <label class="field"><span>หน่วย</span><input data-manual-field="unit" type="text" maxlength="30" value="${escape(item.unit)}"></label>
        <label class="field manual-grams"><span>น้ำหนักรวม (กรัม ถ้าทราบ)</span><input data-manual-field="grams" type="number" min="0" max="100000" step="1" inputmode="decimal" placeholder="ยังไม่ทราบ" value="${item.grams ?? ""}"></label>
      </div>
      <details class="manual-group-details"><summary>ตรวจหรือแก้หมู่อาหาร${item.groupKeys.length ? ` • ${item.groupKeys.map((key) => `หมู่ ${definitions.find((group) => group.key === key).number}`).join(", ")}` : " • ยังไม่ได้จำแนก"}</summary>
        <p class="tiny muted">${item.groups_basis === "per_entry" ? "จำนวนส่วนของรายการนี้ทั้งหมด" : `จำนวนส่วนต่อ 1 ${escape(item.unit)}`} เป็นค่าตั้งต้นเพื่อฝึกบันทึก ปรับตามจานจริง ไม่ใช่น้ำหนักหรือปริมาณสารอาหาร</p>
        <div class="manual-group-fields">${definitions.map((group) => `<label><span>${group.icon} หมู่ ${group.number} ${escape(group.label)}</span><input data-manual-group="${group.key}" type="number" min="0" max="12" step=".5" value="${item.groups[group.key] || 0}" inputmode="decimal"></label>`).join("")}</div>
        <p class="tiny muted">ไขมันหรือน้ำมันที่ไม่ทราบปริมาณให้เว้นไว้ ไม่ต้องเพิ่มเพื่อให้ครบทุกหมู่</p>
      </details>
      ${nutritionHint(item)}
    </article>`).join("");
    status.textContent = items.length ? `มี ${items.length} รายการ ตรวจปริมาณแล้วกด “บันทึกมื้อนี้” ด้านล่าง` : "ยังไม่มีรายการอาหาร";
  }
  results.addEventListener("click", (event) => { const button = event.target.closest("[data-catalog-id]"); if (button) addItem(catalog.find((item) => item.id === button.dataset.catalogId)); });
  document.getElementById("addCustomFood").addEventListener("click", () => addItem());
  search.addEventListener("input", renderCatalog);
  search.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addItem(); } });
  list.addEventListener("click", (event) => { const button = event.target.closest("[data-remove-manual]"); if (button) applyItems(window.KindeeApp.getManualItems().filter((item) => item.id !== button.dataset.removeManual)); });
  list.addEventListener("change", (event) => {
    const card = event.target.closest("[data-manual-id]"); if (!card) return;
    const items = window.KindeeApp.getManualItems();
    const item = items.find((entry) => entry.id === card.dataset.manualId); if (!item) return;
    const field = event.target.dataset.manualField;
    if (field === "quantity") {
      item.quantity = Math.max(.25, Math.min(quantityLimit(item.unit), number(event.target.value) || 1));
      if (item.grams_per_unit !== null) item.grams = Math.round(item.grams_per_unit * item.quantity * 100) / 100;
    } else if (field === "unit") {
      item.unit = event.target.value.trim() || "หน่วย";
      item.groups_basis = catalog.find((food) => food.id === item.catalogId)?.unit === item.unit ? "per_unit" : "per_entry";
      item.quantity = Math.min(quantityLimit(item.unit), item.quantity);
      item.grams = ["กรัม", "ก.", "g"].includes(item.unit) ? item.quantity : null;
      item.grams_per_unit = item.grams === null ? null : 1;
      item.grams_source = item.grams === null ? "unknown" : "user";
    }
    else if (field === "grams") {
      item.grams = number(event.target.value);
      item.grams_per_unit = item.grams === null ? null : item.grams / item.quantity;
      item.grams_source = item.grams === null ? "unknown" : "user";
    } else if (event.target.dataset.manualGroup) {
      item.groups[event.target.dataset.manualGroup] = Math.max(0, Math.min(12, number(event.target.value) || 0));
      item.groupKeys = definitions.filter(({ key }) => item.groups[key] > 0).map(({ key }) => key);
      item.group = item.groupKeys.length === 1 ? item.groupKeys[0] : "other";
    }
    applyItems(items);
  });
  window.addEventListener("kindee:record-loaded", () => { lastAutoName = ""; renderItems(); });
  window.addEventListener("kindee:meal-reset", () => { lastAutoName = ""; search.value = ""; renderCatalog(); renderItems(); });
  window.addEventListener("kindee:mode-change", (event) => { if (event.detail?.mode === "manual") renderItems(); });
  window.KindeeManual = Object.freeze({ catalog, parseTyped, refresh: () => renderItems(), addItem });
  renderCatalog(); renderItems();
})();
