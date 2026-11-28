"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const handler = require("../api/analyze-food.js"), helper = handler._private;
const health = require("../api/health.js");
const IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPLsAAAAASUVORK5CYII=";
const NUTRIENTS = ["energy_kcal", "protein_g", "carbohydrate_g", "sugars_g", "fat_g", "saturated_fat_g", "sodium_mg", "fiber_g"];
let nextIp = 0;
function req(options = {}) { return { method: "POST", body: { image: IMAGE, mode: "food", mealType: "lunch" }, headers: { host: "kindee.vercel.app", origin: "https://talayw.github.io", "x-forwarded-proto": "https", "x-forwarded-for": "192.0.2." + (++nextIp) }, ...options }; }
function res() { return { statusCode: 200, headers: {}, body: "", setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(value = "") { this.body = value; } }; }
function food() { return {
  is_food: true, meal_name_th: "ข้าว ไข่ ผัก และนม",
  visible_items: [
    { name_th: "ข้าว", group: "starch", portion: 1.2, visible_area_percent: 40, estimated_grams: null, confidence: "medium" },
    { name_th: "ไข่", group: "protein", portion: 1, visible_area_percent: 20, estimated_grams: null, confidence: "medium" },
    { name_th: "ผัก", group: "veg", portion: 0.4, visible_area_percent: 30, estimated_grams: null, confidence: "high" },
    { name_th: "นม", group: "protein", portion: 1, visible_area_percent: 10, estimated_grams: 200, confidence: "medium" }
  ],
  groups: { protein: 2, starch: 1.2, veg: .4, fruit: 0, fat: 0 }, dairy_servings: 1,
  flags: { sweet_drink: false, fried: false, sweet_snack: false }, overall_confidence: "medium",
  uncertainties: ["ไม่เห็นน้ำมันที่ซ่อนอยู่"], fat_status: "uncertain", child_message_th: "ตรวจผลร่วมกับผู้ปกครองก่อนบันทึกนะ"
}; }
function label() { return {
  product_name: "นมตัวอย่างสำหรับทดสอบ", brand: "ตัวอย่าง", raw_text: "หนึ่งหน่วยบริโภค 200 มล. พลังงาน 120 กิโลแคลอรี โปรตีน 6 กรัม น้ำตาล 0 กรัม", serving_size_text: "200 มล.", servings_per_container: 1,
  nutrition_basis: "per_serving", energy_kcal: 120, protein_g: 6, carbohydrate_g: 12, sugars_g: 0, fat_g: null, saturated_fat_g: null, sodium_mg: 80, fiber_g: null,
  ingredients_text: "นม", allergens_text: "มีนม", unreadable_fields: ["fat_g", "saturated_fat_g", "fiber_g"], overall_confidence: "medium"
}; }
function env(t, overrides = {}) {
  const values = { OPENAI_API_KEY: "test-key-only", OPENAI_MODEL: undefined, ALLOWED_ORIGINS: undefined, AI_PROVIDER: undefined, AI_GATEWAY_API_KEY: undefined, AI_GATEWAY_MODEL: undefined, VERCEL_OIDC_TOKEN: undefined, VERCEL: undefined, ...overrides };
  for (const [key, value] of Object.entries(values)) { const old = process.env[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; }); }
  t.mock.method(console, "error", () => {});
}
function mockResponse(t, payload) { return t.mock.method(global, "fetch", async () => ({ ok: true, status: 200, json: async () => ({ output_text: JSON.stringify(payload) }) })); }

test("image validator accepts signatures and rejects remote URLs, wrong MIME, malformed or oversized data", () => {
  assert.equal(helper.isValidImageDataUrl(IMAGE), true);
  assert.equal(helper.isValidImageDataUrl("data:image/jpeg;base64,/9j/2Q=="), true);
  assert.equal(helper.isValidImageDataUrl("data:image/webp;base64," + Buffer.from("RIFF1234WEBPdata").toString("base64")), true);
  for (const image of ["https://example.com/a.jpg", "data:image/png;base64,SGVsbG8=", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/jpeg;base64,AAAA=AAA", "data:image/png;base64," + "A".repeat(3_600_000)]) assert.equal(helper.isValidImageDataUrl(image), false);
});
test("food mode calls real Responses contract, derives groups, preserves milk as protein and nullable weight", async (t) => {
  env(t); const payload = food(); payload.groups.protein = 99;
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "gpt-5.4-mini"); assert.equal(body.store, false);
    assert.equal(body.input[0].content[1].image_url, IMAGE);
    assert.equal(body.text.format.strict, true);
    assert.deepEqual(body.text.format.schema.properties.visible_items.items.properties.group.enum, ["protein", "starch", "veg", "fruit", "fat", "other"]);
    return { ok: true, json: async () => ({ output: [{ content: [{ type: "output_text", text: JSON.stringify(payload) }] }] }) };
  });
  const response = res(); await handler(req(), response);
  assert.equal(response.statusCode, 200);
  const { mode, analysis } = JSON.parse(response.body);
  assert.equal(mode, "food"); assert.deepEqual(analysis.groups, { protein: 2, starch: 1, veg: .5, fruit: 0, fat: 0 });
  assert.equal(analysis.visible_items[0].estimated_grams, null);
  assert.equal(analysis.visible_items[0].visible_area_percent, 40);
  assert.equal(analysis.visible_items[3].group, "protein"); assert.equal(analysis.dairy_servings, 1);
  assert.equal(analysis._meta.storageRequested, false); assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(analysis.energy_kcal, undefined);
});
test("label mode uses high-detail OCR schema and preserves unreadable null separately from printed zero", async (t) => {
  env(t);
  t.mock.method(global, "fetch", async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.input[0].content[1].detail, "high");
    assert.equal(body.text.format.name, "kindee_nutrition_label");
    assert.deepEqual(body.text.format.schema.properties.energy_kcal.type, ["number", "null"]);
    assert.ok(body.instructions.includes("ห้ามใช้0แทนข้อมูลหาย"));
    return { ok: true, json: async () => ({ output_text: JSON.stringify(label()) }) };
  });
  const response = res(); await handler(req({ body: { image: IMAGE, mode: "label" } }), response);
  assert.equal(response.statusCode, 200);
  const { mode, analysis } = JSON.parse(response.body);
  assert.equal(mode, "label"); assert.equal(analysis.sugars_g, 0); assert.equal(analysis.fat_g, null);
  assert.equal(analysis.serving_size_text, "200 มล."); assert.equal(analysis.nutrition_basis, "per_serving");
  assert.equal(analysis.consumed_quantity, undefined); assert.equal(analysis.groups, undefined);
  assert.ok(analysis.unreadable_fields.includes("fat_g"));
});
test("unknown label and ambiguous basis remain unknown, never zero or a whole-package assumption", () => {
  const payload = label(); payload.nutrition_basis = "unknown"; payload.servings_per_container = null;
  for (const key of NUTRIENTS) payload[key] = null;
  const analysis = helper.normalizeLabel(payload);
  for (const key of NUTRIENTS) { assert.equal(analysis[key], null); assert.ok(analysis.unreadable_fields.includes(key)); }
  assert.equal(analysis.nutrition_basis, "unknown"); assert.equal(analysis.servings_per_container, null);
});
test("strict label output rejects numeric strings, negative values, invented basis and omitted fields", () => {
  for (const mutate of [(p) => p.energy_kcal = "120", (p) => p.sodium_mg = -1, (p) => p.nutrition_basis = "daily", (p) => delete p.protein_g]) {
    const payload = label(); mutate(payload); assert.throws(() => helper.normalizeLabel(payload), (e) => e.statusCode === 502);
  }
});
test("food non-image result clears all food claims and does not invent area/weight", () => {
  const payload = food(); payload.is_food = false;
  const analysis = helper.normalizeAnalysis(payload);
  assert.equal(analysis.is_food, false); assert.deepEqual(analysis.visible_items, []);
  assert.deepEqual(Object.values(analysis.groups), [0, 0, 0, 0, 0]); assert.equal(analysis.dairy_servings, 0);
  assert.equal(analysis.overall_confidence, "low");
});
test("no visible fat stays uncertain and visual areas remain separate from portion counts", () => {
  const payload = food(); payload.fat_status = "visible"; payload.visible_items[0].portion = 6;
  const analysis = helper.normalizeAnalysis(payload);
  assert.equal(analysis.fat_status, "uncertain"); assert.equal(analysis.visible_items[0].visible_area_percent, 40);
  assert.equal(analysis.groups.starch, 6);
  assert.ok(analysis.uncertainties.some((v) => v.includes("ไม่ใช่น้ำหนัก")));
});
test("invalid food outputs fail closed instead of silently treating arbitrary data as nutrition", () => {
  for (const mutate of [(p) => p.is_food = "true", (p) => p.visible_items[0].group = "dairy", (p) => p.visible_items[0].visible_area_percent = -1, (p) => p.visible_items[0].estimated_grams = "100", (p) => p.visible_items[0].portion = Infinity, (p) => p.visible_items = []]) {
    const payload = food(); mutate(payload); assert.throws(() => helper.normalizeAnalysis(payload), (e) => e.statusCode === 502);
  }
});
test("invalid requests and unsupported manual mode do not call the AI", async (t) => {
  env(t); const fetch = mockResponse(t, food());
  for (const request of [req({ body: { image: "bad" } }), req({ body: { image: IMAGE, mode: "manual" } }), req({ body: "{broken" })]) { const response = res(); await handler(request, response); assert.equal(response.statusCode, 400); }
  const large = req(); large.headers["content-length"] = String(helper.MAX_BODY_BYTES + 1);
  const response = res(); await handler(large, response); assert.equal(response.statusCode, 413);
  assert.equal(fetch.mock.callCount(), 0);
});
test("CORS allows approved hosts and rejects similar-looking or unrelated hosts", async (t) => {
  env(t); const fetch = mockResponse(t, food());
  for (const origin of ["https://talayw.github.io", "https://khunweew.github.io", "https://kindee.vercel.app"]) { const request = req({ method: "OPTIONS" }); request.headers.origin = origin; const response = res(); await handler(request, response); assert.equal(response.statusCode, 204); assert.equal(response.headers["access-control-allow-origin"], origin); }
  for (const origin of ["https://evil.example", "https://talayw.github.io.evil.example", "null"]) { const request = req(); request.headers.origin = origin; const response = res(); await handler(request, response); assert.equal(response.statusCode, 403); assert.equal(response.headers["access-control-allow-origin"], undefined); }
  assert.equal(fetch.mock.callCount(), 0);
});
test("method and missing configuration errors are explicit and never return fake analyses", async (t) => {
  env(t, { OPENAI_API_KEY: undefined }); const fetch = mockResponse(t, food());
  const get = res(); await handler(req({ method: "GET" }), get); assert.equal(get.statusCode, 405);
  for (const mode of ["food", "label"]) { const response = res(); await handler(req({ body: { image: IMAGE, mode } }), response); assert.equal(response.statusCode, 503); assert.equal(JSON.parse(response.body).code, "ai_not_configured"); assert.equal(JSON.parse(response.body).analysis, undefined); }
  assert.equal(fetch.mock.callCount(), 0);
});
test("provider failures never echo upstream secrets or account messages", async (t) => {
  env(t); t.mock.method(global, "fetch", async () => ({ ok: false, status: 401, json: async () => ({ error: { message: "secret-account-info" } }) }));
  const response = res(); await handler(req(), response);
  assert.equal(response.statusCode, 503); assert.equal(JSON.parse(response.body).code, "ai_auth_failed"); assert.ok(!response.body.includes("secret-account-info"));
  assert.throws(() => helper.extractOutputText({ output: [{ content: [{ type: "refusal", refusal: "private-detail" }] }] }), (e) => e.statusCode === 422 && !e.message.includes("private-detail"));
  assert.throws(() => helper.extractOutputText({ status: "incomplete", output_text: "{}" }), (e) => e.statusCode === 502);
});
test("rate limits, bad JSON, and networking failures become safe errors", async (t) => {
  env(t); let scenario;
  t.mock.method(global, "fetch", async () => { if (scenario === "network") throw new Error("secret-network-info"); if (scenario === "json") return { ok: true, json: async () => ({ output_text: "not-json" }) }; return { ok: false, status: 429 }; });
  for (const [name, expected] of [["limit", 429], ["json", 502], ["network", 502]]) { scenario = name; const response = res(); await handler(req(), response); assert.equal(response.statusCode, expected); assert.ok(!response.body.includes("secret-network-info")); }
});
test("server timeout aborts a slow provider call", async (t) => {
  env(t); t.mock.method(global, "fetch", (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => { const error = new Error("aborted"); error.name = "AbortError"; reject(error); }, { once: true })));
  await assert.rejects(helper.callOpenAI({ image: IMAGE, mode: "label" }, { timeoutMs: 10 }), (e) => e.statusCode === 504);
});
test("streamed Node bodies are bounded before parsing", async () => {
  const request = Readable.from([JSON.stringify({ image: IMAGE, mode: "label" })]); request.headers = {};
  assert.equal((await helper.readJsonBody(request)).mode, "label");
  const large = Readable.from([Buffer.alloc(helper.MAX_BODY_BYTES + 1)]); large.headers = {};
  await assert.rejects(helper.readJsonBody(large), (e) => e.statusCode === 413);
});
test("per-instance rate guard stops repeat requests without contacting the provider again", async (t) => {
  env(t); helper.rateBuckets.clear(); const fetch = mockResponse(t, food()), request = req();
  for (let i = 0; i < 30; i++) { const response = res(); await handler(request, response); assert.equal(response.statusCode, 200); }
  const response = res(); await handler(request, response); assert.equal(response.statusCode, 429); assert.equal(JSON.parse(response.body).code, "rate_limited"); assert.equal(fetch.mock.callCount(), 30);
});
test("health reports modes and configuration without key disclosure", (t) => {
  env(t); const response = res(); health({}, response);
  const data = JSON.parse(response.body); assert.equal(data.aiConfigured, true); assert.equal(data.model, "gpt-5.4-mini"); assert.deepEqual(data.modes, ["food", "label"]); assert.ok(!response.body.includes("test-key-only"));
});

test("Gateway food and label requests use the current invocation OIDC token and preserve the Responses contract", async (t) => {
  env(t, { AI_PROVIDER: "vercel", AI_GATEWAY_MODEL: "openai/gpt-5.4-mini", VERCEL: "1", VERCEL_OIDC_TOKEN: "stale-env-token" });
  const authorizations = [];
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(url, "https://ai-gateway.vercel.sh/v1/responses");
    authorizations.push(options.headers.Authorization);
    const body = JSON.parse(options.body), isLabel = body.text.format.name === "kindee_nutrition_label";
    assert.equal(body.model, "openai/gpt-5.4-mini"); assert.equal(body.store, false); assert.equal(body.text.format.strict, true);
    assert.equal(body.input[0].content[1].image_url, IMAGE);
    if (isLabel) assert.equal(body.input[0].content[1].detail, "high");
    return { ok: true, json: async () => ({ output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(isLabel ? label() : food()) }] }] }) };
  });
  for (const [mode, token] of [["food", "first-request-token"], ["label", "rotated-request-token"]]) {
    const request = req({ body: { image: IMAGE, mode } }); request.headers["x-vercel-oidc-token"] = token;
    const response = res(); await handler(request, response);
    assert.equal(response.statusCode, 200);
    const result = JSON.parse(response.body); assert.equal(result.mode, mode); assert.equal(result.analysis._meta.provider, "vercel");
    assert.ok(!response.body.includes(token)); assert.ok(!response.body.includes("stale-env-token"));
  }
  assert.deepEqual(authorizations, ["Bearer first-request-token", "Bearer rotated-request-token"]);
});

test("Gateway API key takes precedence and an invalid credential never falls back to another token or provider", async (t) => {
  env(t, { AI_PROVIDER: "vercel", VERCEL: "1", AI_GATEWAY_API_KEY: "gateway-test-key", VERCEL_OIDC_TOKEN: "env-token" });
  const fetch = t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(url, "https://ai-gateway.vercel.sh/v1/responses");
    assert.equal(options.headers.Authorization, "Bearer gateway-test-key");
    return { ok: false, status: 401, json: async () => ({ error: { message: "gateway-test-key private-account" } }) };
  });
  const request = req(); request.headers["x-vercel-oidc-token"] = "request-token";
  const response = res(); await handler(request, response);
  assert.equal(response.statusCode, 503); assert.equal(JSON.parse(response.body).code, "ai_auth_failed");
  assert.equal(fetch.mock.callCount(), 1); assert.ok(!response.body.includes("gateway-test-key")); assert.ok(!response.body.includes("private-account"));
});

test("local Gateway uses its environment token and does not trust a caller-supplied Vercel header", async (t) => {
  env(t, { AI_PROVIDER: "vercel", VERCEL_OIDC_TOKEN: "local-env-token" });
  const fetch = t.mock.method(global, "fetch", async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer local-env-token");
    return { ok: true, json: async () => ({ output_text: JSON.stringify(food()) }) };
  });
  const request = req(); request.headers["x-vercel-oidc-token"] = "untrusted-request-token";
  const response = res(); await handler(request, response); assert.equal(response.statusCode, 200);
  delete process.env.VERCEL_OIDC_TOKEN;
  const missing = res(); await handler(request, missing);
  assert.equal(missing.statusCode, 503); assert.equal(JSON.parse(missing.body).code, "ai_not_configured");
  assert.equal(fetch.mock.callCount(), 1);
});

test("explicit Gateway or invalid provider cannot silently use the existing OpenAI key", async (t) => {
  env(t, { AI_PROVIDER: "vercel" }); const fetch = mockResponse(t, food());
  const missing = res(); await handler(req(), missing);
  assert.equal(missing.statusCode, 503); assert.equal(JSON.parse(missing.body).code, "ai_not_configured");
  process.env.AI_PROVIDER = "invalid-private-value";
  const invalid = res(); await handler(req(), invalid);
  assert.equal(invalid.statusCode, 503); assert.equal(JSON.parse(invalid.body).code, "ai_configuration_invalid");
  assert.ok(!invalid.body.includes("invalid-private-value")); assert.equal(fetch.mock.callCount(), 0);
});

test("Gateway verification, credit, budget, permission and rate blockers return distinct safe errors", async (t) => {
  env(t, { AI_PROVIDER: "vercel", AI_GATEWAY_API_KEY: "gateway-test-key" });
  let upstream;
  t.mock.method(global, "fetch", async () => ({ ok: false, status: upstream.status, json: async () => ({ error: { ...upstream.error, message: "private-account-info", action_url: "https://private.example/secret" } }) }));
  for (const [status, error, code, expectedStatus] of [
    [403, { code: "customer_verification_required" }, "ai_verification_required", 503],
    [402, { type: "insufficient_funds" }, "ai_credits_exhausted", 503],
    [402, { code: "quota_for_entity_exceeded" }, "ai_budget_exceeded", 503],
    [402, {}, "ai_payment_required", 503],
    [403, {}, "ai_access_denied", 503],
    [401, {}, "ai_auth_failed", 503],
    [429, {}, "ai_busy", 429]
  ]) {
    upstream = { status, error };
    const response = res(); await handler(req(), response);
    assert.equal(response.statusCode, expectedStatus); assert.equal(JSON.parse(response.body).code, code);
    assert.ok(!response.body.includes("private-account-info")); assert.ok(!response.body.includes("private.example")); assert.ok(!response.body.includes("gateway-test-key"));
  }
});

test("Gateway health uses request-time configuration and never reveals credentials or claims a live inference", (t) => {
  env(t, { AI_PROVIDER: "vercel", VERCEL: "1" });
  const request = req(); request.headers["x-vercel-oidc-token"] = "health-secret-token";
  const response = res(); health(request, response);
  const data = JSON.parse(response.body);
  assert.equal(data.aiConfigured, true); assert.equal(data.provider, "vercel"); assert.equal(data.model, "openai/gpt-5.4-mini");
  assert.deepEqual(data.modes, ["food", "label"]); assert.ok(!response.body.includes("health-secret-token"));
  assert.equal(data.liveRequestVerified, undefined);
  const missing = res(); health({}, missing); assert.equal(JSON.parse(missing.body).aiConfigured, false);
});
