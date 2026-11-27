/* Real Chromium service-worker checks under a GitHub-Pages-style subdirectory.
 * No external services are contacted. API/photo responses are local fixtures.
 * node --test tests/offline.browser.cjs
 * Optional PLAYWRIGHT_CHROMIUM_MODULE points to @sparticuz/chromium's ESM entry.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES || process.cwd()] }));
const root = path.resolve(__dirname, '..');
const scopePath = '/Kindee-Kid/';
const legacyCache = 'kindee-kids-v2-ai';
const otherAppCache = 'kindee-kids:%2Fother-project%2F:keep-this';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let browser, server, baseURL, legacyWorker = false;
const legacySource = `self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method==='GET')e.respondWith(caches.open('${legacyCache}').then(async cache=>(await cache.match(e.request))||fetch(e.request)));});`;
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ5kAAAAASUVORK5CYII=', 'base64');

test.before(async () => {
  const html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))"/g)) await fs.access(path.join(root, match[1]));
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('Cache-Control', 'no-store');
    if (!url.pathname.startsWith(scopePath)) { res.writeHead(404); res.end(); return; }
    const relative = url.pathname.slice(scopePath.length);
    if (relative === 'bootstrap.html') {
      res.writeHead(200, { 'Content-Type': mime['.html'] }); res.end('<!doctype html><html><head><meta charset="utf-8"></head><body>Local worker test bootstrap</body></html>'); return;
    }
    if (relative === 'sw.js' && legacyWorker) { res.writeHead(200, { 'Content-Type': mime['.js'] }); res.end(legacySource); return; }
    if (relative.startsWith('api/')) {
      req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ test_fixture: true, received: req.method })); return;
    }
    if (relative === 'private-photo.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(pixel); return; }
    if (relative === 'app.js' && req.headers.authorization) { res.writeHead(200, { 'Content-Type': mime['.js'] }); res.end('/* PRIVATE_AUTHORIZED_TEST_RESPONSE */'); return; }
    if (relative === 'app.js' && url.search) { res.writeHead(200, { 'Content-Type': mime['.js'] }); res.end('/* PRIVATE_QUERY_TEST_RESPONSE */'); return; }
    const file = path.resolve(root, relative || 'index.html');
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try { const data = await fs.readFile(file); res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'text/plain' }); res.end(data); }
    catch { res.writeHead(404); res.end('Missing test asset'); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}${scopePath}`;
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

async function workerReady(page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', null, { timeout: 15000 });
}
async function savedMeals(page) {
  return page.evaluate(() => Object.values(KindeeApp.getSnapshot().entries).flatMap((day) => Object.values(day.meals).flat()));
}
async function saveManual(page, text) {
  await page.locator('.nav-button[data-route="record"]').click();
  await page.locator('#mode-manual').click();
  await page.locator('#manualFoodSearch').fill(text);
  await page.locator('#addCustomFood').click();
  await page.locator('#saveMealButton').click();
  await page.locator('#route-today').waitFor({ state: 'visible' });
}

test('a complete subdirectory shell reloads offline, saves another meal, and preserves existing personal data', async () => {
  legacyWorker = false;
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'allow' });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(baseURL + '#record', { waitUntil: 'networkidle' }); await workerReady(page);
    await page.evaluate(() => KindeeApp.updateProfile({ name: 'นักกินดีทดสอบ', age: 10, sex: 'male' }));
    await saveManual(page, 'ไข่ต้ม 2 ฟอง');
    const original = (await savedMeals(page))[0];
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys(); const key = keys.find((name) => name.startsWith('kindee-kids:' + encodeURIComponent('/Kindee-Kid/') + ':'));
      return { key, paths: (await (await caches.open(key)).keys()).map((request) => new URL(request.url).pathname) };
    });
    assert.ok(cached.key);
    for (const file of ['index.html', 'app.js', 'record-modes.js', 'camera.js', 'manual-entry.js', 'ai.js', 'nutrition-reference.js', 'nutrition.js', 'rewards.js']) assert.ok(cached.paths.includes(scopePath + file), `Missing offline asset: ${file}`);
    assert.ok(cached.paths.every((pathname) => pathname.startsWith(scopePath)));

    await context.setOffline(true);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    assert.equal((await savedMeals(page))[0].id, original.id);
    assert.equal(await page.evaluate(() => KindeeApp.getSnapshot().profile.name), 'นักกินดีทดสอบ');
    await saveManual(page, 'ข้าว 1 ทัพพี');
    await page.reload({ waitUntil: 'networkidle' });
    const saved = await savedMeals(page);
    assert.equal(saved.length, 2); assert.ok(saved.some((meal) => meal.id === original.id));
    assert.ok(saved.some((meal) => meal.manualItems[0].catalogId === 'rice-cooked'));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('activating the new worker removes the broken legacy cache and preserves another project cache', async () => {
  legacyWorker = true;
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'allow' });
  const page = await context.newPage();
  try {
    await page.goto(baseURL + 'bootstrap.html');
    await page.evaluate(async ({ legacyCache, otherAppCache }) => {
      const cache = await caches.open(legacyCache);
      await cache.put(new URL('app.js', location.href), new Response('# Broken Markdown pretending to be JavaScript', { headers: { 'Content-Type': 'application/javascript' } }));
      await caches.open(otherAppCache);
      await navigator.serviceWorker.register('./sw.js');
    }, { legacyCache, otherAppCache });
    await workerReady(page);
    assert.match(await page.evaluate(async () => (await fetch('./app.js')).text()), /^# Broken Markdown/);
    await page.evaluate(() => { window.__kindeeControllerChanges = 0; navigator.serviceWorker.addEventListener('controllerchange', () => { window.__kindeeControllerChanges++; }); });
    legacyWorker = false;
    await page.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration(); await registration.update(); });
    await page.waitForFunction(() => window.__kindeeControllerChanges > 0, null, { timeout: 20000 });
    // controllerchange may precede completion of the activate event's async
    // cache cleanup. Wait for activation, not merely a changed controller.
    await workerReady(page);
    const keys = await page.evaluate(() => caches.keys());
    assert.equal(keys.includes(legacyCache), false); assert.equal(keys.includes(otherAppCache), true);
    const actualApp = await page.evaluate(async () => (await fetch('./app.js')).text());
    assert.doesNotMatch(actualApp, /^# Broken Markdown/); assert.match(actualApp, /KindeeApp/);
    await page.goto(baseURL + '#record', { waitUntil: 'networkidle' });
    assert.equal(await page.locator('#mode-manual').count(), 1);
    await context.setOffline(true); await page.reload({ waitUntil: 'networkidle' });
    await saveManual(page, 'ไข่ต้ม 1 ฟอง');
    assert.equal((await savedMeals(page)).length, 1);
  } finally { legacyWorker = false; await context.close(); }
});

test('API responses, personal photos, authorized assets, and query URLs never enter the app cache', async () => {
  legacyWorker = false;
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'allow' });
  const page = await context.newPage();
  try {
    await page.goto(baseURL + '#record', { waitUntil: 'networkidle' }); await workerReady(page);
    const result = await page.evaluate(async () => {
      await fetch('./api/health');
      await fetch('./api/analyze-food', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test_fixture: true }) });
      await fetch('./private-photo.png');
      const authorized = await (await fetch('./app.js', { headers: { Authorization: 'Bearer PUBLIC_TEST_PLACEHOLDER' } })).text();
      const query = await (await fetch('./app.js?private=test-fixture')).text();
      const entries = [];
      for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) entries.push(request.url);
      const cachedApp = await (await caches.match(new URL('./app.js', location.href))).text();
      return { entries, authorized, query, cachedApp };
    });
    assert.match(result.authorized, /PRIVATE_AUTHORIZED_TEST_RESPONSE/);
    assert.match(result.query, /PRIVATE_QUERY_TEST_RESPONSE/);
    assert.ok(result.entries.every((url) => !url.includes('/api/') && !url.includes('private-photo') && !new URL(url).search));
    assert.doesNotMatch(result.cachedApp, /PRIVATE_(?:AUTHORIZED|QUERY)_TEST_RESPONSE/);
    await context.setOffline(true);
    const outcomes = await page.evaluate(async () => {
      const outcome = async (url) => { try { const response = await fetch(url); return response.ok; } catch { return false; } };
      return { app: await outcome('./app.js'), api: await outcome('./api/health'), photo: await outcome('./private-photo.png') };
    });
    assert.deepEqual(outcomes, { app: true, api: false, photo: false });
  } finally { await context.close(); }
});
