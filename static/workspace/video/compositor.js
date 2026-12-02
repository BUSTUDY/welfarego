/**
 * 웰페어고 영상 편집기 2.0 — 캡컷 웹 수준 멀티트랙 컴포지터
 * - 키프레임 보간 · 클립 인/아웃/콤보 애니메이션 · 7종 마스크 & 4방향 크롭
 * - 속도 곡선(스피드 램핑) · 전환 10종 · 색보정/필터 12종(노출·선명도·페이드)
 * - AI 인물 자동 누끼 & AI 배경 흐림(MediaPipe Apache-2.0) · AI 얼굴 자동 모자이크 · 크로마키
 * - 캡컷 스타일 한글 자막 + 단어별 하이라이트(노래방형 동적 자막)
 */

import { detectFacesFast, segmentPersonFast } from "../photo/ai-engine.js";

export const VIDEO_FILTERS = [
  { id: "none", name: "원본", css: "", temp: 0, vignette: 0 },
  { id: "cinematic", name: "시네마틱", css: "contrast(114%) saturate(92%) brightness(97%)", temp: -8, vignette: 32 },
  { id: "warm-vlog", name: "따뜻한 브이로그", css: "brightness(106%) contrast(105%) saturate(114%)", temp: 22, vignette: 8 },
  { id: "fresh", name: "화사한 청량", css: "brightness(110%) contrast(104%) saturate(118%)", temp: -12, vignette: 0 },
  { id: "vivid", name: "선명 HDR", css: "contrast(124%) saturate(132%) brightness(102%)", temp: 4, vignette: 10 },
  { id: "film", name: "필름 빈티지", css: "contrast(110%) saturate(82%) sepia(18%)", temp: 16, vignette: 28 },
  { id: "golden", name: "골든 아워", css: "brightness(105%) contrast(108%) saturate(122%)", temp: 36, vignette: 16 },
  { id: "pastel", name: "파스텔 소프트", css: "brightness(112%) contrast(92%) saturate(94%)", temp: 8, vignette: 0 },
  { id: "cool-blue", name: "쿨 블루", css: "contrast(108%) saturate(106%)", temp: -28, vignette: 12 },
  { id: "noir", name: "흑백 누아르", css: "grayscale(100%) contrast(128%) brightness(98%)", temp: 0, vignette: 38 },
  { id: "sepia", name: "추억 세피아", css: "sepia(68%) contrast(108%)", temp: 18, vignette: 28 },
  { id: "dramatic", name: "강렬 고대비", css: "contrast(138%) saturate(108%) brightness(95%)", temp: -4, vignette: 40 },
];

export const VIDEO_TRANSITIONS = [
  { id: "none", name: "없음" },
  { id: "crossfade", name: "크로스 디졸브" },
  { id: "fadeBlack", name: "블랙 페이드" },
  { id: "fadeWhite", name: "화이트 플래시" },
  { id: "slideLeft", name: "왼쪽 밀어내기" },
  { id: "slideRight", name: "오른쪽 밀어내기" },
  { id: "slideUp", name: "위로 밀어내기" },
  { id: "wipeLeft", name: "와이프 전환" },
  { id: "zoomIn", name: "확대 전환 (줌)" },
  { id: "spin", name: "회전 전환" },
];

export const VIDEO_VFX = [
  { id: "none", name: "효과 없음" },
  { id: "vignette", name: "시네마 비네팅" },
  { id: "glitch", name: "RGB 글리치" },
  { id: "scanline", name: "레트로 스캔라인" },
  { id: "shake", name: "핸드헬드 흔들림" },
  { id: "zoomPulse", name: "리듬 줌 펄스" },
];

export const CLIP_ANIM_IN = [
  { id: "none", name: "없음" },
  { id: "fade", name: "페이드 인" },
  { id: "zoomIn", name: "줌 인 등장" },
  { id: "zoomOut", name: "줌 아웃 등장" },
  { id: "slideLeft", name: "오른쪽에서 슬라이드" },
  { id: "slideRight", name: "왼쪽에서 슬라이드" },
  { id: "slideUp", name: "아래서 위로" },
  { id: "pop", name: "탄성 팝업" },
  { id: "spinIn", name: "회전 등장" },
  { id: "shakeIn", name: "흔들림 등장" },
];

export const CLIP_ANIM_OUT = [
  { id: "none", name: "없음" },
  { id: "fade", name: "페이드 아웃" },
  { id: "zoomOut", name: "축소 퇴장" },
  { id: "zoomIn", name: "확대 퇴장" },
  { id: "slideLeft", name: "왼쪽으로 퇴장" },
  { id: "slideRight", name: "오른쪽으로 퇴장" },
  { id: "slideDown", name: "아래로 퇴장" },
];

export const CLIP_ANIM_COMBO = [
  { id: "none", name: "없음" },
  { id: "kenBurns", name: "부드러운 줌 (켄 번즈)" },
  { id: "float", name: "둥실 떠다니기" },
  { id: "bounceLoop", name: "리듬 바운스" },
  { id: "pendulum", name: "시계추 스윙" },
  { id: "panLeft", name: "시네마 좌측 패닝" },
];

export const VIDEO_MASKS = [
  { id: "none", name: "마스크 없음" },
  { id: "circle", name: "원형 (발표자 PIP)" },
  { id: "roundrect", name: "둥근 사각형" },
  { id: "splitH", name: "좌우 분할 (반쪽)" },
  { id: "splitV", name: "상하 분할" },
  { id: "heart", name: "하트 모양" },
  { id: "cinema", name: "시네마 2.35:1" },
];

export const SPEED_CURVES = [
  { id: "constant", name: "일정 속도 (기본)" },
  { id: "montage", name: "몽타주 (빠름→슬로→빠름)" },
  { id: "hero", name: "영웅 슬로모 (강조 구간 0.4x)" },
  { id: "bullet", name: "불릿 타임 (점점 느림→급가속)" },
  { id: "jumpCut", name: "점프 컷 (초반 급가속)" },
  { id: "rampUp", name: "서서히 빠르게" },
];

export const TEXT_PRESETS = [
  {
    id: "subtitle-basic",
    name: "기본 자막",
    text: "여기에 한글 자막을 입력하세요",
    x: 0.5, y: 0.86, fontSize: 44, bold: true,
    color: "#ffffff", strokeColor: "#0f172a", strokeWidth: 6,
    bgEnabled: true, bgColor: "rgba(15, 23, 42, 0.72)", animIn: "fade", karaoke: false,
  },
  {
    id: "karaoke-dynamic",
    name: "단어별 강조 자막 (쇼츠)",
    text: "말하는 단어마다 노란색으로 강조돼요!",
    x: 0.5, y: 0.82, fontSize: 50, bold: true,
    color: "#ffffff", strokeColor: "#0f172a", strokeWidth: 8,
    bgEnabled: true, bgColor: "rgba(15, 23, 42, 0.65)", animIn: "pop",
    karaoke: true, karaokeColor: "#fde047",
  },
  {
    id: "variety-yellow",
    name: "예능 노랑 자막",
    text: "웃음 가득한 행복한 하루!",
    x: 0.5, y: 0.84, fontSize: 54, bold: true,
    color: "#fde047", strokeColor: "#111827", strokeWidth: 9,
    bgEnabled: false, bgColor: "rgba(0,0,0,0)", animIn: "pop", karaoke: false,
  },
  {
    id: "news-bar",
    name: "안내 하단 바",
    text: "2026년 프로그램 참여 안내 · 문의 02-000-0000",
    x: 0.5, y: 0.9, fontSize: 34, bold: true,
    color: "#ffffff", strokeColor: "#000000", strokeWidth: 0,
    bgEnabled: true, bgColor: "rgba(29, 78, 216, 0.92)", animIn: "slideUp", karaoke: false,
  },
  {
    id: "cinematic-title",
    name: "시네마틱 타이틀",
    text: "우리의 소중한 순간",
    x: 0.5, y: 0.48, fontSize: 68, bold: true,
    fontFamily: "'Batang', 'AppleMyungjo', Georgia, serif",
    color: "#ffffff", strokeColor: "#0f172a", strokeWidth: 3,
    bgEnabled: false, bgColor: "rgba(0,0,0,0)", animIn: "zoom", karaoke: false,
  },
  {
    id: "welfare-badge",
    name: "복지관 공지 배지",
    text: "무료 참여 · 선착순 모집",
    x: 0.5, y: 0.16, fontSize: 38, bold: true,
    color: "#ffffff", strokeColor: "#000000", strokeWidth: 0,
    bgEnabled: true, bgColor: "rgba(5, 150, 105, 0.92)", animIn: "bounce", karaoke: false,
  },
  {
    id: "red-impact",
    name: "강조 레드 썸네일",
    text: "핵심 포인트 총정리!",
    x: 0.5, y: 0.28, fontSize: 62, bold: true,
    color: "#ffffff", strokeColor: "#dc2626", strokeWidth: 10,
    bgEnabled: false, bgColor: "rgba(0,0,0,0)", animIn: "pop", karaoke: false,
  },
  {
    id: "pastel-pill",
    name: "따뜻한 파스텔",
    text: "오늘도 건강하게 함께해요",
    x: 0.5, y: 0.84, fontSize: 42, bold: true,
    color: "#1e293b", strokeColor: "#ffffff", strokeWidth: 0,
    bgEnabled: true, bgColor: "rgba(254, 243, 199, 0.94)", animIn: "slideUp", karaoke: false,
  },
  {
    id: "neon-cyan",
    name: "네온 사이언",
    text: "SPECIAL HIGHLIGHT",
    x: 0.5, y: 0.5, fontSize: 58, bold: true,
    color: "#22d3ee", strokeColor: "#083344", strokeWidth: 7,
    bgEnabled: false, bgColor: "rgba(0,0,0,0)", animIn: "typewriter", karaoke: false,
  },
  {
    id: "chapter-tag",
    name: "챕터 번호",
    text: "STEP 01 · 프로그램 소개",
    x: 0.26, y: 0.14, fontSize: 34, bold: true,
    color: "#f8fafc", strokeColor: "#000000", strokeWidth: 0,
    bgEnabled: true, bgColor: "rgba(15, 23, 42, 0.85)", animIn: "slideLeft", karaoke: false,
  },
  {
    id: "watermark",
    name: "우측 하단 출처",
    text: "웰페어고 스튜디오",
    x: 0.84, y: 0.92, fontSize: 26, bold: false,
    color: "rgba(255,255,255,0.85)", strokeColor: "#000000", strokeWidth: 3,
    bgEnabled: false, bgColor: "rgba(0,0,0,0)", animIn: "fade", karaoke: false,
  },
];

export const TEXT_ANIMS = [
  { id: "none", name: "없음" },
  { id: "fade", name: "페이드" },
  { id: "pop", name: "팝업 탄성" },
  { id: "typewriter", name: "타자기" },
  { id: "slideUp", name: "아래서 위로" },
  { id: "slideLeft", name: "오른쪽에서 왼쪽" },
  { id: "bounce", name: "바운스" },
  { id: "zoom", name: "부드러운 확대" },
];

// === Speed Curve (Speed Ramping) Time Mapper ===
function speedMultiplierAtNorm(curve, u) {
  if (curve === "montage") return u < 0.25 ? 2.0 : u < 0.72 ? 0.55 : 1.9;
  if (curve === "hero") return u < 0.2 ? 2.2 : u < 0.7 ? 0.42 : 2.1;
  if (curve === "bullet") return u < 0.55 ? 1.4 - u * 1.4 : 0.63 + (u - 0.55) * 3.2;
  if (curve === "jumpCut") return u < 0.35 ? 2.4 : 0.85;
  if (curve === "rampUp") return 0.55 + u * 1.6;
  return 1.0;
}

export function mapClipSourceTime(clip, localTime) {
  const baseSpeed = Math.max(0.25, Math.min(4, clip.speed || 1));
  const curve = clip.speedCurve || "constant";
  const trim = clip.trimStart || 0;
  if (curve === "constant") return trim + localTime * baseSpeed;

  // Numerical integration (24 steps) over [0..u] normalized to keep total clip travel smooth
  const dur = Math.max(0.1, clip.duration);
  const uEnd = Math.max(0, Math.min(1, localTime / dur));
  const steps = 24;
  let totalIntegral = 0;
  let partialIntegral = 0;
  for (let i = 0; i < steps; i++) {
    const uMid = (i + 0.5) / steps;
    const m = speedMultiplierAtNorm(curve, uMid);
    totalIntegral += m / steps;
    if (uMid <= uEnd) partialIntegral += m / steps;
  }
  const frac = totalIntegral > 0 ? partialIntegral / totalIntegral : uEnd;
  return trim + frac * dur * baseSpeed;
}

export function instantSpeedAt(clip, localTime) {
  const baseSpeed = Math.max(0.25, Math.min(4, clip.speed || 1));
  const curve = clip.speedCurve || "constant";
  if (curve === "constant") return baseSpeed;
  const u = Math.max(0, Math.min(1, localTime / Math.max(0.1, clip.duration)));
  return Math.max(0.25, Math.min(4, baseSpeed * speedMultiplierAtNorm(curve, u)));
}

// === Keyframe Easing & Interpolation ===
function easeValue(t, easing = "easeInOut") {
  const x = Math.max(0, Math.min(1, t));
  if (easing === "linear") return x;
  if (easing === "easeIn") return x * x;
  if (easing === "easeOut") return 1 - (1 - x) * (1 - x);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export function evaluateClipProps(clip, localTime) {
  const base = {
    x: clip.x ?? 0.5,
    y: clip.y ?? 0.5,
    scale: clip.scale ?? 1,
    rotation: clip.rotation ?? 0,
    opacity: clip.opacity ?? 1,
  };
  const kfs = clip.keyframes;
  if (!kfs || !kfs.length) return base;

  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return { ...base, ...sorted[0].props };
  if (localTime >= sorted[sorted.length - 1].time) return { ...base, ...sorted[sorted.length - 1].props };
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = b.time - a.time || 0.001;
      const t = easeValue((localTime - a.time) / span, b.easing || "easeInOut");
      const out = { ...base };
      for (const k of ["x", "y", "scale", "rotation", "opacity"]) {
        const av = a.props[k] ?? base[k];
        const bv = b.props[k] ?? base[k];
        out[k] = av + (bv - av) * t;
      }
      return out;
    }
  }
  return base;
}

// === Clip In / Out / Combo Motion Offsets ===
function evaluateClipMotion(clip, localTime, w, h) {
  let dx = 0,
    dy = 0,
    scaleMul = 1,
    rotAdd = 0,
    alphaMul = 1;
  const dur = Math.max(0.1, clip.duration);
  const animDur = Math.min(clip.clipAnimDur ?? 0.6, dur * 0.45);
  const remain = Math.max(0, dur - localTime);

  const aIn = clip.clipAnimIn || "none";
  if (aIn !== "none" && localTime < animDur && animDur > 0.01) {
    const t = localTime / animDur;
    const e = easeValue(t, "easeOut");
    if (aIn === "fade") alphaMul *= e;
    else if (aIn === "zoomIn") {
      scaleMul *= 0.65 + 0.35 * e;
      alphaMul *= Math.min(1, t * 2);
    } else if (aIn === "zoomOut") {
      scaleMul *= 1.35 - 0.35 * e;
      alphaMul *= Math.min(1, t * 2);
    } else if (aIn === "slideLeft") dx += (1 - e) * w * 0.55;
    else if (aIn === "slideRight") dx -= (1 - e) * w * 0.55;
    else if (aIn === "slideUp") dy += (1 - e) * h * 0.45;
    else if (aIn === "pop") {
      scaleMul *= t < 0.7 ? 0.35 + (t / 0.7) * 0.78 : 1.13 - ((t - 0.7) / 0.3) * 0.13;
      alphaMul *= Math.min(1, t * 3);
    } else if (aIn === "spinIn") {
      rotAdd += (1 - e) * -90;
      scaleMul *= 0.4 + 0.6 * e;
      alphaMul *= e;
    } else if (aIn === "shakeIn") {
      dx += Math.sin(t * Math.PI * 6) * (1 - t) * w * 0.04;
      scaleMul *= 1 + (1 - t) * 0.1;
    }
  }

  const aOut = clip.clipAnimOut || "none";
  if (aOut !== "none" && remain < animDur && animDur > 0.01) {
    const t = 1 - remain / animDur;
    const e = easeValue(t, "easeIn");
    if (aOut === "fade") alphaMul *= 1 - e;
    else if (aOut === "zoomOut") {
      scaleMul *= 1 - 0.38 * e;
      alphaMul *= 1 - e;
    } else if (aOut === "zoomIn") {
      scaleMul *= 1 + 0.35 * e;
      alphaMul *= 1 - e;
    } else if (aOut === "slideLeft") dx -= e * w * 0.55;
    else if (aOut === "slideRight") dx += e * w * 0.55;
    else if (aOut === "slideDown") dy += e * h * 0.45;
  }

  const combo = clip.clipAnimCombo || "none";
  if (combo !== "none") {
    const u = Math.max(0, Math.min(1, localTime / dur));
    if (combo === "kenBurns") scaleMul *= 1 + 0.14 * u;
    else if (combo === "float") dy += Math.sin(localTime * 2.4) * h * 0.02;
    else if (combo === "bounceLoop") dy -= Math.abs(Math.sin(localTime * 3.8)) * h * 0.03;
    else if (combo === "pendulum") rotAdd += Math.sin(localTime * 2.6) * 5.5;
    else if (combo === "panLeft") {
      scaleMul *= 1.12;
      dx += (0.5 - u) * w * 0.08;
    }
  }

  return { dx, dy, scaleMul, rotAdd, alphaMul };
}

function hexToRgb(hex) {
  const h = (hex || "#00b140").replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16) || 0,
    parseInt(h.slice(2, 4), 16) || 177,
    parseInt(h.slice(4, 6), 16) || 64,
  ];
}

// Reusable scratch canvases & AI caches
let scratchA = null;
let scratchB = null;
let scratchMask = null;
let scratchBgBlur = null;
let faceScratch = null;
let segScratch = null;

const faceCache = new Map();
const pendingFaceDetect = new Set();
const segCache = new Map();
const pendingSegDetect = new Set();

function ensureScratch(c, w, h) {
  if (!c) c = document.createElement("canvas");
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function buildClipFilterCss(clip) {
  const preset = VIDEO_FILTERS.find((f) => f.id === (clip.filter || "none"));
  const parts = [];
  if (preset && preset.css) parts.push(preset.css);
  const br = 100 + (clip.brightness || 0) + (clip.exposure || 0) * 0.7;
  const ct = 100 + (clip.contrast || 0);
  const st = 100 + (clip.saturate || 0);
  if (br !== 100) parts.push(`brightness(${Math.max(10, br)}%)`);
  if (ct !== 100) parts.push(`contrast(${Math.max(10, ct)}%)`);
  if (st !== 100) parts.push(`saturate(${Math.max(0, st)}%)`);
  return parts.join(" ") || "none";
}

function applyChromaKey(canvas, clip) {
  if (!clip.chromaKey) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const [kr, kg, kb] = hexToRgb(clip.chromaColor || "#00b140");
  const sim = (clip.chromaSimilarity ?? 38) * 3.2;
  const smooth = Math.max(4, (clip.chromaSmooth ?? 18) * 2.2);

  for (let i = 0; i < d.length; i += 4) {
    const dr = d[i] - kr;
    const dg = d[i + 1] - kg;
    const db = d[i + 2] - kb;
    const dist = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
    if (dist < sim) {
      d[i + 3] = 0;
    } else if (dist < sim + smooth) {
      const a = (dist - sim) / smooth;
      d[i + 3] = Math.round(d[i + 3] * a);
      if (kg > kr && kg > kb) {
        d[i + 1] = Math.min(d[i + 1], Math.max(d[i], d[i + 2]));
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * 실시간 AI 인물 분리 (그린스크린 없는 배경 투명 제거 & AI 배경 흐림/아웃포커싱)
 */
async function applyAiPersonSegmentation(canvas, clip, timeSec, exactSync = false) {
  if (!clip.aiCutout && !clip.aiBgBlur) return;
  const w = canvas.width;
  const h = canvas.height;
  const bucket = Math.round(timeSec * 6); // 6Hz live cache, exact per-frame on export
  const cacheKey = `${clip.id}:${exactSync ? timeSec.toFixed(3) : bucket}`;
  let seg = segCache.get(cacheKey);

  if (!seg) {
    const dw = 256;
    const dh = Math.max(128, Math.round((h / w) * 256));
    segScratch = ensureScratch(segScratch, dw, dh);
    segScratch.getContext("2d").drawImage(canvas, 0, 0, dw, dh);

    if (exactSync) {
      try {
        seg = await segmentPersonFast(segScratch);
      } catch {
        seg = null;
      }
      if (seg) {
        segCache.set(cacheKey, seg);
        if (segCache.size > 90) segCache.delete(segCache.keys().next().value);
      }
    } else {
      if (!pendingSegDetect.has(cacheKey)) {
        pendingSegDetect.add(cacheKey);
        const snap = document.createElement("canvas");
        snap.width = dw;
        snap.height = dh;
        snap.getContext("2d").drawImage(segScratch, 0, 0);
        segmentPersonFast(snap)
          .then((res) => {
            if (res) {
              segCache.set(cacheKey, res);
              if (segCache.size > 90) segCache.delete(segCache.keys().next().value);
            }
          })
          .catch(() => {})
          .finally(() => pendingSegDetect.delete(cacheKey));
      }
      seg = segCache.get(`${clip.id}:${bucket - 1}`) || segCache.get(`${clip.id}:${bucket + 1}`) || null;
    }
  }

  if (!seg) return;

  // Build soft upscaled alpha mask canvas
  const mcSmall = document.createElement("canvas");
  mcSmall.width = seg.width;
  mcSmall.height = seg.height;
  const msCtx = mcSmall.getContext("2d");
  const mImg = msCtx.createImageData(seg.width, seg.height);
  for (let i = 0; i < seg.mask.length; i++) {
    const p = i * 4;
    mImg.data[p] = 255;
    mImg.data[p + 1] = 255;
    mImg.data[p + 2] = 255;
    mImg.data[p + 3] = seg.mask[i];
  }
  msCtx.putImageData(mImg, 0, 0);

  scratchMask = ensureScratch(scratchMask, w, h);
  const mkCtx = scratchMask.getContext("2d");
  mkCtx.clearRect(0, 0, w, h);
  mkCtx.filter = "blur(2px)";
  mkCtx.drawImage(mcSmall, 0, 0, w, h);
  mkCtx.filter = "none";

  const ctx = canvas.getContext("2d");

  if (clip.aiCutout) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(scratchMask, 0, 0);
    ctx.restore();
  } else if (clip.aiBgBlur) {
    const blurAmt = Math.max(4, Math.min(32, clip.aiBgBlurStrength ?? 14));
    scratchBgBlur = ensureScratch(scratchBgBlur, w, h);
    const bctx = scratchBgBlur.getContext("2d");
    bctx.clearRect(0, 0, w, h);
    bctx.filter = `blur(${blurAmt}px)`;
    bctx.drawImage(canvas, 0, 0);
    bctx.filter = "none";

    // Cut foreground person cleanly and composite over blurred background
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(scratchMask, 0, 0);
    ctx.globalCompositeOperation = "destination-over";
    ctx.drawImage(scratchBgBlur, 0, 0);
    ctx.restore();
  }
}

async function applyFaceMosaicToCanvas(canvas, clip, timeSec, exactSync = false) {
  if (!clip.faceMosaic) return;
  const w = canvas.width;
  const h = canvas.height;
  const bucket = Math.round(timeSec * 4);
  const cacheKey = `${clip.id}:${exactSync ? timeSec.toFixed(3) : bucket}`;
  let boxes = faceCache.get(cacheKey);

  if (!boxes) {
    const scale = Math.min(1, 360 / Math.max(w, h));
    const dw = Math.max(64, Math.round(w * scale));
    const dh = Math.max(64, Math.round(h * scale));
    faceScratch = ensureScratch(faceScratch, dw, dh);
    faceScratch.getContext("2d").drawImage(canvas, 0, 0, dw, dh);

    if (exactSync) {
      try {
        const det = await detectFacesFast(faceScratch);
        boxes = det.map((b) => ({ x: b.x / scale, y: b.y / scale, w: b.w / scale, h: b.h / scale }));
      } catch {
        boxes = [];
      }
      faceCache.set(cacheKey, boxes);
      if (faceCache.size > 160) faceCache.delete(faceCache.keys().next().value);
    } else {
      if (!pendingFaceDetect.has(cacheKey)) {
        pendingFaceDetect.add(cacheKey);
        const snap = document.createElement("canvas");
        snap.width = dw;
        snap.height = dh;
        snap.getContext("2d").drawImage(faceScratch, 0, 0);
        detectFacesFast(snap)
          .then((det) => {
            faceCache.set(
              cacheKey,
              det.map((b) => ({ x: b.x / scale, y: b.y / scale, w: b.w / scale, h: b.h / scale }))
            );
            if (faceCache.size > 160) faceCache.delete(faceCache.keys().next().value);
          })
          .catch(() => faceCache.set(cacheKey, []))
          .finally(() => pendingFaceDetect.delete(cacheKey));
      }
      boxes = faceCache.get(`${clip.id}:${bucket - 1}`) || faceCache.get(`${clip.id}:${bucket + 1}`) || [];
    }
  }

  if (!boxes.length) return;
  const ctx = canvas.getContext("2d");
  const strength = clip.faceMosaicStrength || 18;
  for (const b of boxes) {
    const padX = b.w * 0.16;
    const padY = b.h * 0.18;
    const x = Math.max(0, b.x - padX);
    const y = Math.max(0, b.y - padY);
    const bw = Math.min(w - x, b.w + padX * 2);
    const bh = Math.min(h - y, b.h + padY * 2);
    if (bw < 6 || bh < 6) continue;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x + bw / 2, y + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
    ctx.clip();
    const block = Math.max(5, Math.round((strength / 100) * Math.max(40, bw * 0.55)));
    const sw = Math.max(2, Math.round(bw / block));
    const sh = Math.max(2, Math.round(bh / block));
    const tiny = document.createElement("canvas");
    tiny.width = sw;
    tiny.height = sh;
    tiny.getContext("2d").drawImage(canvas, x, y, bw, bh, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tiny, 0, 0, sw, sh, x, y, bw, bh);
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
  }
}

/**
 * 모양 마스크 (원형 PIP · 둥근사각 · 좌우/상하 분할 · 하트 · 시네마 2.35:1) + 페더 + 반전
 */
function applyShapeMask(canvas, clip) {
  const mType = clip.maskType || "none";
  if (mType === "none") return;

  const w = canvas.width;
  const h = canvas.height;
  const size = (clip.maskSize ?? 78) / 100;
  const cx = (clip.maskX ?? 0.5) * w;
  const cy = (clip.maskY ?? 0.5) * h;
  const feather = clip.maskFeather ?? 0;

  scratchMask = ensureScratch(scratchMask, w, h);
  const mctx = scratchMask.getContext("2d");
  mctx.clearRect(0, 0, w, h);
  if (feather > 0) mctx.filter = `blur(${feather}px)`;
  mctx.fillStyle = "#ffffff";
  mctx.beginPath();

  if (mType === "circle") {
    const r = (Math.min(w, h) * size) / 2;
    mctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (mType === "roundrect") {
    const rw = w * size;
    const rh = h * size;
    roundRect(mctx, cx - rw / 2, cy - rh / 2, rw, rh, Math.min(rw, rh) * 0.14);
  } else if (mType === "splitH") {
    mctx.rect(0, 0, cx, h);
  } else if (mType === "splitV") {
    mctx.rect(0, 0, w, cy);
  } else if (mType === "cinema") {
    const ch = w / 2.35;
    mctx.rect(0, (h - ch) / 2, w, ch);
  } else if (mType === "heart") {
    const s = Math.min(w, h) * size;
    const x = cx - s / 2;
    const y = cy - s / 2;
    mctx.moveTo(cx, y + s);
    mctx.bezierCurveTo(x - s * 0.08, y + s * 0.6, x + s * 0.05, y + s * 0.04, cx, y + s * 0.32);
    mctx.bezierCurveTo(x + s * 0.95, y + s * 0.04, x + s * 1.08, y + s * 0.6, cx, y + s);
  }
  mctx.closePath();
  mctx.fill();
  mctx.filter = "none";

  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.globalCompositeOperation = clip.maskInvert ? "destination-out" : "destination-in";
  ctx.drawImage(scratchMask, 0, 0);
  ctx.restore();
}

function applySharpenAndFade(ctx, w, h, clip) {
  const fade = clip.fade || 0;
  if (fade > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighten";
    ctx.fillStyle = `rgba(38, 42, 52, ${(fade / 100) * 0.65})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  const sharpen = clip.sharpen || 0;
  if (sharpen > 2) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const copy = new Uint8ClampedArray(d);
    const amt = (sharpen / 100) * 0.6;
    for (let y = 1; y < h - 1; y += 1) {
      const row = y * w;
      for (let x = 1; x < w - 1; x += 1) {
        const i = (row + x) * 4;
        if (copy[i + 3] < 8) continue;
        for (let c = 0; c < 3; c++) {
          const avg = (copy[i - 4 + c] + copy[i + 4 + c] + copy[i - w * 4 + c] + copy[i + w * 4 + c]) * 0.25;
          const v = copy[i + c] + (copy[i + c] - avg) * amt;
          d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}

async function renderVisualClipToCanvas(targetCanvas, clip, mediaMap, projectTime, exactSync = false) {
  const w = targetCanvas.width;
  const h = targetCanvas.height;
  const ctx = targetCanvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  const localTime = Math.max(0, projectTime - clip.start);
  const props = evaluateClipProps(clip, localTime);
  const motion = evaluateClipMotion(clip, localTime, w, h);
  const effProps = {
    x: props.x + motion.dx / w,
    y: props.y + motion.dy / h,
    scale: props.scale * motion.scaleMul,
    rotation: (props.rotation || 0) + motion.rotAdd,
    opacity: Math.max(0, Math.min(1, props.opacity * motion.alphaMul)),
  };

  const asset = mediaMap.get(clip.mediaId);
  const el = asset?.element;

  if (clip.type === "colorcard") {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, clip.colorA || "#0f294a");
    grad.addColorStop(1, clip.colorB || "#1d4ed8");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 0.16;
    for (let i = 0; i < 6; i++) {
      const cx = w * ((0.15 + i * 0.17 + Math.sin(projectTime * 0.5 + i) * 0.04) % 1);
      const cy = h * ((0.22 + (i % 3) * 0.28 + Math.cos(projectTime * 0.6 + i * 1.4) * 0.05) % 1);
      const r = Math.min(w, h) * (0.09 + (i % 3) * 0.05);
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, "#93c5fd");
      rg.addColorStop(1, "rgba(147,197,253,0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    applyShapeMask(targetCanvas, clip);
    return effProps;
  }

  if (!el) return effProps;
  const sw = el.videoWidth || el.naturalWidth || el.width || w;
  const sh = el.videoHeight || el.naturalHeight || el.height || h;
  if (!sw || !sh) return effProps;

  // 4-way source crop (%)
  const cL = Math.max(0, Math.min(45, clip.cropLeft || 0)) / 100;
  const cR = Math.max(0, Math.min(45, clip.cropRight || 0)) / 100;
  const cT = Math.max(0, Math.min(45, clip.cropTop || 0)) / 100;
  const cB = Math.max(0, Math.min(45, clip.cropBottom || 0)) / 100;
  const srcX = sw * cL;
  const srcY = sh * cT;
  const srcW = Math.max(16, sw * (1 - cL - cR));
  const srcH = Math.max(16, sh * (1 - cT - cB));

  const fit = clip.fit || "contain";
  let drawW, drawH;
  if (fit === "cover") {
    const r = Math.max(w / srcW, h / srcH);
    drawW = srcW * r;
    drawH = srcH * r;
  } else if (fit === "original") {
    drawW = srcW;
    drawH = srcH;
  } else {
    const r = Math.min(w / srcW, h / srcH);
    drawW = srcW * r;
    drawH = srcH * r;
  }

  if (clip.blurBg && fit === "contain" && (Math.abs(drawW - w) > 8 || Math.abs(drawH - h) > 8)) {
    const rFill = Math.max(w / srcW, h / srcH);
    const bw = srcW * rFill;
    const bh = srcH * rFill;
    ctx.save();
    ctx.filter = "blur(26px) brightness(72%)";
    ctx.drawImage(el, srcX, srcY, srcW, srcH, (w - bw) / 2, (h - bh) / 2, bw, bh);
    ctx.filter = "none";
    ctx.restore();
  }

  let shakeX = 0,
    shakeY = 0,
    pulseScale = 1;
  if (clip.vfx === "shake") {
    shakeX = Math.sin(projectTime * 34) * w * 0.008;
    shakeY = Math.cos(projectTime * 41) * h * 0.008;
  } else if (clip.vfx === "zoomPulse") {
    pulseScale = 1 + Math.abs(Math.sin(projectTime * 4.5)) * 0.06;
  }

  ctx.save();
  ctx.filter = buildClipFilterCss(clip);
  ctx.translate(effProps.x * w + shakeX, effProps.y * h + shakeY);
  ctx.rotate((effProps.rotation * Math.PI) / 180);
  ctx.scale(
    effProps.scale * pulseScale * (clip.flipH ? -1 : 1),
    effProps.scale * pulseScale * (clip.flipV ? -1 : 1)
  );
  ctx.drawImage(el, srcX, srcY, srcW, srcH, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.filter = "none";
  ctx.restore();

  const preset = VIDEO_FILTERS.find((f) => f.id === (clip.filter || "none"));
  const temp = (clip.temp || 0) + (preset?.temp || 0);
  const vig = Math.max(clip.vignette || 0, preset?.vignette || 0, clip.vfx === "vignette" ? 45 : 0);

  if (temp !== 0) {
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle =
      temp > 0
        ? `rgba(255,165,70,${Math.min(0.42, (temp / 60) * 0.35)})`
        : `rgba(70,165,255,${Math.min(0.42, (-temp / 60) * 0.35)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  applySharpenAndFade(ctx, w, h, clip);

  if (clip.chromaKey) applyChromaKey(targetCanvas, clip);
  if (clip.aiCutout || clip.aiBgBlur) await applyAiPersonSegmentation(targetCanvas, clip, projectTime, exactSync);
  if (clip.faceMosaic) await applyFaceMosaicToCanvas(targetCanvas, clip, projectTime, exactSync);

  if (clip.vfx === "scanline") {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
    ctx.restore();
  } else if (clip.vfx === "glitch") {
    const sliceH = Math.max(8, Math.round(h / 18));
    for (let s = 0; s < 4; s++) {
      const sy = Math.floor(((Math.sin(projectTime * 23 + s * 7.3) + 1) / 2) * (h - sliceH));
      const shift = Math.sin(projectTime * 47 + s * 3.1) * 18;
      ctx.drawImage(targetCanvas, 0, sy, w, sliceH, shift, sy, w, sliceH);
    }
  }

  if (vig > 0) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${Math.min(0.75, (vig / 100) * 0.72)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  applyShapeMask(targetCanvas, clip);

  clip._lastBox = {
    cx: effProps.x * w,
    cy: effProps.y * h,
    w: drawW * effProps.scale,
    h: drawH * effProps.scale,
    rotation: effProps.rotation,
  };

  return effProps;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawAnimatedTextClip(ctx, clip, w, h, projectTime) {
  const local = projectTime - clip.start;
  const remain = clip.duration - local;
  const animDur = Math.min(clip.animDur ?? 0.45, clip.duration * 0.45);
  const animIn = clip.animIn || "fade";
  const animOut = clip.animOut || "fade";

  const props = evaluateClipProps(clip, local);
  let alpha = props.opacity;
  let extraY = 0;
  let extraX = 0;
  let extraScale = 1;
  let textStr = clip.text || "자막";

  if (animIn !== "none" && local < animDur && animDur > 0.01) {
    const t = local / animDur;
    const e = easeValue(t, "easeOut");
    if (animIn === "fade") alpha *= e;
    else if (animIn === "pop") {
      alpha *= Math.min(1, t * 2.5);
      extraScale *= t < 0.7 ? 0.4 + (t / 0.7) * 0.74 : 1.14 - ((t - 0.7) / 0.3) * 0.14;
    } else if (animIn === "bounce") {
      alpha *= Math.min(1, t * 2);
      extraY -= Math.abs(Math.sin(t * Math.PI * 2.5)) * (1 - t) * 44;
    } else if (animIn === "slideUp") {
      alpha *= e;
      extraY += (1 - e) * 48;
    } else if (animIn === "slideLeft") {
      alpha *= e;
      extraX += (1 - e) * 90;
    } else if (animIn === "zoom") {
      alpha *= e;
      extraScale *= 0.65 + 0.35 * e;
    } else if (animIn === "typewriter") {
      const count = Math.max(1, Math.ceil(textStr.length * t));
      textStr = textStr.slice(0, count);
    }
  }

  if (animOut !== "none" && remain < animDur && animDur > 0.01) {
    const t = Math.max(0, remain / animDur);
    const e = easeValue(t, "easeIn");
    alpha *= e;
    if (animOut === "slideUp") extraY -= (1 - e) * 32;
    if (animOut === "zoom") extraScale *= 0.8 + 0.2 * e;
  }

  const fontScale = h / 720;
  const fontSize = Math.round((clip.fontSize || 44) * fontScale);
  const fontFamily = clip.fontFamily || "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(props.x * w + extraX * fontScale, props.y * h + extraY * fontScale);
  ctx.rotate(((props.rotation || 0) * Math.PI) / 180);
  ctx.scale(props.scale * extraScale, props.scale * extraScale);

  ctx.font = `${clip.italic ? "italic " : ""}${clip.bold !== false ? "800 " : "500 "}${fontSize}px ${fontFamily}`;
  const lines = textStr.split("\n");
  const lineH = fontSize * 1.28;
  let maxW = 0;
  for (const line of lines) maxW = Math.max(maxW, ctx.measureText(line).width);

  const padX = fontSize * 0.52;
  const padY = fontSize * 0.3;
  const boxW = maxW + padX * 2;
  const boxH = lines.length * lineH + padY * 2;

  clip._lastBox = {
    cx: props.x * w,
    cy: props.y * h,
    w: boxW * props.scale,
    h: boxH * props.scale,
    rotation: props.rotation || 0,
  };

  if (clip.bgEnabled) {
    ctx.fillStyle = clip.bgColor || "rgba(15, 23, 42, 0.75)";
    roundRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, Math.min(18 * fontScale, boxH * 0.32));
    ctx.fill();
  }

  ctx.textBaseline = "middle";
  const sw = (clip.strokeWidth ?? 5) * fontScale;
  const startY = -((lines.length - 1) * lineH) / 2;

  if (clip.karaoke) {
    // CapCut dynamic word-by-word highlight!
    const allWords = textStr.split(/(\s+)/);
    const nonSpaceIdx = [];
    allWords.forEach((tok, idx) => {
      if (tok.trim()) nonSpaceIdx.push(idx);
    });
    const progress = Math.max(0, Math.min(0.999, local / Math.max(0.1, clip.duration)));
    const activeWordPos = Math.floor(progress * nonSpaceIdx.length);
    const activeTokenIdx = nonSpaceIdx[activeWordPos] ?? -1;

    let globalTokIdx = 0;
    ctx.textAlign = "left";
    lines.forEach((line, lidx) => {
      const ly = startY + lidx * lineH;
      const lineW = ctx.measureText(line).width;
      let cursorX = -lineW / 2;
      const lineTokens = line.split(/(\s+)/);
      for (const tok of lineTokens) {
        const isActive = globalTokIdx === activeTokenIdx;
        const tokW = ctx.measureText(tok).width;
        if (tok.trim()) {
          ctx.save();
          if (isActive) {
            // Subtle pill highlight behind active spoken word
            ctx.fillStyle = "rgba(37, 99, 235, 0.85)";
            roundRect(ctx, cursorX - 4 * fontScale, ly - fontSize * 0.62, tokW + 8 * fontScale, fontSize * 1.22, 8 * fontScale);
            ctx.fill();
          }
          if (sw > 0.3) {
            ctx.lineJoin = "round";
            ctx.lineWidth = sw;
            ctx.strokeStyle = clip.strokeColor || "#0f172a";
            ctx.strokeText(tok, cursorX, ly);
          }
          ctx.fillStyle = isActive ? clip.karaokeColor || "#fde047" : clip.color || "#ffffff";
          ctx.fillText(tok, cursorX, ly);
          ctx.restore();
        }
        cursorX += tokW;
        globalTokIdx++;
      }
      globalTokIdx++; // newline slot
    });
  } else {
    ctx.textAlign = "center";
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineH;
      if (sw > 0.3) {
        ctx.lineJoin = "round";
        ctx.lineWidth = sw;
        ctx.strokeStyle = clip.strokeColor || "#0f172a";
        ctx.strokeText(line, 0, ly);
      }
      ctx.fillStyle = clip.color || "#ffffff";
      ctx.fillText(line, 0, ly);
    });
  }
  ctx.restore();
}

function drawStickerClip(ctx, clip, stickerImages, w, h, projectTime) {
  const img = stickerImages.get(clip.src);
  if (!img) return;
  const local = projectTime - clip.start;
  const props = evaluateClipProps(clip, local);
  const motion = evaluateClipMotion(clip, local, w, h);
  const baseSize = Math.min(w, h) * 0.24;
  const aspect = (img.naturalWidth || img.width || 120) / (img.naturalHeight || img.height || 120);
  const dw = baseSize * props.scale * motion.scaleMul;
  const dh = dw / aspect;
  const cx = props.x * w + motion.dx;
  const cy = props.y * h + motion.dy;
  const rot = (props.rotation || 0) + motion.rotAdd;

  clip._lastBox = { cx, cy, w: dw, h: dh, rotation: rot };

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, props.opacity * motion.alphaMul));
  ctx.translate(cx, cy);
  ctx.rotate((rot * Math.PI) / 180);
  if (clip.flipH) ctx.scale(-1, 1);
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

function compositeTransition(mainCtx, canvasOut, canvasIn, type, t, w, h) {
  const e = easeValue(t, "easeInOut");
  if (type === "crossfade") {
    mainCtx.drawImage(canvasOut, 0, 0);
    mainCtx.save();
    mainCtx.globalAlpha = e;
    mainCtx.drawImage(canvasIn, 0, 0);
    mainCtx.restore();
  } else if (type === "fadeBlack" || type === "fadeWhite") {
    const col = type === "fadeWhite" ? "#ffffff" : "#000000";
    if (t < 0.5) {
      mainCtx.drawImage(canvasOut, 0, 0);
      mainCtx.fillStyle = col;
      mainCtx.globalAlpha = t * 2;
      mainCtx.fillRect(0, 0, w, h);
      mainCtx.globalAlpha = 1;
    } else {
      mainCtx.drawImage(canvasIn, 0, 0);
      mainCtx.fillStyle = col;
      mainCtx.globalAlpha = (1 - t) * 2;
      mainCtx.fillRect(0, 0, w, h);
      mainCtx.globalAlpha = 1;
    }
  } else if (type === "slideLeft") {
    mainCtx.drawImage(canvasOut, -w * e, 0);
    mainCtx.drawImage(canvasIn, w * (1 - e), 0);
  } else if (type === "slideRight") {
    mainCtx.drawImage(canvasOut, w * e, 0);
    mainCtx.drawImage(canvasIn, -w * (1 - e), 0);
  } else if (type === "slideUp") {
    mainCtx.drawImage(canvasOut, 0, -h * e);
    mainCtx.drawImage(canvasIn, 0, h * (1 - e));
  } else if (type === "wipeLeft") {
    mainCtx.drawImage(canvasOut, 0, 0);
    mainCtx.save();
    mainCtx.beginPath();
    mainCtx.rect(0, 0, w * e, h);
    mainCtx.clip();
    mainCtx.drawImage(canvasIn, 0, 0);
    mainCtx.restore();
  } else if (type === "zoomIn") {
    mainCtx.save();
    const sOut = 1 + 0.35 * e;
    mainCtx.translate(w / 2, h / 2);
    mainCtx.scale(sOut, sOut);
    mainCtx.globalAlpha = 1 - e;
    mainCtx.drawImage(canvasOut, -w / 2, -h / 2);
    mainCtx.restore();
    mainCtx.save();
    const sIn = 0.72 + 0.28 * e;
    mainCtx.translate(w / 2, h / 2);
    mainCtx.scale(sIn, sIn);
    mainCtx.globalAlpha = e;
    mainCtx.drawImage(canvasIn, -w / 2, -h / 2);
    mainCtx.restore();
  } else if (type === "spin") {
    mainCtx.drawImage(canvasOut, 0, 0);
    mainCtx.save();
    mainCtx.translate(w / 2, h / 2);
    mainCtx.rotate((1 - e) * Math.PI * 0.45);
    mainCtx.scale(e, e);
    mainCtx.globalAlpha = e;
    mainCtx.drawImage(canvasIn, -w / 2, -h / 2);
    mainCtx.restore();
  } else {
    mainCtx.drawImage(canvasIn, 0, 0);
  }
}

/**
 * 전체 프로젝트 타임라인의 특정 시각(projectTime) 프레임을 렌더링한다.
 * 트랙 순서(아래 트랙 → 위 트랙) 그대로 합성하여,
 * V1 배경 → T1 인물 뒤 제목 → V2 AI 인물 누끼 같은 캡컷 고급 레이어 배치도 그대로 동작한다!
 */
export async function renderFrame({
  ctx,
  width,
  height,
  project,
  mediaMap,
  stickerImages,
  projectTime,
  exactSync = false,
}) {
  ctx.save();
  ctx.fillStyle = project.bgColor || "#000000";
  ctx.fillRect(0, 0, width, height);

  // Render tracks bottom-to-top strictly respecting timeline stack order!
  const visibleTracks = [...project.tracks].filter((t) => !t.hidden && t.type !== "audio").reverse();

  scratchA = ensureScratch(scratchA, width, height);
  scratchB = ensureScratch(scratchB, width, height);

  for (const track of visibleTracks) {
    const trackClips = project.clips
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.start - b.start);

    if (track.type === "video") {
      const activeIdx = trackClips.findIndex((c) => projectTime >= c.start && projectTime < c.start + c.duration);
      if (activeIdx < 0) continue;

      const clip = trackClips[activeIdx];
      const local = projectTime - clip.start;
      const prevClip = activeIdx > 0 ? trackClips[activeIdx - 1] : null;
      const transType = clip.transitionIn || "none";
      const transDur = Math.min(clip.transitionDur ?? 0.6, clip.duration * 0.45);
      const isTouchingPrev = prevClip && Math.abs(prevClip.start + prevClip.duration - clip.start) < 0.08;

      if (transType !== "none" && local < transDur && transDur > 0.02) {
        const t = local / transDur;
        if (isTouchingPrev && prevClip) {
          await renderVisualClipToCanvas(scratchA, prevClip, mediaMap, prevClip.start + prevClip.duration - 0.02, exactSync);
        } else {
          scratchA.getContext("2d").clearRect(0, 0, width, height);
        }
        await renderVisualClipToCanvas(scratchB, clip, mediaMap, projectTime, exactSync);
        ctx.save();
        ctx.globalCompositeOperation = clip.blendMode || "source-over";
        compositeTransition(ctx, scratchA, scratchB, transType, t, width, height);
        ctx.restore();
      } else {
        const effProps = await renderVisualClipToCanvas(scratchA, clip, mediaMap, projectTime, exactSync);
        ctx.save();
        ctx.globalAlpha = effProps.opacity;
        ctx.globalCompositeOperation = clip.blendMode || "source-over";
        ctx.drawImage(scratchA, 0, 0);
        ctx.restore();
      }
    } else {
      const active = trackClips.filter((c) => projectTime >= c.start && projectTime < c.start + c.duration);
      for (const clip of active) {
        if (clip.type === "text") {
          drawAnimatedTextClip(ctx, clip, width, height, projectTime);
        } else if (clip.type === "sticker") {
          drawStickerClip(ctx, clip, stickerImages, width, height, projectTime);
        } else if (clip.type === "image" || clip.type === "video" || clip.type === "colorcard") {
          const effProps = await renderVisualClipToCanvas(scratchA, clip, mediaMap, projectTime, exactSync);
          ctx.save();
          ctx.globalAlpha = effProps.opacity;
          ctx.globalCompositeOperation = clip.blendMode || "source-over";
          ctx.drawImage(scratchA, 0, 0);
          ctx.restore();
        }
      }
    }
  }

  ctx.restore();
}
