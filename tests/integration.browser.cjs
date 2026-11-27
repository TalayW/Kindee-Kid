/* Full local-browser integration checks. All AI responses below are explicit
 * fixtures, not live analysis or evidence of model accuracy.
 * node --test tests/integration.browser.cjs
 * PLAYWRIGHT_CHROMIUM_MODULE may point to @sparticuz/chromium's ESM entry.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES || process.cwd()] }));
const root = path.resolve(__dirname, '..');
let server, browser, baseURL;
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const foodFixture = { mode: 'food', analysis: {
  is_food: true, meal_name_th: 'จานอาหารทดสอบ',
  visible_items: [{ name_th: 'ไข่ต้ม', group: 'protein', portion: 1, visible_area_percent: 30, estimated_grams: 50, confidence: 'medium' }, { name_th: 'ข้าวสวย', group: 'starch', portion: 1, visible_area_percent: 70, estimated_grams: 100, confidence: 'medium' }],
  groups: { protein: 1, starch: 1, veg: 0, fruit: 0, fat: 0 }, dairy_servings: 0,
  flags: { sweet_drink: false, fried: false, sweet_snack: false }, overall_confidence: 'medium',
  uncertainties: ['ข้อมูลจำลองสำหรับทดสอบโปรแกรม'], fat_status: 'uncertain', child_message_th: 'ตรวจรายการก่อนบันทึก',
  _meta: { model: 'TEST_FIXTURE_NOT_LIVE_AI', generatedAt: '2026-11-28T00:00:00.000Z' }
} };
const labelFixture = { mode: 'label', analysis: {
  product_name: 'สินค้าทดสอบ', brand: 'ทดสอบเท่านั้น', raw_text: 'ต่อ 100 กรัม พลังงาน 200 กิโลแคลอรี โปรตีน 10 กรัม', serving_size_text: '100 กรัม',
  servings_per_container: null, nutrition_basis: 'per_100g', energy_kcal: 200, protein_g: 10, carbohydrate_g: 25,
  sugars_g: null, fat_g: 5, saturated_fat_g: null, sodium_mg: 100, fiber_g: null,
  ingredients_text: '', allergens_text: '', unreadable_fields: ['sugars_g', 'fiber_g', 'saturated_fat_g'], overall_confidence: 'medium'
} };

test.before(async () => {
  const html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  const assets = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))"/g)].map((match) => match[1]);
  for (const asset of assets) await fs.access(path.join(root, asset));
  server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try { const data = await fs.readFile(file); res.writeHead(200, { 'Content-Type': contentTypes[path.extname(file)] || 'text/plain', 'Cache-Control': 'no-store' }); res.end(data); }
    catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
  let options = { headless: true };
  if (process.env.PLAYWRIGHT_CHROMIUM_MODULE) {
    const mod = await import(pathToFileURL(path.resolve(process.env.PLAYWRIGHT_CHROMIUM_MODULE)).href);
    const portable = mod.default || mod;
    options = { ...options, executablePath: await portable.executablePath(), args: portable.args };
  }
  browser = await chromium.launch(options);
});
test.after(async () => {
  await browser?.close();
  if (server) { server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve)); }
});

async function appPage() {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [], failures = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => { if (response.status() >= 400 && !response.url().includes('/api/')) failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(baseURL + '/#record', { waitUntil: 'networkidle' });
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  return { context, page, errors, failures };
}
async function meals(page) {
  return page.evaluate(() => Object.values(KindeeApp.getSnapshot().entries).flatMap((day) => Object.values(day.meals).flat()));
}
async function choosePhoto(page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 900;
    const context = canvas.getContext('2d'); context.fillStyle = '#eee'; context.fillRect(0, 0, 1200, 900);
    context.fillStyle = '#4a9'; context.fillRect(100, 100, 500, 500);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#galleryPhotoFile').setInputFiles({ name: 'TEST_FIXTURE.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
  await page.waitForFunction(() => Boolean(document.querySelector('#photoPreview img')));
}
async function analyzeFixture(page, mode) {
  await page.route('**/api/analyze-food', async (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.mode, mode);
    assert.deepEqual(Object.keys(body).sort(), ['image', 'mealType', 'mode']);
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(mode === 'label' ? labelFixture : foodFixture) });
  });
  await choosePhoto(page);
  await page.locator('#aiPrivacyConsent').check();
  await page.locator('#analyzePhotoButton').click();
  await page.locator(mode === 'label' ? '#kdLabelReviewed' : '#applyAiResultButton').waitFor({ state: 'visible' });
}

test('manual quantity saves, reloads, and restores the correct recording mode', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.locator('#mode-manual').click();
    assert.equal(await page.locator('#cameraMount').isVisible(), false);
    assert.equal(await page.locator('#aiToolCard').isVisible(), false);
    await page.locator('#manualFoodSearch').fill('ไข่ต้ม 2 ฟอง');
    await page.locator('#addCustomFood').click();
    assert.equal(await page.locator('#mealName').inputValue(), 'ไข่ต้ม 2 ฟอง');
    await page.locator('#saveMealButton').click();
    await page.reload({ waitUntil: 'networkidle' });
    const saved = await meals(page);
    assert.equal(saved.length, 1); assert.equal(saved[0].mode, 'manual'); assert.equal(saved[0].manualItems[0].quantity, 2);
    await page.locator('[data-edit-entry]').first().click();
    assert.equal(await page.locator('#mode-manual').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('[data-manual-field="quantity"]').inputValue(), '2');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('food fixture retains high resolution for analysis, a small thumbnail, and confirmed metadata after edit', async () => {
  const { context, page, errors } = await appPage();
  try {
    await analyzeFixture(page, 'food');
    await page.locator('#applyAiResultButton').click();
    const analysisWidth = await page.evaluate(async () => { const image = new Image(); image.src = KindeeApp.getPhotoForAnalysis(); await image.decode(); return image.width; });
    assert.equal(analysisWidth, 1200);
    await page.locator('#saveMealButton').click();
    const [saved] = await meals(page);
    assert.equal(saved.ai.userConfirmed, true); assert.equal(saved.ai.visibleItems.length, 2); assert.equal(saved.ai.proportionBasis, 'visible_food_area');
    const thumbnailWidth = await page.evaluate(async (source) => { const image = new Image(); image.src = source; await image.decode(); return image.width; }, saved.photo);
    assert.ok(thumbnailWidth <= 480);
    await page.locator('[data-edit-entry]').first().click();
    const restored = JSON.parse(await page.locator('#aiMeta').inputValue());
    assert.equal(restored.userConfirmed, true); assert.equal(restored.visibleItems.length, 2);
    await page.locator('#saveMealButton').click();
    assert.equal((await meals(page))[0].ai.userConfirmed, true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('label fixture keeps its per-100g basis and missing values through confirmation, save, and edit', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.locator('#mode-label').click();
    assert.equal(await page.locator('#recordFoodDetails').isVisible(), false);
    await analyzeFixture(page, 'label');
    assert.equal(await page.locator('[data-label-field="consumed_quantity"]').inputValue(), '');
    await page.locator('[data-label-field="consumed_quantity"]').fill('50');
    await page.locator('#kdLabelReviewed').check(); await page.locator('#applyLabelResultButton').click();
    await page.locator('#saveMealButton').click();
    const [saved] = await meals(page);
    assert.equal(saved.mode, 'label'); assert.equal(saved.label.nutrition_basis, 'per_100g');
    assert.equal(saved.label.energy_kcal, 200); assert.equal(saved.label.protein_g, 10);
    assert.equal(saved.label.consumed_quantity, 50); assert.equal(saved.label.consumed_unit, 'g');
    assert.equal(saved.label.fiber_g, null); assert.equal(saved.label.sugars_g, null); assert.equal(saved.label.user_confirmed, true);
    await page.reload({ waitUntil: 'networkidle' }); await page.locator('[data-edit-entry]').first().click();
    await page.locator('[data-label-field="consumed_quantity"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#mode-label').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('[data-label-field="consumed_quantity"]').inputValue(), '50');
    assert.equal(await page.locator('[data-label-field="fiber_g"]').inputValue(), '');
    assert.equal(await page.evaluate(() => KindeeApp.getLabelDraft().user_confirmed), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('labels can be entered and confirmed locally without any AI request', async () => {
  const { context, page, errors } = await appPage(); let requests = 0;
  try {
    await page.route('**/api/analyze-food', async (route) => { requests++; await route.abort(); });
    await page.locator('#mode-label').click(); await page.locator('#manualLabelButton').click();
    await page.locator('[data-label-field="product_name"]').fill('ฉลากที่กรอกเอง');
    await page.locator('[data-label-field="nutrition_basis"]').selectOption('per_serving');
    await page.locator('[data-label-field="energy_kcal"]').fill('120');
    await page.locator('[data-label-field="protein_g"]').fill('7');
    await page.locator('[data-label-field="consumed_quantity"]').fill('2');
    await page.locator('#kdLabelReviewed').check(); await page.locator('#applyLabelResultButton').click();
    await page.locator('#saveMealButton').click();
    const [saved] = await meals(page);
    assert.equal(saved.label.energy_kcal, 120); assert.equal(saved.label.consumed_quantity, 2);
    assert.equal(saved.label.fiber_g, null); assert.equal(requests, 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('unconfirmed label is blocked and changing mode ignores a late food response', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.locator('#mode-label').click(); await page.locator('#mealName').fill('ยังไม่ยืนยัน');
    await page.locator('#saveMealButton').click(); assert.equal((await meals(page)).length, 0);
    assert.match(await page.locator('#toast').innerText(), /ยืนยัน/);
    await page.locator('#mode-food').click(); await choosePhoto(page);
    let complete; const pending = new Promise((resolve) => { complete = resolve; });
    await page.route('**/api/analyze-food', async (route) => { await pending; await route.fulfill({ contentType: 'application/json', body: JSON.stringify(foodFixture) }).catch(() => {}); });
    await page.locator('#aiPrivacyConsent').check();
    const sent = page.waitForRequest('**/api/analyze-food');
    await page.locator('#analyzePhotoButton').click(); await sent;
    await page.locator('#mode-label').click(); complete();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));
    assert.equal(await page.locator('#mode-label').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#aiResult').isVisible(), false);
    assert.equal(await page.locator('#aiMeta').inputValue(), '');
    assert.equal(await page.evaluate(() => KindeeApp.getLabelDraft()), null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('keyboard recording tabs and every route fit mobile and desktop without horizontal overflow', async () => {
  const { context, page, errors, failures } = await appPage();
  try {
    await page.locator('#mode-food').focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#mode-label').getAttribute('aria-selected'), 'true');
    await page.keyboard.press('End'); assert.equal(await page.locator('#mode-manual').getAttribute('aria-selected'), 'true');
    for (const width of [320, 360, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ['today', 'record', 'history', 'learn', 'settings']) {
        await page.locator(`.nav-button[data-route="${route}"]`).click();
        const size = await page.evaluate(() => ({ full: document.documentElement.scrollWidth, viewport: window.innerWidth }));
        assert.ok(size.full <= size.viewport + 2, `${route} at ${width}px overflows: ${JSON.stringify(size)}`);
      }
    }
    assert.deepEqual(errors, []); assert.deepEqual(failures, []);
  } finally { await context.close(); }
});

test('food references retain real gram quantities and clearing a weight removes its nutrient claim', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.locator('#mode-manual').click();
    await page.locator('#manualFoodSearch').fill('ไข่ต้ม 2 ฟอง');
    await page.locator('#addCustomFood').click();
    assert.equal(await page.locator('[data-manual-field="grams"]').inputValue(), '100');
    let item = await page.evaluate(() => KindeeApp.getManualItems()[0]);
    assert.equal(item.grams_source, 'reference');
    assert.equal(await page.evaluate(() => KindeeNutrition.manualNutrition(KindeeApp.getManualItems()[0]).nutrition.energy_kcal), 138);
    await page.locator('[data-manual-field="grams"]').fill('');
    await page.locator('[data-manual-field="grams"]').blur();
    assert.equal(await page.evaluate(() => KindeeNutrition.manualNutrition(KindeeApp.getManualItems()[0]).nutrition.energy_kcal), null);
    await page.locator('[data-remove-manual]').click();
    await page.locator('#manualFoodSearch').fill('ข้าวมันไก่ 250 กรัม');
    await page.locator('#addCustomFood').click();
    item = await page.evaluate(() => KindeeApp.getManualItems()[0]);
    assert.equal(item.quantity, 250); assert.equal(item.grams, 250); assert.equal(item.groups_basis, 'per_entry');
    await page.locator('#saveMealButton').click();
    const [saved] = await meals(page);
    assert.equal(saved.manualItems[0].grams, 250);
    assert.equal(saved.groups.starch, 1);
    assert.equal(await page.evaluate(() => KindeeNutrition.manualNutrition(Object.values(KindeeApp.getSnapshot().entries)[0].meals.breakfast[0].manualItems[0]).nutrition.energy_kcal), 495);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('profile reference comparison and water history keep the recorded measuring unit', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.evaluate(() => KindeeApp.updateProfile({name:'โปรไฟล์ทดสอบ',age:9,sex:'female',waterCupMl:200}));
    await page.locator('.nav-button[data-route="today"]').click();
    await page.locator('[data-cup="2"]').click();
    await page.evaluate(() => KindeeApp.updateProfile({waterCupMl:250}));
    const result = await page.evaluate(() => {
      const s=KindeeApp.getSnapshot();
      return {target:KindeeNutrition.targets(s.profile),water:KindeeNutrition.summarizeDay(s.entries[s.dashboardDate],s.profile,s.goals).water};
    });
    assert.equal(result.target.energy_kcal, 1650); assert.equal(result.target.protein_g, 40);
    assert.equal(result.water.cupMl, 200); assert.equal(result.water.ml, 400);
    assert.equal(result.water.goalMl, 1500);
    await page.locator('[data-nut-view="day"]').click();
    assert.equal(await page.locator('[data-nut-view="day"]').getAttribute('aria-pressed'), 'true');
    await page.reload({waitUntil:'networkidle'});
    const stored = await page.evaluate(() => { const s=KindeeApp.getSnapshot();return s.entries[s.dashboardDate].waterCupMl; });
    assert.equal(stored, 200); assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
