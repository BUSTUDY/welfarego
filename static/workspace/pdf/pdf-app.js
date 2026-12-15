// 웰페어고 브라우저 PDF 편집기 (PDF.js Apache-2.0 + pdf-lib MIT + fflate MIT)
// 모든 파일은 브라우저 내부에서만 처리되며 외부 서버로 전송되지 않습니다.

const VENDOR = "/static/workspace-vendor/";
const A4_W = 595.28;
const A4_H = 841.89;
const MAX_HISTORY = 40;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let pdfjsLib = null;
let pdfjsRoot = "";
let pdfLibReady = null;
let fflateMod = null;

// --- Lazy Vendor Loaders ---
async function getPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsRoot = new URL(VENDOR + "pdfjs-dist/", location.href).href;
  const mod = await import(pdfjsRoot + "legacy/build/pdf.min.mjs");
  mod.GlobalWorkerOptions.workerSrc = pdfjsRoot + "legacy/build/pdf.worker.min.mjs";
  pdfjsLib = mod;
  return mod;
}

async function getPdfLib() {
  if (window.PDFLib) return window.PDFLib;
  if (!pdfLibReady) {
    pdfLibReady = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = VENDOR + "pdf-lib/dist/pdf-lib.min.js";
      s.onload = () => resolve(window.PDFLib);
      s.onerror = () => reject(new Error("pdf-lib 라이브러리를 불러올 수 없습니다."));
      document.head.append(s);
    });
  }
  return pdfLibReady;
}

async function getFflate() {
  if (fflateMod) return fflateMod;
  fflateMod = await import(VENDOR + "fflate/esm/browser.js");
  return fflateMod;
}

// --- State ---
// sources: Map<sourceId, { bytes: Uint8Array, pdfjsDoc: PDFDocumentProxy }>
const sources = new Map();
let uidSeq = 1;
const nextId = (prefix = "id") => `${prefix}_${uidSeq++}_${Math.random().toString(36).slice(2, 6)}`;

const state = {
  pages: [],
  activePageId: null,
  selectedAnnId: null,
  tool: "select",
  zoom: 1.0,
  autoFit: true,
  docName: "새_문서",
  savedSigs: [],
  watermark: {
    enabled: false,
    text: "대외비 · 사본",
    size: 44,
    opacity: 18,
    angle: -35,
    color: "#dc2626",
  },
  pageNumbers: {
    enabled: false,
    format: "slash",
    position: "bottom-center",
    start: 1,
    size: 11,
  },
  meta: {
    title: "",
    author: "",
    subject: "",
  },
  options: {
    color: "#111827",
    fontSize: 16,
    fontFamily: "Malgun Gothic, Apple SD Gothic Neo, Noto Sans KR, sans-serif",
    strokeWidth: 3,
    shapeKind: "rect",
    textBg: false,
    bold: false,
  },
};

const history = {
  undo: [],
  redo: [],
};

let renderSeq = 0;
let activeRenderTask = null;
let dragThumbId = null;
let pendingSigForInsert = null;
let pendingStampForInsert = null;

// --- DOM Elements ---
const els = {
  fileOpenPdf: $("#fileOpenPdf"),
  fileAppend: $("#fileAppend"),
  fileInsertImg: $("#fileInsertImg"),
  docFileName: $("#docFileName"),
  btnUndo: $("#btnUndo"),
  btnRedo: $("#btnRedo"),
  btnZoomOut: $("#btnZoomOut"),
  btnZoomFit: $("#btnZoomFit"),
  btnZoomIn: $("#btnZoomIn"),
  zoomLabel: $("#zoomLabel"),
  btnOpenExport: $("#btnOpenExport"),
  btnSavePdf: $("#btnSavePdf"),
  toolBar: $("#toolBar"),
  optColor: $("#optColor"),
  optFontSize: $("#optFontSize"),
  optStroke: $("#optStroke"),
  optStrokeVal: $("#optStrokeVal"),
  optShapeKind: $("#optShapeKind"),
  optTextBg: $("#optTextBg"),
  optBold: $("#optBold"),
  wrapFontSize: $("#wrapFontSize"),
  wrapStroke: $("#wrapStroke"),
  wrapShape: $("#wrapShape"),
  wrapTextBg: $("#wrapTextBg"),
  wrapBold: $("#wrapBold"),
  sidebarPanel: $("#sidebarPanel"),
  inspectorPanel: $("#inspectorPanel"),
  pageCountBadge: $("#pageCountBadge"),
  btnSelectAllPages: $("#btnSelectAllPages"),
  btnClearSelectPages: $("#btnClearSelectPages"),
  btnInsertBlankPage: $("#btnInsertBlankPage"),
  btnExtractSelected: $("#btnExtractSelected"),
  btnSplitZip: $("#btnSplitZip"),
  thumbList: $("#thumbList"),
  stageScroll: $("#stageScroll"),
  welcomePanel: $("#welcomePanel"),
  pageFrame: $("#pageFrame"),
  pdfCanvas: $("#pdfCanvas"),
  docOverlay: $("#docOverlay"),
  drawCanvas: $("#drawCanvas"),
  annOverlay: $("#annOverlay"),
  stageBar: $("#stageBar"),
  btnPrevPage: $("#btnPrevPage"),
  btnNextPage: $("#btnNextPage"),
  pageIndicator: $("#pageIndicator"),
  btnRotateLeft: $("#btnRotateLeft"),
  btnRotateRight: $("#btnRotateRight"),
  btnSavePagePng: $("#btnSavePagePng"),
  paneElement: $("#paneElement"),
  paneDocument: $("#paneDocument"),
  selectedCard: $("#selectedCard"),
  selectedTypeLabel: $("#selectedTypeLabel"),
  selectedTextWrap: $("#selectedTextWrap"),
  selectedColorWrap: $("#selectedColorWrap"),
  selTextContent: $("#selTextContent"),
  selFontFamily: $("#selFontFamily"),
  selFontSize: $("#selFontSize"),
  selBold: $("#selBold"),
  selTextBg: $("#selTextBg"),
  selColor: $("#selColor"),
  selOpacity: $("#selOpacity"),
  btnDelSelected: $("#btnDelSelected"),
  btnDupSelected: $("#btnDupSelected"),
  btnBringFront: $("#btnBringFront"),
  sigTray: $("#sigTray"),
  annCountBadge: $("#annCountBadge"),
  annList: $("#annList"),
  wmEnable: $("#wmEnable"),
  wmText: $("#wmText"),
  wmSize: $("#wmSize"),
  wmOpacity: $("#wmOpacity"),
  wmAngle: $("#wmAngle"),
  wmColor: $("#wmColor"),
  pgNumEnable: $("#pgNumEnable"),
  pgNumFormat: $("#pgNumFormat"),
  pgNumPos: $("#pgNumPos"),
  pgNumStart: $("#pgNumStart"),
  pgNumSize: $("#pgNumSize"),
  metaTitle: $("#metaTitle"),
  metaAuthor: $("#metaAuthor"),
  metaSubject: $("#metaSubject"),
  sigModal: $("#sigModal"),
  sigPad: $("#sigPad"),
  sigInkColor: $("#sigInkColor"),
  sealText: $("#sealText"),
  sealStyle: $("#sealStyle"),
  sealColor: $("#sealColor"),
  sealAddIn: $("#sealAddIn"),
  sealPreviewCanvas: $("#sealPreviewCanvas"),
  exportModal: $("#exportModal"),
  extractRangeInput: $("#extractRangeInput"),
  toast: $("#peToast"),
};

// --- Toast ---
let toastTimer = null;
function showToast(msg, isError = false) {
  els.toast.textContent = msg;
  els.toast.classList.toggle("is-error", isError);
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, isError ? 4200 : 2600);
}

// --- Helpers ---
function getActivePage() {
  return state.pages.find((p) => p.id === state.activePageId) || null;
}

function getActivePageIndex() {
  return state.pages.findIndex((p) => p.id === state.activePageId);
}

function getVisualSizePts(page) {
  const rot = ((page.baseRotation || 0) + (page.extraRotation || 0)) % 360;
  if (rot === 90 || rot === 270) {
    return { w: page.baseHeight, h: page.baseWidth };
  }
  return { w: page.baseWidth, h: page.baseHeight };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "#111827");
  if (!m) return { r: 0.07, g: 0.09, b: 0.15 };
  const n = parseInt(m[1], 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

function sanitizeFileName(name) {
  return (
    (name || "문서")
      .replace(/\.pdf$/i, "")
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .trim()
      .slice(0, 80) || "문서"
  );
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function formatPageNumText(index, total) {
  const n = (Number(state.pageNumbers.start) || 1) + index;
  const maxN = (Number(state.pageNumbers.start) || 1) + total - 1;
  switch (state.pageNumbers.format) {
    case "dash":
      return `- ${n} -`;
    case "plain":
      return `${n}`;
    case "ko":
      return `${n}페이지`;
    case "slash":
    default:
      return `${n} / ${maxN}`;
  }
}

function todayStampLabel() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

// --- History (Undo / Redo) ---
function snapshotState() {
  return JSON.stringify({
    pages: state.pages,
    activePageId: state.activePageId,
    selectedAnnId: state.selectedAnnId,
    watermark: state.watermark,
    pageNumbers: state.pageNumbers,
    meta: state.meta,
  });
}

function pushHistory() {
  history.undo.push(snapshotState());
  if (history.undo.length > MAX_HISTORY) history.undo.shift();
  history.redo.length = 0;
  updateHistoryButtons();
}

function restoreSnapshot(raw) {
  const snap = JSON.parse(raw);
  state.pages = snap.pages;
  state.activePageId = snap.activePageId;
  state.selectedAnnId = snap.selectedAnnId;
  Object.assign(state.watermark, snap.watermark);
  Object.assign(state.pageNumbers, snap.pageNumbers);
  Object.assign(state.meta, snap.meta);
  syncDocumentInputs();
  renderAll();
}

function doUndo() {
  if (!history.undo.length) return;
  history.redo.push(snapshotState());
  restoreSnapshot(history.undo.pop());
  updateHistoryButtons();
  showToast("실행 취소했습니다.");
}

function doRedo() {
  if (!history.redo.length) return;
  history.undo.push(snapshotState());
  restoreSnapshot(history.redo.pop());
  updateHistoryButtons();
  showToast("다시 실행했습니다.");
}

function updateHistoryButtons() {
  els.btnUndo.disabled = history.undo.length === 0;
  els.btnRedo.disabled = history.redo.length === 0;
}

// --- Load PDF / Image / Blank / Sample ---
async function appendPdfFile(file, replace = false) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  await appendPdfBytes(bytes, file.name, replace);
}

async function appendPdfBytes(bytes, filename, replace = false) {
  const pdfjs = await getPdfJs();
  const srcBytes = bytes.slice();
  const loadingTask = pdfjs.getDocument({
    data: srcBytes.slice(),
    isEvalSupported: false,
    cMapUrl: pdfjsRoot + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: pdfjsRoot + "standard_fonts/",
    wasmUrl: pdfjsRoot + "wasm/",
    iccUrl: pdfjsRoot + "iccs/",
  });
  const pdfjsDoc = await loadingTask.promise;
  const sourceId = nextId("src");
  sources.set(sourceId, { bytes: srcBytes, pdfjsDoc });

  if (replace) {
    state.pages = [];
    state.activePageId = null;
    state.selectedAnnId = null;
    history.undo.length = 0;
    history.redo.length = 0;
    state.docName = sanitizeFileName(filename);
    els.docFileName.value = state.docName;
  }

  const newPages = [];
  for (let i = 1; i <= pdfjsDoc.numPages; i++) {
    const p = await pdfjsDoc.getPage(i);
    const baseVp = p.getViewport({ scale: 1, rotation: 0 });
    const rot = ((p.rotate || 0) % 360 + 360) % 360;
    newPages.push({
      id: nextId("pg"),
      kind: "pdf",
      sourceId,
      sourcePageIndex: i - 1,
      baseWidth: baseVp.width,
      baseHeight: baseVp.height,
      baseRotation: rot,
      extraRotation: 0,
      selected: false,
      annotations: [],
    });
    p.cleanup();
  }

  state.pages.push(...newPages);
  if (!state.activePageId && state.pages.length) {
    state.activePageId = state.pages[0].id;
  }
  state.autoFit = true;
}

async function appendImageFileAsPage(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
    reader.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  // Fit onto A4-like PDF point dimensions preserving aspect ratio
  const maxSide = 842;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(120, img.naturalWidth * scale);
  const h = Math.max(120, img.naturalHeight * scale);
  state.pages.push({
    id: nextId("pg"),
    kind: "image",
    imageDataUrl: dataUrl,
    imageType: /jpe?g/i.test(file.type || file.name) ? "jpeg" : "png",
    baseWidth: w,
    baseHeight: h,
    baseRotation: 0,
    extraRotation: 0,
    selected: false,
    annotations: [],
  });
  if (!state.activePageId) state.activePageId = state.pages[0].id;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 디코딩할 수 없습니다."));
    img.src = src;
  });
}

async function handleOpenFiles(fileList, replace = true) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  try {
    if (!replace && state.pages.length) pushHistory();
    let first = replace;
    for (const file of files) {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const isImg = /^image\/(png|jpeg|webp)/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
      if (isPdf) {
        await appendPdfFile(file, first);
        first = false;
      } else if (isImg) {
        if (first) {
          state.pages = [];
          state.activePageId = null;
          state.docName = sanitizeFileName(file.name);
          els.docFileName.value = state.docName;
          first = false;
        }
        await appendImageFileAsPage(file);
      }
    }
    if (!state.pages.length) {
      showToast("지원하는 PDF 또는 이미지(JPG·PNG) 파일을 선택하세요.", true);
      return;
    }
    updateHistoryButtons();
    await renderAll();
    showToast(replace ? `문서를 불러왔습니다 (총 ${state.pages.length}쪽).` : `파일을 합쳤습니다 (총 ${state.pages.length}쪽).`);
  } catch (err) {
    console.error(err);
    showToast("PDF를 열 수 없습니다: " + (err.message || "파일 형식을 확인하세요."), true);
  }
}

function createBlankDoc() {
  state.pages = [
    {
      id: nextId("pg"),
      kind: "blank",
      baseWidth: A4_W,
      baseHeight: A4_H,
      baseRotation: 0,
      extraRotation: 0,
      selected: false,
      annotations: [],
    },
  ];
  state.activePageId = state.pages[0].id;
  state.selectedAnnId = null;
  state.docName = "새_문서";
  els.docFileName.value = state.docName;
  state.autoFit = true;
  history.undo.length = 0;
  history.redo.length = 0;
  updateHistoryButtons();
  renderAll();
  showToast("새 빈 A4 PDF 문서를 만들었습니다.");
}

async function createSamplePdf() {
  try {
    showToast("샘플 PDF를 생성하고 있습니다...");
    const PDFLib = await getPdfLib();
    const doc = await PDFLib.PDFDocument.create();

    const makePagePng = async (drawFn) => {
      const c = document.createElement("canvas");
      c.width = 1190;
      c.height = 1684;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      drawFn(ctx, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, "image/png"));
      return new Uint8Array(await blob.arrayBuffer());
    };

    const p1Bytes = await makePagePng((ctx, W, H) => {
      ctx.fillStyle = "#1d4ed8";
      ctx.fillRect(0, 0, W, 150);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 46px Malgun Gothic, Apple SD Gothic Neo, sans-serif";
      ctx.fillText("웰페어고 업무 안내문 (샘플 PDF)", 76, 94);
      ctx.font = "24px Malgun Gothic, Apple SD Gothic Neo, sans-serif";
      ctx.fillStyle = "#dbeafe";
      ctx.fillText("브라우저 무료 PDF 편집기 체험용 2쪽 문서", 76, 130);

      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 30px Malgun Gothic, Apple SD Gothic Neo, sans-serif";
      ctx.fillText("1. 문서 개요", 76, 240);

      ctx.font = "23px Malgun Gothic, Apple SD Gothic Neo, sans-serif";
      ctx.fillStyle = "#334155";
      const lines = [
        "이 문서는 웰페어고 PDF 편집기 기능을 바로 시험해 볼 수 있는 체험용 샘플입니다.",
        "상단 도구에서 텍스트, 화이트아웃, 개인정보 가리기, 형광펜, 서명·도장 기능을",
        "자유롭게 사용해 보신 뒤 [PDF 저장]을 눌러 편집 결과를 확인하세요.",
      ];
      lines.forEach((ln, idx) => ctx.fillText(ln, 76, 294 + idx * 42));

      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.strokeRect(76, 455, W - 152, 260);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(78, 457, W - 156, 62);
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 24px Malgun Gothic, sans-serif";
      ctx.fillText("항목", 104, 496);
      ctx.fillText("내용 (화이트아웃·가리기 테스트 영역)", 360, 496);

      const rows = [
        ["담당자 성명", "홍길동 (예시)"],
        ["연락처", "010-1234-5678  ← 개인정보 가리기 도구로 마스킹해 보세요"],
        ["시행 일자", "2026년 12월 15일"],
      ];
      ctx.font = "22px Malgun Gothic, sans-serif";
      rows.forEach(([k, v], i) => {
        const y = 568 + i * 56;
        ctx.beginPath();
        ctx.moveTo(76, y - 34);
        ctx.lineTo(W - 76, y - 34);
        ctx.stroke();
        ctx.fillStyle = "#1e293b";
        ctx.fillText(k, 104, y);
        ctx.fillStyle = "#475569";
        ctx.fillText(v, 360, y);
      });

      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 28px Malgun Gothic, sans-serif";
      ctx.fillText("2. 결재 및 서명란", 76, 820);
      ctx.strokeRect(76, 855, W - 152, 230);
      ctx.font = "22px Malgun Gothic, sans-serif";
      ctx.fillStyle = "#64748b";
      ctx.fillText("아래 공간에 [서명 · 도장] 또는 [스탬프] 도구를 눌러 서명이나 도장을 찍어 보세요.", 104, 905);
      ctx.fillText("작성자 서명 : ___________________________   (인)", 104, 1020);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "19px Malgun Gothic, sans-serif";
      ctx.fillText("welfarego.co.kr · 모든 PDF 편집은 브라우저 내부에서만 안전하게 처리됩니다.", 76, H - 70);
    });

    const p2Bytes = await makePagePng((ctx, W, H) => {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, W, 110);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 36px Malgun Gothic, sans-serif";
      ctx.fillText("2페이지 · 페이지 순서 변경 / 회전 / 분할 테스트", 76, 70);

      ctx.fillStyle = "#1e293b";
      ctx.font = "24px Malgun Gothic, sans-serif";
      const tips = [
        "• 왼쪽 페이지 목록에서 썸네일을 드래그해 1페이지와 2페이지 순서를 바꿀 수 있습니다.",
        "• 하단 바 또는 썸네일 버튼으로 페이지를 90° 회전하거나 복제·삭제할 수 있습니다.",
        "• 오른쪽 [워터마크 · 쪽번호] 탭에서 전체 페이지 워터마크와 쪽 번호를 일괄 추가하세요.",
        "• 상단 [+ PDF·이미지 합치기] 버튼으로 다른 PDF나 사진을 뒤에 이어 붙일 수 있습니다.",
      ];
      tips.forEach((t, i) => ctx.fillText(t, 76, 220 + i * 64));

      ctx.fillStyle = "#eff6ff";
      ctx.fillRect(76, 520, W - 152, 220);
      ctx.strokeStyle = "#93c5fd";
      ctx.lineWidth = 2;
      ctx.strokeRect(76, 520, W - 152, 220);
      ctx.fillStyle = "#1d4ed8";
      ctx.font = "bold 28px Malgun Gothic, sans-serif";
      ctx.fillText("메모 공간", 110, 580);
      ctx.fillStyle = "#334155";
      ctx.font = "22px Malgun Gothic, sans-serif";
      ctx.fillText("텍스트 도구나 펜 도구로 자유롭게 메모를 남겨 보세요.", 110, 635);
    });

    for (const pngBytes of [p1Bytes, p2Bytes]) {
      const img = await doc.embedPng(pngBytes);
      const pg = doc.addPage([A4_W, A4_H]);
      pg.drawImage(img, { x: 0, y: 0, width: A4_W, height: A4_H });
    }
    const pdfBytes = await doc.save();
    await appendPdfBytes(pdfBytes, "웰페어고_샘플_안내문.pdf", true);
    await renderAll();
    showToast("2쪽 샘플 PDF를 불러왔습니다. 자유롭게 편집해 보세요!");
  } catch (err) {
    console.error(err);
    showToast("샘플 PDF 생성 중 오류: " + (err?.message || err), true);
  }
}

// --- Rendering ---
async function renderAll() {
  const hasPages = state.pages.length > 0;
  els.welcomePanel.hidden = hasPages;
  els.pageFrame.hidden = !hasPages;
  els.stageBar.hidden = !hasPages;
  els.btnSavePdf.disabled = !hasPages;
  els.btnOpenExport.disabled = !hasPages;
  els.btnSelectAllPages.disabled = !hasPages;
  els.btnClearSelectPages.disabled = !hasPages;
  els.btnInsertBlankPage.disabled = !hasPages;
  els.btnSplitZip.disabled = !hasPages;
  els.pageCountBadge.textContent = `${state.pages.length}쪽`;

  if (hasPages && !getActivePage()) {
    state.activePageId = state.pages[0].id;
  }

  updateExtractSelectedButton();
  await renderActivePage();
  renderThumbnails();
  renderInspector();
}

function updateExtractSelectedButton() {
  const count = state.pages.filter((p) => p.selected).length;
  els.btnExtractSelected.disabled = count === 0;
  els.btnExtractSelected.textContent = count > 0 ? `선택 추출 (${count})` : "선택 추출";
}

function computeDisplayScale(page) {
  const { w } = getVisualSizePts(page);
  if (state.autoFit) {
    const availW = Math.max(320, els.stageScroll.clientWidth - 68);
    const fitZoom = clamp(availW / w, 0.45, 1.55);
    state.zoom = Math.round(fitZoom * 20) / 20;
    state.autoFit = false;
  }
  els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  return state.zoom;
}

async function renderActivePage() {
  const page = getActivePage();
  if (!page) return;
  const idx = getActivePageIndex();
  els.pageIndicator.textContent = `${idx + 1} / ${state.pages.length}`;
  els.btnPrevPage.disabled = idx <= 0;
  els.btnNextPage.disabled = idx >= state.pages.length - 1;

  const seq = ++renderSeq;
  if (activeRenderTask) {
    try {
      activeRenderTask.cancel();
    } catch (_) {}
    activeRenderTask = null;
  }

  const scale = computeDisplayScale(page);
  const { w: visW, h: visH } = getVisualSizePts(page);
  const cssW = Math.round(visW * scale);
  const cssH = Math.round(visH * scale);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  els.pageFrame.style.width = `${cssW}px`;
  els.pageFrame.style.height = `${cssH}px`;
  els.pdfCanvas.width = Math.max(1, Math.round(cssW * dpr));
  els.pdfCanvas.height = Math.max(1, Math.round(cssH * dpr));
  els.drawCanvas.width = els.pdfCanvas.width;
  els.drawCanvas.height = els.pdfCanvas.height;

  const ctx = els.pdfCanvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, els.pdfCanvas.width, els.pdfCanvas.height);

  if (page.kind === "pdf") {
    const src = sources.get(page.sourceId);
    if (src) {
      const pdfPage = await src.pdfjsDoc.getPage(page.sourcePageIndex + 1);
      if (seq !== renderSeq) return;
      const totalRot = ((page.baseRotation || 0) + (page.extraRotation || 0)) % 360;
      const viewport = pdfPage.getViewport({ scale: scale * dpr, rotation: totalRot });
      activeRenderTask = pdfPage.render({
        canvas: els.pdfCanvas,
        canvasContext: ctx,
        viewport,
        background: "#ffffff",
      });
      try {
        await activeRenderTask.promise;
      } catch (e) {
        if (e && e.name !== "RenderingCancelledException") console.error(e);
      } finally {
        activeRenderTask = null;
      }
    }
  } else if (page.kind === "image") {
    const img = await loadImage(page.imageDataUrl);
    if (seq !== renderSeq) return;
    const rot = (page.extraRotation || 0) % 360;
    ctx.save();
    ctx.translate(els.pdfCanvas.width / 2, els.pdfCanvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const drawW = rot === 90 || rot === 270 ? els.pdfCanvas.height : els.pdfCanvas.width;
    const drawH = rot === 90 || rot === 270 ? els.pdfCanvas.width : els.pdfCanvas.height;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  renderDocOverlay(page, scale);
  renderAnnotations(page, scale);
}

function renderDocOverlay(page, scale) {
  els.docOverlay.replaceChildren();
  const idx = getActivePageIndex();

  if (state.watermark.enabled && state.watermark.text.trim()) {
    const wm = document.createElement("div");
    wm.className = "pe-wm-preview";
    wm.textContent = state.watermark.text;
    wm.style.fontSize = `${Math.max(10, state.watermark.size * scale)}px`;
    wm.style.color = state.watermark.color;
    wm.style.opacity = String(clamp(state.watermark.opacity, 5, 90) / 100);
    wm.style.transform = `translate(-50%, -50%) rotate(${state.watermark.angle}deg)`;
    els.docOverlay.append(wm);
  }

  if (state.pageNumbers.enabled) {
    const pn = document.createElement("div");
    pn.className = "pe-pgnum-preview";
    pn.textContent = formatPageNumText(idx, state.pages.length);
    pn.style.fontSize = `${Math.max(8, state.pageNumbers.size * scale)}px`;
    pn.style.color = "#334155";
    const margin = Math.round(18 * scale);
    const pos = state.pageNumbers.position;
    if (pos === "bottom-center") {
      pn.style.bottom = `${margin}px`;
      pn.style.left = "50%";
      pn.style.transform = "translateX(-50%)";
    } else if (pos === "bottom-right") {
      pn.style.bottom = `${margin}px`;
      pn.style.right = `${margin}px`;
    } else if (pos === "bottom-left") {
      pn.style.bottom = `${margin}px`;
      pn.style.left = `${margin}px`;
    } else {
      pn.style.top = `${margin}px`;
      pn.style.right = `${margin}px`;
    }
    els.docOverlay.append(pn);
  }
}

function renderAnnotations(page, scale) {
  els.annOverlay.replaceChildren();
  els.annOverlay.className = `pe-overlay tool-${state.tool}`;

  for (const ann of page.annotations) {
    const node = document.createElement("div");
    node.className = "pe-ann";
    node.dataset.annId = ann.id;
    if (ann.id === state.selectedAnnId) node.classList.add("is-selected");
    if (ann.type === "highlight") node.classList.add("pe-ann-highlight");

    node.style.left = `${ann.x * 100}%`;
    node.style.top = `${ann.y * 100}%`;
    node.style.width = `${ann.w * 100}%`;
    node.style.height = `${ann.h * 100}%`;
    node.style.opacity = String(ann.opacity ?? 1);

    if (ann.type === "text") {
      const body = document.createElement("div");
      body.className = "pe-ann-text-body";
      body.textContent = ann.text || "";
      body.style.fontFamily = ann.fontFamily || state.options.fontFamily;
      body.style.fontSize = `${Math.max(8, (ann.fontSize || 16) * scale)}px`;
      body.style.fontWeight = ann.bold ? "700" : "400";
      body.style.color = ann.color || "#111827";
      if (ann.bgColor) body.style.background = ann.bgColor;
      node.append(body);
    } else if (ann.type === "whiteout") {
      node.style.background = "#ffffff";
      if (ann.id === state.selectedAnnId) {
        node.style.outline = "1px dashed #94a3b8";
      }
    } else if (ann.type === "redact") {
      node.style.background = "#000000";
    } else if (ann.type === "highlight") {
      node.style.background = ann.color || "#fde047";
      node.style.borderRadius = "2px";
    } else if (ann.type === "image" || ann.type === "signature" || ann.type === "stamp") {
      const img = document.createElement("img");
      img.className = "pe-ann-img";
      img.src = ann.dataUrl;
      img.alt = ann.label || ann.type;
      node.append(img);
    } else if (ann.type === "shape") {
      node.append(buildShapeSvg(ann, scale));
    } else if (ann.type === "draw") {
      node.append(buildFreehandSvg(ann, scale));
    }

    if (ann.id === state.selectedAnnId) {
      for (const dir of ["nw", "ne", "sw", "se"]) {
        const h = document.createElement("span");
        h.className = "pe-handle";
        h.dataset.dir = dir;
        node.append(h);
      }
      const del = document.createElement("button");
      del.type = "button";
      del.className = "pe-ann-quickdel";
      del.title = "삭제";
      del.textContent = "×";
      del.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        deleteAnnotation(ann.id);
      });
      node.append(del);
    }

    els.annOverlay.append(node);
  }
}

function buildShapeSvg(ann, scale) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "pe-ann-svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  const sw = Math.max(1.5, (ann.strokeWidth || 3) * (scale * 0.7));
  const color = ann.color || "#dc2626";

  if (ann.shapeKind === "rect") {
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    r.setAttribute("x", "2");
    r.setAttribute("y", "2");
    r.setAttribute("width", "96");
    r.setAttribute("height", "96");
    r.setAttribute("fill", "none");
    r.setAttribute("stroke", color);
    r.setAttribute("stroke-width", String(sw));
    r.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(r);
  } else if (ann.shapeKind === "ellipse") {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "ellipse");
    el.setAttribute("cx", "50");
    el.setAttribute("cy", "50");
    el.setAttribute("rx", "48");
    el.setAttribute("ry", "48");
    el.setAttribute("fill", "none");
    el.setAttribute("stroke", color);
    el.setAttribute("stroke-width", String(sw));
    el.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(el);
  } else if (ann.shapeKind === "line" || ann.shapeKind === "arrow") {
    const x1 = ann.flipX ? 96 : 4;
    const y1 = ann.flipY ? 96 : 4;
    const x2 = ann.flipX ? 4 : 96;
    const y2 = ann.flipY ? 4 : 96;
    const ln = document.createElementNS("http://www.w3.org/2000/svg", "line");
    ln.setAttribute("x1", String(x1));
    ln.setAttribute("y1", String(y1));
    ln.setAttribute("x2", String(x2));
    ln.setAttribute("y2", String(y2));
    ln.setAttribute("stroke", color);
    ln.setAttribute("stroke-width", String(sw));
    ln.setAttribute("stroke-linecap", "round");
    ln.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(ln);
    if (ann.shapeKind === "arrow") {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = 16;
      const p1x = x2 - head * Math.cos(ang - 0.5);
      const p1y = y2 - head * Math.sin(ang - 0.5);
      const p2x = x2 - head * Math.cos(ang + 0.5);
      const p2y = y2 - head * Math.sin(ang + 0.5);
      const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      poly.setAttribute("points", `${p1x},${p1y} ${x2},${y2} ${p2x},${p2y}`);
      poly.setAttribute("fill", "none");
      poly.setAttribute("stroke", color);
      poly.setAttribute("stroke-width", String(sw));
      poly.setAttribute("stroke-linecap", "round");
      poly.setAttribute("stroke-linejoin", "round");
      poly.setAttribute("vector-effect", "non-scaling-stroke");
      svg.append(poly);
    }
  } else if (ann.shapeKind === "check") {
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("points", "14,54 40,80 86,20");
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", color);
    poly.setAttribute("stroke-width", String(Math.max(2.5, sw * 1.4)));
    poly.setAttribute("stroke-linecap", "round");
    poly.setAttribute("stroke-linejoin", "round");
    poly.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(poly);
  }
  return svg;
}

function buildFreehandSvg(ann, scale) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "pe-ann-svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  const pts = (ann.points || []).map((p) => `${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`).join(" ");
  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("points", pts);
  poly.setAttribute("fill", "none");
  poly.setAttribute("stroke", ann.color || "#1d4ed8");
  poly.setAttribute("stroke-width", String(Math.max(1.5, (ann.strokeWidth || 3) * scale)));
  poly.setAttribute("stroke-linecap", "round");
  poly.setAttribute("stroke-linejoin", "round");
  poly.setAttribute("vector-effect", "non-scaling-stroke");
  svg.append(poly);
  return svg;
}

// --- Thumbnails ---
function renderThumbnails() {
  els.thumbList.replaceChildren();
  if (!state.pages.length) {
    const empty = document.createElement("div");
    empty.className = "pe-thumb-empty";
    empty.innerHTML = "PDF 파일을 열면<br>페이지 썸네일이 여기에 표시됩니다.<br><br>드래그로 순서를 바꾸거나<br>회전·복제·삭제할 수 있습니다.";
    els.thumbList.append(empty);
    return;
  }

  state.pages.forEach((page, idx) => {
    const card = document.createElement("div");
    card.className = "pe-thumb" + (page.id === state.activePageId ? " is-active" : "");
    card.draggable = true;
    card.dataset.pageId = page.id;

    // Top row: checkbox + page number
    const top = document.createElement("div");
    top.className = "pe-thumb-top";
    const chkWrap = document.createElement("label");
    chkWrap.className = "pe-thumb-check";
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = !!page.selected;
    chk.addEventListener("click", (e) => e.stopPropagation());
    chk.addEventListener("change", () => {
      page.selected = chk.checked;
      updateExtractSelectedButton();
    });
    const numSpan = document.createElement("span");
    numSpan.textContent = `${idx + 1}쪽`;
    chkWrap.append(chk, numSpan);

    const rotInfo = document.createElement("span");
    rotInfo.style.color = "#64748b";
    rotInfo.style.fontSize = "0.7rem";
    const rot = (page.extraRotation || 0) % 360;
    rotInfo.textContent = rot ? `${rot}°` : "";
    top.append(chkWrap, rotInfo);

    // Preview canvas
    const preview = document.createElement("div");
    preview.className = "pe-thumb-preview";
    const cvs = document.createElement("canvas");
    cvs.width = 120;
    cvs.height = 160;
    preview.append(cvs);
    if (page.annotations.length > 0) {
      const badge = document.createElement("span");
      badge.className = "pe-thumb-ann-dot";
      badge.textContent = `+${page.annotations.length}`;
      preview.append(badge);
    }
    paintThumbCanvas(page, cvs);

    // Quick page actions
    const acts = document.createElement("div");
    acts.className = "pe-thumb-actions";
    const mkAct = (label, title, fn, opts = {}) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pe-thumb-act" + (opts.del ? " is-del" : "");
      b.textContent = label;
      b.title = title;
      b.disabled = !!opts.disabled;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        fn();
      });
      return b;
    };

    acts.append(
      mkAct("↑", "위로 이동", () => movePage(idx, idx - 1), { disabled: idx === 0 }),
      mkAct("↓", "아래로 이동", () => movePage(idx, idx + 1), { disabled: idx === state.pages.length - 1 }),
      mkAct("↻", "90° 회전", () => rotatePage(page.id, 90)),
      mkAct("복제", "페이지 복제", () => duplicatePage(idx)),
      mkAct("삭제", "페이지 삭제", () => deletePage(idx), { del: true, disabled: state.pages.length <= 1 })
    );

    card.append(top, preview, acts);
    card.addEventListener("click", () => {
      state.activePageId = page.id;
      state.selectedAnnId = null;
      renderAll();
    });

    // Drag-and-drop reorder
    card.addEventListener("dragstart", (e) => {
      dragThumbId = page.id;
      card.classList.add("is-dragging");
      e.dataTransfer.effectAllowed = "move";
    });
    card.addEventListener("dragend", () => {
      dragThumbId = null;
      card.classList.remove("is-dragging");
      $$(".pe-thumb").forEach((n) => n.classList.remove("is-drop-before", "is-drop-after"));
    });
    card.addEventListener("dragover", (e) => {
      if (!dragThumbId || dragThumbId === page.id) return;
      e.preventDefault();
      const rect = card.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      card.classList.toggle("is-drop-before", before);
      card.classList.toggle("is-drop-after", !before);
    });
    card.addEventListener("dragleave", () => {
      card.classList.remove("is-drop-before", "is-drop-after");
    });
    card.addEventListener("drop", (e) => {
      e.preventDefault();
      if (!dragThumbId || dragThumbId === page.id) return;
      const fromIdx = state.pages.findIndex((p) => p.id === dragThumbId);
      const rect = card.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      let toIdx = state.pages.findIndex((p) => p.id === page.id);
      if (!before) toIdx += 1;
      if (fromIdx < toIdx) toIdx -= 1;
      movePage(fromIdx, toIdx);
    });

    els.thumbList.append(card);
  });
}

async function paintThumbCanvas(page, canvas) {
  const { w: visW, h: visH } = getVisualSizePts(page);
  const scale = Math.min(136 / visW, 160 / visH);
  canvas.width = Math.max(1, Math.round(visW * scale));
  canvas.height = Math.max(1, Math.round(visH * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (page.kind === "pdf") {
    const src = sources.get(page.sourceId);
    if (!src) return;
    try {
      const pdfPage = await src.pdfjsDoc.getPage(page.sourcePageIndex + 1);
      const totalRot = ((page.baseRotation || 0) + (page.extraRotation || 0)) % 360;
      const vp = pdfPage.getViewport({ scale, rotation: totalRot });
      await pdfPage.render({ canvas, canvasContext: ctx, viewport: vp, background: "#ffffff" }).promise;
    } catch (_) {}
  } else if (page.kind === "image") {
    try {
      const img = await loadImage(page.imageDataUrl);
      const rot = (page.extraRotation || 0) % 360;
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rot * Math.PI) / 180);
      const dw = rot === 90 || rot === 270 ? canvas.height : canvas.width;
      const dh = rot === 90 || rot === 270 ? canvas.width : canvas.height;
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    } catch (_) {}
  }
}

// --- Page Operations ---
function movePage(fromIdx, toIdx) {
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= state.pages.length || toIdx >= state.pages.length || fromIdx === toIdx) return;
  pushHistory();
  const [item] = state.pages.splice(fromIdx, 1);
  state.pages.splice(toIdx, 0, item);
  renderAll();
}

function rotatePage(pageId, delta) {
  const page = state.pages.find((p) => p.id === pageId);
  if (!page) return;
  pushHistory();
  page.extraRotation = (((page.extraRotation || 0) + delta) % 360 + 360) % 360;
  renderAll();
}

function duplicatePage(idx) {
  const src = state.pages[idx];
  if (!src) return;
  pushHistory();
  const clone = JSON.parse(JSON.stringify(src));
  clone.id = nextId("pg");
  clone.selected = false;
  clone.annotations.forEach((a) => {
    a.id = nextId("ann");
  });
  state.pages.splice(idx + 1, 0, clone);
  state.activePageId = clone.id;
  renderAll();
  showToast("페이지를 복제했습니다.");
}

function deletePage(idx) {
  if (state.pages.length <= 1) {
    showToast("최소 1쪽은 유지해야 합니다.", true);
    return;
  }
  pushHistory();
  const removed = state.pages.splice(idx, 1)[0];
  if (state.activePageId === removed.id) {
    state.activePageId = state.pages[Math.min(idx, state.pages.length - 1)].id;
    state.selectedAnnId = null;
  }
  renderAll();
  showToast("페이지를 삭제했습니다.");
}

function insertBlankPageAfterCurrent() {
  pushHistory();
  const idx = Math.max(0, getActivePageIndex());
  const blank = {
    id: nextId("pg"),
    kind: "blank",
    baseWidth: A4_W,
    baseHeight: A4_H,
    baseRotation: 0,
    extraRotation: 0,
    selected: false,
    annotations: [],
  };
  state.pages.splice(idx + 1, 0, blank);
  state.activePageId = blank.id;
  state.selectedAnnId = null;
  renderAll();
  showToast("빈 A4 페이지를 추가했습니다.");
}

// --- Tool Selection & Options ---
function setTool(tool) {
  state.tool = tool;
  $$("#toolBar .pe-tool-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.tool === tool);
  });
  els.annOverlay.className = `pe-overlay tool-${tool}`;

  // Adjust contextual options visibility
  els.wrapFontSize.hidden = tool !== "text";
  els.wrapTextBg.hidden = tool !== "text";
  els.wrapBold.hidden = tool !== "text";
  els.wrapStroke.hidden = !(tool === "draw" || tool === "shape");
  els.wrapShape.hidden = tool !== "shape";

  // Smart default colors per tool
  if (tool === "highlight" && state.options.color === "#111827") {
    state.options.color = "#facc15";
    els.optColor.value = "#facc15";
  } else if (tool === "text" && state.options.color === "#facc15") {
    state.options.color = "#111827";
    els.optColor.value = "#111827";
  }

  if (tool === "signature") {
    openSigModal();
  } else if (tool === "image") {
    if (!getActivePage()) {
      showToast("먼저 PDF 파일을 열거나 새 문서를 만드세요.", true);
      setTool("select");
      return;
    }
    els.fileInsertImg.value = "";
    els.fileInsertImg.click();
  }
}

// --- Canvas Interaction (Create, Select, Drag, Resize, Inline Edit) ---
let interaction = null;

function getOverlayRelPos(e) {
  const rect = els.annOverlay.getBoundingClientRect();
  return {
    x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
    y: clamp((e.clientY - rect.top) / rect.height, 0, 1),
    rect,
  };
}

els.annOverlay.addEventListener("pointerdown", (e) => {
  const page = getActivePage();
  if (!page) return;
  if (e.button !== 0) return;

  // Check if clicking inside an actively editing text box
  const editingNode = e.target.closest(".pe-ann.is-editing");
  if (editingNode) return;

  const handleEl = e.target.closest(".pe-handle");
  const annNode = e.target.closest(".pe-ann");

  // 1) Resize handle drag
  if (handleEl && annNode) {
    e.preventDefault();
    const ann = page.annotations.find((a) => a.id === annNode.dataset.annId);
    if (!ann) return;
    pushHistory();
    const pos = getOverlayRelPos(e);
    interaction = {
      mode: "resize",
      dir: handleEl.dataset.dir,
      ann,
      startX: pos.x,
      startY: pos.y,
      orig: { x: ann.x, y: ann.y, w: ann.w, h: ann.h },
    };
    els.annOverlay.setPointerCapture(e.pointerId);
    return;
  }

  // 2) Select / drag existing annotation
  if (annNode && (state.tool === "select" || annNode.dataset.annId === state.selectedAnnId)) {
    e.preventDefault();
    const ann = page.annotations.find((a) => a.id === annNode.dataset.annId);
    if (!ann) return;
    state.selectedAnnId = ann.id;
    renderAnnotations(page, state.zoom);
    renderInspector();
    const pos = getOverlayRelPos(e);
    interaction = {
      mode: "move",
      ann,
      moved: false,
      startX: pos.x,
      startY: pos.y,
      origX: ann.x,
      origY: ann.y,
    };
    els.annOverlay.setPointerCapture(e.pointerId);
    return;
  }

  // Clicked empty page space
  const pos = getOverlayRelPos(e);

  if (state.tool === "select") {
    state.selectedAnnId = null;
    renderAnnotations(page, state.zoom);
    renderInspector();
    return;
  }

  // 3) Text creation on click
  if (state.tool === "text") {
    e.preventDefault();
    pushHistory();
    const ann = {
      id: nextId("ann"),
      type: "text",
      x: clamp(pos.x, 0.02, 0.72),
      y: clamp(pos.y, 0.02, 0.9),
      w: 0.28,
      h: 0.055,
      text: "텍스트 입력",
      fontSize: Number(state.options.fontSize) || 16,
      fontFamily: state.options.fontFamily,
      bold: state.options.bold,
      color: state.options.color,
      bgColor: state.options.textBg ? "#ffffff" : "",
      opacity: 1,
    };
    page.annotations.push(ann);
    state.selectedAnnId = ann.id;
    setTool("select");
    renderAnnotations(page, state.zoom);
    renderThumbnails();
    renderInspector();
    startInlineTextEdit(ann.id);
    return;
  }

  // 4) Stamp click placement (if a pending stamp is ready)
  if (state.tool === "stamp") {
    e.preventDefault();
    const label = pendingStampForInsert?.label || "승인";
    const color = pendingStampForInsert?.color || "#dc2626";
    placeStampOnPage(label, color, pos.x, pos.y);
    return;
  }

  // 5) Freehand pen drawing
  if (state.tool === "draw") {
    e.preventDefault();
    pushHistory();
    interaction = {
      mode: "draw",
      points: [{ x: pos.x, y: pos.y }],
      color: state.options.color,
      strokeWidth: Number(state.options.strokeWidth) || 3,
    };
    els.annOverlay.setPointerCapture(e.pointerId);
    paintLiveDraw();
    return;
  }

  // 6) Drag-to-create box tools (whiteout, redact, highlight, shape)
  if (["whiteout", "redact", "highlight", "shape"].includes(state.tool)) {
    e.preventDefault();
    pushHistory();
    const ann = {
      id: nextId("ann"),
      type: state.tool,
      x: pos.x,
      y: pos.y,
      w: 0.01,
      h: 0.01,
      color: state.tool === "whiteout" ? "#ffffff" : state.tool === "redact" ? "#000000" : state.options.color,
      strokeWidth: Number(state.options.strokeWidth) || 3,
      shapeKind: state.options.shapeKind,
      opacity: state.tool === "highlight" ? 0.38 : 1,
      flipX: false,
      flipY: false,
    };
    page.annotations.push(ann);
    state.selectedAnnId = ann.id;
    interaction = {
      mode: "create-box",
      ann,
      anchorX: pos.x,
      anchorY: pos.y,
    };
    els.annOverlay.setPointerCapture(e.pointerId);
    renderAnnotations(page, state.zoom);
  }
});

els.annOverlay.addEventListener("pointermove", (e) => {
  if (!interaction) return;
  const page = getActivePage();
  if (!page) return;
  const pos = getOverlayRelPos(e);

  if (interaction.mode === "move") {
    const dx = pos.x - interaction.startX;
    const dy = pos.y - interaction.startY;
    if (!interaction.moved && (Math.abs(dx) > 0.003 || Math.abs(dy) > 0.003)) {
      pushHistory();
      interaction.moved = true;
    }
    if (interaction.moved) {
      interaction.ann.x = clamp(interaction.origX + dx, 0, 1 - interaction.ann.w);
      interaction.ann.y = clamp(interaction.origY + dy, 0, 1 - interaction.ann.h);
      const node = els.annOverlay.querySelector(`[data-ann-id="${interaction.ann.id}"]`);
      if (node) {
        node.style.left = `${interaction.ann.x * 100}%`;
        node.style.top = `${interaction.ann.y * 100}%`;
      }
    }
  } else if (interaction.mode === "resize") {
    const dx = pos.x - interaction.startX;
    const dy = pos.y - interaction.startY;
    const o = interaction.orig;
    let { x, y, w, h } = o;
    const minS = 0.02;
    if (interaction.dir.includes("e")) w = clamp(o.w + dx, minS, 1 - o.x);
    if (interaction.dir.includes("s")) h = clamp(o.h + dy, minS, 1 - o.y);
    if (interaction.dir.includes("w")) {
      const nx = clamp(o.x + dx, 0, o.x + o.w - minS);
      w = o.x + o.w - nx;
      x = nx;
    }
    if (interaction.dir.includes("n")) {
      const ny = clamp(o.y + dy, 0, o.y + o.h - minS);
      h = o.y + o.h - ny;
      y = ny;
    }
    Object.assign(interaction.ann, { x, y, w, h });
    renderAnnotations(page, state.zoom);
  } else if (interaction.mode === "create-box") {
    const ax = interaction.anchorX;
    const ay = interaction.anchorY;
    interaction.ann.x = Math.min(ax, pos.x);
    interaction.ann.y = Math.min(ay, pos.y);
    interaction.ann.w = Math.max(0.015, Math.abs(pos.x - ax));
    interaction.ann.h = Math.max(0.015, Math.abs(pos.y - ay));
    interaction.ann.flipX = pos.x < ax;
    interaction.ann.flipY = pos.y < ay;
    renderAnnotations(page, state.zoom);
  } else if (interaction.mode === "draw") {
    const last = interaction.points[interaction.points.length - 1];
    if (Math.hypot(pos.x - last.x, pos.y - last.y) > 0.0025) {
      interaction.points.push({ x: pos.x, y: pos.y });
      paintLiveDraw();
    }
  }
});

els.annOverlay.addEventListener("pointerup", () => {
  if (!interaction) return;
  const page = getActivePage();
  const mode = interaction.mode;

  if (mode === "draw" && page) {
    const pts = interaction.points;
    clearLiveDraw();
    if (pts.length >= 2) {
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = 0.008;
      minX = Math.max(0, minX - pad);
      minY = Math.max(0, minY - pad);
      maxX = Math.min(1, maxX + pad);
      maxY = Math.min(1, maxY + pad);
      const bw = Math.max(0.02, maxX - minX);
      const bh = Math.max(0.02, maxY - minY);
      const normPts = pts.map((p) => ({
        x: (p.x - minX) / bw,
        y: (p.y - minY) / bh,
      }));
      const ann = {
        id: nextId("ann"),
        type: "draw",
        x: minX,
        y: minY,
        w: bw,
        h: bh,
        points: normPts,
        color: interaction.color,
        strokeWidth: interaction.strokeWidth,
        opacity: 1,
      };
      page.annotations.push(ann);
      state.selectedAnnId = ann.id;
      renderAnnotations(page, state.zoom);
      renderThumbnails();
      renderInspector();
    }
  } else if (mode === "create-box" && page) {
    if (interaction.ann.w < 0.025 && interaction.ann.h < 0.025) {
      interaction.ann.w = interaction.ann.type === "shape" && interaction.ann.shapeKind === "check" ? 0.06 : 0.16;
      interaction.ann.h = interaction.ann.type === "highlight" ? 0.032 : 0.06;
    }
    renderAnnotations(page, state.zoom);
    renderThumbnails();
    renderInspector();
  } else if (mode === "move" || mode === "resize") {
    renderInspector();
  }
  interaction = null;
});

// Double-click text to edit inline
els.annOverlay.addEventListener("dblclick", (e) => {
  const annNode = e.target.closest(".pe-ann");
  if (!annNode) return;
  const page = getActivePage();
  const ann = page?.annotations.find((a) => a.id === annNode.dataset.annId);
  if (ann && ann.type === "text") {
    startInlineTextEdit(ann.id);
  }
});

function startInlineTextEdit(annId) {
  const page = getActivePage();
  const ann = page?.annotations.find((a) => a.id === annId);
  const node = els.annOverlay.querySelector(`[data-ann-id="${annId}"]`);
  if (!ann || !node) return;
  const body = node.querySelector(".pe-ann-text-body");
  if (!body) return;
  node.classList.add("is-editing");
  body.contentEditable = "true";
  body.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(body);
  sel.removeAllRanges();
  sel.addRange(range);

  const finish = () => {
    body.contentEditable = "false";
    node.classList.remove("is-editing");
    ann.text = body.innerText.replace(/\r/g, "");
    els.selTextContent.value = ann.text;
    renderInspector();
  };
  body.addEventListener("blur", finish, { once: true });
}

function paintLiveDraw() {
  const ctx = els.drawCanvas.getContext("2d");
  ctx.clearRect(0, 0, els.drawCanvas.width, els.drawCanvas.height);
  if (!interaction || interaction.mode !== "draw") return;
  const pts = interaction.points;
  if (pts.length < 2) return;
  const dpr = els.drawCanvas.width / Math.max(1, els.pageFrame.clientWidth);
  ctx.strokeStyle = interaction.color;
  ctx.lineWidth = interaction.strokeWidth * state.zoom * dpr;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => {
    const px = p.x * els.drawCanvas.width;
    const py = p.y * els.drawCanvas.height;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
}

function clearLiveDraw() {
  const ctx = els.drawCanvas.getContext("2d");
  ctx.clearRect(0, 0, els.drawCanvas.width, els.drawCanvas.height);
}

// --- Annotation CRUD ---
function deleteAnnotation(annId) {
  const page = getActivePage();
  if (!page) return;
  pushHistory();
  page.annotations = page.annotations.filter((a) => a.id !== annId);
  if (state.selectedAnnId === annId) state.selectedAnnId = null;
  renderAnnotations(page, state.zoom);
  renderThumbnails();
  renderInspector();
}

function duplicateSelectedAnnotation() {
  const page = getActivePage();
  const ann = page?.annotations.find((a) => a.id === state.selectedAnnId);
  if (!ann) return;
  pushHistory();
  const copy = JSON.parse(JSON.stringify(ann));
  copy.id = nextId("ann");
  copy.x = clamp(copy.x + 0.025, 0, 1 - copy.w);
  copy.y = clamp(copy.y + 0.025, 0, 1 - copy.h);
  page.annotations.push(copy);
  state.selectedAnnId = copy.id;
  renderAnnotations(page, state.zoom);
  renderThumbnails();
  renderInspector();
}

function bringSelectedToFront() {
  const page = getActivePage();
  if (!page || !state.selectedAnnId) return;
  const idx = page.annotations.findIndex((a) => a.id === state.selectedAnnId);
  if (idx < 0 || idx === page.annotations.length - 1) return;
  pushHistory();
  const [item] = page.annotations.splice(idx, 1);
  page.annotations.push(item);
  renderAnnotations(page, state.zoom);
  renderInspector();
}

// --- Stamps & Signatures ---
function generateStampDataUrl(label, color) {
  const c = document.createElement("canvas");
  const w = Math.max(240, label.length * 46 + 70);
  const h = 112;
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, w - 32, h - 32);
  ctx.fillStyle = color;
  ctx.font = "800 44px Malgun Gothic, Apple SD Gothic Neo, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, w / 2, h / 2 + 2);
  return { dataUrl: c.toDataURL("image/png"), aspect: w / h };
}

function placeStampOnPage(rawLabel, color, cx = 0.5, cy = 0.45) {
  const page = getActivePage();
  if (!page) {
    showToast("먼저 PDF 파일을 열거나 새 문서를 만드세요.", true);
    return;
  }
  const label = rawLabel === "__TODAY__" ? todayStampLabel() : rawLabel;
  const { dataUrl, aspect } = generateStampDataUrl(label, color);
  const { w: visW, h: visH } = getVisualSizePts(page);
  const boxW = 0.22;
  const boxH = clamp((boxW * visW) / aspect / visH, 0.04, 0.22);
  pushHistory();
  const ann = {
    id: nextId("ann"),
    type: "stamp",
    label: `스탬프: ${label}`,
    dataUrl,
    x: clamp(cx - boxW / 2, 0.02, 1 - boxW - 0.02),
    y: clamp(cy - boxH / 2, 0.02, 1 - boxH - 0.02),
    w: boxW,
    h: boxH,
    opacity: 0.9,
  };
  page.annotations.push(ann);
  state.selectedAnnId = ann.id;
  setTool("select");
  renderAnnotations(page, state.zoom);
  renderThumbnails();
  renderInspector();
  showToast(`'${label}' 스탬프를 추가했습니다.`);
}

function placeImageDataUrlOnPage(dataUrl, label, type = "image", targetWidthFrac = 0.24) {
  const page = getActivePage();
  if (!page) {
    showToast("먼저 PDF 파일을 열거나 새 문서를 만드세요.", true);
    return;
  }
  loadImage(dataUrl).then((img) => {
    const { w: visW, h: visH } = getVisualSizePts(page);
    const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
    const boxW = clamp(targetWidthFrac, 0.08, 0.65);
    const boxH = clamp((boxW * visW) / aspect / visH, 0.04, 0.65);
    pushHistory();
    const ann = {
      id: nextId("ann"),
      type,
      label,
      dataUrl,
      x: clamp(0.5 - boxW / 2, 0.02, 1 - boxW - 0.02),
      y: clamp(0.5 - boxH / 2, 0.02, 1 - boxH - 0.02),
      w: boxW,
      h: boxH,
      opacity: 1,
    };
    page.annotations.push(ann);
    state.selectedAnnId = ann.id;
    setTool("select");
    renderAnnotations(page, state.zoom);
    renderThumbnails();
    renderInspector();
  });
}

function saveSigToTray(dataUrl, label) {
  state.savedSigs.unshift({ id: nextId("sig"), dataUrl, label });
  if (state.savedSigs.length > 8) state.savedSigs.pop();
  renderSigTray();
}

function renderSigTray() {
  els.sigTray.replaceChildren();
  if (!state.savedSigs.length) {
    const p = document.createElement("p");
    p.className = "pe-hint";
    p.textContent = "만든 서명이나 한글 도장이 여기에 저장되어 여러 페이지에 반복 사용할 수 있습니다.";
    els.sigTray.append(p);
    return;
  }
  state.savedSigs.forEach((sig) => {
    const row = document.createElement("div");
    row.className = "pe-sig-item";
    const img = document.createElement("img");
    img.src = sig.dataUrl;
    img.alt = sig.label;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pe-btn pe-btn-sm";
    btn.textContent = "넣기";
    btn.addEventListener("click", () => {
      placeImageDataUrlOnPage(sig.dataUrl, sig.label, "signature", sig.label.includes("도장") ? 0.13 : 0.24);
    });
    row.append(img, btn);
    els.sigTray.append(row);
  });
}

// --- Signature & Seal Modal Logic ---
let sigDrawing = false;
let sigHasStroke = false;

function openSigModal() {
  els.sigModal.hidden = false;
  clearSigPad();
  drawSealPreview();
}

function closeSigModal() {
  els.sigModal.hidden = true;
  if (state.tool === "signature") setTool("select");
}

function clearSigPad() {
  const ctx = els.sigPad.getContext("2d");
  ctx.clearRect(0, 0, els.sigPad.width, els.sigPad.height);
  sigHasStroke = false;
}

function initSigPad() {
  const ctx = els.sigPad.getContext("2d");
  const getPos = (e) => {
    const r = els.sigPad.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * els.sigPad.width,
      y: ((e.clientY - r.top) / r.height) * els.sigPad.height,
    };
  };
  els.sigPad.addEventListener("pointerdown", (e) => {
    sigDrawing = true;
    sigHasStroke = true;
    els.sigPad.setPointerCapture(e.pointerId);
    const p = getPos(e);
    ctx.strokeStyle = els.sigInkColor.value;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });
  els.sigPad.addEventListener("pointermove", (e) => {
    if (!sigDrawing) return;
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });
  els.sigPad.addEventListener("pointerup", () => {
    sigDrawing = false;
  });
}

function trimCanvasToDataUrl(canvas) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = 0, maxY = 0, found = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        found = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) return null;
  const pad = 10;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const out = document.createElement("canvas");
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext("2d").drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

function renderSealToCanvas(canvas) {
  const textRaw = (els.sealText.value || "홍길동").trim();
  const style = els.sealStyle.value;
  const color = els.sealColor.value || "#dc2626";
  const addIn = els.sealAddIn.checked;
  const text = style !== "text" && addIn && !textRaw.endsWith("인") ? textRaw + "인" : textRaw;

  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (style === "text") {
    ctx.fillStyle = color;
    ctx.font = "italic 700 44px Batang, AppleMyungjo, Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(textRaw, canvas.width / 2, canvas.height / 2);
    return;
  }

  const size = Math.min(canvas.width, canvas.height) - 12;
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const r = size / 2;

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4.5;

  if (style === "circle") {
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 9, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeRect(cx - r + 3, cy - r + 3, size - 6, size - 6);
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cx - r + 9, cy - r + 9, size - 18, size - 18);
  }

  // Korean 2x2 or 1-column stamp layout
  const chars = Array.from(text);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (chars.length <= 4) {
    const fsize = chars.length <= 2 ? 32 : 26;
    ctx.font = `900 ${fsize}px Batang, AppleMyungjo, serif`;
    if (chars.length <= 2) {
      chars.forEach((ch, i) => {
        const y = cy + (i === 0 ? -17 : 17);
        ctx.fillText(ch, cx, y);
      });
    } else {
      // Classic Korean right-to-left vertical 2x2 seal grid
      const positions = [
        [cx + 16, cy - 16],
        [cx + 16, cy + 16],
        [cx - 16, cy - 16],
        [cx - 16, cy + 16],
      ];
      chars.forEach((ch, i) => {
        const [px, py] = positions[i];
        ctx.fillText(ch, px, py);
      });
    }
  } else {
    const mid = Math.ceil(chars.length / 2);
    const l1 = chars.slice(0, mid).join("");
    const l2 = chars.slice(mid).join("");
    ctx.font = "900 18px Batang, AppleMyungjo, serif";
    ctx.fillText(l1, cx, cy - 13);
    ctx.fillText(l2, cx, cy + 14);
  }
}

function drawSealPreview() {
  renderSealToCanvas(els.sealPreviewCanvas);
}

// --- Inspector Panel ---
function renderInspector() {
  const page = getActivePage();
  const anns = page ? page.annotations : [];
  els.annCountBadge.textContent = String(anns.length);

  // Annotation list
  els.annList.replaceChildren();
  if (!anns.length) {
    const p = document.createElement("p");
    p.className = "pe-hint";
    p.textContent = "추가된 텍스트·서명·도형이 없습니다.";
    els.annList.append(p);
  } else {
    anns.forEach((ann) => {
      const row = document.createElement("div");
      row.className = "pe-ann-item" + (ann.id === state.selectedAnnId ? " is-selected" : "");
      const lbl = document.createElement("span");
      lbl.className = "pe-ann-item-label";
      lbl.textContent = describeAnnotation(ann);
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      del.title = "삭제";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteAnnotation(ann.id);
      });
      row.append(lbl, del);
      row.addEventListener("click", () => {
        state.selectedAnnId = ann.id;
        renderAnnotations(page, state.zoom);
        renderInspector();
      });
      els.annList.append(row);
    });
  }

  // Selected card
  const sel = anns.find((a) => a.id === state.selectedAnnId);
  els.selectedCard.hidden = !sel;
  if (!sel) return;

  els.selectedTypeLabel.textContent = describeAnnotation(sel);
  const isText = sel.type === "text";
  els.selectedTextWrap.hidden = !isText;
  const hasColor = ["text", "highlight", "shape", "draw"].includes(sel.type);
  els.selectedColorWrap.hidden = !hasColor && sel.type !== "image" && sel.type !== "signature" && sel.type !== "stamp";

  if (isText) {
    els.selTextContent.value = sel.text || "";
    els.selFontFamily.value = sel.fontFamily || state.options.fontFamily;
    els.selFontSize.value = sel.fontSize || 16;
    els.selBold.checked = !!sel.bold;
    els.selTextBg.checked = !!sel.bgColor;
  }
  els.selColor.disabled = !hasColor;
  if (hasColor) els.selColor.value = sel.color || "#111827";
  els.selOpacity.value = Math.round((sel.opacity ?? 1) * 100);
}

function describeAnnotation(ann) {
  switch (ann.type) {
    case "text":
      return `텍스트: ${(ann.text || "").slice(0, 14) || "(빈 글자)"}`;
    case "whiteout":
      return "화이트아웃 (흰 덮개)";
    case "redact":
      return "개인정보 가리기";
    case "highlight":
      return "형광펜 강조";
    case "draw":
      return "펜 필기";
    case "shape":
      return `도형 (${ann.shapeKind || "rect"})`;
    case "signature":
      return ann.label || "전자서명";
    case "stamp":
      return ann.label || "스탬프";
    case "image":
      return ann.label || "삽입 이미지";
    default:
      return "요소";
  }
}

function syncDocumentInputs() {
  els.wmEnable.checked = state.watermark.enabled;
  els.wmText.value = state.watermark.text;
  els.wmSize.value = state.watermark.size;
  els.wmOpacity.value = state.watermark.opacity;
  els.wmAngle.value = state.watermark.angle;
  els.wmColor.value = state.watermark.color;
  els.pgNumEnable.checked = state.pageNumbers.enabled;
  els.pgNumFormat.value = state.pageNumbers.format;
  els.pgNumPos.value = state.pageNumbers.position;
  els.pgNumStart.value = state.pageNumbers.start;
  els.pgNumSize.value = state.pageNumbers.size;
  els.metaTitle.value = state.meta.title;
  els.metaAuthor.value = state.meta.author;
  els.metaSubject.value = state.meta.subject;
}

// --- High-DPI Raster Helpers for Korean Text / Shapes / Watermark / PageNum Export ---
async function rasterizeTextToPng(ann, boxWpt, boxHpt) {
  const dpiScale = 3;
  const cw = Math.max(4, Math.ceil(boxWpt * dpiScale));
  const ch = Math.max(4, Math.ceil(boxHpt * dpiScale));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d");
  if (ann.bgColor) {
    ctx.fillStyle = ann.bgColor;
    ctx.fillRect(0, 0, cw, ch);
  }
  const fSize = (ann.fontSize || 16) * dpiScale;
  ctx.font = `${ann.bold ? "700" : "400"} ${fSize}px ${ann.fontFamily || state.options.fontFamily}`;
  ctx.fillStyle = ann.color || "#111827";
  ctx.textBaseline = "top";

  const padX = 4 * dpiScale;
  const padY = 2 * dpiScale;
  const lineH = fSize * 1.32;
  const maxW = Math.max(20, cw - padX * 2);

  const rawLines = (ann.text || "").split("\n");
  const wrapped = [];
  for (const raw of rawLines) {
    let line = "";
    for (const chChar of Array.from(raw)) {
      const test = line + chChar;
      if (ctx.measureText(test).width > maxW && line) {
        wrapped.push(line);
        line = chChar;
      } else {
        line = test;
      }
    }
    wrapped.push(line);
  }
  wrapped.forEach((ln, idx) => {
    ctx.fillText(ln, padX, padY + idx * lineH);
  });

  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

async function rasterizeVectorAnnToPng(ann, boxWpt, boxHpt) {
  const dpiScale = 3;
  const cw = Math.max(8, Math.ceil(boxWpt * dpiScale));
  const ch = Math.max(8, Math.ceil(boxHpt * dpiScale));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d");
  const sw = Math.max(2, (ann.strokeWidth || 3) * dpiScale);
  ctx.strokeStyle = ann.color || "#dc2626";
  ctx.lineWidth = sw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (ann.type === "draw") {
    const pts = ann.points || [];
    if (pts.length >= 2) {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const px = p.x * cw;
        const py = p.y * ch;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
  } else if (ann.type === "shape") {
    const m = sw;
    if (ann.shapeKind === "rect") {
      ctx.strokeRect(m, m, cw - m * 2, ch - m * 2);
    } else if (ann.shapeKind === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(cw / 2, ch / 2, Math.max(1, cw / 2 - m), Math.max(1, ch / 2 - m), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ann.shapeKind === "line" || ann.shapeKind === "arrow") {
      const x1 = ann.flipX ? cw - m * 2 : m * 2;
      const y1 = ann.flipY ? ch - m * 2 : m * 2;
      const x2 = ann.flipX ? m * 2 : cw - m * 2;
      const y2 = ann.flipY ? m * 2 : ch - m * 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (ann.shapeKind === "arrow") {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(18, sw * 4.5);
        ctx.beginPath();
        ctx.moveTo(x2 - head * Math.cos(ang - 0.5), y2 - head * Math.sin(ang - 0.5));
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang + 0.5), y2 - head * Math.sin(ang + 0.5));
        ctx.stroke();
      }
    } else if (ann.shapeKind === "check") {
      ctx.lineWidth = Math.max(3, sw * 1.4);
      ctx.beginPath();
      ctx.moveTo(cw * 0.14, ch * 0.54);
      ctx.lineTo(cw * 0.4, ch * 0.8);
      ctx.lineTo(cw * 0.86, ch * 0.2);
      ctx.stroke();
    }
  }
  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

async function rasterizeWatermarkToPng(visW, visH) {
  const dpiScale = 2;
  const c = document.createElement("canvas");
  c.width = Math.max(10, Math.round(visW * dpiScale));
  c.height = Math.max(10, Math.round(visH * dpiScale));
  const ctx = c.getContext("2d");
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((state.watermark.angle * Math.PI) / 180);
  ctx.fillStyle = state.watermark.color;
  ctx.globalAlpha = clamp(state.watermark.opacity, 5, 90) / 100;
  ctx.font = `800 ${state.watermark.size * dpiScale}px Malgun Gothic, Apple SD Gothic Neo, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(state.watermark.text, 0, 0);
  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

async function rasterizePageNumberToPng(text, fontSizePt) {
  const dpiScale = 3;
  const fSize = fontSizePt * dpiScale;
  const c = document.createElement("canvas");
  const tmp = c.getContext("2d");
  tmp.font = `600 ${fSize}px Malgun Gothic, Apple SD Gothic Neo, sans-serif`;
  const tw = Math.ceil(tmp.measureText(text).width) + 16 * dpiScale;
  const th = Math.ceil(fSize * 1.5);
  c.width = Math.max(20, tw);
  c.height = Math.max(16, th);
  const ctx = c.getContext("2d");
  ctx.font = `600 ${fSize}px Malgun Gothic, Apple SD Gothic Neo, sans-serif`;
  ctx.fillStyle = "#334155";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, c.width / 2, c.height / 2);
  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    wPt: c.width / dpiScale,
    hPt: c.height / dpiScale,
  };
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(",")[1];
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// --- Core PDF Export Engine (pdf-lib) ---
async function buildPdfBytes(pageIndices) {
  const PDFLib = await getPdfLib();
  const { PDFDocument, rgb, degrees } = PDFLib;
  const outPdf = await PDFDocument.create();

  if (state.meta.title.trim()) outPdf.setTitle(state.meta.title.trim());
  if (state.meta.author.trim()) outPdf.setAuthor(state.meta.author.trim());
  if (state.meta.subject.trim()) outPdf.setSubject(state.meta.subject.trim());
  outPdf.setProducer("Welfarego PDF Editor (pdf-lib)");
  outPdf.setCreator("웰페어고 브라우저 PDF 편집기");

  // Cache loaded PDFLib source documents by sourceId
  const loadedSrcDocs = new Map();
  const totalOut = pageIndices.length;

  for (let outIdx = 0; outIdx < totalOut; outIdx++) {
    const page = state.pages[pageIndices[outIdx]];
    const { w: visW, h: visH } = getVisualSizePts(page);
    let outPage;

    if (page.kind === "blank") {
      outPage = outPdf.addPage([visW, visH]);
    } else if (page.kind === "image") {
      outPage = outPdf.addPage([visW, visH]);
      const imgBytes = dataUrlToBytes(page.imageDataUrl);
      const embImg = page.imageType === "jpeg" ? await outPdf.embedJpg(imgBytes) : await outPdf.embedPng(imgBytes);
      const rot = (page.extraRotation || 0) % 360;
      if (rot === 0) {
        outPage.drawImage(embImg, { x: 0, y: 0, width: visW, height: visH });
      } else if (rot === 90) {
        outPage.drawImage(embImg, { x: 0, y: visH, width: visH, height: visW, rotate: degrees(-90) });
      } else if (rot === 180) {
        outPage.drawImage(embImg, { x: visW, y: visH, width: visW, height: visH, rotate: degrees(180) });
      } else {
        outPage.drawImage(embImg, { x: visW, y: 0, width: visH, height: visW, rotate: degrees(90) });
      }
    } else if (page.kind === "pdf") {
      let srcDoc = loadedSrcDocs.get(page.sourceId);
      if (!srcDoc) {
        const src = sources.get(page.sourceId);
        srcDoc = await PDFDocument.load(src.bytes, { ignoreEncryption: true });
        loadedSrcDocs.set(page.sourceId, srcDoc);
      }
      const srcPage = srcDoc.getPage(page.sourcePageIndex);
      const totalRot = (((page.baseRotation || 0) + (page.extraRotation || 0)) % 360 + 360) % 360;
      const crop = srcPage.getCropBox();

      if (totalRot === 0 && Math.abs(crop.x) < 0.5 && Math.abs(crop.y) < 0.5) {
        const [copied] = await outPdf.copyPages(srcDoc, [page.sourcePageIndex]);
        outPage = outPdf.addPage(copied);
      } else {
        // Normalize rotated or non-zero-origin pages into clean upright [visW, visH] vector page
        const embedded = await outPdf.embedPage(srcPage);
        const rawW = embedded.width;
        const rawH = embedded.height;
        const uprightW = totalRot === 90 || totalRot === 270 ? rawH : rawW;
        const uprightH = totalRot === 90 || totalRot === 270 ? rawW : rawH;
        outPage = outPdf.addPage([uprightW, uprightH]);
        if (totalRot === 0) {
          outPage.drawPage(embedded, { x: 0, y: 0 });
        } else if (totalRot === 90) {
          outPage.drawPage(embedded, { x: 0, y: rawW, rotate: degrees(-90) });
        } else if (totalRot === 180) {
          outPage.drawPage(embedded, { x: rawW, y: rawH, rotate: degrees(180) });
        } else if (totalRot === 270) {
          outPage.drawPage(embedded, { x: rawH, y: 0, rotate: degrees(90) });
        }
      }
    }

    const { width: pW, height: pH } = outPage.getSize();

    // 1) Watermark
    if (state.watermark.enabled && state.watermark.text.trim()) {
      const wmPng = await rasterizeWatermarkToPng(pW, pH);
      const embWm = await outPdf.embedPng(wmPng);
      outPage.drawImage(embWm, { x: 0, y: 0, width: pW, height: pH });
    }

    // 2) Annotations in order
    for (const ann of page.annotations) {
      const ax = ann.x * pW;
      const aw = ann.w * pW;
      const ah = ann.h * pH;
      const ay = pH - (ann.y + ann.h) * pH;
      const opacity = ann.opacity ?? 1;

      if (ann.type === "whiteout") {
        outPage.drawRectangle({ x: ax, y: ay, width: aw, height: ah, color: rgb(1, 1, 1), opacity });
      } else if (ann.type === "redact") {
        outPage.drawRectangle({ x: ax, y: ay, width: aw, height: ah, color: rgb(0, 0, 0), opacity });
      } else if (ann.type === "highlight") {
        const c = hexToRgb01(ann.color || "#facc15");
        outPage.drawRectangle({ x: ax, y: ay, width: aw, height: ah, color: rgb(c.r, c.g, c.b), opacity });
      } else if (ann.type === "text") {
        if ((ann.text || "").trim() || ann.bgColor) {
          const pngBytes = await rasterizeTextToPng(ann, aw, ah);
          const emb = await outPdf.embedPng(pngBytes);
          outPage.drawImage(emb, { x: ax, y: ay, width: aw, height: ah, opacity });
        }
      } else if (ann.type === "shape" || ann.type === "draw") {
        const pngBytes = await rasterizeVectorAnnToPng(ann, aw, ah);
        const emb = await outPdf.embedPng(pngBytes);
        outPage.drawImage(emb, { x: ax, y: ay, width: aw, height: ah, opacity });
      } else if (ann.type === "image" || ann.type === "signature" || ann.type === "stamp") {
        const isJpg = /^data:image\/jpe?g/i.test(ann.dataUrl);
        const bytes = dataUrlToBytes(ann.dataUrl);
        const emb = isJpg ? await outPdf.embedJpg(bytes) : await outPdf.embedPng(bytes);
        outPage.drawImage(emb, { x: ax, y: ay, width: aw, height: ah, opacity });
      }
    }

    // 3) Page Number
    if (state.pageNumbers.enabled) {
      const label = formatPageNumText(outIdx, totalOut);
      const { bytes, wPt, hPt } = await rasterizePageNumberToPng(label, Number(state.pageNumbers.size) || 11);
      const emb = await outPdf.embedPng(bytes);
      const margin = 16;
      const pos = state.pageNumbers.position;
      let px = (pW - wPt) / 2;
      let py = margin;
      if (pos === "bottom-right") px = pW - wPt - margin;
      else if (pos === "bottom-left") px = margin;
      else if (pos === "top-right") {
        px = pW - wPt - margin;
        py = pH - hPt - margin;
      }
      outPage.drawImage(emb, { x: px, y: py, width: wPt, height: hPt });
    }
  }

  return await outPdf.save();
}

function parsePageRange(input, total) {
  const raw = (input || "").trim();
  if (!raw) return [];
  const result = new Set();
  for (const part of raw.split(",")) {
    const seg = part.trim();
    if (!seg) continue;
    if (seg.includes("-")) {
      const [aStr, bStr] = seg.split("-");
      const a = Math.max(1, parseInt(aStr, 10) || 1);
      const b = Math.min(total, parseInt(bStr, 10) || total);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) result.add(i - 1);
    } else {
      const n = parseInt(seg, 10);
      if (n >= 1 && n <= total) result.add(n - 1);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

async function saveFullPdf() {
  if (!state.pages.length) return;
  try {
    showToast("PDF를 생성하고 있습니다...");
    const allIdx = state.pages.map((_, i) => i);
    const bytes = await buildPdfBytes(allIdx);
    const fname = sanitizeFileName(els.docFileName.value || state.docName) + "_편집.pdf";
    triggerDownload(new Blob([bytes], { type: "application/pdf" }), fname);
    showToast(`'${fname}' 저장을 완료했습니다!`);
  } catch (err) {
    console.error(err);
    showToast("PDF 저장 중 오류: " + (err.message || err), true);
  }
}

async function extractPagesPdf(indices) {
  if (!indices.length) {
    showToast("추출할 페이지를 선택하거나 범위를 입력하세요.", true);
    return;
  }
  try {
    showToast(`${indices.length}쪽을 추출하고 있습니다...`);
    const bytes = await buildPdfBytes(indices);
    const fname = sanitizeFileName(els.docFileName.value || state.docName) + `_추출_${indices.length}쪽.pdf`;
    triggerDownload(new Blob([bytes], { type: "application/pdf" }), fname);
    showToast(`'${fname}' 추출을 완료했습니다!`);
  } catch (err) {
    console.error(err);
    showToast("페이지 추출 중 오류: " + (err.message || err), true);
  }
}

async function splitAllPagesZip() {
  if (!state.pages.length) return;
  try {
    showToast("페이지별 PDF 분할 ZIP을 생성하고 있습니다...");
    const { zipSync } = await getFflate();
    const base = sanitizeFileName(els.docFileName.value || state.docName);
    const entries = {};
    for (let i = 0; i < state.pages.length; i++) {
      const bytes = await buildPdfBytes([i]);
      const name = `${base}_${String(i + 1).padStart(3, "0")}.pdf`;
      entries[name] = bytes;
    }
    const zipped = zipSync(entries, { level: 1 });
    triggerDownload(new Blob([zipped], { type: "application/zip" }), `${base}_페이지분할.zip`);
    showToast(`${state.pages.length}개 PDF를 ZIP으로 저장했습니다!`);
  } catch (err) {
    console.error(err);
    showToast("ZIP 분할 중 오류: " + (err.message || err), true);
  }
}

async function saveActivePagePng() {
  const page = getActivePage();
  if (!page) return;
  try {
    showToast("고화질 PNG를 생성하고 있습니다...");
    const { w: visW, h: visH } = getVisualSizePts(page);
    const scale = 2;
    const c = document.createElement("canvas");
    c.width = Math.round(visW * scale);
    c.height = Math.round(visH * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);

    // Base page
    if (page.kind === "pdf") {
      const src = sources.get(page.sourceId);
      const pdfPage = await src.pdfjsDoc.getPage(page.sourcePageIndex + 1);
      const totalRot = ((page.baseRotation || 0) + (page.extraRotation || 0)) % 360;
      const vp = pdfPage.getViewport({ scale, rotation: totalRot });
      await pdfPage.render({ canvas: c, canvasContext: ctx, viewport: vp, background: "#ffffff" }).promise;
    } else if (page.kind === "image") {
      const img = await loadImage(page.imageDataUrl);
      const rot = (page.extraRotation || 0) % 360;
      ctx.save();
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate((rot * Math.PI) / 180);
      const dw = rot === 90 || rot === 270 ? c.height : c.width;
      const dh = rot === 90 || rot === 270 ? c.width : c.height;
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }

    // Watermark
    if (state.watermark.enabled && state.watermark.text.trim()) {
      const wmBytes = await rasterizeWatermarkToPng(visW, visH);
      const wmImg = await loadImage(URL.createObjectURL(new Blob([wmBytes], { type: "image/png" })));
      ctx.drawImage(wmImg, 0, 0, c.width, c.height);
    }

    // Annotations
    for (const ann of page.annotations) {
      const ax = ann.x * c.width;
      const ay = ann.y * c.height;
      const aw = ann.w * c.width;
      const ah = ann.h * c.height;
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;
      if (ann.type === "whiteout") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(ax, ay, aw, ah);
      } else if (ann.type === "redact") {
        ctx.fillStyle = "#000000";
        ctx.fillRect(ax, ay, aw, ah);
      } else if (ann.type === "highlight") {
        ctx.fillStyle = ann.color || "#facc15";
        ctx.fillRect(ax, ay, aw, ah);
      } else if (ann.type === "text") {
        const bytes = await rasterizeTextToPng(ann, ann.w * visW, ann.h * visH);
        const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        const img = await loadImage(url);
        ctx.drawImage(img, ax, ay, aw, ah);
        URL.revokeObjectURL(url);
      } else if (ann.type === "shape" || ann.type === "draw") {
        const bytes = await rasterizeVectorAnnToPng(ann, ann.w * visW, ann.h * visH);
        const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        const img = await loadImage(url);
        ctx.drawImage(img, ax, ay, aw, ah);
        URL.revokeObjectURL(url);
      } else if (ann.dataUrl) {
        const img = await loadImage(ann.dataUrl);
        ctx.drawImage(img, ax, ay, aw, ah);
      }
      ctx.restore();
    }

    // Page number
    if (state.pageNumbers.enabled) {
      const idx = getActivePageIndex();
      const label = formatPageNumText(idx, state.pages.length);
      const { bytes, wPt, hPt } = await rasterizePageNumberToPng(label, Number(state.pageNumbers.size) || 11);
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      const img = await loadImage(url);
      const margin = 16 * scale;
      const dw = wPt * scale;
      const dh = hPt * scale;
      const pos = state.pageNumbers.position;
      let px = (c.width - dw) / 2;
      let py = c.height - dh - margin;
      if (pos === "bottom-right") px = c.width - dw - margin;
      else if (pos === "bottom-left") px = margin;
      else if (pos === "top-right") {
        px = c.width - dw - margin;
        py = margin;
      }
      ctx.drawImage(img, px, py, dw, dh);
      URL.revokeObjectURL(url);
    }

    const blob = await new Promise((res) => c.toBlob(res, "image/png"));
    const fname = `${sanitizeFileName(els.docFileName.value)}_${getActivePageIndex() + 1}쪽.png`;
    triggerDownload(blob, fname);
    showToast(`'${fname}' 이미지를 저장했습니다!`);
  } catch (err) {
    console.error(err);
    showToast("PNG 저장 중 오류가 발생했습니다.", true);
  }
}

// --- Wire Events ---
function bindEvents() {
  // File open / append / blank / sample
  $("#btnOpenPdf").addEventListener("click", () => {
    els.fileOpenPdf.value = "";
    els.fileOpenPdf.click();
  });
  $("#btnWelcomeOpen").addEventListener("click", () => {
    els.fileOpenPdf.value = "";
    els.fileOpenPdf.click();
  });
  els.fileOpenPdf.addEventListener("change", () => handleOpenFiles(els.fileOpenPdf.files, true));

  $("#btnAppendFiles").addEventListener("click", () => {
    els.fileAppend.value = "";
    els.fileAppend.click();
  });
  els.fileAppend.addEventListener("change", () => handleOpenFiles(els.fileAppend.files, state.pages.length === 0));

  $("#btnNewBlank").addEventListener("click", createBlankDoc);
  $("#btnWelcomeBlank").addEventListener("click", createBlankDoc);
  $("#btnLoadSample").addEventListener("click", createSamplePdf);
  $("#btnWelcomeSample").addEventListener("click", createSamplePdf);

  els.docFileName.addEventListener("input", () => {
    state.docName = els.docFileName.value;
  });

  // Insert image annotation
  els.fileInsertImg.addEventListener("change", () => {
    const file = els.fileInsertImg.files?.[0];
    if (!file) {
      setTool("select");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      placeImageDataUrlOnPage(reader.result, file.name, "image", 0.28);
      showToast("이미지를 페이지에 넣었습니다.");
    };
    reader.readAsDataURL(file);
  });

  // Drag & drop PDF onto stage
  ["dragenter", "dragover"].forEach((ev) => {
    els.stageScroll.addEventListener(ev, (e) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
        els.stageScroll.classList.add("is-dragover");
      }
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    els.stageScroll.addEventListener(ev, () => els.stageScroll.classList.remove("is-dragover"));
  });
  els.stageScroll.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) {
      e.preventDefault();
      handleOpenFiles(e.dataTransfer.files, state.pages.length === 0);
    }
  });

  // History
  els.btnUndo.addEventListener("click", doUndo);
  els.btnRedo.addEventListener("click", doRedo);

  // Zoom
  els.btnZoomOut.addEventListener("click", () => {
    state.zoom = clamp(Math.round((state.zoom - 0.15) * 20) / 20, 0.4, 2.5);
    renderActivePage();
  });
  els.btnZoomIn.addEventListener("click", () => {
    state.zoom = clamp(Math.round((state.zoom + 0.15) * 20) / 20, 0.4, 2.5);
    renderActivePage();
  });
  els.btnZoomFit.addEventListener("click", () => {
    state.autoFit = true;
    renderActivePage();
  });

  // Tools
  $$("#toolBar .pe-tool-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  // Tool options
  els.optColor.addEventListener("input", () => {
    state.options.color = els.optColor.value;
  });
  $$("#optSwatches .pe-swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      state.options.color = sw.dataset.color;
      els.optColor.value = sw.dataset.color;
    });
  });
  els.optFontSize.addEventListener("input", () => {
    state.options.fontSize = clamp(Number(els.optFontSize.value) || 16, 8, 96);
  });
  els.optStroke.addEventListener("input", () => {
    state.options.strokeWidth = Number(els.optStroke.value) || 3;
    els.optStrokeVal.textContent = String(state.options.strokeWidth);
  });
  els.optShapeKind.addEventListener("change", () => {
    state.options.shapeKind = els.optShapeKind.value;
  });
  els.optTextBg.addEventListener("change", () => {
    state.options.textBg = els.optTextBg.checked;
  });
  els.optBold.addEventListener("change", () => {
    state.options.bold = els.optBold.checked;
  });

  // Stage navigation & rotation
  els.btnPrevPage.addEventListener("click", () => {
    const i = getActivePageIndex();
    if (i > 0) {
      state.activePageId = state.pages[i - 1].id;
      state.selectedAnnId = null;
      renderAll();
    }
  });
  els.btnNextPage.addEventListener("click", () => {
    const i = getActivePageIndex();
    if (i < state.pages.length - 1) {
      state.activePageId = state.pages[i + 1].id;
      state.selectedAnnId = null;
      renderAll();
    }
  });
  els.btnRotateLeft.addEventListener("click", () => {
    const p = getActivePage();
    if (p) rotatePage(p.id, -90);
  });
  els.btnRotateRight.addEventListener("click", () => {
    const p = getActivePage();
    if (p) rotatePage(p.id, 90);
  });
  els.btnSavePagePng.addEventListener("click", saveActivePagePng);

  // Page sidebar tools
  els.btnSelectAllPages.addEventListener("click", () => {
    state.pages.forEach((p) => (p.selected = true));
    renderThumbnails();
    updateExtractSelectedButton();
  });
  els.btnClearSelectPages.addEventListener("click", () => {
    state.pages.forEach((p) => (p.selected = false));
    renderThumbnails();
    updateExtractSelectedButton();
  });
  els.btnInsertBlankPage.addEventListener("click", insertBlankPageAfterCurrent);
  els.btnExtractSelected.addEventListener("click", () => {
    const idxs = state.pages.map((p, i) => (p.selected ? i : -1)).filter((i) => i >= 0);
    extractPagesPdf(idxs);
  });
  els.btnSplitZip.addEventListener("click", splitAllPagesZip);

  // Inspector tabs
  $$(".pe-inspector .pe-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      $$(".pe-inspector .pe-tab").forEach((t) => t.classList.toggle("is-active", t === tab));
      els.paneElement.hidden = tab.dataset.itab !== "element";
      els.paneDocument.hidden = tab.dataset.itab !== "document";
    });
  });

  // Selected element edits
  const updateSel = (fn) => {
    const page = getActivePage();
    const ann = page?.annotations.find((a) => a.id === state.selectedAnnId);
    if (!ann) return;
    fn(ann);
    renderAnnotations(page, state.zoom);
    renderInspector();
  };
  els.selTextContent.addEventListener("input", () => updateSel((a) => (a.text = els.selTextContent.value)));
  els.selFontFamily.addEventListener("change", () => updateSel((a) => (a.fontFamily = els.selFontFamily.value)));
  els.selFontSize.addEventListener("input", () => updateSel((a) => (a.fontSize = clamp(Number(els.selFontSize.value) || 16, 8, 96))));
  els.selBold.addEventListener("change", () => updateSel((a) => (a.bold = els.selBold.checked)));
  els.selTextBg.addEventListener("change", () => updateSel((a) => (a.bgColor = els.selTextBg.checked ? "#ffffff" : "")));
  els.selColor.addEventListener("input", () => updateSel((a) => (a.color = els.selColor.value)));
  els.selOpacity.addEventListener("input", () => updateSel((a) => (a.opacity = clamp(Number(els.selOpacity.value) || 100, 10, 100) / 100)));
  els.btnDelSelected.addEventListener("click", () => state.selectedAnnId && deleteAnnotation(state.selectedAnnId));
  els.btnDupSelected.addEventListener("click", duplicateSelectedAnnotation);
  els.btnBringFront.addEventListener("click", bringSelectedToFront);

  // Stamp presets
  $$("#stampPresets .pe-stamp-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      pendingStampForInsert = { label: btn.dataset.stamp, color: btn.dataset.color };
      placeStampOnPage(btn.dataset.stamp, btn.dataset.color);
    });
  });

  // Watermark & Page Numbers & Meta
  const refreshDocOverlay = () => {
    const page = getActivePage();
    if (page) renderDocOverlay(page, state.zoom);
  };
  els.wmEnable.addEventListener("change", () => { state.watermark.enabled = els.wmEnable.checked; refreshDocOverlay(); });
  els.wmText.addEventListener("input", () => { state.watermark.text = els.wmText.value; refreshDocOverlay(); });
  els.wmSize.addEventListener("input", () => { state.watermark.size = clamp(Number(els.wmSize.value) || 44, 16, 120); refreshDocOverlay(); });
  els.wmOpacity.addEventListener("input", () => { state.watermark.opacity = clamp(Number(els.wmOpacity.value) || 18, 5, 80); refreshDocOverlay(); });
  els.wmAngle.addEventListener("input", () => { state.watermark.angle = clamp(Number(els.wmAngle.value) || -35, -90, 90); refreshDocOverlay(); });
  els.wmColor.addEventListener("input", () => { state.watermark.color = els.wmColor.value; refreshDocOverlay(); });

  els.pgNumEnable.addEventListener("change", () => { state.pageNumbers.enabled = els.pgNumEnable.checked; refreshDocOverlay(); });
  els.pgNumFormat.addEventListener("change", () => { state.pageNumbers.format = els.pgNumFormat.value; refreshDocOverlay(); });
  els.pgNumPos.addEventListener("change", () => { state.pageNumbers.position = els.pgNumPos.value; refreshDocOverlay(); });
  els.pgNumStart.addEventListener("input", () => { state.pageNumbers.start = Math.max(1, Number(els.pgNumStart.value) || 1); refreshDocOverlay(); });
  els.pgNumSize.addEventListener("input", () => { state.pageNumbers.size = clamp(Number(els.pgNumSize.value) || 11, 8, 24); refreshDocOverlay(); });

  els.metaTitle.addEventListener("input", () => { state.meta.title = els.metaTitle.value; });
  els.metaAuthor.addEventListener("input", () => { state.meta.author = els.metaAuthor.value; });
  els.metaSubject.addEventListener("input", () => { state.meta.subject = els.metaSubject.value; });

  // Signature modal
  $("#btnOpenSigModal").addEventListener("click", openSigModal);
  $("#btnCloseSigModal").addEventListener("click", closeSigModal);
  els.sigModal.addEventListener("click", (e) => { if (e.target === els.sigModal) closeSigModal(); });
  $$("#sigModal .pe-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      $$("#sigModal .pe-tab").forEach((t) => t.classList.toggle("is-active", t === tab));
      $("#sigPaneDraw").hidden = tab.dataset.stab !== "draw";
      $("#sigPaneSeal").hidden = tab.dataset.stab !== "seal";
      if (tab.dataset.stab === "seal") drawSealPreview();
    });
  });
  $("#btnSigClear").addEventListener("click", clearSigPad);
  $("#btnSigApplyDraw").addEventListener("click", () => {
    const url = trimCanvasToDataUrl(els.sigPad);
    if (!url || !sigHasStroke) {
      showToast("먼저 서명란에 마우스나 터치로 서명을 그려주세요.", true);
      return;
    }
    saveSigToTray(url, "직접 서명");
    closeSigModal();
    placeImageDataUrlOnPage(url, "직접 서명", "signature", 0.24);
    showToast("전자서명을 페이지에 넣었습니다.");
  });

  [els.sealText, els.sealStyle, els.sealColor, els.sealAddIn].forEach((el) => {
    el.addEventListener("input", drawSealPreview);
    el.addEventListener("change", drawSealPreview);
  });
  $("#btnSigApplySeal").addEventListener("click", () => {
    const tmp = document.createElement("canvas");
    tmp.width = 360;
    tmp.height = 200;
    renderSealToCanvas(tmp);
    const url = trimCanvasToDataUrl(tmp);
    if (!url) return;
    const label = `${(els.sealText.value || "도장").trim()} ${els.sealStyle.value === "text" ? "서명" : "도장"}`;
    saveSigToTray(url, label);
    closeSigModal();
    placeImageDataUrlOnPage(url, label, "signature", els.sealStyle.value === "text" ? 0.22 : 0.13);
    showToast(`'${label}'을(를) 페이지에 넣었습니다.`);
  });

  // Export modal & Save
  els.btnSavePdf.addEventListener("click", saveFullPdf);
  els.btnOpenExport.addEventListener("click", () => { els.exportModal.hidden = false; });
  $("#btnCloseExportModal").addEventListener("click", () => { els.exportModal.hidden = true; });
  els.exportModal.addEventListener("click", (e) => { if (e.target === els.exportModal) els.exportModal.hidden = true; });
  $("#btnModalSaveAll").addEventListener("click", () => { els.exportModal.hidden = true; saveFullPdf(); });
  $("#btnModalExtractRange").addEventListener("click", () => {
    const raw = els.extractRangeInput.value.trim();
    const idxs = raw
      ? parsePageRange(raw, state.pages.length)
      : state.pages.map((p, i) => (p.selected ? i : -1)).filter((i) => i >= 0);
    els.exportModal.hidden = true;
    extractPagesPdf(idxs);
  });
  $("#btnModalSplitZip").addEventListener("click", () => { els.exportModal.hidden = true; splitAllPagesZip(); });
  $("#btnModalPagePng").addEventListener("click", () => { els.exportModal.hidden = true; saveActivePagePng(); });

  // Mobile toggles
  $("#btnMobPages").addEventListener("click", () => {
    els.sidebarPanel.classList.toggle("is-open");
    els.inspectorPanel.classList.remove("is-open");
  });
  $("#btnMobInspector").addEventListener("click", () => {
    els.inspectorPanel.classList.toggle("is-open");
    els.sidebarPanel.classList.remove("is-open");
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const tag = (e.target.tagName || "").toLowerCase();
    const isInput = tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (state.pages.length) saveFullPdf();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !isInput) {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !isInput) {
      e.preventDefault();
      doRedo();
      return;
    }
    if (isInput) return;

    if ((e.key === "Delete" || e.key === "Backspace") && state.selectedAnnId) {
      e.preventDefault();
      deleteAnnotation(state.selectedAnnId);
    } else if (e.key === "Escape") {
      if (!els.sigModal.hidden) closeSigModal();
      else if (!els.exportModal.hidden) els.exportModal.hidden = true;
      else {
        state.selectedAnnId = null;
        setTool("select");
        const page = getActivePage();
        if (page) renderAnnotations(page, state.zoom);
        renderInspector();
      }
    } else if (e.key === "ArrowLeft") {
      els.btnPrevPage.click();
    } else if (e.key === "ArrowRight") {
      els.btnNextPage.click();
    } else if (e.key === "v" || e.key === "V") {
      setTool("select");
    } else if (e.key === "t" || e.key === "T") {
      setTool("text");
    }
  });
}

// --- Boot ---
initSigPad();
bindEvents();
setTool("select");
renderSigTray();
