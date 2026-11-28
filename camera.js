"use strict";

/* Camera preview stays local. Captures and file selections use the same core photo pipeline. */
(() => {
  const mount = document.querySelector("#cameraMount");
  if (!mount || mount.dataset.cameraInitialized === "true") return;
  mount.dataset.cameraInitialized = "true";
  mount.classList.add("kindee-camera-tools");
  mount.innerHTML = `
    <div class="camera-intro"><h4 id="cameraTitle">ถ่ายหรือเลือกภาพอาหาร</h4><p id="cameraInstruction">จัดอาหารให้เห็นทั้งจาน ในที่สว่าง และไม่มีใบหน้าหรือข้อมูลส่วนตัว</p></div>
    <div class="camera-source-buttons" role="group" aria-label="เลือกวิธีเพิ่มรูป">
      <button type="button" id="openCameraButton" class="button button-primary" aria-controls="kindeeCameraPanel" aria-expanded="false"><span aria-hidden="true">📷</span> เปิดกล้องในแอป</button>
      <button type="button" id="nativeCameraButton" class="button button-secondary"><span aria-hidden="true">📱</span> กล้องของเครื่อง</button>
      <button type="button" id="galleryPhotoButton" class="button button-secondary"><span aria-hidden="true">🖼️</span> เลือกจากคลัง</button>
    </div>
    <input type="file" id="nativeCameraFile" accept="image/*" capture="environment" hidden aria-label="ถ่ายภาพด้วยกล้องของเครื่อง">
    <input type="file" id="galleryPhotoFile" accept="image/*" hidden aria-label="เลือกภาพจากคลัง">
    <section id="kindeeCameraPanel" class="kindee-camera-panel" aria-label="กล้องก่อนถ่าย" hidden>
      <p id="cameraFocusTip" class="camera-local-note">ถ้ากล้องหลังไม่ชัด ให้เพิ่มแสงและถอยออกเล็กน้อย หรือกดสลับกล้อง / ใช้กล้องมือถือแทน</p>
      <div class="camera-panel-heading"><strong id="cameraPreviewTitle">จัดจานอาหารให้อยู่ในภาพ</strong><button type="button" id="closeCameraButton" class="button button-ghost">ปิดกล้อง</button></div>
      <div class="camera-viewfinder"><video id="foodCameraVideo" autoplay muted playsinline aria-label="ภาพจากกล้องก่อนถ่าย"></video><div class="camera-guide" aria-hidden="true"></div></div>
      <button type="button" id="resumeCameraButton" class="button button-secondary camera-resume" hidden>แตะเพื่อเริ่มภาพจากกล้อง</button>
      <div class="camera-controls"><button type="button" id="captureFoodButton" class="button button-primary" disabled>ถ่ายภาพนี้</button><button type="button" id="switchCameraButton" class="button button-secondary" disabled>สลับกล้อง</button></div>
    </section>
    <p id="cameraStatus" class="camera-status" role="status" aria-live="polite">เลือกวิธีเพิ่มรูปที่สะดวกได้เลย</p>
    <p id="cameraBrowserHint" class="camera-browser-hint" hidden>หากเปิดจาก LINE, Facebook หรือแอปอื่นแล้วใช้กล้องไม่ได้ ให้เปิดลิงก์นี้ด้วย Chrome หรือ Safari หรือใช้กล้องของเครื่องและเลือกจากคลัง</p>
    <p class="camera-local-note">รูปจะถูกส่งไปวิเคราะห์เมื่อคุณตรวจรูปและกดปุ่ม AI เท่านั้น</p>
  `;

  const openButton = mount.querySelector("#openCameraButton");
  const nativeButton = mount.querySelector("#nativeCameraButton");
  const galleryButton = mount.querySelector("#galleryPhotoButton");
  const nativeInput = mount.querySelector("#nativeCameraFile");
  const galleryInput = mount.querySelector("#galleryPhotoFile");
  const panel = mount.querySelector("#kindeeCameraPanel");
  const video = mount.querySelector("#foodCameraVideo");
  const resumeButton = mount.querySelector("#resumeCameraButton");
  const shutter = mount.querySelector("#captureFoodButton");
  const switchButton = mount.querySelector("#switchCameraButton");
  const status = mount.querySelector("#cameraStatus");
  const browserHint = mount.querySelector("#cameraBrowserHint");
  let stream = null;
  let cameraEpoch = 0;
  let fileEpoch = 0;
  let opening = false;
  let playbackTimer = null;
  let playbackAttempt = 0;
  let desiredFacing = "environment";
  let mode = normalizedMode(window.KindeeEntryMode);

  // Set both properties and attributes for mobile browsers with inline-video restrictions.
  video.muted = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  browserHint.hidden = !/FBAN|FBAV|Instagram|Line\/|MicroMessenger/i.test(navigator.userAgent || "");

  function normalizedMode(value) { return ["food", "label", "manual"].includes(value) ? value : "food"; }
  function currentMode() { return normalizedMode(window.KindeeEntryMode || mode); }
  function message(text, tone = "neutral") { status.textContent = text; status.dataset.tone = tone; }
  function updateMode(value) {
    mode = normalizedMode(value);
    mount.dataset.captureMode = mode;
    mount.querySelector("#cameraTitle").textContent = mode === "label" ? "ถ่ายหรือเลือกฉลากโภชนาการ" : "ถ่ายหรือเลือกภาพอาหาร";
    mount.querySelector("#cameraInstruction").textContent = mode === "label"
      ? "ถ่ายฉลากตรง ๆ ให้เห็นตัวหนังสือ ตารางโภชนาการ และหน่วยบริโภคชัดเจน"
      : "จัดอาหารให้เห็นทั้งจาน ในที่สว่าง และไม่มีใบหน้าหรือข้อมูลส่วนตัว";
    mount.querySelector("#cameraPreviewTitle").textContent = mode === "label" ? "จัดฉลากให้ตรงและอ่านได้ชัด" : "จัดจานอาหารให้อยู่ในภาพ";
    video.setAttribute("aria-label", mode === "label" ? "ภาพฉลากจากกล้องก่อนถ่าย" : "ภาพอาหารจากกล้องก่อนถ่าย");
    openButton.disabled = nativeButton.disabled = galleryButton.disabled = mode === "manual";
    nativeButton.textContent = mode === "label" ? "📱 กล้องมือถือ (แนะนำสำหรับฉลาก)" : "📱 กล้องของเครื่อง";
    mount.querySelector("#cameraFocusTip").textContent = mode === "label"
      ? "ถ้ากล้องหลังถ่ายตัวหนังสือเบลอ ให้เพิ่มแสง ถอยออกเล็กน้อย รอให้โฟกัส หรือสลับกล้องหน้า หากยังไม่ชัดให้ใช้ ‘กล้องมือถือ’ ด้านบน"
      : "ถ้าภาพไม่ชัด ให้เพิ่มแสง รอให้โฟกัส หรือสลับกล้องหน้า–หลังได้";
  }
  function stopTracks() {
    playbackAttempt += 1;
    clearTimeout(playbackTimer);
    playbackTimer = null;
    resumeButton.hidden = true;
    video.onloadedmetadata = video.onloadeddata = video.oncanplay = video.onplaying = null;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.pause();
    video.srcObject = null;
    shutter.disabled = true;
    switchButton.disabled = true;
  }
  function closeCamera({ focus = false } = {}) {
    cameraEpoch += 1;
    opening = false;
    stopTracks();
    panel.hidden = true;
    openButton.disabled = currentMode() === "manual";
    openButton.setAttribute("aria-expanded", "false");
    if (focus) openButton.focus();
  }
  function errorMessage(error) {
    if (["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(error?.name)) return "ยังเปิดกล้องในแอปไม่ได้ กรุณาตรวจสิทธิ์กล้องของเบราว์เซอร์ หรือเลือก “กล้องของเครื่อง” / “เลือกจากคลัง”";
    if (["NotFoundError", "DevicesNotFoundError"].includes(error?.name)) return "ไม่พบกล้องที่ใช้ได้บนอุปกรณ์นี้ เลือกรูปจากคลังแทนได้ค่ะ";
    if (["NotReadableError", "TrackStartError"].includes(error?.name)) return "กล้องอาจกำลังถูกใช้ในแอปอื่น ลองปิดแอปนั้นก่อน หรือเลือกภาพจากคลัง";
    return "เปิดกล้องในแอปไม่สำเร็จ ลองใช้กล้องของเครื่องหรือเลือกจากคลัง หรือเปิดลิงก์นี้ด้วย Chrome / Safari";
  }
  async function requestStream(epoch) {
    try {
      return await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: desiredFacing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
    } catch (error) {
      // Some older mobile cameras reject even ideal constraints. A plain-video retry is safe.
      if (epoch !== cameraEpoch || document.hidden) throw error;
      if (error?.name === "OverconstrainedError" || error?.name === "ConstraintNotSatisfiedError") return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      throw error;
    }
  }
  function updatePreviewReady(epoch) {
    if (epoch !== cameraEpoch || !stream) return false;
    const ready = Boolean(video.videoWidth && video.videoHeight && video.readyState >= 2 && !video.paused);
    shutter.disabled = !ready;
    if (!ready) return false;
    clearTimeout(playbackTimer);
    playbackTimer = null;
    resumeButton.hidden = true;
    switchButton.disabled = false;
    message(mode === "label" ? "กล้องพร้อมแล้ว รอให้ตัวหนังสือคมก่อนถ่าย หากเบลอให้ถอยกล้องออกหรือใช้กล้องมือถือ" : "กล้องพร้อมแล้ว จัดอาหารให้เห็นทั้งจาน แล้วกดถ่ายภาพนี้", "success");
    return true;
  }
  function playPreview(epoch) {
    if (epoch !== cameraEpoch || !stream) return;
    const attempt = ++playbackAttempt;
    clearTimeout(playbackTimer);
    resumeButton.hidden = true;
    shutter.disabled = true;
    const stillCurrent = () => epoch === cameraEpoch && attempt === playbackAttempt && Boolean(stream);
    const offerResume = () => {
      if (!stillCurrent() || updatePreviewReady(epoch)) return;
      resumeButton.hidden = false;
      message("กล้องยังไม่แสดงภาพ แตะ “เริ่มภาพจากกล้อง” หรือใช้ปุ่ม “กล้องของเครื่อง” ด้านบนได้ค่ะ", "warning");
    };
    // A mobile browser can pause inline video or leave play() pending while it
    // is offscreen. Keep file capture available and allow another direct tap.
    playbackTimer = setTimeout(offerResume, 7000);
    try {
      const playing = video.play();
      Promise.resolve(playing).then(() => { if (stillCurrent()) updatePreviewReady(epoch); }, () => {
        if (!stillCurrent()) return;
        clearTimeout(playbackTimer);
        playbackTimer = null;
        offerResume();
      });
    } catch (_) {
      clearTimeout(playbackTimer);
      playbackTimer = null;
      offerResume();
    }
  }
  async function openCamera() {
    if (opening || currentMode() === "manual") return;
    const epoch = ++cameraEpoch;
    stopTracks();
    panel.hidden = false;
    // Make the video visible before requesting/playing it, not after play().
    panel.scrollIntoView({ behavior: "auto", block: "center" });
    openButton.setAttribute("aria-expanded", "true");
    if (!window.isSecureContext) {
      message("กล้องในแอปต้องเปิดผ่านลิงก์ https ให้ใช้ลิงก์เว็บแอปที่ปลอดภัย หรือเลือกกล้องของเครื่อง / เลือกจากคลังแทน", "warning");
      return;
    }
    if (typeof navigator.mediaDevices?.getUserMedia !== "function") {
      message("เบราว์เซอร์นี้ยังไม่รองรับกล้องในแอป เลือกกล้องของเครื่องหรือเลือกจากคลังแทนได้", "warning");
      browserHint.hidden = false;
      return;
    }
    opening = true;
    openButton.disabled = true;
    message("กำลังเปิดกล้อง หากเบราว์เซอร์ถาม ให้กดอนุญาตการใช้กล้อง");
    try {
      const acquired = await requestStream(epoch);
      if (epoch !== cameraEpoch || document.hidden || currentMode() === "manual") {
        acquired.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = acquired;
      // Continuous focus is optional, and must never block capture.
      try {
        const track = stream.getVideoTracks()[0];
        const modes = track?.getCapabilities?.().focusMode;
        if (Array.isArray(modes) && modes.includes("continuous") && typeof track.applyConstraints === "function") {
          Promise.resolve(track.applyConstraints({ advanced: [{ focusMode: "continuous" }] })).catch(() => {});
        }
      } catch (_) { /* Focus control unsupported; native camera remains available. */ }
      video.onloadedmetadata = video.onloadeddata = video.oncanplay = video.onplaying = () => updatePreviewReady(epoch);
      video.srcObject = stream;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (epoch !== cameraEpoch) return;
        stopTracks();
        message("กล้องหยุดแล้ว กดเปิดกล้องใหม่ หรือเลือกภาพจากคลังได้", "warning");
      });
      playPreview(epoch);
    } catch (error) {
      if (epoch !== cameraEpoch) return;
      stopTracks();
      message(errorMessage(error), "warning");
      browserHint.hidden = false;
    } finally {
      if (epoch === cameraEpoch) {
        opening = false;
        openButton.disabled = currentMode() === "manual";
      }
    }
  }
  async function usePhoto(file, source, selectedMode = currentMode()) {
    if (!file) return;
    const epoch = ++fileEpoch;
    closeCamera();
    if (selectedMode !== currentMode() || currentMode() === "manual") {
      message("เปลี่ยนวิธีบันทึกแล้ว กรุณาเพิ่มรูปในโหมดที่เลือกอีกครั้ง", "warning");
      return;
    }
    message(mode === "label" ? "กำลังเตรียมรูปฉลาก…" : "กำลังเตรียมรูปอาหาร…");
    try {
      if (typeof window.KindeeApp?.setPhotoFile !== "function") throw new Error("ระบบรับรูปยังโหลดไม่ครบ กรุณารีเฟรชหน้าแล้วลองใหม่");
      const accepted = await window.KindeeApp.setPhotoFile(file);
      if (epoch !== fileEpoch || selectedMode !== currentMode() || currentMode() === "manual" || accepted === false) return;
      if (accepted !== true) throw new Error("ยังยืนยันการรับรูปไม่ได้ กรุณาลองใหม่");
      message(mode === "label" ? "เพิ่มรูปฉลากแล้ว ตรวจความชัดและกรอกข้อมูลฉลากก่อนบันทึก" : "เพิ่มรูปอาหารแล้ว ตรวจรูปและระบุอาหารที่กินก่อนบันทึก", "success");
      window.dispatchEvent(new CustomEvent("kindee:photo-ready", { detail: { mode: selectedMode, source } }));
      window.showToast?.(mode === "label" ? "เพิ่มรูปฉลากแล้ว" : "เพิ่มรูปอาหารแล้ว");
    } catch (error) {
      if (epoch !== fileEpoch || selectedMode !== currentMode()) return;
      message(typeof error?.message === "string" ? error.message.slice(0, 240) : "เตรียมรูปไม่สำเร็จ ลองถ่ายใหม่หรือเลือกรูปอื่น", "error");
    }
  }
  async function capture() {
    if (!stream || !video.videoWidth || !video.videoHeight) {
      message("รอภาพจากกล้องให้พร้อมก่อนถ่ายค่ะ", "warning");
      return;
    }
    const epoch = cameraEpoch;
    const selectedMode = currentMode();
    shutter.disabled = true;
    try {
      const maxSide = selectedMode === "label" ? 2000 : 1600;
      const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const drawing = canvas.getContext("2d", { alpha: false });
      if (!drawing) throw new Error("ไม่สามารถเตรียมภาพจากกล้องได้");
      drawing.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("บันทึกภาพจากกล้องไม่สำเร็จ")), "image/jpeg", 0.86));
      if (epoch !== cameraEpoch || selectedMode !== currentMode()) return;
      const file = new File([blob], selectedMode === "label" ? "kindee-nutrition-label.jpg" : "kindee-food.jpg", { type: "image/jpeg", lastModified: Date.now() });
      await usePhoto(file, "camera", selectedMode);
    } catch (error) {
      if (epoch !== cameraEpoch) return;
      shutter.disabled = !(video.videoWidth && video.videoHeight);
      message(error?.message || "บันทึกภาพไม่สำเร็จ ลองใช้กล้องของเครื่องหรือเลือกจากคลัง", "error");
    }
  }
  function chooseFile(input) {
    if (currentMode() === "manual") return;
    closeCamera();
    input.dataset.selectedMode = currentMode();
    input.value = "";
    message(input === nativeInput ? "ถ่ายภาพด้วยกล้องของเครื่อง แล้วกลับมาดูรูปในแอป" : "เลือกภาพจากคลัง แล้วกลับมาดูรูปในแอป");
    try { input.click(); } catch { message("เปิดตัวเลือกรูปไม่ได้ ลองเปิดเว็บด้วย Chrome หรือ Safari แล้วกดใหม่", "warning"); }
  }
  function invalidateForNavigation() {
    fileEpoch += 1;
    closeCamera();
  }

  openButton.addEventListener("click", openCamera);
  nativeButton.addEventListener("click", () => chooseFile(nativeInput));
  galleryButton.addEventListener("click", () => chooseFile(galleryInput));
  nativeInput.addEventListener("change", () => usePhoto(nativeInput.files?.[0], "native", nativeInput.dataset.selectedMode || currentMode()));
  galleryInput.addEventListener("change", () => usePhoto(galleryInput.files?.[0], "gallery", galleryInput.dataset.selectedMode || currentMode()));
  [nativeInput, galleryInput].forEach((input) => input.addEventListener("cancel", () => message("ไม่ได้เพิ่มรูปใหม่ เลือกวิธีเพิ่มรูปอีกครั้งได้")));
  mount.querySelector("#closeCameraButton").addEventListener("click", () => { closeCamera({ focus: true }); message("ปิดกล้องแล้ว เลือกเปิดกล้องหรือเพิ่มรูปจากเครื่องได้"); });
  shutter.addEventListener("click", capture);
  resumeButton.addEventListener("click", () => playPreview(cameraEpoch));
  switchButton.addEventListener("click", () => { desiredFacing = desiredFacing === "environment" ? "user" : "environment"; openCamera(); });
  window.addEventListener("kindee:mode-change", (event) => { invalidateForNavigation(); updateMode(event.detail?.mode); message("เลือกวิธีเพิ่มรูปที่สะดวกได้เลย"); });
  window.addEventListener("kindee:record-loaded", (event) => { invalidateForNavigation(); updateMode(event.detail?.mode); message("เลือกภาพใหม่ได้เมื่ออยากแก้ไขรูปเดิม"); });
  window.addEventListener("kindee:routechange", (event) => { if (event.detail?.route !== "record") invalidateForNavigation(); });
  window.addEventListener("hashchange", () => { if (location.hash !== "#record") invalidateForNavigation(); });
  window.addEventListener("pagehide", invalidateForNavigation);
  document.addEventListener("visibilitychange", () => { if (document.hidden) closeCamera(); });
  window.addEventListener("kindee:ai-reset", () => closeCamera());
  window.addEventListener("kindee:meal-reset", invalidateForNavigation);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !panel.hidden) closeCamera({ focus: true }); });
  window.KindeeCamera = Object.freeze({ close: () => closeCamera(), isActive: () => Boolean(stream) });
  updateMode(mode);
})();
