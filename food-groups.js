(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KindeeFoodGroups = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const definitions = Object.freeze([
    { key: "protein", number: 1, label: "เนื้อสัตว์ ไข่ นม และถั่ว", icon: "🥚", color: "#d5793b" },
    { key: "starch", number: 2, label: "ข้าว แป้ง และเผือกมัน", icon: "🍚", color: "#c49c24" },
    { key: "veg", number: 3, label: "ผัก", icon: "🥬", color: "#298258" },
    { key: "fruit", number: 4, label: "ผลไม้", icon: "🍊", color: "#dc5c70" },
    { key: "fat", number: 5, label: "ไขมันและน้ำมัน", icon: "🫒", color: "#8670b2" }
  ].map(Object.freeze));
  const keys = Object.freeze(definitions.map((group) => group.key));
  function emptyGroups() { return Object.fromEntries(keys.map((key) => [key, 0])); }
  function weight(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= 100000 ? number : null;
  }
  function calculateProportions(items = []) {
    const grams = emptyGroups();
    let excludedGrams = 0;
    let unknownCount = 0;
    for (const item of Array.isArray(items) ? items.slice(0, 100) : []) {
      const mass = weight(item?.grams ?? item?.estimated_grams);
      if (mass === null) { unknownCount += 1; continue; }
      if (keys.includes(item?.group)) grams[item.group] += mass;
      else excludedGrams += mass;
    }
    const totalGrams = keys.reduce((sum, key) => sum + grams[key], 0);
    const groups = definitions.map((definition) => ({ ...definition, grams: grams[definition.key], percent: totalGrams > 0 ? Math.floor(grams[definition.key] / totalGrams * 100) : 0 }));
    if (totalGrams > 0) {
      const remaining = 100 - groups.reduce((sum, group) => sum + group.percent, 0);
      const ranked = groups.map((group, index) => ({ index, fraction: group.grams / totalGrams * 100 - group.percent }))
        .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
      for (let index = 0; index < remaining; index += 1) groups[ranked[index].index].percent += 1;
    }
    return { totalGrams, excludedGrams, unknownCount, groups, percentages: Object.fromEntries(groups.map((group) => [group.key, group.percent])), hasData: totalGrams > 0 };
  }
  return Object.freeze({ definitions, keys, emptyGroups, calculateProportions });
});
