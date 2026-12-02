/**
 * 웰페어고 AI 사진 편집 스튜디오 — 메인 컨트롤러
 * 100% 브라우저 로컬 처리 · 상업적 이용 가능 오픈소스(Apache-2.0 / MIT)
 */

import {
  STICKER_CATEGORIES,
  STICKERS,
  loadStickerImage,
} from "./stickers.js";
import {
  removeBackgroundAI,
  refineAlphaMask,
  detectFacesAndLandmarks,
  applyPortraitRetouchAI,
} from "./ai-engine.js";

const $ = (id) => document.getElementById(id);

const QUICK_COLORS = [
  "#0f172a", "#ffffff", "#ef4444", "#f97316", "#facc15",
  "#22c55e", "#06b6d4", "#1d4ed8", "#8b5cf6", "#ec4899",
];

const FILTER_PRESETS = [
  { id: "none", name: "원본", f: { brightness: 0, contrast: 0, saturate: 0, temp: 0, sharpen: 0, vignette: 0 }, css: "" },
  { id: "vivid", name: "선명하게", f: { brightness: 5, contrast: 18, saturate: 28, temp: 4, sharpen: 20, vignette: 0 }, css: "" },
  { id: "warm", name: "따뜻한 햇살", f: { brightness: 8, contrast: 6, saturate: 14, temp: 26, sharpen: 0, vignette: 10 }, css: "" },
  { id: "spring", name: "화사한 봄", f: { brightness: 14, contrast: -4, saturate: 18, temp: 10, sharpen: 0, vignette: 0 }, css: "" },
  { id: "cool", name: "청량 블루", f: { brightness: 4, contrast: 12, saturate: 8, temp: -24, sharpen: 10, vignette: 8 }, css: "" },
  { id: "film", name: "필름 감성", f: { brightness: 4, contrast: 14, saturate: -14, temp: 14, sharpen: 0, vignette: 28 }, css: "sepia(0.14)" },
  { id: "bw", name: "클래식 흑백", f: { brightness: 2, contrast: 22, saturate: -100, temp: 0, sharpen: 15, vignette: 18 }, css: "grayscale(1)" },
  { id: "sepia", name: "빈티지 세피아", f: { brightness: 0, contrast: 10, saturate: -30, temp: 22, sharpen: 0, vignette: 32 }, css: "sepia(0.55)" },
  { id: "dramatic", name: "고대비", f: { brightness: -4, contrast: 38, saturate: 10, temp: -4, sharpen: 25, vignette: 35 }, css: "" },
];

const state = {
  hasImage: false,
  width: 1200,
  height: 800,
  zoom: 1,
  tool: "move",
  prevToolBeforeSpace: null,

  // Canvases
  sourceCanvas: makeCanvas(1200, 800),
  retouchedCanvas: null,
  paintCanvas: makeCanvas(1200, 800),
  maskCanvas: null, // offscreen alpha mask when AI cutout is active

  // AI Cutout
  rawAlpha: null,
  cutoutFeather: 1,
  cutoutExpand: 0,
  bgSpec: { type: "transparent", value: "transparent", image: null },

  // Faces & Mosaic
  faces: [],
  mosaicStyle: "pixel",
  mosaicShape: "ellipse",
  mosaicStickerId: "smile",
  mosaicStrength: 18,
  mosaicPadding: 14,
  showFaceBoxes: true,
  activeTab: "cutout",
  addingManualFace: false,

  // Portrait Retouch
  retouch: {
    targetFaceId: "all",
    youth: 0,
    wrinkle: 0,
    nasolabial: 0,
    darkCircle: 0,
    smooth: 0,
    brighten: 0,
    lift: 0,
    vitality: 0,
  },

  // Filters
  filters: {
    preset: "none",
    brightness: 0,
    contrast: 0,
    saturate: 0,
    temp: 0,
    sharpen: 0,
    vignette: 0,
  },

  // Objects (Stickers + Text)
  objects: [],
  selectedObjId: null,
  layerVisibility: { base: true, paint: true, faces: true },

  // Paint tool options
  color: "#1d4ed8",
  fillColor: "#ffffff",
  fillEnable: false,
  size: 12,
  opacity: 100,
  shapeKind: "rect",
  dashed: false,
  tolerance: 32,
  fillTransparent: false,
  eraserMode: "transparent",
  mosaicBrushKind: "pixel",
  mosaicBrushStrength: 16,
  maskBrushMode: "restore",
  fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif",
  fontSize: 44,
  fontBold: true,
  fontItalic: false,
  textStroke: "#ffffff",
  textStrokeW: 4,
  textBg: false,

  // Interactive states
  cropRect: null,
  cropRatio: "free",
  selectionRect: null,
  compareMode: false,
  compareSplit: 0.5,

  // Pointer drag state
  pointer: null,

  // History
  history: [],
  historyIndex: -1,
};

const mainCanvas = $("psMainCanvas");
const mainCtx = mainCanvas.getContext("2d");
const overlayCanvas = $("psOverlayCanvas");
const overlayCtx = overlayCanvas.getContext("2d");

let toastTimer = null;
let retouchTimer = null;

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function cloneCanvas(src) {
  if (!src) return null;
  const c = makeCanvas(src.width, src.height);
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
}

function showToast(msg, duration = 2600) {
  const el = $("statusToast");
  el.textContent = msg;
  clearTimeout(toastTimer);
  if (duration > 0) {
    toastTimer = setTimeout(() => {
      if (el.textContent === msg) el.textContent = "";
    }, duration);
  }
}

function setBusy(busy, text = "AI 처리 중...") {
  $("busyOverlay").hidden = !busy;
  $("busyText").textContent = text;
}

// === History (Undo / Redo) ===
function pushHistory(label = "") {
  const snap = {
    label,
    width: state.width,
    height: state.height,
    sourceCanvas: cloneCanvas(state.sourceCanvas),
    paintCanvas: cloneCanvas(state.paintCanvas),
    maskCanvas: cloneCanvas(state.maskCanvas),
    rawAlpha: state.rawAlpha ? new Uint8ClampedArray(state.rawAlpha) : null,
    cutoutFeather: state.cutoutFeather,
    cutoutExpand: state.cutoutExpand,
    bgSpec: { ...state.bgSpec },
    faces: state.faces.map((f) => ({
      ...f,
      box: { ...f.box },
    })),
    retouch: { ...state.retouch },
    filters: { ...state.filters },
    objects: state.objects.map((o) => ({ ...o })),
    selectedObjId: state.selectedObjId,
  };
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snap);
  if (state.history.length > 20) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}

function restoreSnapshot(snap) {
  state.width = snap.width;
  state.height = snap.height;
  state.sourceCanvas = cloneCanvas(snap.sourceCanvas);
  state.paintCanvas = cloneCanvas(snap.paintCanvas);
  state.maskCanvas = cloneCanvas(snap.maskCanvas);
  state.rawAlpha = snap.rawAlpha ? new Uint8ClampedArray(snap.rawAlpha) : null;
  state.cutoutFeather = snap.cutoutFeather;
  state.cutoutExpand = snap.cutoutExpand;
  state.bgSpec = { ...snap.bgSpec };
  state.faces = snap.faces.map((f) => ({ ...f, box: { ...f.box } }));
  state.retouch = { ...snap.retouch };
  state.filters = { ...snap.filters };
  state.objects = snap.objects.map((o) => ({ ...o }));
  state.selectedObjId = snap.selectedObjId;
  state.retouchedCanvas = null;

  syncCanvasSize(false);
  recomputeRetouchImmediate();
  syncControlsFromState();
  renderFaceList();
  renderLayerList();
  renderAll();
  updateHistoryButtons();
}

function undo() {
  if (state.historyIndex <= 0) return;
  state.historyIndex -= 1;
  restoreSnapshot(state.history[state.historyIndex]);
  showToast("실행 취소했습니다.");
}

function redo() {
  if (state.historyIndex >= state.history.length - 1) return;
  state.historyIndex += 1;
  restoreSnapshot(state.history[state.historyIndex]);
  showToast("다시 실행했습니다.");
}

function updateHistoryButtons() {
  $("btnUndo").disabled = state.historyIndex <= 0;
  $("btnRedo").disabled = state.historyIndex >= state.history.length - 1;
}

// === Canvas Sizing & Zoom ===
function syncCanvasSize(fit = true) {
  mainCanvas.width = state.width;
  mainCanvas.height = state.height;
  overlayCanvas.width = state.width;
  overlayCanvas.height = state.height;
  $("canvasDimBadge").textContent = `${state.width} × ${state.height} px`;
  $("resizeW").value = state.width;
  $("resizeH").value = state.height;
  if (fit) fitZoom();
  else applyZoom();
}

function fitZoom() {
  const scroll = $("canvasScroll");
  const availW = Math.max(260, scroll.clientWidth - 64);
  const availH = Math.max(240, scroll.clientHeight - 64);
  const z = Math.min(1, availW / state.width, availH / state.height);
  state.zoom = Math.max(0.12, Math.min(4, Math.round(z * 100) / 100));
  applyZoom();
}

function applyZoom() {
  const w = Math.round(state.width * state.zoom);
  const h = Math.round(state.height * state.zoom);
  mainCanvas.style.width = `${w}px`;
  mainCanvas.style.height = `${h}px`;
  overlayCanvas.style.width = `${w}px`;
  overlayCanvas.style.height = `${h}px`;
  $("zoomLabel").textContent = `${Math.round(state.zoom * 100)}%`;
}

// === Document Loading ===
function loadImageElement(img, filename = "사진") {
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  // Cap extreme camera sizes nicely for smooth browser AI & paint speed while keeping high resolution
  const maxDim = 2400;
  if (Math.max(w, h) > maxDim) {
    const ratio = maxDim / Math.max(w, h);
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }
  state.hasImage = true;
  state.width = w;
  state.height = h;
  state.sourceCanvas = makeCanvas(w, h);
  state.sourceCanvas.getContext("2d").drawImage(img, 0, 0, w, h);
  state.retouchedCanvas = null;
  state.paintCanvas = makeCanvas(w, h);
  state.maskCanvas = null;
  state.rawAlpha = null;
  state.bgSpec = { type: "transparent", value: "transparent", image: null };
  state.faces = [];
  state.objects = [];
  state.selectedObjId = null;
  state.cropRect = null;
  state.selectionRect = null;
  state.compareMode = false;
  $("btnCompare").classList.remove("is-active");
  resetRetouchValues();
  resetFilterValues();

  $("emptyState").hidden = true;
  syncCanvasSize(true);
  renderFaceList();
  renderLayerList();
  syncControlsFromState();
  renderAll();
  state.history = [];
  state.historyIndex = -1;
  pushHistory("사진 열기");
  showToast(`${filename} (${w}×${h})을(를) 불러왔습니다.`);
}

function createBlankCanvas(w, h, bgType) {
  state.hasImage = true;
  state.width = w;
  state.height = h;
  state.sourceCanvas = makeCanvas(w, h);
  const ctx = state.sourceCanvas.getContext("2d");
  if (bgType !== "transparent") {
    ctx.fillStyle = bgType;
    ctx.fillRect(0, 0, w, h);
  }
  state.retouchedCanvas = null;
  state.paintCanvas = makeCanvas(w, h);
  state.maskCanvas = null;
  state.rawAlpha = null;
  state.bgSpec = { type: "transparent", value: "transparent", image: null };
  state.faces = [];
  state.objects = [];
  state.selectedObjId = null;
  state.cropRect = null;
  state.selectionRect = null;
  state.compareMode = false;
  resetRetouchValues();
  resetFilterValues();
  $("emptyState").hidden = true;
  syncCanvasSize(true);
  renderFaceList();
  renderLayerList();
  syncControlsFromState();
  renderAll();
  state.history = [];
  state.historyIndex = -1;
  pushHistory("새 그림판");
  setTool("brush");
  showToast(`새 그림판(${w}×${h})을 만들었습니다.`);
}

function openFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    showToast("이미지 파일(JPG, PNG, WebP 등)만 열 수 있습니다.");
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    loadImageElement(img, file.name);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showToast("이미지를 읽는 중 오류가 발생했습니다.");
  };
  img.src = url;
}

function loadSamplePhoto() {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => loadImageElement(img, "샘플 단체 사진");
  img.onerror = () => showToast("샘플 사진을 불러오지 못했습니다.");
  img.src = "/static/workspace/photo/sample-group.jpg";
}

// === Compositing Pipeline ===
function buildCssFilterString() {
  const f = state.filters;
  const presetObj = FILTER_PRESETS.find((p) => p.id === f.preset);
  const parts = [];
  const br = 100 + f.brightness;
  const ct = 100 + f.contrast;
  const st = 100 + f.saturate;
  if (br !== 100) parts.push(`brightness(${Math.max(10, br)}%)`);
  if (ct !== 100) parts.push(`contrast(${Math.max(10, ct)}%)`);
  if (st !== 100) parts.push(`saturate(${Math.max(0, st)}%)`);
  if (presetObj && presetObj.css) parts.push(presetObj.css);
  return parts.join(" ") || "none";
}

function drawBackgroundFill(ctx, w, h) {
  const bg = state.bgSpec;
  if (!bg || bg.type === "transparent") return;
  if (bg.type === "color") {
    ctx.fillStyle = bg.value;
    ctx.fillRect(0, 0, w, h);
  } else if (bg.type === "gradient") {
    const m = bg.value.match(/#[0-9a-fA-F]{3,8}/g);
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, m?.[0] || "#0ea5e9");
    grad.addColorStop(1, m?.[1] || "#2563eb");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (bg.type === "image" && bg.image) {
    // Cover fit
    const ir = bg.image.width / bg.image.height;
    const cr = w / h;
    let dw = w,
      dh = h,
      dx = 0,
      dy = 0;
    if (ir > cr) {
      dw = h * ir;
      dx = (w - dw) / 2;
    } else {
      dh = w / ir;
      dy = (h - dh) / 2;
    }
    ctx.drawImage(bg.image, dx, dy, dw, dh);
  }
}

function applyTemperatureAndSharpen(ctx, w, h) {
  const temp = state.filters.temp;
  const sharpen = state.filters.sharpen;
  const vignette = state.filters.vignette;

  if (temp !== 0) {
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle =
      temp > 0
        ? `rgba(255, 168, 76, ${Math.min(0.5, (temp / 60) * 0.42)})`
        : `rgba(76, 165, 255, ${Math.min(0.5, (-temp / 60) * 0.42)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (sharpen > 0) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const copy = new Uint8ClampedArray(d);
    const amt = (sharpen / 100) * 0.85;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = (row + x) * 4;
        if (copy[i + 3] === 0) continue;
        for (let c = 0; c < 3; c++) {
          const avg =
            (copy[i - 4 + c] + copy[i + 4 + c] + copy[i - w * 4 + c] + copy[i + w * 4 + c]) * 0.25;
          const v = copy[i + c] + (copy[i + c] - avg) * amt;
          d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  if (vignette > 0) {
    const cx = w / 2;
    const cy = h / 2;
    const rOuter = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, rOuter * 0.35, cx, cy, rOuter);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${(vignette / 100) * 0.72})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}

function getPaddedFaceBox(face) {
  const pad = state.mosaicPadding / 100;
  const dx = face.box.w * pad;
  const dy = face.box.h * pad;
  return {
    x: face.box.x - dx,
    y: face.box.y - dy,
    w: Math.max(12, face.box.w + dx * 2),
    h: Math.max(12, face.box.h + dy * 2),
  };
}

function drawFaceMosaics(ctx, w, h) {
  if (!state.layerVisibility.faces) return;
  const activeFaces = state.faces.filter((f) => f.masked);
  if (!activeFaces.length) return;

  // Snapshot current pixels before applying face mosaic/blur so blocks read clean source
  const snap = makeCanvas(w, h);
  snap.getContext("2d").drawImage(ctx.canvas, 0, 0);

  for (const face of activeFaces) {
    const b = getPaddedFaceBox(face);
    const style = face.style || state.mosaicStyle;
    const shape = state.mosaicShape;

    ctx.save();
    ctx.beginPath();
    if (shape === "ellipse") {
      ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
    } else {
      ctx.rect(b.x, b.y, b.w, b.h);
    }
    ctx.clip();

    if (style === "pixel") {
      const block = Math.max(4, Math.round((state.mosaicStrength / 100) * Math.max(48, Math.min(b.w, b.h) * 0.65)));
      const sw = Math.max(2, Math.round(b.w / block));
      const sh = Math.max(2, Math.round(b.h / block));
      const tiny = makeCanvas(sw, sh);
      const tctx = tiny.getContext("2d");
      tctx.drawImage(snap, b.x, b.y, b.w, b.h, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, sw, sh, b.x, b.y, b.w, b.h);
      ctx.imageSmoothingEnabled = true;
    } else if (style === "blur") {
      const blurPx = Math.max(4, Math.round(state.mosaicStrength * 0.9));
      ctx.filter = `blur(${blurPx}px)`;
      ctx.drawImage(snap, b.x - blurPx, b.y - blurPx, b.w + blurPx * 2, b.h + blurPx * 2, b.x - blurPx, b.y - blurPx, b.w + blurPx * 2, b.h + blurPx * 2);
      ctx.filter = "none";
    } else if (style === "solid") {
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(b.x, b.y, b.w, b.h);
    } else if (style === "sticker") {
      const sid = face.stickerId || state.mosaicStickerId || "smile";
      const st = STICKERS.find((s) => s.id === sid) || STICKERS[0];
      if (st) {
        const cached = faceStickerImages.get(st.id);
        if (cached) {
          ctx.restore();
          ctx.save();
          ctx.drawImage(cached, b.x - b.w * 0.06, b.y - b.h * 0.06, b.w * 1.12, b.h * 1.12);
        } else {
          loadStickerImage(st).then((img) => {
            faceStickerImages.set(st.id, img);
            renderAll();
          });
        }
      }
    }
    ctx.restore();
  }
}

const faceStickerImages = new Map();
const objectImages = new Map();

function measureTextObject(ctx, obj) {
  ctx.save();
  ctx.font = `${obj.italic ? "italic " : ""}${obj.bold ? "700 " : "400 "}${obj.fontSize}px ${obj.fontFamily}`;
  const lines = (obj.text || "텍스트").split("\n");
  const lineH = obj.fontSize * 1.24;
  let maxW = 60;
  for (const line of lines) {
    maxW = Math.max(maxW, ctx.measureText(line).width);
  }
  ctx.restore();
  const padX = obj.bgEnabled ? obj.fontSize * 0.45 : 14;
  const padY = obj.bgEnabled ? obj.fontSize * 0.28 : 10;
  return {
    lines,
    lineH,
    w: maxW + padX * 2,
    h: lines.length * lineH + padY * 2,
    padX,
    padY,
  };
}

function drawObjects(ctx) {
  for (const obj of state.objects) {
    if (!obj.visible) continue;
    ctx.save();
    ctx.globalAlpha = (obj.opacity ?? 100) / 100;

    if (obj.type === "sticker") {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      ctx.translate(cx, cy);
      ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
      if (obj.flipH) ctx.scale(-1, 1);
      const img = objectImages.get(obj.src);
      if (img) {
        ctx.drawImage(img, -obj.w / 2, -obj.h / 2, obj.w, obj.h);
      } else {
        loadStickerImage(obj.src).then((loaded) => {
          objectImages.set(obj.src, loaded);
          renderAll();
        });
      }
    } else if (obj.type === "text") {
      const m = measureTextObject(ctx, obj);
      obj.w = m.w;
      obj.h = m.h;
      const cx = obj.x + m.w / 2;
      const cy = obj.y + m.h / 2;
      ctx.translate(cx, cy);
      ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);

      if (obj.bgEnabled) {
        ctx.fillStyle = obj.bgColor || "rgba(15, 23, 42, 0.78)";
        roundRectPath(ctx, -m.w / 2, -m.h / 2, m.w, m.h, Math.min(18, obj.fontSize * 0.3));
        ctx.fill();
      }

      ctx.font = `${obj.italic ? "italic " : ""}${obj.bold ? "700 " : "400 "}${obj.fontSize}px ${obj.fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const startY = -((m.lines.length - 1) * m.lineH) / 2;
      m.lines.forEach((line, idx) => {
        const ly = startY + idx * m.lineH;
        if ((obj.strokeWidth || 0) > 0) {
          ctx.lineJoin = "round";
          ctx.lineWidth = obj.strokeWidth;
          ctx.strokeStyle = obj.strokeColor || "#ffffff";
          ctx.strokeText(line, 0, ly);
        }
        ctx.fillStyle = obj.color || "#0f172a";
        ctx.fillText(line, 0, ly);
      });
    }
    ctx.restore();
  }
}

function renderCompositeTo(targetCtx, w, h) {
  targetCtx.clearRect(0, 0, w, h);
  drawBackgroundFill(targetCtx, w, h);

  // Base image (retouched if active) with optional AI cutout mask & color filters
  if (state.layerVisibility.base) {
    const baseSrc = state.retouchedCanvas || state.sourceCanvas;
    const temp = makeCanvas(w, h);
    const tctx = temp.getContext("2d");
    tctx.filter = buildCssFilterString();
    tctx.drawImage(baseSrc, 0, 0, w, h);
    tctx.filter = "none";
    applyTemperatureAndSharpen(tctx, w, h);

    if (state.maskCanvas) {
      tctx.globalCompositeOperation = "destination-in";
      tctx.drawImage(state.maskCanvas, 0, 0, w, h);
      tctx.globalCompositeOperation = "source-over";
    }
    targetCtx.drawImage(temp, 0, 0);
  }

  // Paint layer (brush, shapes, flood fill, manual mosaic, manual heal)
  if (state.layerVisibility.paint) {
    targetCtx.drawImage(state.paintCanvas, 0, 0, w, h);
  }

  // Face mosaics
  drawFaceMosaics(targetCtx, w, h);

  // Stickers & Texts
  drawObjects(targetCtx);
}

function renderAll() {
  const w = state.width;
  const h = state.height;
  renderCompositeTo(mainCtx, w, h);

  // Before/After split comparison view
  if (state.compareMode && state.hasImage) {
    const splitX = Math.round(w * state.compareSplit);
    mainCtx.save();
    mainCtx.beginPath();
    mainCtx.rect(0, 0, splitX, h);
    mainCtx.clip();
    mainCtx.clearRect(0, 0, splitX, h);
    mainCtx.drawImage(state.sourceCanvas, 0, 0, w, h);
    mainCtx.restore();
  }

  renderOverlay();
}

function renderOverlay() {
  const w = state.width;
  const h = state.height;
  overlayCtx.clearRect(0, 0, w, h);
  const invZ = 1 / state.zoom;

  // 1) Before/After comparison divider
  if (state.compareMode && state.hasImage) {
    const sx = Math.round(w * state.compareSplit);
    overlayCtx.save();
    overlayCtx.strokeStyle = "#ffffff";
    overlayCtx.lineWidth = 2.5 * invZ;
    overlayCtx.beginPath();
    overlayCtx.moveTo(sx, 0);
    overlayCtx.lineTo(sx, h);
    overlayCtx.stroke();

    overlayCtx.fillStyle = "#1d4ed8";
    overlayCtx.beginPath();
    overlayCtx.arc(sx, h / 2, 16 * invZ, 0, Math.PI * 2);
    overlayCtx.fill();
    overlayCtx.strokeStyle = "#fff";
    overlayCtx.lineWidth = 2 * invZ;
    overlayCtx.stroke();

    overlayCtx.font = `700 ${Math.round(13 * invZ)}px "Malgun Gothic", sans-serif`;
    drawTag(overlayCtx, 12 * invZ, 12 * invZ, "원본", "rgba(15,23,42,0.78)", invZ);
    drawTag(overlayCtx, sx + 12 * invZ, 12 * invZ, "편집본", "rgba(29,78,216,0.88)", invZ);
    overlayCtx.restore();
    return;
  }

  // 2) Face guide boxes (shown on 얼굴 모자이크 tab so users can click to toggle per person!)
  if (
    state.showFaceBoxes &&
    (state.activeTab === "mosaic" || state.addingManualFace) &&
    state.faces.length > 0 &&
    state.tool !== "crop"
  ) {
    for (const face of state.faces) {
      const b = getPaddedFaceBox(face);
      overlayCtx.save();
      overlayCtx.strokeStyle = face.masked ? "#2563eb" : "#10b981";
      overlayCtx.lineWidth = 2.2 * invZ;
      overlayCtx.setLineDash(face.masked ? [] : [6 * invZ, 4 * invZ]);
      if (state.mosaicShape === "ellipse") {
        overlayCtx.beginPath();
        overlayCtx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
        overlayCtx.stroke();
      } else {
        overlayCtx.strokeRect(b.x, b.y, b.w, b.h);
      }
      overlayCtx.setLineDash([]);
      const badge = `${face.index}${face.masked ? " 모자이크" : ""}`;
      drawTag(
        overlayCtx,
        b.x,
        Math.max(4 * invZ, b.y - 24 * invZ),
        badge,
        face.masked ? "#1d4ed8" : "#059669",
        invZ
      );
      overlayCtx.restore();
    }
  }

  // 3) Selected Sticker / Text transform handles
  if (state.selectedObjId && (state.tool === "move" || state.tool === "text")) {
    const obj = state.objects.find((o) => o.id === state.selectedObjId);
    if (obj && obj.visible) {
      overlayCtx.save();
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      overlayCtx.translate(cx, cy);
      overlayCtx.rotate(((obj.rotation || 0) * Math.PI) / 180);
      overlayCtx.strokeStyle = "#2563eb";
      overlayCtx.lineWidth = 2 * invZ;
      overlayCtx.strokeRect(-obj.w / 2, -obj.h / 2, obj.w, obj.h);

      // Corner resize handles
      const hs = 6 * invZ;
      overlayCtx.fillStyle = "#ffffff";
      for (const [hx, hy] of [
        [-obj.w / 2, -obj.h / 2],
        [obj.w / 2, -obj.h / 2],
        [obj.w / 2, obj.h / 2],
        [-obj.w / 2, obj.h / 2],
      ]) {
        overlayCtx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2);
        overlayCtx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2);
      }
      // Rotation handle above top edge
      const rotY = -obj.h / 2 - 24 * invZ;
      overlayCtx.beginPath();
      overlayCtx.moveTo(0, -obj.h / 2);
      overlayCtx.lineTo(0, rotY);
      overlayCtx.stroke();
      overlayCtx.beginPath();
      overlayCtx.arc(0, rotY, 7 * invZ, 0, Math.PI * 2);
      overlayCtx.fillStyle = "#2563eb";
      overlayCtx.fill();
      overlayCtx.strokeStyle = "#ffffff";
      overlayCtx.stroke();
      overlayCtx.restore();
    }
  }

  // 4) Marquee selection box
  if (state.selectionRect) {
    const r = normalizeRect(state.selectionRect);
    overlayCtx.save();
    overlayCtx.strokeStyle = "#ffffff";
    overlayCtx.lineWidth = 2 * invZ;
    overlayCtx.strokeRect(r.x, r.y, r.w, r.h);
    overlayCtx.strokeStyle = "#1d4ed8";
    overlayCtx.setLineDash([6 * invZ, 4 * invZ]);
    overlayCtx.strokeRect(r.x, r.y, r.w, r.h);
    overlayCtx.restore();
  }

  // 5) Interactive Crop Overlay
  if (state.tool === "crop" && state.cropRect) {
    const r = normalizeRect(state.cropRect);
    overlayCtx.save();
    overlayCtx.fillStyle = "rgba(15, 23, 42, 0.56)";
    overlayCtx.beginPath();
    overlayCtx.rect(0, 0, w, h);
    overlayCtx.rect(r.x, r.y, r.w, r.h);
    overlayCtx.fill("evenodd");

    overlayCtx.strokeStyle = "#ffffff";
    overlayCtx.lineWidth = 2 * invZ;
    overlayCtx.strokeRect(r.x, r.y, r.w, r.h);

    // Rule-of-thirds grid
    overlayCtx.strokeStyle = "rgba(255,255,255,0.45)";
    overlayCtx.lineWidth = 1 * invZ;
    for (let k = 1; k <= 2; k++) {
      overlayCtx.beginPath();
      overlayCtx.moveTo(r.x + (r.w * k) / 3, r.y);
      overlayCtx.lineTo(r.x + (r.w * k) / 3, r.y + r.h);
      overlayCtx.moveTo(r.x, r.y + (r.h * k) / 3);
      overlayCtx.lineTo(r.x + r.w, r.y + (r.h * k) / 3);
      overlayCtx.stroke();
    }
    // Crop handles
    const hs = 6 * invZ;
    overlayCtx.fillStyle = "#2563eb";
    overlayCtx.strokeStyle = "#fff";
    for (const [hx, hy] of [
      [r.x, r.y],
      [r.x + r.w, r.y],
      [r.x + r.w, r.y + r.h],
      [r.x, r.y + r.h],
    ]) {
      overlayCtx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2);
      overlayCtx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2);
    }
    overlayCtx.restore();
  }

  // 6) Live Shape Preview while dragging
  if (state.pointer && state.pointer.mode === "shape") {
    drawShape(overlayCtx, state.pointer.startX, state.pointer.startY, state.pointer.curX, state.pointer.curY);
  }
  if (state.pointer && state.pointer.mode === "manual-face") {
    const r = normalizeRect({
      x: state.pointer.startX,
      y: state.pointer.startY,
      w: state.pointer.curX - state.pointer.startX,
      h: state.pointer.curY - state.pointer.startY,
    });
    overlayCtx.save();
    overlayCtx.strokeStyle = "#2563eb";
    overlayCtx.lineWidth = 2.5 * invZ;
    overlayCtx.setLineDash([5 * invZ, 4 * invZ]);
    overlayCtx.strokeRect(r.x, r.y, r.w, r.h);
    overlayCtx.restore();
  }
}

function drawTag(ctx, x, y, text, bg, invZ) {
  ctx.save();
  const fs = Math.max(11, Math.round(12 * invZ));
  ctx.font = `700 ${fs}px "Malgun Gothic", sans-serif`;
  const tw = ctx.measureText(text).width;
  const padX = 7 * invZ;
  const th = fs + 8 * invZ;
  ctx.fillStyle = bg;
  roundRectPath(ctx, x, y, tw + padX * 2, th, 5 * invZ);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + th / 2 + 0.5 * invZ);
  ctx.restore();
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function normalizeRect(r) {
  return {
    x: r.w < 0 ? r.x + r.w : r.x,
    y: r.h < 0 ? r.y + r.h : r.y,
    w: Math.abs(r.w),
    h: Math.abs(r.h),
  };
}

// === Shape Drawing ===
function drawShape(ctx, x1, y1, x2, y2) {
  ctx.save();
  ctx.globalAlpha = state.opacity / 100;
  ctx.strokeStyle = state.color;
  ctx.fillStyle = state.fillColor;
  ctx.lineWidth = Math.max(1, state.size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (state.dashed) ctx.setLineDash([state.size * 2.2, state.size * 1.6]);

  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  const kind = state.shapeKind;

  ctx.beginPath();
  if (kind === "line") {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
    return;
  } else if (kind === "arrow") {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(14, state.size * 3.2);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
    ctx.restore();
    return;
  } else if (kind === "rect") {
    ctx.rect(x, y, w, h);
  } else if (kind === "roundrect") {
    roundRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.18);
  } else if (kind === "ellipse") {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (kind === "triangle") {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (kind === "star") {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? 1 : 0.45;
      const px = cx + Math.cos(a) * rx * rr;
      const py = cy + Math.sin(a) * ry * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (kind === "heart") {
    ctx.moveTo(x + w / 2, y + h);
    ctx.bezierCurveTo(x - w * 0.1, y + h * 0.62, x + w * 0.05, y + h * 0.05, x + w / 2, y + h * 0.32);
    ctx.bezierCurveTo(x + w * 0.95, y + h * 0.05, x + w * 1.1, y + h * 0.62, x + w / 2, y + h);
    ctx.closePath();
  } else if (kind === "bubble") {
    const r = Math.min(w, h) * 0.18;
    const bh = h * 0.8;
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + bh - r);
    ctx.quadraticCurveTo(x + w, y + bh, x + w - r, y + bh);
    ctx.lineTo(x + w * 0.36, y + bh);
    ctx.lineTo(x + w * 0.18, y + h);
    ctx.lineTo(x + w * 0.22, y + bh);
    ctx.lineTo(x + r, y + bh);
    ctx.quadraticCurveTo(x, y + bh, x, y + bh - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  if (state.fillEnable) ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// === Flood Fill (Paint Bucket) ===
function hexToRgba(hex, alpha = 255) {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16) || 0,
    parseInt(h.slice(2, 4), 16) || 0,
    parseInt(h.slice(4, 6), 16) || 0,
    alpha,
  ];
}

function floodFillAt(px, py) {
  const w = state.width;
  const h = state.height;
  const sx = Math.floor(px);
  const sy = Math.floor(py);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;

  // Read composite pixels for color boundary detection
  const comp = mainCtx.getImageData(0, 0, w, h).data;
  const startIdx = (sy * w + sx) * 4;
  const sr = comp[startIdx];
  const sg = comp[startIdx + 1];
  const sb = comp[startIdx + 2];
  const sa = comp[startIdx + 3];

  const fillRgba = state.fillTransparent
    ? [0, 0, 0, 0]
    : hexToRgba(state.color, Math.round((state.opacity / 100) * 255));

  if (
    !state.fillTransparent &&
    Math.abs(sr - fillRgba[0]) < 3 &&
    Math.abs(sg - fillRgba[1]) < 3 &&
    Math.abs(sb - fillRgba[2]) < 3 &&
    Math.abs(sa - fillRgba[3]) < 3
  ) {
    return;
  }

  const tol = state.tolerance * 1.8;
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  stack[sp++] = sy * w + sx;
  visited[sy * w + sx] = 1;

  const targetCanvas = state.fillTransparent ? state.sourceCanvas : state.paintCanvas;
  const tctx = targetCanvas.getContext("2d");
  const imgData = tctx.getImageData(0, 0, w, h);
  const dst = imgData.data;

  // Also clear paint canvas if filling transparent
  let paintImg = null;
  if (state.fillTransparent) {
    paintImg = state.paintCanvas.getContext("2d").getImageData(0, 0, w, h);
  }

  while (sp > 0) {
    const idx = stack[--sp];
    const p = idx * 4;
    if (state.fillTransparent) {
      dst[p + 3] = 0;
      paintImg.data[p + 3] = 0;
    } else {
      dst[p] = fillRgba[0];
      dst[p + 1] = fillRgba[1];
      dst[p + 2] = fillRgba[2];
      dst[p + 3] = fillRgba[3];
    }

    const x = idx % w;
    const y = (idx - x) / w;
    const neighbors = [];
    if (x > 0) neighbors.push(idx - 1);
    if (x < w - 1) neighbors.push(idx + 1);
    if (y > 0) neighbors.push(idx - w);
    if (y < h - 1) neighbors.push(idx + w);

    for (const ni of neighbors) {
      if (visited[ni]) continue;
      const np = ni * 4;
      const diff =
        Math.abs(comp[np] - sr) +
        Math.abs(comp[np + 1] - sg) +
        Math.abs(comp[np + 2] - sb) +
        Math.abs(comp[np + 3] - sa);
      if (diff <= tol) {
        visited[ni] = 1;
        stack[sp++] = ni;
      }
    }
  }

  tctx.putImageData(imgData, 0, 0);
  if (paintImg) {
    state.paintCanvas.getContext("2d").putImageData(paintImg, 0, 0);
    state.retouchedCanvas = null;
  }
  pushHistory("페인트 채우기");
  renderAll();
}

// === Manual Mosaic Brush & Spot/Wrinkle Healing Brush ===
function dabMosaicBrush(x, y) {
  const radius = Math.max(8, state.size * 1.4);
  const bx = Math.max(0, Math.floor(x - radius));
  const by = Math.max(0, Math.floor(y - radius));
  const bw = Math.min(state.width - bx, Math.ceil(radius * 2));
  const bh = Math.min(state.height - by, Math.ceil(radius * 2));
  if (bw <= 2 || bh <= 2) return;

  const pctx = state.paintCanvas.getContext("2d");
  pctx.save();
  pctx.beginPath();
  pctx.arc(x, y, radius, 0, Math.PI * 2);
  pctx.clip();

  if (state.mosaicBrushKind === "blur") {
    const blur = Math.max(4, Math.round(state.mosaicBrushStrength * 0.7));
    pctx.filter = `blur(${blur}px)`;
    pctx.drawImage(mainCanvas, bx, by, bw, bh, bx, by, bw, bh);
    pctx.filter = "none";
  } else {
    const block = Math.max(4, Math.round(state.mosaicBrushStrength * 0.75));
    const sw = Math.max(2, Math.round(bw / block));
    const sh = Math.max(2, Math.round(bh / block));
    const tiny = makeCanvas(sw, sh);
    tiny.getContext("2d").drawImage(mainCanvas, bx, by, bw, bh, 0, 0, sw, sh);
    pctx.imageSmoothingEnabled = false;
    pctx.drawImage(tiny, 0, 0, sw, sh, bx, by, bw, bh);
    pctx.imageSmoothingEnabled = true;
  }
  pctx.restore();
}

function dabHealBrush(x, y) {
  const radius = Math.max(8, state.size * 1.25);
  const bx = Math.max(0, Math.floor(x - radius));
  const by = Math.max(0, Math.floor(y - radius));
  const bw = Math.min(state.width - bx, Math.ceil(radius * 2));
  const bh = Math.min(state.height - by, Math.ceil(radius * 2));
  if (bw <= 4 || bh <= 4) return;

  // Soft radial edge-smoothed dab that gently fills fine wrinkles & skin blemishes
  const sample = makeCanvas(bw, bh);
  const sctx = sample.getContext("2d");
  sctx.filter = `blur(${Math.max(2, Math.round(radius * 0.28))}px)`;
  sctx.drawImage(mainCanvas, bx, by, bw, bh, 0, 0, bw, bh);
  sctx.filter = "none";

  // Radial soft alpha feather so strokes blend invisibly
  const mask = makeCanvas(bw, bh);
  const mctx = mask.getContext("2d");
  const grad = mctx.createRadialGradient(x - bx, y - by, radius * 0.15, x - bx, y - by, radius);
  grad.addColorStop(0, "rgba(255,255,255,0.68)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  mctx.fillStyle = grad;
  mctx.fillRect(0, 0, bw, bh);

  sctx.globalCompositeOperation = "destination-in";
  sctx.drawImage(mask, 0, 0);

  const pctx = state.paintCanvas.getContext("2d");
  pctx.drawImage(sample, bx, by);
}

// === Manual Cutout Refine Brush ===
function dabMaskBrush(x, y) {
  if (!state.maskCanvas) return;
  const mctx = state.maskCanvas.getContext("2d");
  const r = Math.max(4, state.size);
  mctx.save();
  if (state.maskBrushMode === "restore") {
    mctx.globalCompositeOperation = "source-over";
    mctx.fillStyle = "#ffffff";
  } else {
    mctx.globalCompositeOperation = "destination-out";
    mctx.fillStyle = "#000000";
  }
  mctx.beginPath();
  mctx.arc(x, y, r, 0, Math.PI * 2);
  mctx.fill();
  mctx.restore();
}

// === Tool Switching ===
function setTool(toolName) {
  state.tool = toolName;
  state.addingManualFace = false;
  document.querySelectorAll(".ps-tool").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.tool === toolName);
  });

  $("shapeOptions").hidden = toolName !== "shape";
  $("fillOptions").hidden = toolName !== "fill";
  $("eraserOptions").hidden = toolName !== "eraser";
  $("textOptions").hidden = toolName !== "text";
  $("cropOptions").hidden = toolName !== "crop";
  $("selectRectOptions").hidden = toolName !== "select-rect";
  $("mosaicBrushOptions").hidden = toolName !== "mosaic-brush";
  $("maskBrushOptions").hidden = toolName !== "mask-brush";

  if (toolName === "crop" && !state.cropRect) {
    state.cropRect = {
      x: Math.round(state.width * 0.08),
      y: Math.round(state.height * 0.08),
      w: Math.round(state.width * 0.84),
      h: Math.round(state.height * 0.84),
    };
  }
  if (toolName !== "crop") state.cropRect = null;
  if (toolName !== "select-rect") state.selectionRect = null;

  const cursorMap = {
    move: "default",
    pan: "grab",
    eyedropper: "crosshair",
    fill: "crosshair",
    crop: "crosshair",
    "select-rect": "crosshair",
    text: "text",
  };
  overlayCanvas.style.cursor = cursorMap[toolName] || "crosshair";
  renderOverlay();
}

// === Canvas Coordinates & Hit Testing ===
function getCanvasPoint(e) {
  const rect = overlayCanvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * state.width,
    y: ((e.clientY - rect.top) / rect.height) * state.height,
  };
}

function hitTestObject(x, y) {
  for (let i = state.objects.length - 1; i >= 0; i--) {
    const obj = state.objects[i];
    if (!obj.visible) continue;
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    const rad = -((obj.rotation || 0) * Math.PI) / 180;
    const dx = x - cx;
    const dy = y - cy;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    const invZ = 1 / state.zoom;

    // Check rotation handle if already selected
    if (obj.id === state.selectedObjId) {
      const rotDist = Math.hypot(lx, ly - (-obj.h / 2 - 24 * invZ));
      if (rotDist <= 14 * invZ) return { obj, handle: "rotate" };
      // Corner resize handles
      for (const [name, hx, hy] of [
        ["nw", -obj.w / 2, -obj.h / 2],
        ["ne", obj.w / 2, -obj.h / 2],
        ["se", obj.w / 2, obj.h / 2],
        ["sw", -obj.w / 2, obj.h / 2],
      ]) {
        if (Math.hypot(lx - hx, ly - hy) <= 13 * invZ) {
          return { obj, handle: name };
        }
      }
    }
    if (Math.abs(lx) <= obj.w / 2 && Math.abs(ly) <= obj.h / 2) {
      return { obj, handle: "move" };
    }
  }
  return null;
}

function hitTestFace(x, y) {
  if (!state.showFaceBoxes) return null;
  for (let i = state.faces.length - 1; i >= 0; i--) {
    const face = state.faces[i];
    const b = getPaddedFaceBox(face);
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      return face;
    }
  }
  return null;
}

// === Pointer Interaction on Canvas ===
overlayCanvas.addEventListener("pointerdown", (e) => {
  if (!state.hasImage) return;
  overlayCanvas.setPointerCapture(e.pointerId);
  const pt = getCanvasPoint(e);

  // Compare divider drag
  if (state.compareMode) {
    state.pointer = { mode: "compare" };
    state.compareSplit = Math.max(0.02, Math.min(0.98, pt.x / state.width));
    renderAll();
    return;
  }

  // Pan tool
  if (state.tool === "pan") {
    const sc = $("canvasScroll");
    state.pointer = { mode: "pan", clientX: e.clientX, clientY: e.clientY, sl: sc.scrollLeft, st: sc.scrollTop };
    overlayCanvas.style.cursor = "grabbing";
    return;
  }

  // Manual face mosaic box add mode
  if (state.addingManualFace) {
    state.pointer = { mode: "manual-face", startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
    return;
  }

  // Eyedropper
  if (state.tool === "eyedropper") {
    const px = Math.max(0, Math.min(state.width - 1, Math.floor(pt.x)));
    const py = Math.max(0, Math.min(state.height - 1, Math.floor(pt.y)));
    const d = mainCtx.getImageData(px, py, 1, 1).data;
    const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    state.color = hex;
    $("optColor").value = hex;
    showToast(`추출한 색상: ${hex.toUpperCase()}`);
    return;
  }

  // Paint Bucket Flood Fill
  if (state.tool === "fill") {
    floodFillAt(pt.x, pt.y);
    return;
  }

  // Text Tool
  if (state.tool === "text") {
    const hit = hitTestObject(pt.x, pt.y);
    if (hit && hit.obj.type === "text") {
      selectObject(hit.obj.id);
      state.pointer = {
        mode: "obj",
        handle: hit.handle,
        obj: hit.obj,
        startX: pt.x,
        startY: pt.y,
        orig: { ...hit.obj },
      };
      return;
    }
    const content = window.prompt("추가할 한글 텍스트를 입력하세요:", "웰페어고 안내");
    if (content && content.trim()) {
      addTextObject(content.trim(), pt.x, pt.y);
    }
    return;
  }

  // Crop Tool
  if (state.tool === "crop" && state.cropRect) {
    const r = normalizeRect(state.cropRect);
    const invZ = 1 / state.zoom;
    let handle = "new";
    for (const [hname, hx, hy] of [
      ["nw", r.x, r.y],
      ["ne", r.x + r.w, r.y],
      ["se", r.x + r.w, r.y + r.h],
      ["sw", r.x, r.y + r.h],
    ]) {
      if (Math.hypot(pt.x - hx, pt.y - hy) <= 16 * invZ) {
        handle = hname;
        break;
      }
    }
    if (handle === "new" && pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
      handle = "move";
    }
    state.pointer = { mode: "crop", handle, startX: pt.x, startY: pt.y, orig: { ...r } };
    return;
  }

  // Marquee Select Tool
  if (state.tool === "select-rect") {
    state.selectionRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
    state.pointer = { mode: "select-rect", startX: pt.x, startY: pt.y };
    renderOverlay();
    return;
  }

  // Move / Select Tool (checks vector objects first, then clickable face mosaic toggle!)
  if (state.tool === "move") {
    const hit = hitTestObject(pt.x, pt.y);
    if (hit) {
      selectObject(hit.obj.id);
      state.pointer = {
        mode: "obj",
        handle: hit.handle,
        obj: hit.obj,
        startX: pt.x,
        startY: pt.y,
        orig: { ...hit.obj },
      };
      renderOverlay();
      return;
    }

    const face = hitTestFace(pt.x, pt.y);
    if (face) {
      state.pointer = {
        mode: "face-click-or-drag",
        face,
        startX: pt.x,
        startY: pt.y,
        origBox: { ...face.box },
        moved: false,
      };
      return;
    }

    selectObject(null);
    renderOverlay();
    return;
  }

  // Shape Tool
  if (state.tool === "shape") {
    state.pointer = { mode: "shape", startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
    return;
  }

  // Freehand Paint / Brush / Eraser / Spray / Mosaic Brush / Heal Brush / Mask Brush
  if (["pencil", "brush", "highlighter", "spray", "eraser", "mosaic-brush", "heal-brush", "mask-brush"].includes(state.tool)) {
    state.pointer = { mode: "draw", lastX: pt.x, lastY: pt.y };
    applyDrawStep(pt.x, pt.y, pt.x, pt.y, true);
    renderAll();
  }
});

overlayCanvas.addEventListener("pointermove", (e) => {
  if (!state.pointer) return;
  const pt = getCanvasPoint(e);
  const p = state.pointer;

  if (p.mode === "compare") {
    state.compareSplit = Math.max(0.02, Math.min(0.98, pt.x / state.width));
    renderAll();
    return;
  }

  if (p.mode === "pan") {
    const sc = $("canvasScroll");
    sc.scrollLeft = p.sl - (e.clientX - p.clientX);
    sc.scrollTop = p.st - (e.clientY - p.clientY);
    return;
  }

  if (p.mode === "manual-face" || p.mode === "shape") {
    p.curX = pt.x;
    p.curY = pt.y;
    renderOverlay();
    return;
  }

  if (p.mode === "select-rect") {
    state.selectionRect = { x: p.startX, y: p.startY, w: pt.x - p.startX, h: pt.y - p.startY };
    renderOverlay();
    return;
  }

  if (p.mode === "crop") {
    const dx = pt.x - p.startX;
    const dy = pt.y - p.startY;
    let { x, y, w, h } = p.orig;
    if (p.handle === "move") {
      x = Math.max(0, Math.min(state.width - w, x + dx));
      y = Math.max(0, Math.min(state.height - h, y + dy));
    } else if (p.handle === "new") {
      x = p.startX;
      y = p.startY;
      w = pt.x - p.startX;
      h = pt.y - p.startY;
    } else {
      if (p.handle.includes("e")) w = Math.max(24, w + dx);
      if (p.handle.includes("s")) h = Math.max(24, h + dy);
      if (p.handle.includes("w")) {
        const nw = Math.max(24, w - dx);
        x += w - nw;
        w = nw;
      }
      if (p.handle.includes("n")) {
        const nh = Math.max(24, h - dy);
        y += h - nh;
        h = nh;
      }
    }
    if (state.cropRatio !== "free") {
      const [rw, rh] = state.cropRatio.split(":").map(Number);
      const signH = h < 0 ? -1 : 1;
      h = (Math.abs(w) * rh) / rw * signH;
    }
    const nr = normalizeRect({ x, y, w, h });
    state.cropRect = {
      x: Math.max(0, Math.min(state.width - 20, nr.x)),
      y: Math.max(0, Math.min(state.height - 20, nr.y)),
      w: Math.max(20, Math.min(state.width - Math.max(0, nr.x), nr.w)),
      h: Math.max(20, Math.min(state.height - Math.max(0, nr.y), nr.h)),
    };
    renderOverlay();
    return;
  }

  if (p.mode === "obj") {
    const obj = p.obj;
    const dx = pt.x - p.startX;
    const dy = pt.y - p.startY;
    if (p.handle === "move") {
      obj.x = p.orig.x + dx;
      obj.y = p.orig.y + dy;
    } else if (p.handle === "rotate") {
      const cx = p.orig.x + p.orig.w / 2;
      const cy = p.orig.y + p.orig.h / 2;
      const deg = (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI + 90;
      obj.rotation = Math.round(deg);
      $("selObjRotate").value = Math.max(-180, Math.min(180, ((obj.rotation + 180) % 360) - 180));
      $("selObjRotateVal").textContent = `${obj.rotation}°`;
    } else {
      const scaleDelta = Math.max(0.2, 1 + (dx + dy) / Math.max(80, p.orig.w));
      if (obj.type === "text") {
        obj.fontSize = Math.max(12, Math.min(260, Math.round(p.orig.fontSize * scaleDelta)));
      } else {
        const aspect = p.orig.w / (p.orig.h || 1);
        const nw = Math.max(24, p.orig.w * scaleDelta);
        const nh = nw / aspect;
        obj.x = p.orig.x + (p.orig.w - nw) / 2;
        obj.y = p.orig.y + (p.orig.h - nh) / 2;
        obj.w = nw;
        obj.h = nh;
      }
    }
    renderAll();
    return;
  }

  if (p.mode === "face-click-or-drag") {
    const dx = pt.x - p.startX;
    const dy = pt.y - p.startY;
    if (Math.hypot(dx, dy) > 6) {
      p.moved = true;
      p.face.box.x = Math.max(0, Math.min(state.width - p.origBox.w, p.origBox.x + dx));
      p.face.box.y = Math.max(0, Math.min(state.height - p.origBox.h, p.origBox.y + dy));
      renderAll();
    }
    return;
  }

  if (p.mode === "draw") {
    applyDrawStep(p.lastX, p.lastY, pt.x, pt.y, false);
    p.lastX = pt.x;
    p.lastY = pt.y;
    renderAll();
  }
});

overlayCanvas.addEventListener("pointerup", () => {
  if (!state.pointer) return;
  const p = state.pointer;
  state.pointer = null;

  if (p.mode === "pan") {
    overlayCanvas.style.cursor = "grab";
    return;
  }

  if (p.mode === "manual-face") {
    const r = normalizeRect({ x: p.startX, y: p.startY, w: p.curX - p.startX, h: p.curY - p.startY });
    state.addingManualFace = false;
    if (r.w >= 12 && r.h >= 12) {
      const idx = state.faces.length + 1;
      const face = {
        id: `manual-${idx}-${Date.now()}`,
        index: idx,
        label: `수동 영역 ${idx}`,
        box: r,
        landmarks: null,
        masked: true,
        style: null,
        stickerId: null,
        manual: true,
        thumbUrl: makeFaceThumbnail(r),
      };
      state.faces.push(face);
      renderFaceList();
      pushHistory("수동 모자이크 추가");
      renderAll();
      showToast(`${face.label}에 모자이크를 추가했습니다.`);
    } else {
      renderOverlay();
    }
    return;
  }

  if (p.mode === "face-click-or-drag") {
    if (!p.moved) {
      p.face.masked = !p.face.masked;
      renderFaceList();
      pushHistory("개별 얼굴 모자이크 토글");
      renderAll();
      showToast(`${p.face.label} 모자이크 ${p.face.masked ? "켜짐" : "해제됨"}`);
    } else {
      p.face.thumbUrl = makeFaceThumbnail(p.face.box);
      renderFaceList();
      pushHistory("얼굴 영역 위치 이동");
    }
    return;
  }

  if (p.mode === "shape") {
    if (Math.hypot(p.curX - p.startX, p.curY - p.startY) >= 4) {
      const pctx = state.paintCanvas.getContext("2d");
      drawShape(pctx, p.startX, p.startY, p.curX, p.curY);
      pushHistory("도형 그리기");
    }
    renderAll();
    return;
  }

  if (p.mode === "draw" || p.mode === "obj") {
    pushHistory(p.mode === "draw" ? "그리기" : "오브젝트 변형");
  }
});

// Double-click text object to edit its Korean text
overlayCanvas.addEventListener("dblclick", (e) => {
  if (!state.hasImage) return;
  const pt = getCanvasPoint(e);
  const hit = hitTestObject(pt.x, pt.y);
  if (hit && hit.obj.type === "text") {
    const edited = window.prompt("텍스트 내용을 수정하세요:", hit.obj.text);
    if (edited !== null && edited.trim()) {
      hit.obj.text = edited.trim();
      $("selTextContent").value = hit.obj.text;
      pushHistory("텍스트 수정");
      renderAll();
      renderLayerList();
    }
  }
});

function applyDrawStep(x1, y1, x2, y2, isStart) {
  const tool = state.tool;
  if (tool === "mosaic-brush") {
    dabMosaicBrush(x2, y2);
    return;
  }
  if (tool === "heal-brush") {
    dabHealBrush(x2, y2);
    return;
  }
  if (tool === "mask-brush") {
    dabMaskBrush(x2, y2);
    return;
  }

  const pctx = state.paintCanvas.getContext("2d");

  if (tool === "eraser") {
    const sz = Math.max(4, state.size * 1.4);
    if (state.eraserMode === "white") {
      pctx.save();
      pctx.strokeStyle = "#ffffff";
      pctx.lineWidth = sz;
      pctx.lineCap = "round";
      pctx.beginPath();
      pctx.moveTo(x1, y1);
      pctx.lineTo(x2, y2);
      pctx.stroke();
      pctx.restore();
    } else {
      // Erase from paintCanvas
      pctx.save();
      pctx.globalCompositeOperation = "destination-out";
      pctx.lineWidth = sz;
      pctx.lineCap = "round";
      pctx.beginPath();
      pctx.moveTo(x1, y1);
      pctx.lineTo(x2, y2);
      pctx.stroke();
      pctx.restore();
      if (state.eraserMode === "transparent") {
        // Also erase alpha directly on sourceCanvas (and maskCanvas if active) for true transparent PNG erasing!
        const sctx = state.sourceCanvas.getContext("2d");
        sctx.save();
        sctx.globalCompositeOperation = "destination-out";
        sctx.lineWidth = sz;
        sctx.lineCap = "round";
        sctx.beginPath();
        sctx.moveTo(x1, y1);
        sctx.lineTo(x2, y2);
        sctx.stroke();
        sctx.restore();
        if (state.retouchedCanvas) {
          const rctx = state.retouchedCanvas.getContext("2d");
          rctx.save();
          rctx.globalCompositeOperation = "destination-out";
          rctx.lineWidth = sz;
          rctx.lineCap = "round";
          rctx.beginPath();
          rctx.moveTo(x1, y1);
          rctx.lineTo(x2, y2);
          rctx.stroke();
          rctx.restore();
        }
      }
    }
    return;
  }

  if (tool === "spray") {
    const radius = Math.max(8, state.size * 1.6);
    const density = Math.max(16, Math.round(radius * 1.8));
    pctx.save();
    pctx.fillStyle = state.color;
    pctx.globalAlpha = (state.opacity / 100) * 0.45;
    for (let i = 0; i < density; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      pctx.fillRect(x2 + Math.cos(a) * r, y2 + Math.sin(a) * r, 2, 2);
    }
    pctx.restore();
    return;
  }

  pctx.save();
  pctx.strokeStyle = state.color;
  pctx.fillStyle = state.color;
  pctx.lineCap = "round";
  pctx.lineJoin = "round";

  if (tool === "pencil") {
    pctx.globalAlpha = state.opacity / 100;
    pctx.lineWidth = Math.max(1, state.size * 0.65);
  } else if (tool === "brush") {
    pctx.globalAlpha = state.opacity / 100;
    pctx.lineWidth = Math.max(2, state.size);
    pctx.shadowColor = state.color;
    pctx.shadowBlur = Math.max(2, state.size * 0.32);
  } else if (tool === "highlighter") {
    pctx.globalAlpha = Math.min(0.45, (state.opacity / 100) * 0.38);
    pctx.lineWidth = Math.max(12, state.size * 2.1);
    pctx.lineCap = "square";
  }

  pctx.beginPath();
  if (isStart) {
    pctx.moveTo(x1, y1);
    pctx.lineTo(x2 + 0.1, y2 + 0.1);
  } else {
    pctx.moveTo(x1, y1);
    pctx.lineTo(x2, y2);
  }
  pctx.stroke();
  pctx.restore();
}

// === AI Background Removal (One-Click Transparent PNG) ===
async function runRemoveBackground() {
  if (!state.hasImage) {
    showToast("먼저 사진을 열어주세요.");
    return;
  }
  const model = $("cutoutModel").value;
  setBusy(true, "AI 누끼 모델을 불러오는 중입니다...");
  try {
    const rawAlpha = await removeBackgroundAI(state.sourceCanvas, model, (msg) => setBusy(true, msg));
    state.rawAlpha = rawAlpha;
    rebuildMaskFromRaw();
    pushHistory("AI 원클릭 투명 배경");
    renderAll();
    showToast("배경을 투명하게 제거했습니다! '투명 PNG 저장'을 눌러 저장하세요.", 4000);
  } catch (err) {
    console.error(err);
    showToast(`배경 제거 오류: ${err.message || err}`, 4500);
  } finally {
    setBusy(false);
  }
}

function rebuildMaskFromRaw() {
  if (!state.rawAlpha) {
    state.maskCanvas = null;
    return;
  }
  const refined = refineAlphaMask(state.rawAlpha, state.width, state.height, {
    feather: state.cutoutFeather,
    expand: state.cutoutExpand,
  });
  const mc = makeCanvas(state.width, state.height);
  const mctx = mc.getContext("2d");
  const img = mctx.createImageData(state.width, state.height);
  for (let i = 0; i < refined.length; i++) {
    const p = i * 4;
    img.data[p] = 255;
    img.data[p + 1] = 255;
    img.data[p + 2] = 255;
    img.data[p + 3] = refined[i];
  }
  mctx.putImageData(img, 0, 0);
  state.maskCanvas = mc;
}

// === AI Face Detection & Auto / Individual Mosaic ===
function makeFaceThumbnail(box) {
  const c = makeCanvas(72, 72);
  const ctx = c.getContext("2d");
  const pad = Math.max(box.w, box.h) * 0.15;
  ctx.drawImage(
    state.sourceCanvas,
    Math.max(0, box.x - pad),
    Math.max(0, box.y - pad),
    box.w + pad * 2,
    box.h + pad * 2,
    0,
    0,
    72,
    72
  );
  return c.toDataURL("image/jpeg", 0.78);
}

async function runDetectFaces(autoMosaic = false) {
  if (!state.hasImage) {
    showToast("먼저 사진을 열어주세요.");
    return [];
  }
  setBusy(true, "AI 얼굴 인식 모델을 불러오는 중입니다...");
  try {
    const detected = await detectFacesAndLandmarks(state.sourceCanvas, (msg) => setBusy(true, msg));
    const manuals = state.faces.filter((f) => f.manual);
    state.faces = [
      ...detected.map((f) => ({
        ...f,
        masked: autoMosaic,
        style: null,
        stickerId: null,
        thumbUrl: makeFaceThumbnail(f.box),
      })),
      ...manuals,
    ];
    state.faces.forEach((f, idx) => {
      f.index = idx + 1;
      if (!f.manual) f.label = `얼굴 ${idx + 1}`;
    });
    renderFaceList();
    updateRetouchFaceDropdown();
    pushHistory("AI 얼굴 인식");
    renderAll();
    if (detected.length > 0) {
      showToast(`총 ${detected.length}명의 얼굴을 인식했습니다! 개별 클릭 또는 전체 모자이크가 가능합니다.`, 4000);
    } else {
      showToast("인식된 얼굴이 없습니다. '+ 모자이크 영역 추가'로 직접 지정할 수 있습니다.", 3500);
    }
    return state.faces;
  } catch (err) {
    console.error(err);
    showToast(`얼굴 인식 오류: ${err.message || err}`, 4000);
    return [];
  } finally {
    setBusy(false);
  }
}

function renderFaceList() {
  const list = $("faceList");
  $("faceCountBadge").textContent = `${state.faces.length}명`;
  if (!state.faces.length) {
    list.innerHTML = `<p class="ps-hint">아직 인식된 얼굴이 없습니다. 위 <strong>AI 얼굴 자동 인식하기</strong> 버튼을 눌러보세요.</p>`;
    return;
  }
  list.innerHTML = "";
  for (const face of state.faces) {
    const row = document.createElement("div");
    row.className = `ps-face-item${face.masked ? " is-masked" : ""}`;
    row.innerHTML = `
      <img class="ps-face-thumb" src="${face.thumbUrl}" alt="${face.label}">
      <div class="ps-face-meta">
        <strong>${face.label}</strong>
        <small>${face.masked ? "모자이크 적용됨" : "원본 유지"}${face.landmarks ? " · AI 478점" : ""}</small>
      </div>
      <button type="button" class="ps-btn ps-btn-sm ${face.masked ? "ps-btn-primary" : ""}" data-act="toggle">${face.masked ? "해제" : "모자이크"}</button>
      <button type="button" class="ps-btn ps-btn-sm ps-btn-danger" data-act="remove" title="영역 삭제">✕</button>
    `;
    row.querySelector('[data-act="toggle"]').addEventListener("click", () => {
      face.masked = !face.masked;
      renderFaceList();
      pushHistory("개별 모자이크 변경");
      renderAll();
    });
    row.querySelector('[data-act="remove"]').addEventListener("click", () => {
      state.faces = state.faces.filter((f) => f.id !== face.id);
      renderFaceList();
      updateRetouchFaceDropdown();
      pushHistory("얼굴 영역 삭제");
      renderAll();
    });
    list.appendChild(row);
  }
}

function updateRetouchFaceDropdown() {
  const sel = $("retouchTargetFace");
  const cur = sel.value;
  sel.innerHTML = `<option value="all">사진 속 모든 인물 함께 보정 (${state.faces.length}명)</option>`;
  for (const f of state.faces) {
    const opt = document.createElement("option");
    opt.value = f.id;
    opt.textContent = `${f.label}만 개별 보정`;
    sel.appendChild(opt);
  }
  if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
}

// === AI Portrait Retouching (Youth / Anti-Aging / Wrinkle Removal) ===
function hasAnyRetouch() {
  const r = state.retouch;
  return (
    r.youth > 0 ||
    r.wrinkle > 0 ||
    r.nasolabial > 0 ||
    r.darkCircle > 0 ||
    r.smooth > 0 ||
    r.brighten > 0 ||
    r.lift > 0 ||
    r.vitality > 0
  );
}

function recomputeRetouchImmediate() {
  if (!state.hasImage || !hasAnyRetouch() || state.faces.length === 0) {
    state.retouchedCanvas = null;
    return;
  }
  const targetFaceIds =
    state.retouch.targetFaceId && state.retouch.targetFaceId !== "all"
      ? new Set([state.retouch.targetFaceId])
      : null;
  state.retouchedCanvas = applyPortraitRetouchAI(state.sourceCanvas, state.faces, {
    ...state.retouch,
    targetFaceIds,
  });
}

async function scheduleRetouch() {
  if (!state.hasImage) return;
  if (hasAnyRetouch() && state.faces.length === 0) {
    await runDetectFaces(false);
    if (state.faces.length === 0) return;
  }
  clearTimeout(retouchTimer);
  retouchTimer = setTimeout(() => {
    recomputeRetouchImmediate();
    renderAll();
  }, 60);
}

function resetRetouchValues() {
  state.retouch = {
    targetFaceId: "all",
    youth: 0,
    wrinkle: 0,
    nasolabial: 0,
    darkCircle: 0,
    smooth: 0,
    brighten: 0,
    lift: 0,
    vitality: 0,
  };
  state.retouchedCanvas = null;
}

function resetFilterValues() {
  state.filters = {
    preset: "none",
    brightness: 0,
    contrast: 0,
    saturate: 0,
    temp: 0,
    sharpen: 0,
    vignette: 0,
  };
}

// === Stickers & Text Objects ===
function addStickerObject(stickerOrUrl, name = "스티커", targetBox = null) {
  if (!state.hasImage) {
    showToast("먼저 사진을 열거나 빈 그림판을 만들어주세요.");
    return;
  }
  const src = typeof stickerOrUrl === "string" ? stickerOrUrl : stickerOrUrl.dataUrl;
  loadStickerImage(src).then((img) => {
    objectImages.set(src, img);
    const ratio = (img.naturalWidth || img.width || 120) / (img.naturalHeight || img.height || 120);
    let w, h, x, y;
    if (targetBox) {
      w = targetBox.w * 1.15;
      h = w / ratio;
      x = targetBox.x + (targetBox.w - w) / 2;
      y = targetBox.y + (targetBox.h - h) / 2;
    } else {
      w = Math.min(220, Math.round(state.width * 0.22));
      h = Math.round(w / ratio);
      x = Math.round((state.width - w) / 2);
      y = Math.round((state.height - h) / 2);
    }
    const obj = {
      id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: "sticker",
      name,
      src,
      x,
      y,
      w,
      h,
      rotation: 0,
      opacity: 100,
      flipH: false,
      visible: true,
    };
    state.objects.push(obj);
    selectObject(obj.id);
    setTool("move");
    pushHistory(`스티커 추가 (${name})`);
    renderLayerList();
    renderAll();
  });
}

function addTextObject(text, x, y) {
  if (!state.hasImage) return;
  const obj = {
    id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: "text",
    name: `텍스트: ${text.slice(0, 10)}`,
    text,
    x: x ?? Math.round(state.width * 0.35),
    y: y ?? Math.round(state.height * 0.42),
    w: 160,
    h: 60,
    fontSize: state.fontSize,
    fontFamily: state.fontFamily,
    bold: state.fontBold,
    italic: state.fontItalic,
    color: state.color,
    strokeColor: state.textStroke,
    strokeWidth: state.textStrokeW,
    bgEnabled: state.textBg,
    bgColor: "rgba(15, 23, 42, 0.78)",
    rotation: 0,
    opacity: 100,
    visible: true,
  };
  state.objects.push(obj);
  selectObject(obj.id);
  setTool("move");
  pushHistory("텍스트 추가");
  renderLayerList();
  renderAll();
}

function selectObject(id) {
  state.selectedObjId = id;
  const obj = state.objects.find((o) => o.id === id);
  const panel = $("selectedObjPanel");
  if (!obj) {
    panel.hidden = true;
    renderLayerList();
    return;
  }
  panel.hidden = false;
  $("selObjOpacity").value = obj.opacity ?? 100;
  $("selObjOpacityVal").textContent = `${obj.opacity ?? 100}%`;
  $("selObjRotate").value = obj.rotation ?? 0;
  $("selObjRotateVal").textContent = `${obj.rotation ?? 0}°`;
  const isText = obj.type === "text";
  $("selectedTextEditWrap").hidden = !isText;
  if (isText) $("selTextContent").value = obj.text;
  renderLayerList();
}

// === Crop / Rotate / Flip / Resize ===
function applyCropRect(rect) {
  const r = normalizeRect(rect);
  const x = Math.max(0, Math.round(r.x));
  const y = Math.max(0, Math.round(r.y));
  const w = Math.max(16, Math.min(state.width - x, Math.round(r.w)));
  const h = Math.max(16, Math.min(state.height - y, Math.round(r.h)));

  const cropCanvas = (src) => {
    if (!src) return null;
    const c = makeCanvas(w, h);
    c.getContext("2d").drawImage(src, x, y, w, h, 0, 0, w, h);
    return c;
  };

  state.sourceCanvas = cropCanvas(state.sourceCanvas);
  state.paintCanvas = cropCanvas(state.paintCanvas);
  state.maskCanvas = cropCanvas(state.maskCanvas);
  state.rawAlpha = null;
  state.retouchedCanvas = null;
  state.width = w;
  state.height = h;
  state.faces.forEach((f) => {
    f.box.x -= x;
    f.box.y -= y;
    if (f.landmarks) {
      f.landmarks.forEach((p) => {
        p.x -= x;
        p.y -= y;
      });
    }
  });
  state.objects.forEach((o) => {
    o.x -= x;
    o.y -= y;
  });
  state.cropRect = null;
  state.selectionRect = null;
  syncCanvasSize(true);
  recomputeRetouchImmediate();
  pushHistory("사진 자르기");
  setTool("move");
  renderAll();
  showToast(`${w}×${h} 크기로 잘랐습니다.`);
}

function transformDocument(kind) {
  if (!state.hasImage) return;
  const ow = state.width;
  const oh = state.height;
  const rot90 = kind === "rotL" || kind === "rotR";
  const nw = rot90 ? oh : ow;
  const nh = rot90 ? ow : oh;

  const xformCanvas = (src) => {
    if (!src) return null;
    const c = makeCanvas(nw, nh);
    const ctx = c.getContext("2d");
    ctx.translate(nw / 2, nh / 2);
    if (kind === "rotL") ctx.rotate(-Math.PI / 2);
    if (kind === "rotR") ctx.rotate(Math.PI / 2);
    if (kind === "flipH") ctx.scale(-1, 1);
    if (kind === "flipV") ctx.scale(1, -1);
    ctx.drawImage(src, -ow / 2, -oh / 2);
    return c;
  };

  state.sourceCanvas = xformCanvas(state.sourceCanvas);
  state.paintCanvas = xformCanvas(state.paintCanvas);
  state.maskCanvas = xformCanvas(state.maskCanvas);
  state.rawAlpha = null;
  state.retouchedCanvas = null;
  state.faces = []; // clear stale landmark coordinates after rotation
  state.width = nw;
  state.height = nh;
  syncCanvasSize(true);
  renderFaceList();
  updateRetouchFaceDropdown();
  pushHistory("회전/뒤집기");
  renderAll();
  showToast("이미지를 변형했습니다.");
}

function resizeDocument(nw, nh) {
  if (!state.hasImage) return;
  nw = Math.max(16, Math.min(6000, Math.round(nw)));
  nh = Math.max(16, Math.min(6000, Math.round(nh)));
  const sx = nw / state.width;
  const sy = nh / state.height;

  const scaleC = (src) => {
    if (!src) return null;
    const c = makeCanvas(nw, nh);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, nw, nh);
    return c;
  };

  state.sourceCanvas = scaleC(state.sourceCanvas);
  state.paintCanvas = scaleC(state.paintCanvas);
  state.maskCanvas = scaleC(state.maskCanvas);
  state.rawAlpha = null;
  state.retouchedCanvas = null;
  state.faces.forEach((f) => {
    f.box.x *= sx;
    f.box.y *= sy;
    f.box.w *= sx;
    f.box.h *= sy;
    if (f.landmarks) {
      f.landmarks.forEach((p) => {
        p.x *= sx;
        p.y *= sy;
      });
    }
  });
  state.objects.forEach((o) => {
    o.x *= sx;
    o.y *= sy;
    o.w *= sx;
    o.h *= sy;
    if (o.type === "text") o.fontSize = Math.max(12, Math.round(o.fontSize * Math.min(sx, sy)));
  });
  state.width = nw;
  state.height = nh;
  syncCanvasSize(true);
  recomputeRetouchImmediate();
  pushHistory("크기 변경");
  renderAll();
  showToast(`이미지 크기를 ${nw}×${nh}px로 변경했습니다.`);
}

// === Layer List UI ===
function renderLayerList() {
  const wrap = $("layerList");
  wrap.innerHTML = "";
  const objsRev = [...state.objects].reverse();
  for (const obj of objsRev) {
    const row = document.createElement("div");
    row.className = `ps-layer-row${obj.id === state.selectedObjId ? " is-selected" : ""}`;
    row.innerHTML = `
      <span class="ps-layer-name">${obj.type === "text" ? "T " : "★ "}${obj.name || obj.text || "오브젝트"}</span>
      <button type="button" class="ps-btn ps-btn-sm" data-act="vis">${obj.visible ? "표시" : "숨김"}</button>
      <button type="button" class="ps-btn ps-btn-sm ps-btn-danger" data-act="del">✕</button>
    `;
    row.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      selectObject(obj.id);
      setTool("move");
      renderOverlay();
    });
    row.querySelector('[data-act="vis"]').addEventListener("click", () => {
      obj.visible = !obj.visible;
      renderLayerList();
      renderAll();
    });
    row.querySelector('[data-act="del"]').addEventListener("click", () => {
      state.objects = state.objects.filter((o) => o.id !== obj.id);
      if (state.selectedObjId === obj.id) selectObject(null);
      pushHistory("오브젝트 삭제");
      renderLayerList();
      renderAll();
    });
    wrap.appendChild(row);
  }

  for (const [key, label] of [
    ["faces", "AI 얼굴 모자이크 레이어"],
    ["paint", "그림판 드로잉·도형 레이어"],
    ["base", "원본 사진 · AI 보정 레이어"],
  ]) {
    const row = document.createElement("div");
    row.className = "ps-layer-row";
    row.innerHTML = `
      <span class="ps-layer-name">${label}</span>
      <button type="button" class="ps-btn ps-btn-sm">${state.layerVisibility[key] ? "표시" : "숨김"}</button>
    `;
    row.querySelector("button").addEventListener("click", () => {
      state.layerVisibility[key] = !state.layerVisibility[key];
      renderLayerList();
      renderAll();
    });
    wrap.appendChild(row);
  }
}

// === Export (Transparent PNG / JPEG / WebP) ===
function exportImage(format = "image/png", quality = 0.92, filename = "welfarego-photo") {
  if (!state.hasImage) {
    showToast("저장할 이미지가 없습니다.");
    return;
  }
  const out = makeCanvas(state.width, state.height);
  const octx = out.getContext("2d");
  if (format === "image/jpeg" && state.bgSpec.type === "transparent") {
    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, state.width, state.height);
  }
  renderCompositeTo(octx, state.width, state.height);
  const ext = format === "image/jpeg" ? "jpg" : format === "image/webp" ? "webp" : "png";
  out.toBlob(
    (blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${filename.replace(/\.(png|jpg|jpeg|webp)$/i, "")}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(`${a.download} 파일을 저장했습니다!`);
    },
    format,
    quality
  );
}

// === Sync UI Sliders from State ===
function syncControlsFromState() {
  const r = state.retouch;
  for (const [id, val] of [
    ["rtYouth", r.youth],
    ["rtWrinkle", r.wrinkle],
    ["rtNasolabial", r.nasolabial],
    ["rtDarkCircle", r.darkCircle],
    ["rtSmooth", r.smooth],
    ["rtBrighten", r.brighten],
    ["rtLift", r.lift],
    ["rtVitality", r.vitality],
  ]) {
    $(id).value = val;
    $(`${id}Val`).textContent = String(val);
  }
  const f = state.filters;
  for (const [id, val] of [
    ["fltBrightness", f.brightness],
    ["fltContrast", f.contrast],
    ["fltSaturate", f.saturate],
    ["fltTemp", f.temp],
    ["fltSharpen", f.sharpen],
    ["fltVignette", f.vignette],
  ]) {
    $(id).value = val;
    $(`${id}Val`).textContent = String(val);
  }
  document.querySelectorAll("#filterPresetGrid .ps-preset-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.preset === f.preset);
  });
  $("cutoutFeather").value = state.cutoutFeather;
  $("cutoutFeatherVal").textContent = `${state.cutoutFeather}px`;
  $("cutoutExpand").value = state.cutoutExpand;
  $("cutoutExpandVal").textContent = `${state.cutoutExpand}px`;
}

// === Initialize All UI Controls ===
function initUI() {
  // Quick paint color swatches
  const swWrap = $("quickSwatches");
  for (const hex of QUICK_COLORS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ps-swatch";
    b.style.background = hex;
    b.title = hex;
    b.addEventListener("click", () => {
      state.color = hex;
      $("optColor").value = hex;
    });
    swWrap.appendChild(b);
  }

  // Filter presets
  const fGrid = $("filterPresetGrid");
  for (const preset of FILTER_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ps-preset-btn${preset.id === "none" ? " is-active" : ""}`;
    b.dataset.preset = preset.id;
    b.textContent = preset.name;
    b.addEventListener("click", () => {
      state.filters = { preset: preset.id, ...preset.f };
      syncControlsFromState();
      pushHistory(`필터: ${preset.name}`);
      renderAll();
    });
    fGrid.appendChild(b);
  }

  // Stickers catalog
  let activeCat = STICKER_CATEGORIES[0].id;
  const catBar = $("stickerCatBar");
  const stGrid = $("stickerGrid");
  const drawStickerGrid = () => {
    stGrid.innerHTML = "";
    STICKERS.filter((s) => s.category === activeCat).forEach((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ps-sticker-btn";
      btn.title = s.name;
      btn.innerHTML = `<img src="${s.dataUrl}" alt="${s.name}">`;
      btn.addEventListener("click", () => addStickerObject(s, s.name));
      stGrid.appendChild(btn);
    });
  };
  STICKER_CATEGORIES.forEach((cat) => {
    const p = document.createElement("button");
    p.type = "button";
    p.className = `ps-cat-pill${cat.id === activeCat ? " is-active" : ""}`;
    p.textContent = cat.label;
    p.addEventListener("click", () => {
      activeCat = cat.id;
      catBar.querySelectorAll(".ps-cat-pill").forEach((el) => el.classList.remove("is-active"));
      p.classList.add("is-active");
      drawStickerGrid();
    });
    catBar.appendChild(p);
  });
  drawStickerGrid();

  // Tabs
  document.querySelectorAll(".ps-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const key = tab.dataset.tab;
      state.activeTab = key;
      document.querySelectorAll(".ps-tab").forEach((t) => {
        t.classList.toggle("is-active", t === tab);
        t.setAttribute("aria-selected", t === tab ? "true" : "false");
      });
      document.querySelectorAll(".ps-pane").forEach((p) => {
        p.hidden = p.dataset.pane !== key;
      });
      renderOverlay();
    });
  });

  // Left Tool Rail
  document.querySelectorAll(".ps-tool").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  // Top bar buttons
  const triggerOpen = () => $("fileInputImage").click();
  $("btnOpenImage").addEventListener("click", triggerOpen);
  $("btnEmptyOpen").addEventListener("click", triggerOpen);
  $("fileInputImage").addEventListener("change", (e) => {
    if (e.target.files?.[0]) openFile(e.target.files[0]);
    e.target.value = "";
  });

  $("btnNewCanvas").addEventListener("click", () => ($("newCanvasModal").hidden = false));
  $("btnEmptyBlank").addEventListener("click", () => createBlankCanvas(1200, 800, "#ffffff"));
  $("btnCancelNew").addEventListener("click", () => ($("newCanvasModal").hidden = true));
  $("btnConfirmNew").addEventListener("click", () => {
    $("newCanvasModal").hidden = true;
    createBlankCanvas(Number($("newW").value) || 1200, Number($("newH").value) || 800, $("newBgType").value);
  });

  $("btnLoadSample").addEventListener("click", loadSamplePhoto);
  $("btnEmptySample").addEventListener("click", loadSamplePhoto);

  $("btnUndo").addEventListener("click", undo);
  $("btnRedo").addEventListener("click", redo);

  $("btnCompare").addEventListener("click", () => {
    if (!state.hasImage) return;
    state.compareMode = !state.compareMode;
    $("btnCompare").classList.toggle("is-active", state.compareMode);
    renderAll();
  });

  $("btnResetAll").addEventListener("click", () => {
    if (!state.hasImage) return;
    state.paintCanvas.getContext("2d").clearRect(0, 0, state.width, state.height);
    state.maskCanvas = null;
    state.rawAlpha = null;
    state.bgSpec = { type: "transparent", value: "transparent", image: null };
    state.faces.forEach((f) => (f.masked = false));
    state.objects = [];
    selectObject(null);
    resetRetouchValues();
    resetFilterValues();
    syncControlsFromState();
    renderFaceList();
    renderLayerList();
    pushHistory("초기화");
    renderAll();
    showToast("모든 편집을 원본 상태로 되돌렸습니다.");
  });

  // Zoom controls
  $("btnZoomIn").addEventListener("click", () => {
    state.zoom = Math.min(4, Math.round((state.zoom + 0.15) * 100) / 100);
    applyZoom();
    renderOverlay();
  });
  $("btnZoomOut").addEventListener("click", () => {
    state.zoom = Math.max(0.15, Math.round((state.zoom - 0.15) * 100) / 100);
    applyZoom();
    renderOverlay();
  });
  $("btnZoomFit").addEventListener("click", () => {
    fitZoom();
    renderOverlay();
  });

  // Export
  $("btnQuickPng").addEventListener("click", () => exportImage("image/png", 1, "welfarego-transparent"));
  $("btnCutoutSavePng").addEventListener("click", () => exportImage("image/png", 1, "welfarego-transparent"));
  $("btnOpenExport").addEventListener("click", () => ($("exportModal").hidden = false));
  $("btnCancelExport").addEventListener("click", () => ($("exportModal").hidden = true));
  $("expQuality").addEventListener("input", (e) => ($("expQualityVal").textContent = `${e.target.value}%`));
  $("expFormat").addEventListener("change", (e) => {
    $("expQualityWrap").hidden = e.target.value === "image/png";
  });
  $("expQualityWrap").hidden = true;
  $("btnConfirmExport").addEventListener("click", () => {
    $("exportModal").hidden = true;
    exportImage($("expFormat").value, Number($("expQuality").value) / 100, $("expFilename").value || "welfarego-photo");
  });

  // Tool options bar
  $("optColor").addEventListener("input", (e) => (state.color = e.target.value));
  $("optFillColor").addEventListener("input", (e) => (state.fillColor = e.target.value));
  $("optFillEnable").addEventListener("change", (e) => (state.fillEnable = e.target.checked));
  $("optSize").addEventListener("input", (e) => {
    state.size = Number(e.target.value);
    $("optSizeVal").textContent = `${state.size}px`;
  });
  $("optOpacity").addEventListener("input", (e) => {
    state.opacity = Number(e.target.value);
    $("optOpacityVal").textContent = `${state.opacity}%`;
  });
  $("optShapeKind").addEventListener("change", (e) => (state.shapeKind = e.target.value));
  $("optDashed").addEventListener("change", (e) => (state.dashed = e.target.checked));
  $("optTolerance").addEventListener("input", (e) => {
    state.tolerance = Number(e.target.value);
    $("optToleranceVal").textContent = String(state.tolerance);
  });
  $("optFillTransparent").addEventListener("change", (e) => (state.fillTransparent = e.target.checked));
  $("optEraserMode").addEventListener("change", (e) => (state.eraserMode = e.target.value));
  $("optMosaicBrushKind").addEventListener("change", (e) => (state.mosaicBrushKind = e.target.value));
  $("optMosaicBrushStrength").addEventListener("input", (e) => {
    state.mosaicBrushStrength = Number(e.target.value);
    $("optMosaicBrushVal").textContent = String(state.mosaicBrushStrength);
  });
  $("optMaskBrushMode").addEventListener("change", (e) => (state.maskBrushMode = e.target.value));
  $("btnDoneMaskBrush").addEventListener("click", () => setTool("move"));

  // Text options
  $("optFontFamily").addEventListener("change", (e) => (state.fontFamily = e.target.value));
  $("optFontSize").addEventListener("input", (e) => (state.fontSize = Math.max(12, Number(e.target.value) || 44)));
  $("optFontBold").addEventListener("change", (e) => (state.fontBold = e.target.checked));
  $("optFontItalic").addEventListener("change", (e) => (state.fontItalic = e.target.checked));
  $("optTextStroke").addEventListener("input", (e) => (state.textStroke = e.target.value));
  $("optTextStrokeW").addEventListener("input", (e) => (state.textStrokeW = Number(e.target.value)));
  $("optTextBg").addEventListener("change", (e) => (state.textBg = e.target.checked));
  $("btnAddTextNow").addEventListener("click", () => {
    const t = window.prompt("사진에 넣을 문구를 입력하세요:", "함께하는 행복한 하루");
    if (t && t.trim()) addTextObject(t.trim());
  });

  // Crop options
  $("optCropRatio").addEventListener("change", (e) => (state.cropRatio = e.target.value));
  $("btnApplyCrop").addEventListener("click", () => {
    if (state.cropRect) applyCropRect(state.cropRect);
  });
  $("btnCancelCrop").addEventListener("click", () => setTool("move"));

  // Marquee selection actions
  $("btnSelCrop").addEventListener("click", () => {
    if (state.selectionRect) applyCropRect(state.selectionRect);
  });
  $("btnSelMosaic").addEventListener("click", () => {
    if (!state.selectionRect) return;
    const r = normalizeRect(state.selectionRect);
    if (r.w < 6 || r.h < 6) return;
    const block = 14;
    const sw = Math.max(2, Math.round(r.w / block));
    const sh = Math.max(2, Math.round(r.h / block));
    const tiny = makeCanvas(sw, sh);
    tiny.getContext("2d").drawImage(mainCanvas, r.x, r.y, r.w, r.h, 0, 0, sw, sh);
    const pctx = state.paintCanvas.getContext("2d");
    pctx.imageSmoothingEnabled = false;
    pctx.drawImage(tiny, 0, 0, sw, sh, r.x, r.y, r.w, r.h);
    pctx.imageSmoothingEnabled = true;
    state.selectionRect = null;
    pushHistory("선택 영역 모자이크");
    renderAll();
  });
  $("btnSelClear").addEventListener("click", () => {
    if (!state.selectionRect) return;
    const r = normalizeRect(state.selectionRect);
    state.sourceCanvas.getContext("2d").clearRect(r.x, r.y, r.w, r.h);
    state.paintCanvas.getContext("2d").clearRect(r.x, r.y, r.w, r.h);
    state.retouchedCanvas = null;
    state.selectionRect = null;
    pushHistory("선택 영역 투명 지우기");
    renderAll();
  });
  $("btnSelCancel").addEventListener("click", () => {
    state.selectionRect = null;
    renderOverlay();
  });

  // Tab 1: AI Cutout
  $("btnRemoveBg").addEventListener("click", runRemoveBackground);
  $("cutoutFeather").addEventListener("input", (e) => {
    state.cutoutFeather = Number(e.target.value);
    $("cutoutFeatherVal").textContent = `${state.cutoutFeather}px`;
    if (state.rawAlpha) {
      rebuildMaskFromRaw();
      renderAll();
    }
  });
  $("cutoutExpand").addEventListener("input", (e) => {
    state.cutoutExpand = Number(e.target.value);
    $("cutoutExpandVal").textContent = `${state.cutoutExpand}px`;
    if (state.rawAlpha) {
      rebuildMaskFromRaw();
      renderAll();
    }
  });
  $("btnMaskRestore").addEventListener("click", () => {
    if (!state.maskCanvas) {
      showToast("먼저 '원클릭 배경 제거'를 실행해 주세요.");
      return;
    }
    state.maskBrushMode = "restore";
    $("optMaskBrushMode").value = "restore";
    setTool("mask-brush");
    showToast("지워진 부분 위를 문질러 복원하세요.");
  });
  $("btnMaskErase").addEventListener("click", () => {
    if (!state.maskCanvas) {
      showToast("먼저 '원클릭 배경 제거'를 실행해 주세요.");
      return;
    }
    state.maskBrushMode = "erase";
    $("optMaskBrushMode").value = "erase";
    setTool("mask-brush");
    showToast("남은 배경 위를 문질러 투명하게 지우세요.");
  });
  $("btnClearCutout").addEventListener("click", () => {
    state.rawAlpha = null;
    state.maskCanvas = null;
    pushHistory("배경 제거 해제");
    renderAll();
    showToast("원본 배경을 복원했습니다.");
  });
  document.querySelectorAll("#bgPresetList .ps-bg-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#bgPresetList .ps-bg-chip").forEach((c) => c.classList.remove("is-active"));
      chip.classList.add("is-active");
      const val = chip.dataset.bg;
      if (val === "transparent") state.bgSpec = { type: "transparent", value: val, image: null };
      else if (val.startsWith("linear-gradient")) state.bgSpec = { type: "gradient", value: val, image: null };
      else state.bgSpec = { type: "color", value: val, image: null };
      renderAll();
    });
  });
  $("bgCustomColor").addEventListener("input", (e) => {
    state.bgSpec = { type: "color", value: e.target.value, image: null };
    renderAll();
  });
  $("btnUploadBgImg").addEventListener("click", () => $("fileInputBg").click());
  $("fileInputBg").addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      state.bgSpec = { type: "image", value: f.name, image: img };
      pushHistory("배경 사진 합성");
      renderAll();
      showToast("배경 사진을 합성했습니다.");
    };
    img.src = url;
    e.target.value = "";
  });

  // Tab 2: AI Face Mosaic
  $("btnDetectFaces").addEventListener("click", () => runDetectFaces(false));
  $("btnMosaicAll").addEventListener("click", async () => {
    if (!state.faces.length) {
      await runDetectFaces(true);
      return;
    }
    state.faces.forEach((f) => (f.masked = true));
    renderFaceList();
    pushHistory("전체 얼굴 모자이크");
    renderAll();
    showToast(`모든 얼굴(${state.faces.length}명)에 모자이크를 적용했습니다.`);
  });
  $("btnMosaicNone").addEventListener("click", () => {
    state.faces.forEach((f) => (f.masked = false));
    renderFaceList();
    pushHistory("전체 모자이크 해제");
    renderAll();
  });
  $("btnAddManualFace").addEventListener("click", () => {
    if (!state.hasImage) return;
    state.addingManualFace = true;
    overlayCanvas.style.cursor = "crosshair";
    showToast("사진 위에서 모자이크할 영역을 드래그해 그려주세요.", 3500);
  });
  $("btnUseMosaicBrush").addEventListener("click", () => setTool("mosaic-brush"));
  $("faceMosaicStyle").addEventListener("change", (e) => {
    state.mosaicStyle = e.target.value;
    $("faceStickerPickWrap").hidden = state.mosaicStyle !== "sticker";
    renderAll();
  });
  $("faceMosaicShape").addEventListener("change", (e) => {
    state.mosaicShape = e.target.value;
    renderAll();
  });
  $("faceMosaicStickerId").addEventListener("change", (e) => {
    state.mosaicStickerId = e.target.value;
    renderAll();
  });
  $("faceMosaicStrength").addEventListener("input", (e) => {
    state.mosaicStrength = Number(e.target.value);
    $("faceMosaicStrengthVal").textContent = String(state.mosaicStrength);
    renderAll();
  });
  $("faceMosaicPadding").addEventListener("input", (e) => {
    state.mosaicPadding = Number(e.target.value);
    $("faceMosaicPaddingVal").textContent = `${state.mosaicPadding >= 0 ? "+" : ""}${state.mosaicPadding}%`;
    renderAll();
  });
  $("chkShowFaceBoxes").addEventListener("change", (e) => {
    state.showFaceBoxes = e.target.checked;
    renderOverlay();
  });

  // Tab 3: AI Youth / Wrinkle Retouch
  const bindRetouchSlider = (id, key) => {
    $(id).addEventListener("input", (e) => {
      state.retouch[key] = Number(e.target.value);
      $(`${id}Val`).textContent = String(state.retouch[key]);
      scheduleRetouch();
    });
  };
  bindRetouchSlider("rtYouth", "youth");
  bindRetouchSlider("rtWrinkle", "wrinkle");
  bindRetouchSlider("rtNasolabial", "nasolabial");
  bindRetouchSlider("rtDarkCircle", "darkCircle");
  bindRetouchSlider("rtSmooth", "smooth");
  bindRetouchSlider("rtBrighten", "brighten");
  bindRetouchSlider("rtLift", "lift");
  bindRetouchSlider("rtVitality", "vitality");

  $("retouchTargetFace").addEventListener("change", (e) => {
    state.retouch.targetFaceId = e.target.value;
    scheduleRetouch();
  });

  const applyRetouchPreset = async (vals, label) => {
    if (!state.hasImage) {
      showToast("먼저 사진을 열어주세요.");
      return;
    }
    if (!state.faces.length) {
      await runDetectFaces(false);
      if (!state.faces.length) return;
    }
    state.retouch = { ...state.retouch, ...vals };
    syncControlsFromState();
    setBusy(true, `${label} 적용 중...`);
    requestAnimationFrame(() => {
      recomputeRetouchImmediate();
      pushHistory(label);
      renderAll();
      setBusy(false);
      showToast(`${label}이(가) 완료되었습니다! '원본 비교'로 전후 차이를 확인해 보세요.`, 4000);
    });
  };

  $("btnPresetYouth").addEventListener("click", () =>
    applyRetouchPreset(
      { youth: 68, wrinkle: 72, nasolabial: 64, darkCircle: 62, smooth: 48, brighten: 34, lift: 36, vitality: 48 },
      "AI 원클릭 동안 보정"
    )
  );
  $("btnPresetWrinkle").addEventListener("click", () =>
    applyRetouchPreset(
      { youth: 20, wrinkle: 88, nasolabial: 82, darkCircle: 55, smooth: 30, brighten: 14, lift: 10, vitality: 18 },
      "AI 자연 주름 삭제"
    )
  );
  $("btnPresetProfile").addEventListener("click", () =>
    applyRetouchPreset(
      { youth: 35, wrinkle: 45, nasolabial: 40, darkCircle: 52, smooth: 55, brighten: 50, lift: 22, vitality: 56 },
      "AI 화사한 프로필 보정"
    )
  );
  $("btnPresetRetouchReset").addEventListener("click", () => {
    resetRetouchValues();
    syncControlsFromState();
    pushHistory("인물 보정 초기화");
    renderAll();
  });
  $("btnUseHealBrush").addEventListener("click", () => {
    setTool("heal-brush");
    showToast("주름이나 잡티 위를 가볍게 클릭하거나 문질러 지워보세요.");
  });

  // Tab 4: Stickers & Selected Object
  $("btnUploadCustomSticker").addEventListener("click", () => $("fileInputSticker").click());
  $("fileInputSticker").addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => addStickerObject(reader.result, f.name);
    reader.readAsDataURL(f);
    e.target.value = "";
  });
  $("btnStickersOnFaces").addEventListener("click", async () => {
    if (!state.hasImage) return;
    if (!state.faces.length) await runDetectFaces(false);
    if (!state.faces.length) return;
    const chosen = STICKERS.find((s) => s.id === state.mosaicStickerId) || STICKERS[0];
    state.faces.forEach((f) => addStickerObject(chosen, `${chosen.name} (${f.label})`, getPaddedFaceBox(f)));
    showToast(`${state.faces.length}명의 얼굴에 스티커를 부착했습니다.`);
  });

  $("selTextContent").addEventListener("input", (e) => {
    const obj = state.objects.find((o) => o.id === state.selectedObjId);
    if (obj && obj.type === "text") {
      obj.text = e.target.value;
      obj.name = `텍스트: ${obj.text.slice(0, 10)}`;
      renderAll();
      renderLayerList();
    }
  });
  $("selObjOpacity").addEventListener("input", (e) => {
    const obj = state.objects.find((o) => o.id === state.selectedObjId);
    if (!obj) return;
    obj.opacity = Number(e.target.value);
    $("selObjOpacityVal").textContent = `${obj.opacity}%`;
    renderAll();
  });
  $("selObjRotate").addEventListener("input", (e) => {
    const obj = state.objects.find((o) => o.id === state.selectedObjId);
    if (!obj) return;
    obj.rotation = Number(e.target.value);
    $("selObjRotateVal").textContent = `${obj.rotation}°`;
    renderAll();
  });
  $("btnObjFlipH").addEventListener("click", () => {
    const obj = state.objects.find((o) => o.id === state.selectedObjId);
    if (!obj) return;
    obj.flipH = !obj.flipH;
    pushHistory("좌우 반전");
    renderAll();
  });
  $("btnObjDuplicate").addEventListener("click", () => {
    const obj = state.objects.find((o) => o.id === state.selectedObjId);
    if (!obj) return;
    const copy = { ...obj, id: `obj-${Date.now()}`, x: obj.x + 24, y: obj.y + 24 };
    state.objects.push(copy);
    selectObject(copy.id);
    pushHistory("오브젝트 복제");
    renderLayerList();
    renderAll();
  });
  $("btnObjFront").addEventListener("click", () => {
    const idx = state.objects.findIndex((o) => o.id === state.selectedObjId);
    if (idx < 0) return;
    const [item] = state.objects.splice(idx, 1);
    state.objects.push(item);
    pushHistory("맨 앞으로 이동");
    renderLayerList();
    renderAll();
  });
  $("btnObjDelete").addEventListener("click", () => {
    if (!state.selectedObjId) return;
    state.objects = state.objects.filter((o) => o.id !== state.selectedObjId);
    selectObject(null);
    pushHistory("오브젝트 삭제");
    renderLayerList();
    renderAll();
  });

  // Tab 5: Color & Filters
  const bindFilter = (id, key) => {
    $(id).addEventListener("input", (e) => {
      state.filters[key] = Number(e.target.value);
      $(`${id}Val`).textContent = String(state.filters[key]);
      renderAll();
    });
  };
  bindFilter("fltBrightness", "brightness");
  bindFilter("fltContrast", "contrast");
  bindFilter("fltSaturate", "saturate");
  bindFilter("fltTemp", "temp");
  bindFilter("fltSharpen", "sharpen");
  bindFilter("fltVignette", "vignette");

  $("btnAutoTone").addEventListener("click", () => {
    if (!state.hasImage) return;
    // Analyze histogram to auto-balance brightness & contrast
    const tmp = makeCanvas(160, 120);
    tmp.getContext("2d").drawImage(state.sourceCanvas, 0, 0, 160, 120);
    const data = tmp.getContext("2d").getImageData(0, 0, 160, 120).data;
    let sum = 0,
      cnt = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 20) continue;
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      cnt++;
    }
    const avg = cnt ? sum / cnt : 128;
    state.filters = {
      preset: "none",
      brightness: Math.max(-20, Math.min(24, Math.round((136 - avg) * 0.35))),
      contrast: 12,
      saturate: 14,
      temp: 4,
      sharpen: 16,
      vignette: 0,
    };
    syncControlsFromState();
    pushHistory("자동 밝기·색감 보정");
    renderAll();
    showToast("사진 밝기와 색감을 자동으로 보정했습니다.");
  });
  $("btnResetFilters").addEventListener("click", () => {
    resetFilterValues();
    syncControlsFromState();
    pushHistory("필터 초기화");
    renderAll();
  });

  // Tab 6: Transform & Resize
  $("btnRotLeft").addEventListener("click", () => transformDocument("rotL"));
  $("btnRotRight").addEventListener("click", () => transformDocument("rotR"));
  $("btnFlipH").addEventListener("click", () => transformDocument("flipH"));
  $("btnFlipV").addEventListener("click", () => transformDocument("flipV"));

  $("resizeW").addEventListener("input", () => {
    if ($("resizeLock").checked && state.width > 0) {
      $("resizeH").value = Math.max(16, Math.round((Number($("resizeW").value) * state.height) / state.width));
    }
  });
  $("resizeH").addEventListener("input", () => {
    if ($("resizeLock").checked && state.height > 0) {
      $("resizeW").value = Math.max(16, Math.round((Number($("resizeH").value) * state.width) / state.height));
    }
  });
  document.querySelectorAll("[data-resize]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [rw, rh] = btn.dataset.resize.split("x").map(Number);
      $("resizeW").value = rw;
      $("resizeH").value = rh;
    });
  });
  $("btnApplyResize").addEventListener("click", () => {
    resizeDocument(Number($("resizeW").value), Number($("resizeH").value));
  });

  // Drag & Drop + Clipboard Paste
  const dropZone = $("stageDropZone");
  dropZone.addEventListener("dragover", (e) => e.preventDefault());
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file) openFile(file);
  });
  window.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        openFile(item.getAsFile());
        break;
      }
    }
  });

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && state.selectedObjId) {
      e.preventDefault();
      $("btnObjDelete").click();
      return;
    }
    if (e.code === "Space" && state.tool !== "pan") {
      e.preventDefault();
      state.prevToolBeforeSpace = state.tool;
      setTool("pan");
      return;
    }
    const keyMap = {
      v: "move", m: "select-rect", c: "crop", p: "pencil", b: "brush",
      h: "highlighter", a: "spray", e: "eraser", g: "fill", i: "eyedropper",
      u: "shape", t: "text", x: "mosaic-brush", j: "heal-brush",
    };
    const mapped = keyMap[e.key.toLowerCase()];
    if (mapped && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(mapped);
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" && state.prevToolBeforeSpace) {
      setTool(state.prevToolBeforeSpace);
      state.prevToolBeforeSpace = null;
    }
  });

  window.addEventListener("resize", () => {
    if (state.hasImage) fitZoom();
  });

  renderLayerList();
  fitZoom();
}

initUI();
