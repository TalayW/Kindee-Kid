/* Nutrient display and persistence regression checks. All AI responses below are explicit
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
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Bangkok' });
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


function card(page, key) { return page.locator(`#nutritionMount [data-nutrient="${key}"]`); }
async function save(page) {
  await page.locator('#saveMealButton').click();
  await page.locator('#route-today').waitFor({ state: 'visible' });
}
async function manual(page, text) {
  await page.locator('#mode-manual').click();
  await page.locator('#manualFoodSearch').fill(text);
  await page.locator('#addCustomFood').click();
}

test('a real manual save shows protein, carbohydrate, fat and a genuine zero fibre after reload', async () => {
  const { context, page, errors } = await appPage();
  try {
    await manual(page, 'ไข่ต้ม 2 ฟอง');
    assert.match(await page.locator('#manualItemsList').innerText(), /คาร์โบไฮเดรต 2.73 กรัม/);
    await save(page);
    assert.match(await card(page, 'protein_g').innerText(), /13.15/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /2.73/);
    assert.match(await card(page, 'fat_g').innerText(), /8.31/);
    assert.equal((await card(page, 'fiber_g').locator('.kd-nut-number').innerText()).trim(), '0 กรัม');
    await page.reload({ waitUntil: 'networkidle' });
    assert.match(await card(page, 'protein_g').innerText(), /13.15/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /2.73/);
    assert.equal((await meals(page)).length, 1);
    if (process.env.KINDEE_SCREENSHOT_DIR) {
      await fs.mkdir(process.env.KINDEE_SCREENSHOT_DIR, { recursive: true });
      await page.addStyleTag({ content: 'html, body { scroll-behavior: auto !important; }' });
      await page.locator('#nutritionMount').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: path.join(process.env.KINDEE_SCREENSHOT_DIR, 'nutrients-mobile.png') });
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.locator('#nutritionMount').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: path.join(process.env.KINDEE_SCREENSHOT_DIR, 'nutrients-desktop.png') });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('label preview uses actual quantity, does not confirm, and persists calculated protein and carbohydrate', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.locator('#mode-label').click();
    await analyzeFixture(page, 'label');
    const preview = page.locator('#kdLabelNutritionPreview');
    assert.match(await preview.locator('[data-preview-nutrient="protein_g"]').innerText(), /ไม่มีข้อมูล/);
    await page.locator('[data-label-field="consumed_quantity"]').fill('50');
    assert.match(await preview.locator('[data-preview-nutrient="protein_g"]').innerText(), /5\s+กรัม/);
    assert.match(await preview.locator('[data-preview-nutrient="carbohydrate_g"]').innerText(), /12.5/);
    assert.match(await preview.locator('[data-preview-nutrient="fiber_g"]').innerText(), /ไม่มีข้อมูล/);
    assert.equal(await page.evaluate(() => KindeeApp.getLabelDraft()), null);
    assert.equal(await page.locator('#applyLabelResultButton').isDisabled(), true);
    await page.locator('#kdLabelReviewed').check();
    await page.locator('#applyLabelResultButton').click();
    await save(page);
    assert.match(await card(page, 'protein_g').innerText(), /5\s+กรัม/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /12.5/);
    assert.match(await card(page, 'fiber_g').innerText(), /ยังไม่มีข้อมูล/);
    await page.reload({ waitUntil: 'networkidle' });
    assert.match(await card(page, 'carbohydrate_g').innerText(), /12.5/);
    await page.locator('.kd-nut-repair > summary').click();
    await page.locator('[data-nut-repair]').first().click();
    await page.locator('[data-label-field="consumed_quantity"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#mode-label').getAttribute('aria-selected'), 'true');
    await page.locator('[data-label-field="consumed_quantity"]').fill('100');
    assert.equal(await page.evaluate(() => KindeeApp.getLabelDraft()), null);
    await page.locator('#kdLabelReviewed').check(); await page.locator('#applyLabelResultButton').click();
    await save(page);
    assert.equal((await meals(page)).length, 1, 'editing must not duplicate the meal');
    assert.match(await card(page, 'protein_g').innerText(), /10\s+กรัม/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /25\s+กรัม/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('food preview and saved totals use reviewed grams, and a missing weight remains partial', async () => {
  const { context, page, errors } = await appPage();
  try {
    await analyzeFixture(page, 'food');
    assert.match(await page.locator('#kdFoodNutritionPreview').innerText(), /โปรตีน/);
    await page.locator('[data-item-grams]').first().fill('');
    assert.match(await page.locator('#kdFoodNutritionPreview').innerText(), /น้ำหนักส่วนที่กินได้/);
    assert.match(await page.locator('#kdFoodNutritionPreview').innerText(), /1\/2/);
    await page.locator('#applyAiResultButton').click(); await save(page);
    assert.match(await card(page, 'protein_g').innerText(), /2.28/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /31.1/);
    assert.match(await card(page, 'protein_g').innerText(), /1\/2/);
    assert.doesNotMatch(await card(page, 'protein_g').innerText(), /ห่างจากค่าอ้างอิงอีก/);
    await page.locator('.kd-nut-repair > summary').click();
    await page.locator('[data-nut-repair]').first().click();
    await page.locator('[data-item-grams]').first().waitFor({ state: 'visible' });
    await page.locator('[data-item-grams]').first().fill('50');
    await page.locator('#applyAiResultButton').click(); await save(page);
    assert.match(await card(page, 'protein_g').innerText(), /8.86/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /32.47/);
    assert.match(await card(page, 'protein_g').innerText(), /2\/2/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('unknown custom food stays unknown and links to its editor without erasing it', async () => {
  const { context, page, errors } = await appPage();
  try {
    await manual(page, 'อาหารสูตรที่บ้าน 1 จาน'); await save(page);
    assert.match(await card(page, 'protein_g').innerText(), /ยังไม่มีข้อมูล/);
    assert.match(await card(page, 'carbohydrate_g').innerText(), /ยังไม่มีข้อมูล/);
    await page.locator('.kd-nut-repair > summary').click();
    await page.locator('[data-nut-repair]').first().click();
    assert.equal(await page.locator('#mode-manual').getAttribute('aria-selected'), 'true');
    assert.match(await page.locator('#manualItemsList').innerText(), /อาหารสูตรที่บ้าน/);
    assert.equal((await meals(page)).length, 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('grams chart works without a profile, switches day/week, and labels reference units separately', async () => {
  const { context, page, errors } = await appPage();
  try {
    await manual(page, 'ไข่ต้ม 2 ฟอง'); await save(page);
    assert.equal(await page.locator('#kdNutritionChartMode').inputValue(), 'grams');
    assert.match(await page.locator('.kd-nut-axis').innerText(), /กรัม/);
    assert.equal(await page.locator('.kd-nut-column').count(), 7);
    assert.equal(await page.locator('.kd-nut-bar.carbohydrate_g').count(), 7);
    await page.locator('[data-nut-view="day"]').click();
    assert.equal(await page.locator('.kd-nut-column').count(), 4);
    await page.locator('.kd-nut-table-details > summary').click();
    assert.match(await page.locator('.kd-nut-table-details table').innerText(), /คาร์โบไฮเดรต/);
    assert.match(await page.locator('.kd-nut-table-details table').innerText(), /2.73/);
    await page.locator('#kdNutritionChartMode').selectOption('reference');
    assert.match(await page.locator('.kd-nut-axis').innerText(), /%/);
    assert.match(await page.locator('.kd-nut-graph-panel').innerText(), /ยังไม่มีค่าอ้างอิง/);
    await page.locator('#kdNutritionChartMode').selectOption('grams');
    await page.locator('[data-nut-view="week"]').click();
    const invalid = await page.locator('.kd-nut-bar').evaluateAll((els) => els.some((el) => /NaN|Infinity/.test(el.getAttribute('style'))));
    assert.equal(invalid, false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});


test('a small positive label value is not rounded to zero in the preview or saved summary', async () => {
  const { context, page, errors } = await appPage();
  try {
    await page.locator('#mode-label').click(); await analyzeFixture(page, 'label');
    await page.locator('[data-label-field="protein_g"]').fill('0.1');
    await page.locator('[data-label-field="carbohydrate_g"]').fill('0');
    await page.locator('[data-label-field="consumed_quantity"]').fill('20');
    assert.match(await page.locator('#kdLabelNutritionPreview [data-preview-nutrient="protein_g"]').innerText(), /0.02/);
    assert.equal((await page.locator('#kdLabelNutritionPreview [data-preview-nutrient="carbohydrate_g"] strong').innerText()).trim(), '0');
    await page.locator('#kdLabelReviewed').check(); await page.locator('#applyLabelResultButton').click(); await save(page);
    assert.match(await card(page, 'protein_g').innerText(), /0.02/);
    assert.equal((await card(page, 'carbohydrate_g').locator('.kd-nut-number').innerText()).trim(), '0 กรัม');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
