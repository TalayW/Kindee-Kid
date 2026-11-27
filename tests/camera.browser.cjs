/* Opt-in browser checks for the camera and the core File callback contract.
 * Synthetic canvas video only; no real camera, external upload, or AI request.
 * node tests/camera.browser.cjs
 * Optional PLAYWRIGHT_CHROMIUM_MODULE points to @sparticuz/chromium's ESM entry.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES || process.cwd()] }));
let browser, server, baseURL;
const root = path.resolve(__dirname, '..');
const harness = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/camera.css"><style>*{box-sizing:border-box}body{margin:0;padding:10px;font:16px sans-serif}.button{border:1px solid #bdd4c5;border-radius:10px;padding:10px;background:white;font:inherit}.button-primary{background:#268257;color:white}</style></head><body><div id="cameraMount"></div><script>window.KindeeEntryMode='food';window.__photoCalls=[];window.KindeeApp={setPhotoFile:async(file)=>{window.__photoCalls.push({name:file.name,type:file.type,size:file.size,isFile:file instanceof File});if(window.__photoFailure)throw new Error('ทดสอบ: อ่านรูปไม่สำเร็จ');return true}};</script><script src="/camera.js"></script></body></html>`;

test.before(async () => {
  server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(harness); return; }
    if (!['/camera.js', '/camera.css'].includes(pathname)) { res.writeHead(404); res.end(); return; }
    try { res.writeHead(200, { 'Content-Type': pathname.endsWith('.css') ? 'text/css' : 'text/javascript' }); res.end(await fs.readFile(path.join(root, pathname))); }
    catch { res.writeHead(404); res.end(); }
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
test.after(async () => { await browser?.close(); if (server) await new Promise((resolve) => server.close(resolve)); });

async function cameraPage(behavior = 'ready') {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.addInitScript(({ behavior }) => {
    window.__cameraProbe = { calls: [], stopped: 0, streams: [] };
    const makeStream = () => {
      const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 24;
      const drawing = canvas.getContext('2d'); drawing.fillStyle = '#fff'; drawing.fillRect(0, 0, 32, 24);
      drawing.fillStyle = '#5c9'; drawing.fillRect(8, 6, 16, 12);
      const stream = canvas.captureStream(5);
      stream.getTracks().forEach((track) => { const stop = track.stop.bind(track); track.stop = () => { window.__cameraProbe.stopped += 1; stop(); }; });
      window.__cameraProbe.streams.push(stream); return stream;
    };
    window.__makeCameraStream = makeStream;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async (constraints) => {
      window.__cameraProbe.calls.push(constraints);
      if (behavior === 'denied') throw new DOMException('Test denial', 'NotAllowedError');
      if (behavior === 'pending') return new Promise((resolve) => { window.__resolveCamera = resolve; });
      return makeStream();
    } });
  }, { behavior });
  await page.goto(baseURL + '/#record');
  await page.locator('#openCameraButton').waitFor();
  return { context, page };
}
async function ready(page) {
  await page.locator('#openCameraButton').click();
  await page.waitForFunction(() => !document.querySelector('#captureFoodButton').disabled);
}

test('capture passes a real JPEG File to the core pipeline, with no upload, and stops the stream', async () => {
  const { context, page } = await cameraPage(); const uploads = [];
  page.on('request', (request) => { if (request.method() === 'POST') uploads.push(request.url()); });
  try {
    await ready(page);
    assert.equal(await page.evaluate(() => window.__cameraProbe.calls[0].audio), false);
    assert.equal(await page.evaluate(() => window.__cameraProbe.calls[0].video.facingMode.ideal), 'environment');
    assert.equal(await page.locator('#foodCameraVideo').getAttribute('playsinline'), '');
    await page.locator('#captureFoodButton').click();
    await page.waitForFunction(() => window.__photoCalls.length === 1);
    const file = await page.evaluate(() => window.__photoCalls[0]);
    assert.equal(file.isFile, true); assert.equal(file.type, 'image/jpeg'); assert.ok(file.size > 0);
    assert.equal(await page.evaluate(() => window.__cameraProbe.stopped), 1);
    assert.equal(await page.locator('#kindeeCameraPanel').isVisible(), false);
    assert.match(await page.locator('#cameraStatus').textContent(), /เพิ่มรูปอาหารแล้ว/);
    assert.equal(uploads.length, 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally { await context.close(); }
});

test('native camera and gallery are distinct inputs and both use the shared File pipeline', async () => {
  const { context, page } = await cameraPage();
  try {
    assert.equal(await page.locator('#nativeCameraFile').getAttribute('capture'), 'environment');
    assert.equal(await page.locator('#galleryPhotoFile').getAttribute('capture'), null);
    for (const [button, name] of [['#nativeCameraButton', 'native.jpg'], ['#galleryPhotoButton', 'gallery.jpg']]) {
      const chooserPromise = page.waitForEvent('filechooser');
      await page.locator(button).click();
      const chooser = await chooserPromise;
      await chooser.setFiles({ name, mimeType: 'image/jpeg', buffer: Buffer.from([255, 216, 255, 217]) });
      await page.waitForFunction((name) => window.__photoCalls.some((file) => file.name === name), name);
    }
    assert.equal(await page.evaluate(() => window.__photoCalls.length), 2);
    assert.equal(await page.evaluate(() => window.__photoCalls.every((file) => file.isFile)), true);
    assert.equal(await page.evaluate(() => window.__cameraProbe.calls.length), 0);
  } finally { await context.close(); }
});

test('switching and route changes release camera tracks', async () => {
  const { context, page } = await cameraPage();
  try {
    await ready(page); await page.locator('#switchCameraButton').click();
    await page.waitForFunction(() => window.__cameraProbe.calls.length === 2 && !document.querySelector('#captureFoodButton').disabled);
    assert.equal(await page.evaluate(() => window.__cameraProbe.calls[1].video.facingMode.ideal), 'user');
    assert.equal(await page.evaluate(() => window.__cameraProbe.stopped), 1);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('kindee:routechange', { detail: { route: 'today' } })));
    assert.equal(await page.evaluate(() => window.__cameraProbe.stopped), 2);
    assert.equal(await page.locator('#kindeeCameraPanel').isVisible(), false);
  } finally { await context.close(); }
});

test('permission failure keeps native camera and gallery available', async () => {
  const { context, page } = await cameraPage('denied');
  try {
    await page.locator('#openCameraButton').click();
    await page.waitForFunction(() => document.querySelector('#cameraStatus').dataset.tone === 'warning');
    assert.match(await page.locator('#cameraStatus').textContent(), /สิทธิ์กล้อง/);
    assert.equal(await page.locator('#captureFoodButton').isDisabled(), true);
    assert.equal(await page.locator('#nativeCameraButton').isEnabled(), true);
    assert.equal(await page.locator('#galleryPhotoButton').isEnabled(), true);
    assert.equal(await page.evaluate(() => window.__photoCalls.length), 0);
  } finally { await context.close(); }
});

test('a camera stream resolving after closure is immediately stopped', async () => {
  const { context, page } = await cameraPage('pending');
  try {
    await page.locator('#openCameraButton').click(); await page.waitForFunction(() => Boolean(window.__resolveCamera));
    await page.locator('#closeCameraButton').click();
    await page.evaluate(() => window.__resolveCamera(window.__makeCameraStream()));
    await page.waitForFunction(() => window.__cameraProbe.stopped === 1);
    assert.equal(await page.locator('#kindeeCameraPanel').isVisible(), false);
    assert.equal(await page.evaluate(() => document.querySelector('#foodCameraVideo').srcObject), null);
  } finally { await context.close(); }
});

test('changing mode closes the camera and updates label instructions', async () => {
  const { context, page } = await cameraPage();
  try {
    await ready(page);
    await page.evaluate(() => { window.KindeeEntryMode = 'label'; window.dispatchEvent(new CustomEvent('kindee:mode-change', { detail: { mode: 'label' } })); });
    assert.equal(await page.evaluate(() => window.__cameraProbe.stopped), 1);
    assert.match(await page.locator('#cameraTitle').textContent(), /ฉลากโภชนาการ/);
    assert.equal(await page.locator('#cameraMount').getAttribute('data-capture-mode'), 'label');
    await page.evaluate(() => { window.KindeeEntryMode = 'manual'; window.dispatchEvent(new CustomEvent('kindee:mode-change', { detail: { mode: 'manual' } })); });
    assert.equal(await page.locator('#openCameraButton').isDisabled(), true);
    assert.equal(await page.locator('#nativeCameraButton').isDisabled(), true);
    assert.equal(await page.locator('#galleryPhotoButton').isDisabled(), true);
  } finally { await context.close(); }
});

test('leaving the document releases the active camera', async () => {
  const { context, page } = await cameraPage();
  try {
    await ready(page); await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.equal(await page.evaluate(() => window.__cameraProbe.stopped), 1);
    assert.equal(await page.locator('#kindeeCameraPanel').isVisible(), false);
  } finally { await context.close(); }
});

test('core decoding errors are shown instead of claiming the image was accepted', async () => {
  const { context, page } = await cameraPage();
  try {
    await page.evaluate(() => { window.__photoFailure = true; }); await ready(page);
    await page.locator('#captureFoodButton').click();
    await page.waitForFunction(() => document.querySelector('#cameraStatus').dataset.tone === 'error');
    assert.match(await page.locator('#cameraStatus').textContent(), /อ่านรูปไม่สำเร็จ/);
    assert.doesNotMatch(await page.locator('#cameraStatus').textContent(), /เพิ่มรูปอาหารแล้ว/);
    assert.equal(await page.evaluate(() => window.__cameraProbe.stopped), 1);
  } finally { await context.close(); }
});
