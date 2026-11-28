"use strict";
/* Deterministic camera lifecycle regressions. Fake DOM, media and timers only;
 * these checks do not launch a browser or verify a physical phone camera. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { File, Blob } = require("node:buffer");
const cameraSource = fs.readFileSync(path.join(__dirname, "..", "camera.js"), "utf8");
const aiSource = fs.readFileSync(path.join(__dirname, "..", "ai.js"), "utf8");
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve(); }

function harness({ acquire, playPlans = [] } = {}) {
  const nodes = new Map(), order = [], photos = [], timers = new Map();
  let now = 0, timerId = 0, requests = 0, plays = 0, stopped = 0, inputClicks = 0;
  function node(id = "") {
    if (nodes.has(id)) return nodes.get(id);
    const listeners = new Map(), attrs = new Map();
    const element = {
      id, dataset: {}, hidden: false, disabled: false, value: "", checked: false, files: [],
      textContent: "", classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(name, value) { attrs.set(name, String(value)); },
      getAttribute(name) { return attrs.get(name) ?? null; },
      querySelector(selector) { return selector.startsWith("#") ? node(selector.slice(1)) : null; },
      querySelectorAll() { return []; }, focus() {},
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn)); },
      dispatchEvent(event) {
        event.target ||= this;
        for (const fn of listeners.get(event.type) || []) fn.call(this, event);
        this["on" + event.type]?.call(this, event);
        return true;
      },
      click() { if (this.disabled) return; if (/CameraFile|PhotoFile/.test(id)) inputClicks++; this.dispatchEvent({ type: "click" }); },
      scrollIntoView() { order.push("scroll:" + id); assert.equal(this.hidden, false, "preview must be visible when scrolled"); }
    };
    let html = "";
    Object.defineProperty(element, "innerHTML", {
      get: () => html,
      set(value) {
        html = value;
        for (const match of String(value).matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) {
          const child = node(match[1]);
          child.hidden = /\shidden(?:\s|>)/.test(match[0]);
          child.disabled = /\sdisabled(?:\s|>)/.test(match[0]);
        }
      }
    });
    nodes.set(id, element); return element;
  }
  const track = node("track");
  track.stop = () => { stopped++; };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const video = node("foodCameraVideo");
  Object.assign(video, { readyState: 0, videoWidth: 0, videoHeight: 0, paused: true, srcObject: null });
  video.pause = () => { video.paused = true; };
  function ready() { Object.assign(video, { readyState: 4, videoWidth: 640, videoHeight: 480, paused: false }); }
  video.play = () => {
    order.push("play");
    const plan = playPlans[plays++];
    if (plan) return plan(video);
    ready(); return Promise.resolve();
  };
  const window = node("window");
  Object.assign(window, { isSecureContext: true, KindeeEntryMode: "food", KindeeApp: { setPhotoFile: async (file) => { photos.push(file); return true; } } });
  const document = node("document");
  Object.assign(document, {
    hidden: false, querySelector: (selector) => selector.startsWith("#") ? node(selector.slice(1)) : null,
    getElementById: (id) => node(id),
    createElement(tag) {
      if (tag === "canvas") return { width: 0, height: 0, getContext: () => ({ drawImage() {} }), toBlob: (callback) => callback(new Blob(["JPEG fixture"], { type: "image/jpeg" })) };
      return node("created-" + tag);
    }
  });
  const setTimer = (fn, delay) => { const id = ++timerId; timers.set(id, { at: now + delay, fn }); return id; };
  const clearTimer = (id) => timers.delete(id);
  const context = {
    window, document,
    navigator: { userAgent: "Camera lifecycle test", mediaDevices: { getUserMedia: () => { order.push("request"); requests++; return acquire ? acquire(stream) : Promise.resolve(stream); } } },
    location: { protocol: "https:", hostname: "talayw.github.io", origin: "https://talayw.github.io", href: "https://talayw.github.io/Kindee-Kid/#record", hash: "#record" },
    setTimeout: setTimer, clearTimeout: clearTimer, File, Blob, URL, console,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    MutationObserver: class { observe() {} },
    fetch() { throw new Error("Capturing must not send an AI request"); }
  };
  Object.assign(window, { setTimeout: setTimer, clearTimeout: clearTimer });
  vm.createContext(context); vm.runInContext(cameraSource, context, { filename: "camera.js" });
  return {
    context, node, video, stream, ready, order, photos, timers,
    stats: () => ({ requests, plays, stopped, inputClicks }),
    click: (id) => node(id).click(),
    event: (id, type) => node(id).dispatchEvent({ type }),
    advance(ms) {
      const end = now + ms;
      while (true) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]); now = next[1].at; next[1].fn();
      }
      now = end;
    }
  };
}

test("preview is shown and scrolled before requesting camera permission", async () => {
  const permission = deferred();
  const h = harness({ acquire: () => permission.promise });
  h.click("openCameraButton");
  assert.deepEqual(h.order, ["scroll:kindeeCameraPanel", "request"]);
  assert.equal(h.node("nativeCameraButton").disabled, false);
  assert.equal(h.node("galleryPhotoButton").disabled, false);
  h.click("closeCameraButton"); permission.resolve(h.stream); await flush();
  assert.equal(h.stats().stopped, 1); assert.equal(h.stats().plays, 0);
});

test("rejected playback retains the stream and a direct resume tap starts it without asking for permission again", async () => {
  const h = harness({ playPlans: [() => Promise.reject(Object.assign(new Error("gesture required"), { name: "NotAllowedError" }))] });
  h.click("openCameraButton"); await flush();
  assert.equal(h.context.window.KindeeCamera.isActive(), true);
  assert.equal(h.node("resumeCameraButton").hidden, false);
  assert.equal(h.node("captureFoodButton").disabled, true);
  h.click("resumeCameraButton");
  assert.equal(h.stats().plays, 2, "resume must call play synchronously in the tap handler");
  await flush();
  assert.equal(h.stats().requests, 1); assert.equal(h.stats().stopped, 0);
  assert.equal(h.node("captureFoodButton").disabled, false);
  assert.equal(h.node("resumeCameraButton").hidden, true);
});

test("pending playback offers resume after the deadline and ignores the old play rejection after recovery", async () => {
  const oldPlay = deferred();
  const h = harness({ playPlans: [() => oldPlay.promise] });
  h.click("openCameraButton"); await flush();
  assert.equal(h.node("openCameraButton").disabled, false, "pending playback must not lock the open button");
  h.advance(6999); assert.equal(h.node("resumeCameraButton").hidden, true);
  h.advance(1); assert.equal(h.node("resumeCameraButton").hidden, false);
  h.click("resumeCameraButton"); await flush();
  const success = h.node("cameraStatus").textContent;
  oldPlay.reject(new Error("late rejected playback")); await flush();
  assert.equal(h.stats().requests, 1);
  assert.equal(h.node("captureFoodButton").disabled, false);
  assert.equal(h.node("resumeCameraButton").hidden, true);
  assert.equal(h.node("cameraStatus").textContent, success);
});

test("metadata alone is not a drawable frame; media readiness events enable the shutter only with data and active playback", async () => {
  const h = harness({ playPlans: [(video) => { Object.assign(video, { readyState: 1, videoWidth: 640, videoHeight: 480, paused: false }); return Promise.resolve(); }] });
  h.click("openCameraButton"); await flush();
  assert.equal(h.node("captureFoodButton").disabled, true);
  h.advance(7000); assert.equal(h.node("resumeCameraButton").hidden, false);
  for (const type of ["loadedmetadata", "loadeddata", "canplay", "playing"]) {
    Object.assign(h.video, { readyState: 2, paused: true }); h.event("foodCameraVideo", type);
    assert.equal(h.node("captureFoodButton").disabled, true, type + " cannot make a paused frame capture-ready");
    Object.assign(h.video, { readyState: 2, paused: false }); h.event("foodCameraVideo", type);
    assert.equal(h.node("captureFoodButton").disabled, false, type + " should recheck a drawable frame");
  }
  assert.equal(h.node("resumeCameraButton").hidden, true);
});

test("closing stops the stream, cancels recovery timers, and invalidates a pending playback result", async () => {
  const pending = deferred(); const h = harness({ playPlans: [() => pending.promise] });
  h.click("openCameraButton"); await flush();
  assert.equal(h.timers.size, 1);
  h.click("closeCameraButton");
  const closedMessage = h.node("cameraStatus").textContent;
  assert.equal(h.stats().stopped, 1); assert.equal(h.timers.size, 0);
  h.ready(); pending.resolve(); await flush(); h.advance(10000);
  assert.equal(h.node("kindeeCameraPanel").hidden, true);
  assert.equal(h.node("resumeCameraButton").hidden, true);
  assert.equal(h.node("captureFoodButton").disabled, true);
  assert.equal(h.video.srcObject, null);
  assert.equal(h.node("cameraStatus").textContent, closedMessage);
});

test("camera capture saves a local photo even with no AI configuration and does not invite unavailable analysis", async () => {
  const h = harness();
  assert.equal(h.context.window.KINDEE_CONFIG, undefined);
  h.click("openCameraButton"); await flush();
  assert.equal(h.node("captureFoodButton").disabled, false);
  h.click("captureFoodButton"); await flush();
  assert.equal(h.photos.length, 1); assert.ok(h.photos[0] instanceof File);
  assert.equal(h.photos[0].type, "image/jpeg");
  assert.equal(h.stats().stopped, 1);
  assert.match(h.node("cameraStatus").textContent, /เพิ่มรูปอาหารแล้ว/);
  assert.doesNotMatch(h.node("cameraStatus").textContent, /ก่อนกด.*AI|กดวิเคราะห์/);
});

test("denied live-camera permission leaves both native camera and gallery selection usable", async () => {
  const h = harness({ acquire: () => Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })) });
  h.click("openCameraButton"); await flush();
  assert.match(h.node("cameraStatus").textContent, /สิทธิ์กล้อง/);
  for (const [button, input] of [["nativeCameraButton", "nativeCameraFile"], ["galleryPhotoButton", "galleryPhotoFile"]]) {
    assert.equal(h.node(button).disabled, false);
    h.click(button);
    h.node(input).files = [new File(["photo fixture"], input + ".jpg", { type: "image/jpeg" })];
    h.event(input, "change"); await flush();
  }
  assert.equal(h.stats().inputClicks, 2); assert.equal(h.photos.length, 2);
  assert.equal(h.stats().requests, 1);
});

test("GitHub Pages without an AI endpoint disables automatic analysis even with a photo and consent, while manual label entry stays available", () => {
  const h = harness();
  h.context.window.KindeeEntryMode = "label";
  h.context.window.KindeeApp.getPhotoForAnalysis = () => "data:image/jpeg;base64,/9j/";
  h.node("aiPrivacyConsent").checked = true;
  vm.runInContext(aiSource, h.context, { filename: "ai.js" });
  assert.equal(h.node("analyzePhotoButton").disabled, true);
  assert.equal(h.node("manualLabelButton").disabled, false);
  assert.equal(h.node("aiAvailability").hidden, false);
});
