"use strict";

// Scope the cache to this app so another GitHub Pages project is not removed.
const SCOPE_URL = new URL(self.registration.scope);
const CACHE_PREFIX = "kindee-kids:" + encodeURIComponent(SCOPE_URL.pathname) + ":";
const CACHE_NAME = CACHE_PREFIX + "20261128-adult-demo-camera-v3-4";
const LEGACY_CACHES = ["kindee-kids-v1", "kindee-kids-v2", "kindee-kids-v2-ai"];
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./record-modes.css",
  "./camera.css",
  "./manual-entry.css",
  "./nutrition.css",
  "./rewards.css",
  "./config.js",
  "./food-groups.js",
  "./app.js",
  "./record-modes.js",
  "./manual-entry.js",
  "./camera.js",
  "./ai.js",
  "./nutrition-reference.js",
  "./nutrition.js",
  "./rewards.js",
  "./icon.svg",
  "./manifest.webmanifest"
].map((path) => new URL(path, SCOPE_URL).href);
const ALLOWED_PATHS = new Set(APP_SHELL.map((url) => new URL(url).pathname));
const INDEX_URL = new URL("./index.html", SCOPE_URL).href;

self.addEventListener("install", (event) => {
  // Keep the previous worker until this whole version's shell is available.
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME &&
      (key.startsWith(CACHE_PREFIX) || LEGACY_CACHES.includes(key))).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers?.get("Authorization")) return;
  const url = new URL(request.url);
  // API responses, personal photos, queries, cross-origin requests and arbitrary
  // paths never enter this cache. A missing JS file must not receive HTML.
  if (url.origin !== SCOPE_URL.origin || url.search || !ALLOWED_PATHS.has(url.pathname)) return;
  const isDocument = request.mode === "navigate" && (url.href === SCOPE_URL.href || url.href === INDEX_URL);
  const cacheKey = isDocument ? INDEX_URL : url.href;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== "opaque") {
        try { await cache.put(cacheKey, response.clone()); } catch { /* Online usage still works if cache storage is full. */ }
      }
      return response;
    } catch {
      const saved = await cache.match(cacheKey);
      if (saved) return saved;
      return new Response("ยังไม่มีไฟล์นี้สำหรับใช้ออฟไลน์ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วเปิดแอปอีกครั้ง", {
        status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
  })());
});
