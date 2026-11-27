(function () {
  "use strict";
  const modes = ["food", "label", "manual"];
  const tabs = Array.from(document.querySelectorAll("[data-entry-mode]"));
  const panel = document.getElementById("recordEntryPanel");
  if (!tabs.length || !panel) return;
  const byId = (id) => document.getElementById(id);
  const descriptions = {
    food: "ถ่ายหรือเลือกภาพอาหาร ให้ AI ช่วยจำแนกอาหาร 5 หมู่ แล้วตรวจชื่อและปริมาณก่อนบันทึก",
    label: "ถ่ายฉลากให้ตัวเลขชัด ตรวจข้อความที่อ่านได้ และระบุปริมาณที่กินจริงก่อนยืนยัน",
    manual: "พิมพ์ เช่น ไข่ต้ม 2 ฟอง หรือเลือกเมนูสำเร็จ เพิ่มอาหารได้หลายอย่างในมื้อเดียว"
  };
  const normalize = (mode) => modes.includes(mode) ? mode : "food";
  function hide(id, value) { const el = byId(id); if (el) el.hidden = value; }
  function text(id, value) { const el = byId(id); if (el) el.textContent = value; }
  function updatePhotoCopy() {
    const label = window.KindeeEntryMode === "label";
    const preview = byId("photoPreview");
    const image = preview?.querySelector("img");
    if (image) image.alt = label ? "รูปฉลากที่เลือกสำหรับตรวจข้อมูล" : "รูปอาหารที่เลือกสำหรับบันทึกมื้ออาหาร";
    else {
      const message = preview?.querySelector("p"); if (message) message.textContent = label ? "ยังไม่มีรูปฉลาก" : "ยังไม่มีรูปอาหาร";
      const icon = preview?.querySelector("span"); if (icon) icon.textContent = label ? "🏷️" : "📷";
    }
  }

  function restoreManualGroups() {
    const items = window.KindeeApp?.getManualItems?.() || [];
    const groups = window.KindeeFoodGroups?.emptyGroups?.() || { protein: 0, starch: 0, veg: 0, fruit: 0, fat: 0 };
    let dairy = 0;
    for (const item of items) {
      const multiplier = item.groups_basis === "per_entry" ? 1 : item.quantity;
      for (const key of Object.keys(groups)) groups[key] += (Number(item.groups?.[key]) || 0) * multiplier;
      dairy += (Number(item.dairyPortions) || 0) * multiplier;
    }
    window.setAllPortions?.(groups);
    window.setDairyPortions?.(dairy);
    const mealName = byId("mealName");
    if (mealName) mealName.value = items.map((item) => `${item.name} ${item.quantity} ${item.unit}`).join(" + ").slice(0, 80);
  }

  function setMode(value, options = {}) {
    const mode = normalize(value);
    const previous = normalize(window.KindeeEntryMode);
    const changed = previous !== mode;
    window.KindeeEntryMode = mode;
    panel.dataset.entryMode = mode;
    panel.setAttribute("aria-labelledby", `mode-${mode}`);
    for (const tab of tabs) {
      const selected = tab.dataset.entryMode === mode;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    const manual = mode === "manual", label = mode === "label";
    hide("manualEntryMount", !manual);
    hide("cameraMount", manual);
    hide("selectedPhotoPanel", manual);
    hide("aiToolCard", manual);
    hide("manualLabelButton", !label);
    hide("templateQuickPick", mode !== "food");
    hide("labelModeNote", !label);
    // Manual items already expose their own group review. Avoid a second set
    // of counters that can disagree with the quantities in those items.
    hide("recordFoodDetails", mode !== "food");
    hide("recordFoodGuide", mode !== "food");
    text("recordModeDescription", descriptions[mode]);
    text("aiToolEyebrow", label ? "AI ผู้ช่วยอ่านฉลาก" : "AI ผู้ช่วยอ่านจานอาหาร");
    text("aiToolTitle", label ? "อ่านฉลาก แล้วตรวจตัวเลขให้ตรง" : "ถ่ายรูปแล้วให้ AI ช่วยประเมิน");
    text("aiToolDescription", label
      ? "อ่านข้อความและตารางโภชนาการจากภาพ จากนั้นตรวจหน่วยบริโภคและปริมาณที่กินจริง ช่องที่อ่านไม่ได้ให้เว้นไว้"
      : "ช่วยระบุชื่ออาหารและสัดส่วนพื้นที่อาหารที่เห็นโดยประมาณ ผู้ใช้ตรวจและแก้ก่อนยืนยัน สัดส่วนจากภาพไม่ใช่สัดส่วนสารอาหาร");
    text("aiConsentTitle", label ? "ฉันตรวจแล้วว่ารูปมีเฉพาะฉลากสินค้า" : "ฉันตรวจแล้วว่ารูปมีเฉพาะอาหาร");
    text("portionLegend", manual ? "สรุปอาหารแต่ละหมู่ในมื้อนี้" : "อาหารแต่ละหมู่ในมื้อนี้มีประมาณกี่ส่วน?");
    text("portionHelp", manual
      ? "รวมจากรายการที่เลือก ตรวจหรือปรับให้ตรงกับอาหารจริง จำนวนส่วนไม่ใช่น้ำหนักหรือกรัมสารอาหาร"
      : "ปรับตามอาหารจริง จำนวนส่วนใช้ฝึกสังเกตความหลากหลาย ไม่ใช้แทนน้ำหนักอาหารหรือกรัมสารอาหาร");
    const name = byId("mealName");
    if (name) name.placeholder = label ? "ชื่อสินค้าตามฉลาก" : manual ? "ชื่อมื้อนี้จะเติมจากรายการอาหารที่เลือก" : "เช่น ข้าวสวย ผัดผัก และไข่ต้ม";

    if (changed && !options.preserveDraft) {
      // An image and a label belong to different inputs. Do not reuse an old
      // result as if it were newly reviewed in another recording mode.
      window.removeCurrentPhoto?.();
      window.KindeeApp?.setLabelDraft?.(null);
      window.setAllPortions?.({});
      window.setDairyPortions?.(0);
      if (name) name.value = "";
      for (const id of ["flagSweetDrink", "flagFried", "flagSweetSnack", "aiPrivacyConsent"]) {
        const input = byId(id); if (input) input.checked = false;
      }
      if (manual) restoreManualGroups();
      text("recordModeDescription", `${descriptions[mode]} • ล้างรูปและผลวิเคราะห์เดิมเมื่อเปลี่ยนวิธีบันทึกแล้ว`);
    }
    if (options.notify !== false) window.dispatchEvent(new CustomEvent("kindee:mode-change", { detail: { mode, previousMode: previous, preserveDraft: Boolean(options.preserveDraft) } }));
    updatePhotoCopy();
    if (options.focus) byId(`mode-${mode}`)?.focus();
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      if (tab.dataset.entryMode !== window.KindeeEntryMode) setMode(tab.dataset.entryMode);
    });
    tab.addEventListener("keydown", (event) => {
      const index = tabs.indexOf(tab);
      let next;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      setMode(tabs[next].dataset.entryMode, { focus: true });
    });
  }
  window.addEventListener("kindee:record-loaded", (event) => setMode(event.detail?.mode, { preserveDraft: true }));
  window.addEventListener("kindee:photochange", updatePhotoCopy);
  window.KindeeRecordModes = Object.freeze({ setMode, getMode: () => normalize(window.KindeeEntryMode) });
  setMode(window.KindeeEntryMode || "food", { preserveDraft: true, notify: false });
})();
