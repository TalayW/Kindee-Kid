(function (root, factory) {
  "use strict";
  const data = factory();
  if (typeof module === "object" && module.exports) module.exports = data;
  if (root) root.KindeeNutritionReference = data;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  const fcdUrl = (id) => `https://inmu.mahidol.ac.th/thaifcd/foodsearch/food_name_result?selected_id=${id}&selected_dbcode=STD&mode=food_group_result`;
  return Object.freeze({
    version: "2026-11-28",
    dri: {
      title: "Thai DRI 2563 — ตาราง 3.1 หน้า 26",
      url: "https://apps.hpc5.go.th/dmkm/uploads/2023/094308-20230925171905/3dd85b9f4c7b5d8130d7d2468ef11108.pdf",
      rows: [
        { minAge: 6, maxAge: 8, sex: "male", energy_kcal: 1440, protein_g: 24 },
        { minAge: 6, maxAge: 8, sex: "female", energy_kcal: 1320, protein_g: 24 },
        { minAge: 9, maxAge: 12, sex: "male", energy_kcal: 1800, protein_g: 39 },
        { minAge: 9, maxAge: 12, sex: "female", energy_kcal: 1650, protein_g: 40 }
      ]
    },
    foods: [
      {
        catalogId: "boiled-egg", name: "ไข่ไก่ต้ม", aliases: ["ไข่ต้ม", "ไข่ไก่ต้ม", "ไข่ไก่, ต้ม, 10 นาที"],
        foodId: "1271", foodCode: "H18", sourceName: "Thai FCD: ไข่ไก่, ต้ม, 10 นาที", sourceUrl: fcdUrl("1271"), basis: "per_100g",
        nutrition: { energy_kcal: 138, protein_g: 13.15, carbohydrate_g: 2.73, fat_g: 8.31, fiber_g: 0, sodium_mg: 139, sugars_g: null, saturated_fat_g: 2.43 },
        portion: { unit: "ฟอง", grams: 50, note: "ใช้ขนาดอ้างอิง 50 กรัมต่อฟอง ปรับน้ำหนักส่วนที่กินได้ให้ตรงของจริง", sourceUrl: "https://bma.thaischoollunch.in.th/stepset.php" }
      },
      {
        catalogId: "rice-cooked", name: "ข้าวสวย", aliases: ["ข้าวสวย", "ข้าวสุก", "ข้าวเจ้า, สุก"],
        foodId: "139", foodCode: "A11", sourceName: "Thai FCD: ข้าวเจ้า, สุก", sourceUrl: fcdUrl("139"), basis: "per_100g",
        nutrition: { energy_kcal: 136, protein_g: 2.28, carbohydrate_g: 31.10, fat_g: .24, fiber_g: null, sodium_mg: 20, sugars_g: 0, saturated_fat_g: null },
        portion: { unit: "ทัพพี", grams: 60, note: "ใช้ทัพพีอ้างอิง 60 กรัม ปรับน้ำหนักให้ตรงปริมาณจริง", sourceUrl: "https://www.anamai.moph.go.th/th/news-anamai/38204" }
      },
      {
        catalogId: "chicken-rice", name: "ข้าวมันไก่ต้ม", aliases: ["ข้าวมันไก่", "ข้าวมันไก่ต้ม", "ข้าวมัน, ไก่ต้ม"],
        foodId: "1555", sourceName: "Thai FCD: ข้าวมัน, ไก่ต้ม", sourceUrl: fcdUrl("1555"), basis: "per_100g",
        nutrition: { energy_kcal: 198, protein_g: 6.75, carbohydrate_g: 21.25, fat_g: 9.25, fiber_g: 1.5, sodium_mg: null, sugars_g: null, saturated_fat_g: 1.30 }
      },
      {
        catalogId: "basil-chicken-rice", name: "ข้าวกะเพราไก่", aliases: ["ข้าวกะเพราไก่", "ข้าวราดไก่ผัดใบกะเพรา"],
        foodId: "1561", sourceName: "Thai FCD: ข้าวราดไก่ผัดใบกะเพรา", sourceUrl: fcdUrl("1561"), basis: "per_100g",
        nutrition: { energy_kcal: 188, protein_g: 8.61, carbohydrate_g: 23.60, fat_g: 6.55, fiber_g: null, sodium_mg: null, sugars_g: null, saturated_fat_g: null }
      },
      {
        catalogId: "fried-rice", name: "ข้าวผัด", aliases: ["ข้าวผัด", "ข้าวผัดทั่วไป, ไม่ระบุ"],
        foodId: "1552", sourceName: "Thai FCD: ข้าวผัดทั่วไป, ไม่ระบุ", sourceUrl: fcdUrl("1552"), basis: "per_100g",
        nutrition: { energy_kcal: 160, protein_g: 4.56, carbohydrate_g: 24.26, fat_g: 4.14, fiber_g: 1.8, sodium_mg: 335, sugars_g: 1.04, saturated_fat_g: null }
      }
    ],
    foodCredit: "Kunchit Judprasong และคณะ, สถาบันโภชนาการ มหาวิทยาลัยมหิดล. Thai Food Composition Database, Online version 3, August 2025.",
    foodCreditUrl: "https://inmu.mahidol.ac.th/thaifcd/home",
    waterSource: { title: "EFSA: น้ำทั้งหมดรวมทั้งน้ำในเครื่องดื่มและอาหาร", url: "https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf" }
  });
});
