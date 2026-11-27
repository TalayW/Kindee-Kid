"use strict";

(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KindeeRewards = api;
})(typeof window !== "undefined" ? window : null, function (root) {
  const VARIETY_GROUPS = ["protein", "starch", "veg", "fruit"];
  const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"];
  const RULES = Object.freeze({ recordDay: 10, reviewDay: 5, varietyDay: 5, dailyMaximum: 20 });
  const BADGES = Object.freeze([
    { id: "first-meal", icon: "🌱", title: "เริ่มต้นนักกินดี", description: "บันทึกมื้ออาหารจริงครั้งแรก" },
    { id: "careful-review", icon: "🔎", title: "นักตรวจสอบตัวน้อย", description: "ตรวจและยืนยันผลภาพอาหารหรือฉลาก" },
    { id: "label-reader", icon: "🏷️", title: "นักอ่านฉลาก", description: "บันทึกฉลากที่อ่านและตรวจแล้ว" },
    { id: "food-explorer", icon: "🌈", title: "นักสำรวจอาหาร", description: "บันทึกอาหารต่างหมู่ 3 หมู่ในวันเดียว" },
    { id: "three-days", icon: "📒", title: "เก็บเรื่องราว 3 วัน", description: "สะสมวันบันทึก 3 วัน ไม่ต้องติดต่อกัน" },
    { id: "seven-days", icon: "⭐", title: "นักบันทึก 7 วัน", description: "สะสมวันบันทึก 7 วัน ไม่ต้องติดต่อกัน" }
  ]);

  function localDate() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T12:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function realEntry(entry) {
    return Boolean(entry && typeof entry === "object" && !entry.isDemo && !entry.demo && entry.source !== "demo" && typeof entry.name === "string" && entry.name.trim());
  }

  function isLabelReviewed(entry) {
    return entry.mode === "label" && entry.label?.user_confirmed === true;
  }

  function isPhotoReviewed(entry) {
    return entry.mode !== "label" && entry.ai?.assisted === true && entry.ai?.userConfirmed === true;
  }

  function level(points) {
    if (points >= 140) return "นักบันทึกมื้ออาหารสม่ำเสมอ";
    if (points >= 50) return "นักบันทึกช่างสังเกต";
    if (points > 0) return "นักสำรวจมื้ออาหาร";
    return "พร้อมเริ่มเรื่องราวมื้อแรก";
  }

  function calculate(snapshot = {}, options = {}) {
    const today = validDate(options.today) ? options.today : localDate();
    const selectedDate = validDate(snapshot.dashboardDate) ? snapshot.dashboardDate : today;
    const byDate = {};
    const seenIds = new Set();
    let totalMeals = 0, reviewedDays = 0, labelDays = 0, varietyDays = 0;
    const entries = snapshot.entries && typeof snapshot.entries === "object" ? snapshot.entries : {};
    for (const date of Object.keys(entries).filter((key) => validDate(key) && key <= today).sort()) {
      const day = entries[date];
      if (!day || day.isDemo || day.demo) continue;
      const meals = MEAL_TYPES.flatMap((type) => Array.isArray(day.meals?.[type]) ? day.meals[type] : []).filter((entry) => {
        if (!realEntry(entry)) return false;
        if (entry.id && seenIds.has(entry.id)) return false;
        if (entry.id) seenIds.add(entry.id);
        return true;
      });
      if (!meals.length) continue;
      const groups = new Set();
      let reviewed = false, labelReviewed = false;
      for (const entry of meals) {
        const isLabel = isLabelReviewed(entry);
        labelReviewed ||= isLabel;
        reviewed ||= isLabel || isPhotoReviewed(entry);
        // Nutrition numbers on a label do not identify its five food groups.
        if (entry.mode !== "label") for (const group of VARIETY_GROUPS) {
          const value = entry.groups?.[group];
          if (typeof value === "number" && Number.isFinite(value) && value > 0) groups.add(group);
        }
      }
      const variety = groups.size >= 3;
      const points = RULES.recordDay + (reviewed ? RULES.reviewDay : 0) + (variety ? RULES.varietyDay : 0);
      byDate[date] = { date, meals: meals.length, groups: [...groups], reviewed, labelReviewed, variety, points };
      totalMeals += meals.length;
      reviewedDays += Number(reviewed);
      labelDays += Number(labelReviewed);
      varietyDays += Number(variety);
    }
    const loggedDays = Object.keys(byDate).length;
    const points = Object.values(byDate).reduce((sum, day) => sum + day.points, 0);
    const achieved = {
      "first-meal": loggedDays > 0,
      "careful-review": reviewedDays > 0,
      "label-reader": labelDays > 0,
      "food-explorer": varietyDays > 0,
      "three-days": loggedDays >= 3,
      "seven-days": loggedDays >= 7
    };
    return {
      points, level: level(points), loggedDays, totalMeals, reviewedDays, labelDays, varietyDays,
      selectedDate, selectedDay: byDate[selectedDate] || null, byDate,
      badges: BADGES.map((badge) => ({ ...badge, earned: achieved[badge.id] }))
    };
  }

  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const formatNumber = (value) => new Intl.NumberFormat("th-TH").format(value);

  function praise(result, name) {
    const prefix = name ? name + " " : "";
    if (!result.selectedDay) return prefix + "ค่อย ๆ เริ่มจากการบันทึกมื้อที่กินจริงได้เลย ไม่ต้องรีบเก็บคะแนนนะ";
    if (result.selectedDay.reviewed) return prefix + "สังเกตและตรวจข้อมูลก่อนบันทึกแล้ว ทำได้ดีมาก!";
    if (result.selectedDay.variety) return prefix + "บันทึกอาหารได้หลายหมู่แล้ว วันนี้เราได้รู้จักมื้ออาหารของตัวเองมากขึ้น!";
    return prefix + "บันทึกมื้ออาหารไว้แล้ว ทุกบันทึกช่วยให้เราเรียนรู้จากสิ่งที่กินจริง!";
  }

  function render() {
    const mount = root?.document?.getElementById("rewardsMount");
    if (!mount || !root.KindeeApp?.getSnapshot) return;
    const snapshot = root.KindeeApp.getSnapshot();
    const result = calculate(snapshot);
    const earned = result.badges.filter((badge) => badge.earned).length;
    const selectedPoints = result.selectedDay?.points || 0;
    mount.innerHTML = '<section class="kd-rewards" aria-labelledby="rewardsHeading">' +
      '<div class="kd-rewards-heading"><div><p class="kd-rewards-kicker">เติบโตไปทีละมื้อ</p><h3 id="rewardsHeading">สมุดรางวัลนักกินดี</h3></div><span class="kd-rewards-star" aria-hidden="true">⭐</span></div>' +
      '<p class="kd-rewards-praise">' + escape(praise(result, snapshot.profile?.name || "")) + '</p>' +
      '<div class="kd-rewards-stats"><div><strong>' + formatNumber(result.points) + '</strong><span>คะแนนบันทึกสะสม</span></div><div><strong>' + formatNumber(result.loggedDays) + '</strong><span>วันที่ได้บันทึก</span></div><div><strong>' + earned + ' / ' + result.badges.length + '</strong><span>เหรียญที่สะสม</span></div></div>' +
      '<div class="kd-rewards-level"><strong>' + escape(result.level) + '</strong><span>วันที่เลือก: ' + selectedPoints + ' / ' + RULES.dailyMaximum + ' คะแนน</span></div>' +
      '<ul class="kd-badge-grid">' + result.badges.map((badge) => '<li class="kd-badge' + (badge.earned ? ' is-earned' : '') + '"><span class="kd-badge-icon" aria-hidden="true">' + badge.icon + '</span><strong>' + badge.title + '</strong><span>' + badge.description + '</span><small>' + (badge.earned ? '✓ สะสมแล้ว' : 'ค่อย ๆ สะสมได้') + '</small></li>').join("") + '</ul>' +
      '<details class="kd-rewards-rules"><summary>ได้คะแนนอย่างไร?</summary><ul><li>บันทึกอาหารจริงอย่างน้อย 1 รายการ: วันละ 10 คะแนน</li><li>ตรวจและยืนยันผลภาพอาหารหรือฉลาก: เพิ่มวันละ 5 คะแนน</li><li>บันทึกอาหาร 3 หมู่จากหมู่เนื้อสัตว์ ไข่ นมและถั่ว ข้าวและแป้ง ผัก หรือผลไม้: เพิ่มวันละ 5 คะแนน</li></ul><p>รวมสูงสุดวันละ 20 คะแนน บันทึกเพิ่มในวันเดิมไม่เพิ่มคะแนนซ้ำ ไม่ให้คะแนนตามปริมาณอาหาร แคลอรี ไขมัน หรือน้ำที่ดื่ม ไม่ต้องกินหรือดื่มเพิ่มเพื่อเก็บคะแนน</p><p>คำนวณจากบันทึกปัจจุบัน เมื่อแก้หรือลบบันทึก คะแนนและเหรียญอาจเปลี่ยน ข้อมูลตัวอย่างใหม่ไม่นำมาคิดรางวัล</p></details>' +
      '<p class="kd-rewards-note">รางวัลให้กำลังใจในการบันทึกและเรียนรู้ ไม่ใช่คะแนนสุขภาพหรือการตัดสินว่ากินดีพอหรือยัง</p></section>';
  }

  if (root?.document) {
    root.addEventListener("kindee:data-changed", render);
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", render, { once: true });
    else render();
  }
  return Object.freeze({ RULES, BADGES, calculate, render });
});
