/**
 * 웰페어고 캡컷 스타일 영상 편집 스튜디오 — 메인 NLE 컨트롤러
 * 100% 브라우저 로컬 처리 · 워터마크 없음 · 상업적 이용 가능
 */

import { STICKERS, loadStickerImage } from "../photo/stickers.js";
import {
  BUILTIN_SFX,
  BUILTIN_BGM,
  synthesizePresetAudio,
  extractWaveformPeaks,
} from "./audio-synth.js";
import {
  VIDEO_FILTERS,
  VIDEO_TRANSITIONS,
  VIDEO_VFX,
  TEXT_PRESETS,
  TEXT_ANIMS,
  evaluateClipProps,
  renderFrame,
} from "./compositor.js";
import { exportProjectVideo } from "./exporter.js";

const $ = (id) => document.getElementById(id);

const ASPECT_MAP = {
  "16:9": { w: 1280, h: 720 },
  "16:9-fhd": { w: 1920, h: 1080 },
  "9:16": { w: 720, h: 1280 },
  "1:1": { w: 1080, h: 1080 },
  "4:3": { w: 1200, h: 900 },
  "4:5": { w: 960, h: 1200 },
};

const mediaMap = new Map(); // id -> { id, type, name, url, duration, width, height, thumb, element, audioBuffer, peaks }
const stickerImages = new Map(); // url -> HTMLImageElement

const state = {
  project: createEmptyProject(),
  currentTime: 0,
  playing: false,
  loop: false,
  pxPerSec: 76,
  snapEnabled: true,
  selectedClipId: null,
  history: [],
  historyIndex: -1,
  exportAbort: null,
  exportUrl: null,
};

let audioCtx = null;
let activeAudioNodes = [];
let rafId = null;
let lastFrameWall = 0;
let renderBusy = false;
let pendingRender = false;
let toastTimer = null;

const previewCanvas = $("vePreviewCanvas");
const previewCtx = previewCanvas.getContext("2d");
const previewOverlay = $("vePreviewOverlay");
const previewOverlayCtx = previewOverlay.getContext("2d");

function uid(prefix = "c") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function createEmptyProject() {
  return {
    name: "새 영상 프로젝트",
    aspect: "16:9",
    width: 1280,
    height: 720,
    fps: 30,
    bgColor: "#000000",
    tracks: [
      { id: "t-text-1", name: "T1 자막", type: "text", hidden: false, muted: false, locked: false },
      { id: "t-ov-1", name: "V2 오버레이", type: "overlay", hidden: false, muted: false, locked: false },
      { id: "t-vid-1", name: "V1 메인 영상", type: "video", hidden: false, muted: false, locked: false },
      { id: "t-aud-1", name: "A1 오디오·BGM", type: "audio", hidden: false, muted: false, locked: false },
    ],
    clips: [],
  };
}

function showToast(msg, dur = 2600) {
  const el = $("veToast");
  el.textContent = msg;
  clearTimeout(toastTimer);
  if (dur > 0) {
    toastTimer = setTimeout(() => {
      if (el.textContent === msg) el.textContent = "";
    }, dur);
  }
}

function formatTimecode(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(ss)}.${pad(cs)}`;
}

function getTotalDuration() {
  let maxEnd = 0;
  for (const c of state.project.clips) {
    maxEnd = Math.max(maxEnd, c.start + c.duration);
  }
  return Math.max(6, maxEnd);
}

// === History (Undo / Redo) ===
function cloneProjectClean() {
  return JSON.parse(
    JSON.stringify(state.project, (k, v) => (k === "_lastBox" ? undefined : v))
  );
}

function pushHistory() {
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push({ project: cloneProjectClean(), selectedClipId: state.selectedClipId });
  if (state.history.length > 35) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateUndoButtons();
}

function updateUndoButtons() {
  $("btnVeUndo").disabled = state.historyIndex <= 0;
  $("btnVeRedo").disabled = state.historyIndex >= state.history.length - 1;
}

function undo() {
  if (state.historyIndex <= 0) return;
  stopPlayback();
  state.historyIndex -= 1;
  const snap = state.history[state.historyIndex];
  state.project = JSON.parse(JSON.stringify(snap.project));
  state.selectedClipId = snap.selectedClipId;
  syncAspectCanvas();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  updateUndoButtons();
  showToast("실행 취소했습니다.");
}

function redo() {
  if (state.historyIndex >= state.history.length - 1) return;
  stopPlayback();
  state.historyIndex += 1;
  const snap = state.history[state.historyIndex];
  state.project = JSON.parse(JSON.stringify(snap.project));
  state.selectedClipId = snap.selectedClipId;
  syncAspectCanvas();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  updateUndoButtons();
  showToast("다시 실행했습니다.");
}

// === Audio Context Helper ===
function ensureAudioCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
  }
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function stopLiveAudioNodes() {
  for (const n of activeAudioNodes) {
    try {
      n.stop();
      n.disconnect();
    } catch {
      // ignore
    }
  }
  activeAudioNodes = [];
}

function scheduleLiveAudioFrom(startTime) {
  stopLiveAudioNodes();
  const ctx = ensureAudioCtx();
  const mutedTracks = new Set(state.project.tracks.filter((t) => t.muted).map((t) => t.id));
  const now = ctx.currentTime;

  for (const clip of state.project.clips) {
    if (mutedTracks.has(clip.trackId) || clip.muted || (clip.volume ?? 1) <= 0.001) continue;
    if (clip.type !== "audio" && clip.type !== "video") continue;
    const end = clip.start + clip.duration;
    if (end <= startTime) continue;

    const asset = mediaMap.get(clip.mediaId);
    if (!asset?.audioBuffer) continue;

    const src = ctx.createBufferSource();
    src.buffer = asset.audioBuffer;
    const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
    src.playbackRate.value = speed;

    const gain = ctx.createGain();
    const vol = Math.max(0, Math.min(2, clip.volume ?? 1));
    const delay = Math.max(0, clip.start - startTime);
    const clipPlayOffset = Math.max(0, startTime - clip.start);
    const remainTimeline = clip.duration - clipPlayOffset;
    if (remainTimeline <= 0.02) continue;

    const bufOffset = (clip.trimStart || 0) + clipPlayOffset * speed;
    if (bufOffset >= asset.audioBuffer.duration - 0.01) continue;

    const playStart = now + delay;
    const fadeIn = Math.min(clip.fadeIn || 0, clip.duration * 0.45);
    const fadeOut = Math.min(clip.fadeOut || 0, clip.duration * 0.45);

    if (clipPlayOffset < fadeIn && fadeIn > 0.02) {
      const ratio = clipPlayOffset / fadeIn;
      gain.gain.setValueAtTime(Math.max(0.0001, vol * ratio), playStart);
      gain.gain.linearRampToValueAtTime(vol, playStart + (fadeIn - clipPlayOffset));
    } else {
      gain.gain.setValueAtTime(vol, playStart);
    }

    if (fadeOut > 0.02) {
      const fadeOutStartAt = clip.duration - fadeOut - clipPlayOffset;
      if (fadeOutStartAt > 0) {
        gain.gain.setValueAtTime(vol, playStart + fadeOutStartAt);
        gain.gain.linearRampToValueAtTime(0.0001, playStart + remainTimeline);
      } else {
        const ratio = Math.max(0.0001, remainTimeline / fadeOut);
        gain.gain.setValueAtTime(vol * ratio, playStart);
        gain.gain.linearRampToValueAtTime(0.0001, playStart + remainTimeline);
      }
    }

    src.connect(gain).connect(ctx.destination);
    try {
      src.start(playStart, bufOffset, Math.min(remainTimeline * speed, asset.audioBuffer.duration - bufOffset));
      activeAudioNodes.push(src);
    } catch {
      // ignore boundary
    }
  }
}

// === Media Import & Thumbnail / Waveform Generation ===
async function decodeAudioSafe(arrayBuffer) {
  try {
    const ctx = ensureAudioCtx();
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    return null;
  }
}

function captureVideoThumb(video) {
  return new Promise((resolve) => {
    const w = 160;
    const h = 100;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const draw = () => {
      try {
        c.getContext("2d").drawImage(video, 0, 0, w, h);
        resolve(c.toDataURL("image/jpeg", 0.72));
      } catch {
        resolve("");
      }
    };
    if (video.readyState >= 2) {
      draw();
      return;
    }
    const onReady = () => {
      video.removeEventListener("loadeddata", onReady);
      draw();
    };
    video.addEventListener("loadeddata", onReady, { once: true });
    setTimeout(draw, 900);
  });
}

async function importMediaFile(file) {
  const id = uid("m");
  const url = URL.createObjectURL(file);

  if (file.type.startsWith("video/")) {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true; // Web Audio handles synced multi-track audio cleanly!
    video.playsInline = true;
    video.preload = "auto";
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("동영상을 읽을 수 없습니다."));
    });
    const thumb = await captureVideoThumb(video);
    const ab = await file.arrayBuffer();
    const audioBuffer = await decodeAudioSafe(ab);
    const peaks = audioBuffer ? extractWaveformPeaks(audioBuffer, 80) : null;
    const asset = {
      id,
      type: "video",
      name: file.name,
      url,
      duration: Math.max(0.2, video.duration || 5),
      width: video.videoWidth || 1280,
      height: video.videoHeight || 720,
      thumb,
      element: video,
      audioBuffer,
      peaks,
    };
    mediaMap.set(id, asset);
    renderMediaLibrary();
    return asset;
  }

  if (file.type.startsWith("image/")) {
    const img = new Image();
    img.src = url;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
    });
    const asset = {
      id,
      type: "image",
      name: file.name,
      url,
      duration: 4.0,
      width: img.naturalWidth || 1280,
      height: img.naturalHeight || 720,
      thumb: url,
      element: img,
      audioBuffer: null,
      peaks: null,
    };
    mediaMap.set(id, asset);
    renderMediaLibrary();
    return asset;
  }

  if (file.type.startsWith("audio/")) {
    const ab = await file.arrayBuffer();
    const audioBuffer = await decodeAudioSafe(ab);
    if (!audioBuffer) throw new Error("오디오 형식을 디코딩하지 못했습니다.");
    const asset = {
      id,
      type: "audio",
      name: file.name,
      url,
      duration: Math.max(0.2, audioBuffer.duration),
      width: 0,
      height: 0,
      thumb: "",
      element: null,
      audioBuffer,
      peaks: extractWaveformPeaks(audioBuffer, 96),
    };
    mediaMap.set(id, asset);
    renderMediaLibrary();
    return asset;
  }

  throw new Error("지원하지 않는 파일 형식입니다.");
}

async function importImageFromUrl(url, name) {
  const id = uid("m");
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
  });
  const asset = {
    id,
    type: "image",
    name,
    url,
    duration: 4.5,
    width: img.naturalWidth || 1200,
    height: img.naturalHeight || 800,
    thumb: url,
    element: img,
    audioBuffer: null,
    peaks: null,
  };
  mediaMap.set(id, asset);
  renderMediaLibrary();
  return asset;
}

// === Adding Clips to Timeline ===
function findDefaultTrack(kind) {
  const match = state.project.tracks.find((t) => t.type === kind);
  if (match) return match;
  return state.project.tracks[0];
}

function getNextTrackEnd(trackId) {
  let end = 0;
  for (const c of state.project.clips) {
    if (c.trackId === trackId) end = Math.max(end, c.start + c.duration);
  }
  return end;
}

function addMediaClipToTimeline(asset, preferredTrackId = null, startAt = null) {
  const trackKind = asset.type === "audio" ? "audio" : "video";
  const track = preferredTrackId
    ? state.project.tracks.find((t) => t.id === preferredTrackId)
    : findDefaultTrack(trackKind);
  const start = startAt !== null ? startAt : getNextTrackEnd(track.id);
  const clip = {
    id: uid("clip"),
    trackId: track.id,
    mediaId: asset.id,
    type: asset.type,
    name: asset.name,
    start: Number(start.toFixed(3)),
    duration: Number(asset.duration.toFixed(3)),
    sourceDuration: asset.duration,
    trimStart: 0,
    speed: 1,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    fit: "contain",
    blurBg: false,
    flipH: false,
    flipV: false,
    blendMode: "source-over",
    filter: "none",
    vfx: "none",
    brightness: 0,
    contrast: 0,
    saturate: 0,
    temp: 0,
    vignette: 0,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
    chromaKey: false,
    chromaColor: "#00b140",
    chromaSimilarity: 38,
    chromaSmooth: 18,
    faceMosaic: false,
    faceMosaicStrength: 18,
    transitionIn: "none",
    transitionDur: 0.6,
    keyframes: [],
  };
  state.project.clips.push(clip);
  state.selectedClipId = clip.id;
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  showToast(`'${asset.name}' 클립을 타임라인에 추가했습니다.`);
  return clip;
}

function addColorCardClip(name = "컬러 타이틀 배경", colorA = "#0f294a", colorB = "#1d4ed8", duration = 3.5, startAt = null) {
  const track = findDefaultTrack("video");
  const start = startAt !== null ? startAt : getNextTrackEnd(track.id);
  const clip = {
    id: uid("card"),
    trackId: track.id,
    type: "colorcard",
    name,
    colorA,
    colorB,
    start: Number(start.toFixed(3)),
    duration,
    sourceDuration: 60,
    trimStart: 0,
    speed: 1,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    filter: "none",
    vfx: "none",
    brightness: 0,
    contrast: 0,
    saturate: 0,
    temp: 0,
    vignette: 0,
    transitionIn: "none",
    transitionDur: 0.6,
    keyframes: [],
  };
  state.project.clips.push(clip);
  state.selectedClipId = clip.id;
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  return clip;
}

function addTextClipFromPreset(preset, startAt = null, duration = 3.2) {
  const track = findDefaultTrack("text");
  const start = startAt !== null ? startAt : state.currentTime;
  const clip = {
    id: uid("txt"),
    trackId: track.id,
    type: "text",
    name: preset.name,
    text: preset.text,
    start: Number(start.toFixed(3)),
    duration,
    sourceDuration: 60,
    trimStart: 0,
    x: preset.x ?? 0.5,
    y: preset.y ?? 0.84,
    scale: 1,
    rotation: 0,
    opacity: 1,
    fontSize: preset.fontSize ?? 44,
    fontFamily: preset.fontFamily || "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif",
    bold: preset.bold !== false,
    italic: false,
    color: preset.color || "#ffffff",
    strokeColor: preset.strokeColor || "#0f172a",
    strokeWidth: preset.strokeWidth ?? 6,
    bgEnabled: Boolean(preset.bgEnabled),
    bgColor: preset.bgColor || "rgba(15, 23, 42, 0.75)",
    animIn: preset.animIn || "fade",
    animOut: "fade",
    animDur: 0.45,
    keyframes: [],
  };
  state.project.clips.push(clip);
  state.selectedClipId = clip.id;
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  showToast(`'${preset.name}' 자막을 추가했습니다.`);
  return clip;
}

function addStickerClip(sticker, startAt = null, duration = 3.5) {
  loadStickerImage(sticker).then((img) => {
    stickerImages.set(sticker.dataUrl, img);
    const track = findDefaultTrack("overlay");
    const start = startAt !== null ? startAt : state.currentTime;
    const clip = {
      id: uid("stk"),
      trackId: track.id,
      type: "sticker",
      name: sticker.name,
      src: sticker.dataUrl,
      start: Number(start.toFixed(3)),
      duration,
      sourceDuration: 60,
      trimStart: 0,
      x: 0.82,
      y: 0.22,
      scale: 0.9,
      rotation: 0,
      opacity: 1,
      flipH: false,
      keyframes: [],
    };
    state.project.clips.push(clip);
    state.selectedClipId = clip.id;
    pushHistory();
    renderTimeline();
    renderInspector();
    requestPreviewRender();
    showToast(`'${sticker.name}' 스티커를 추가했습니다.`);
  });
}

async function addSynthAudioPreset(presetId, startAt = null) {
  showToast("상업용 무료 오디오를 생성하는 중...");
  try {
    const res = await synthesizePresetAudio(presetId);
    const id = uid("aud");
    const asset = {
      id,
      type: "audio",
      name: res.name,
      url: res.url,
      duration: res.duration,
      width: 0,
      height: 0,
      thumb: "",
      element: null,
      audioBuffer: res.audioBuffer,
      peaks: res.peaks,
    };
    mediaMap.set(id, asset);
    renderMediaLibrary();
    return addMediaClipToTimeline(asset, null, startAt !== null ? startAt : state.currentTime);
  } catch (err) {
    console.error(err);
    showToast(`오디오 생성 오류: ${err.message}`);
    return null;
  }
}

// === Sample Multi-Track Demo Project ===
async function loadDemoProject() {
  stopPlayback();
  showToast("체험용 캡컷 데모 프로젝트를 구성하는 중...");
  state.project = createEmptyProject();
  state.currentTime = 0;

  const sampleImg = await importImageFromUrl("/static/workspace/photo/sample-group.jpg", "커뮤니티 단체사진.jpg");
  const vidTrack = findDefaultTrack("video");
  const ovTrack = findDefaultTrack("overlay");
  const txtTrack = findDefaultTrack("text");
  const audTrack = findDefaultTrack("audio");

  // 1) Opening animated gradient card (0s ~ 3.0s)
  addColorCardClip("오프닝 타이틀 배경", "#0f294a", "#0284c7", 3.0, 0);

  // 2) Sample group portrait with Crossfade transition & smooth Ken Burns zoom keyframe (3.0s ~ 8.0s)
  const photoClip = addMediaClipToTimeline(sampleImg, vidTrack.id, 3.0);
  photoClip.duration = 5.0;
  photoClip.fit = "cover";
  photoClip.transitionIn = "crossfade";
  photoClip.transitionDur = 0.7;
  photoClip.filter = "warm-vlog";
  photoClip.keyframes = [
    { time: 0, props: { x: 0.5, y: 0.5, scale: 1.0, rotation: 0, opacity: 1 }, easing: "easeInOut" },
    { time: 5.0, props: { x: 0.5, y: 0.48, scale: 1.12, rotation: 0, opacity: 1 }, easing: "easeInOut" },
  ];

  // 3) Korean CapCut titles & subtitles (multi-track so simultaneous titles never overlap on timeline!)
  const t1 = addTextClipFromPreset(TEXT_PRESETS[3], 0.25, 2.5);
  t1.text = "2026 우리 센터 봄 나들이";
  const subTrack2 = { id: uid("t-txt"), name: "T2 보조 자막", type: "text", hidden: false, muted: false, locked: false };
  state.project.tracks.splice(1, 0, subTrack2);
  const t2 = addTextClipFromPreset(TEXT_PRESETS[4], 0.55, 2.2);
  t2.trackId = subTrack2.id;
  t2.text = "웰페어고 스튜디오 · 무료 영상 편집";
  t2.y = 0.68;
  const t3 = addTextClipFromPreset(TEXT_PRESETS[1], 3.4, 4.2);
  t3.text = "어르신과 함께하는 웃음 가득한 하루!";
  t3.y = 0.85;

  // 4) Commercial-free SVG sticker with bounce scale keyframe
  const badgeSticker = STICKERS.find((s) => s.id === "sparkle") || STICKERS[0];
  const stImg = await loadStickerImage(badgeSticker);
  stickerImages.set(badgeSticker.dataUrl, stImg);
  state.project.clips.push({
    id: uid("stk"),
    trackId: ovTrack.id,
    type: "sticker",
    name: badgeSticker.name,
    src: badgeSticker.dataUrl,
    start: 3.6,
    duration: 4.0,
    sourceDuration: 60,
    trimStart: 0,
    x: 0.87,
    y: 0.18,
    scale: 0.75,
    rotation: -8,
    opacity: 1,
    flipH: false,
    keyframes: [
      { time: 0, props: { x: 0.87, y: 0.18, scale: 0.5, rotation: -15, opacity: 0 }, easing: "easeOut" },
      { time: 0.5, props: { x: 0.87, y: 0.18, scale: 0.82, rotation: 6, opacity: 1 }, easing: "easeInOut" },
      { time: 3.8, props: { x: 0.87, y: 0.18, scale: 0.76, rotation: -6, opacity: 1 }, easing: "easeInOut" },
    ],
  });

  // 5) Commercial-free Piano BGM (0s ~ 8.0s with fade out!) + Ding SFX
  const bgmClip = await addSynthAudioPreset("bgm-piano", 0);
  if (bgmClip) {
    bgmClip.trackId = audTrack.id;
    bgmClip.duration = 8.0;
    bgmClip.volume = 0.65;
    bgmClip.fadeIn = 0.6;
    bgmClip.fadeOut = 1.2;
  }

  state.selectedClipId = photoClip.id;
  state.history = [];
  state.historyIndex = -1;
  pushHistory();
  syncAspectCanvas();
  renderTimeline();
  renderInspector();
  await requestPreviewRender();
  showToast("샘플 프로젝트가 준비되었습니다! ▶ 재생 또는 MP4 내보내기를 바로 체험해 보세요.", 4200);
}

// === Preview Canvas Rendering & Sync ===
function syncAspectCanvas() {
  const dim = ASPECT_MAP[state.project.aspect] || ASPECT_MAP["16:9"];
  state.project.width = dim.w;
  state.project.height = dim.h;
  previewCanvas.width = dim.w;
  previewCanvas.height = dim.h;
  previewOverlay.width = dim.w;
  previewOverlay.height = dim.h;
  fitPreviewWrap();
}

function fitPreviewWrap() {
  const stage = $("previewStage");
  const wrap = $("previewWrap");
  const aw = Math.max(200, stage.clientWidth - 28);
  const ah = Math.max(180, stage.clientHeight - 28);
  const ratio = state.project.width / state.project.height;
  let dw = aw;
  let dh = dw / ratio;
  if (dh > ah) {
    dh = ah;
    dw = dh * ratio;
  }
  wrap.style.width = `${Math.round(dw)}px`;
  wrap.style.height = `${Math.round(dh)}px`;
  previewCanvas.style.width = `${Math.round(dw)}px`;
  previewCanvas.style.height = `${Math.round(dh)}px`;
}

function syncVideosToTime(t, playing) {
  const activeIds = new Set();
  for (const clip of state.project.clips) {
    if (clip.type !== "video") continue;
    const asset = mediaMap.get(clip.mediaId);
    if (!asset?.element) continue;
    const video = asset.element;
    const inRange = t >= clip.start && t < clip.start + clip.duration;
    if (inRange) {
      activeIds.add(asset.id);
      const target = Math.max(0, Math.min((video.duration || 999) - 0.02, (clip.trimStart || 0) + (t - clip.start) * (clip.speed || 1)));
      video.playbackRate = Math.max(0.25, Math.min(4, clip.speed || 1));
      if (playing) {
        if (Math.abs(video.currentTime - target) > 0.28) {
          try {
            video.currentTime = target;
          } catch {
            // ignore
          }
        }
        if (video.paused) video.play().catch(() => {});
      } else {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - target) > 0.03) {
          try {
            video.currentTime = target;
          } catch {
            // ignore
          }
        }
      }
    }
  }
  for (const asset of mediaMap.values()) {
    if (asset.type === "video" && asset.element && !activeIds.has(asset.id) && !asset.element.paused) {
      asset.element.pause();
    }
  }
}

async function requestPreviewRender() {
  if (renderBusy) {
    pendingRender = true;
    return;
  }
  renderBusy = true;
  try {
    syncVideosToTime(state.currentTime, state.playing);
    await renderFrame({
      ctx: previewCtx,
      width: state.project.width,
      height: state.project.height,
      project: state.project,
      mediaMap,
      stickerImages,
      projectTime: state.currentTime,
      exactSync: false,
    });
    drawPreviewSelectionOverlay();
    updateTimecodeUI();
  } finally {
    renderBusy = false;
    if (pendingRender) {
      pendingRender = false;
      requestAnimationFrame(() => requestPreviewRender());
    }
  }
}

function drawPreviewSelectionOverlay(snapX = false, snapY = false) {
  const w = previewOverlay.width;
  const h = previewOverlay.height;
  previewOverlayCtx.clearRect(0, 0, w, h);

  if (snapX) {
    previewOverlayCtx.strokeStyle = "#38bdf8";
    previewOverlayCtx.lineWidth = 2;
    previewOverlayCtx.beginPath();
    previewOverlayCtx.moveTo(w / 2, 0);
    previewOverlayCtx.lineTo(w / 2, h);
    previewOverlayCtx.stroke();
  }
  if (snapY) {
    previewOverlayCtx.strokeStyle = "#38bdf8";
    previewOverlayCtx.lineWidth = 2;
    previewOverlayCtx.beginPath();
    previewOverlayCtx.moveTo(0, h / 2);
    previewOverlayCtx.lineTo(w, h / 2);
    previewOverlayCtx.stroke();
  }

  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip || !clip._lastBox) return;
  if (state.currentTime < clip.start || state.currentTime >= clip.start + clip.duration) return;
  if (clip.type === "audio" || clip.type === "colorcard") return;

  const b = clip._lastBox;
  previewOverlayCtx.save();
  previewOverlayCtx.translate(b.cx, b.cy);
  previewOverlayCtx.rotate(((b.rotation || 0) * Math.PI) / 180);
  previewOverlayCtx.strokeStyle = "#38bdf8";
  previewOverlayCtx.lineWidth = 2.5;
  previewOverlayCtx.setLineDash([7, 5]);
  previewOverlayCtx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
  previewOverlayCtx.setLineDash([]);
  // Corner dots
  previewOverlayCtx.fillStyle = "#ffffff";
  for (const [cx, cy] of [
    [-b.w / 2, -b.h / 2],
    [b.w / 2, -b.h / 2],
    [b.w / 2, b.h / 2],
    [-b.w / 2, b.h / 2],
  ]) {
    previewOverlayCtx.fillRect(cx - 5, cy - 5, 10, 10);
    previewOverlayCtx.strokeRect(cx - 5, cy - 5, 10, 10);
  }
  previewOverlayCtx.restore();
}

// Direct drag-to-move selected clip (text/sticker/PIP) on Preview Canvas!
let previewDrag = null;
previewOverlay.addEventListener("pointerdown", (e) => {
  const rect = previewOverlay.getBoundingClientRect();
  const px = ((e.clientX - rect.left) / rect.width) * previewOverlay.width;
  const py = ((e.clientY - rect.top) / rect.height) * previewOverlay.height;

  // Hit test active text/sticker/overlay clips top-to-bottom
  const active = state.project.clips
    .filter(
      (c) =>
        c.type !== "audio" &&
        c.type !== "colorcard" &&
        state.currentTime >= c.start &&
        state.currentTime < c.start + c.duration &&
        c._lastBox
    )
    .reverse();

  const hit = active.find((c) => {
    const b = c._lastBox;
    return Math.abs(px - b.cx) <= b.w / 2 + 16 && Math.abs(py - b.cy) <= b.h / 2 + 16;
  });
  if (!hit) return;

  previewOverlay.setPointerCapture(e.pointerId);
  state.selectedClipId = hit.id;
  renderTimeline();
  renderInspector();
  const local = state.currentTime - hit.start;
  const props = evaluateClipProps(hit, local);
  previewDrag = { clip: hit, startPx: px, startPy: py, origX: props.x, origY: props.y };
});

previewOverlay.addEventListener("pointermove", (e) => {
  if (!previewDrag) return;
  const rect = previewOverlay.getBoundingClientRect();
  const px = ((e.clientX - rect.left) / rect.width) * previewOverlay.width;
  const py = ((e.clientY - rect.top) / rect.height) * previewOverlay.height;
  let nx = previewDrag.origX + (px - previewDrag.startPx) / previewOverlay.width;
  let ny = previewDrag.origY + (py - previewDrag.startPy) / previewOverlay.height;

  let snapX = false,
    snapY = false;
  if (Math.abs(nx - 0.5) < 0.018) {
    nx = 0.5;
    snapX = true;
  }
  if (Math.abs(ny - 0.5) < 0.018) {
    ny = 0.5;
    snapY = true;
  }
  updateClipAnimProp(previewDrag.clip, "x", Number(nx.toFixed(4)));
  updateClipAnimProp(previewDrag.clip, "y", Number(ny.toFixed(4)));
  requestPreviewRender().then(() => drawPreviewSelectionOverlay(snapX, snapY));
});

previewOverlay.addEventListener("pointerup", () => {
  if (!previewDrag) return;
  previewDrag = null;
  pushHistory();
  renderInspector();
  drawPreviewSelectionOverlay();
});

function updateClipAnimProp(clip, key, value) {
  clip[key] = value;
  const local = state.currentTime - clip.start;
  if (clip.keyframes && clip.keyframes.length) {
    const near = clip.keyframes.find((k) => Math.abs(k.time - local) < 0.08);
    if (near) near.props[key] = value;
  }
}

// === Playback Loop ===
function startPlayback() {
  const total = getTotalDuration();
  if (state.currentTime >= total - 0.03) state.currentTime = 0;
  state.playing = true;
  $("btnPlayPause").textContent = "⏸ 일시정지";
  lastFrameWall = performance.now();
  scheduleLiveAudioFrom(state.currentTime);

  const tick = (now) => {
    if (!state.playing) return;
    const dt = Math.min(0.1, (now - lastFrameWall) / 1000);
    lastFrameWall = now;
    state.currentTime += dt;
    const totalDur = getTotalDuration();
    if (state.currentTime >= totalDur) {
      if (state.loop) {
        state.currentTime = 0;
        scheduleLiveAudioFrom(0);
      } else {
        state.currentTime = totalDur;
        stopPlayback();
        requestPreviewRender();
        return;
      }
    }
    updatePlayheadUI();
    requestPreviewRender();
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function stopPlayback() {
  state.playing = false;
  $("btnPlayPause").textContent = "▶ 재생";
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  stopLiveAudioNodes();
  syncVideosToTime(state.currentTime, false);
}

function seekTo(sec) {
  const wasPlaying = state.playing;
  if (wasPlaying) stopPlayback();
  state.currentTime = Math.max(0, Math.min(getTotalDuration() + 5, sec));
  updatePlayheadUI();
  requestPreviewRender();
  if (wasPlaying) startPlayback();
}

function updateTimecodeUI() {
  $("tcCurrent").textContent = formatTimecode(state.currentTime);
  $("tcTotal").textContent = formatTimecode(getTotalDuration());
}

function updatePlayheadUI() {
  $("tlPlayhead").style.left = `${Math.round(state.currentTime * state.pxPerSec)}px`;
  updateTimecodeUI();
}

// === Timeline Rendering & Interactive Drag / Trim / Snap ===
function drawRuler(totalWidthPx) {
  const canvas = $("tlRulerCanvas");
  canvas.width = totalWidthPx;
  canvas.height = 28;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#121824";
  ctx.fillRect(0, 0, totalWidthPx, 28);
  ctx.strokeStyle = "#334155";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 10px ui-monospace, monospace";

  const pps = state.pxPerSec;
  const stepSec = pps < 40 ? 2 : pps < 90 ? 1 : 0.5;
  const totalSec = Math.ceil(totalWidthPx / pps);

  for (let s = 0; s <= totalSec; s += stepSec) {
    const x = Math.round(s * pps) + 0.5;
    const major = Math.abs(s - Math.round(s)) < 0.01 && Math.round(s) % (stepSec >= 2 ? 4 : 2) === 0;
    ctx.beginPath();
    ctx.moveTo(x, major ? 12 : 20);
    ctx.lineTo(x, 28);
    ctx.stroke();
    if (major) {
      const m = Math.floor(s / 60);
      const sec = Math.floor(s % 60);
      ctx.fillText(`${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`, x + 3, 11);
    }
  }
}

function drawWaveformIntoCanvas(canvas, peaks) {
  if (!peaks || !peaks.length) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#d1fae5";
  const barW = w / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const bh = Math.max(2, peaks[i] * (h - 6));
    ctx.fillRect(i * barW, (h - bh) / 2, Math.max(1, barW - 1), bh);
  }
}

function getSnapPoints(excludeClipId) {
  const pts = [0, state.currentTime];
  for (const c of state.project.clips) {
    if (c.id === excludeClipId) continue;
    pts.push(c.start, c.start + c.duration);
  }
  return pts;
}

function snapTime(rawSec, excludeClipId) {
  if (!state.snapEnabled) return { t: Math.max(0, rawSec), snapped: false };
  const threshold = 9 / state.pxPerSec;
  let best = rawSec;
  let bestDist = threshold;
  let snapped = false;
  for (const p of getSnapPoints(excludeClipId)) {
    const d = Math.abs(rawSec - p);
    if (d < bestDist) {
      bestDist = d;
      best = p;
      snapped = true;
    }
  }
  return { t: Math.max(0, best), snapped };
}

function renderTimeline() {
  const totalSec = Math.max(20, getTotalDuration() + 8);
  const totalWidth = Math.max($("tlScroll").clientWidth, Math.ceil(totalSec * state.pxPerSec));
  $("tlInner").style.width = `${totalWidth}px`;
  drawRuler(totalWidth);

  const headerList = $("tlHeaderList");
  const lanesWrap = $("tlLanes");
  headerList.innerHTML = "";
  lanesWrap.innerHTML = "";

  for (const track of state.project.tracks) {
    // Track Header
    const th = document.createElement("div");
    th.className = "ve-track-head";
    th.innerHTML = `
      <span class="ve-track-badge"><span class="ve-track-dot ${track.type}"></span>${track.name}</span>
      <span class="ve-track-btns">
        ${track.type !== "audio" ? `<button type="button" class="ve-icon-mini ${track.hidden ? "is-on" : ""}" data-act="hide" title="트랙 숨기기/표시">👁</button>` : ""}
        ${track.type === "audio" || track.type === "video" ? `<button type="button" class="ve-icon-mini ${track.muted ? "is-on" : ""}" data-act="mute" title="트랙 음소거">🔇</button>` : ""}
        <button type="button" class="ve-icon-mini ${track.locked ? "is-on" : ""}" data-act="lock" title="트랙 잠금">🔒</button>
      </span>
    `;
    th.querySelector('[data-act="hide"]')?.addEventListener("click", () => {
      track.hidden = !track.hidden;
      renderTimeline();
      requestPreviewRender();
    });
    th.querySelector('[data-act="mute"]')?.addEventListener("click", () => {
      track.muted = !track.muted;
      renderTimeline();
      if (state.playing) scheduleLiveAudioFrom(state.currentTime);
    });
    th.querySelector('[data-act="lock"]')?.addEventListener("click", () => {
      track.locked = !track.locked;
      renderTimeline();
    });
    headerList.appendChild(th);

    // Track Lane
    const lane = document.createElement("div");
    lane.className = "ve-lane";
    lane.dataset.trackId = track.id;

    const clips = state.project.clips
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.start - b.start);

    for (const clip of clips) {
      const el = document.createElement("div");
      el.className = `ve-clip type-${clip.type}${clip.id === state.selectedClipId ? " is-selected" : ""}`;
      const leftPx = Math.round(clip.start * state.pxPerSec);
      const widthPx = Math.max(18, Math.round(clip.duration * state.pxPerSec));
      el.style.left = `${leftPx}px`;
      el.style.width = `${widthPx}px`;

      const asset = clip.mediaId ? mediaMap.get(clip.mediaId) : null;
      if (asset?.thumb) {
        const bg = document.createElement("div");
        bg.className = "ve-clip-thumb";
        bg.style.backgroundImage = `url("${asset.thumb}")`;
        el.appendChild(bg);
      }

      if (asset?.peaks && (clip.type === "audio" || clip.type === "video")) {
        const wc = document.createElement("canvas");
        wc.className = "ve-clip-wave";
        wc.width = Math.min(800, Math.max(60, widthPx));
        wc.height = 40;
        drawWaveformIntoCanvas(wc, asset.peaks);
        el.appendChild(wc);
      }

      const label = document.createElement("span");
      label.className = "ve-clip-label";
      label.textContent = clip.type === "text" ? clip.text : clip.name;
      el.appendChild(label);

      // Transition badge
      if (clip.transitionIn && clip.transitionIn !== "none") {
        const tb = document.createElement("span");
        tb.className = "ve-clip-trans";
        tb.title = `전환: ${clip.transitionIn}`;
        tb.textContent = "⇄";
        el.appendChild(tb);
      }

      // Keyframe diamond indicators
      for (const kf of clip.keyframes || []) {
        const dot = document.createElement("span");
        dot.className = "ve-clip-kf";
        dot.style.left = `${Math.round(kf.time * state.pxPerSec)}px`;
        el.appendChild(dot);
      }

      // Left / Right Trim Handles
      const hL = document.createElement("div");
      hL.className = "ve-trim-handle left";
      const hR = document.createElement("div");
      hR.className = "ve-trim-handle right";
      el.appendChild(hL);
      el.appendChild(hR);

      if (!track.locked) {
        bindClipTimelineInteractions(el, hL, hR, clip);
      } else {
        el.addEventListener("click", () => {
          state.selectedClipId = clip.id;
          renderTimeline();
          renderInspector();
        });
      }
      lane.appendChild(el);
    }

    lanesWrap.appendChild(lane);
  }

  updatePlayheadUI();
}

function bindClipTimelineInteractions(el, hL, hR, clip) {
  const startDrag = (mode, e) => {
    e.stopPropagation();
    state.selectedClipId = clip.id;
    const origStart = clip.start;
    const origDur = clip.duration;
    const origTrim = clip.trimStart || 0;
    const startX = e.clientX;
    const startY = e.clientY;
    const snapLine = $("tlSnapLine");

    const onMove = (ev) => {
      const dt = (ev.clientX - startX) / state.pxPerSec;
      if (mode === "move") {
        const res = snapTime(origStart + dt, clip.id);
        clip.start = Number(res.t.toFixed(3));
        if (res.snapped) {
          snapLine.hidden = false;
          snapLine.style.left = `${Math.round(clip.start * state.pxPerSec)}px`;
        } else {
          snapLine.hidden = true;
        }
        // Check vertical track move across compatible tracks
        const dy = ev.clientY - startY;
        if (Math.abs(dy) > 30) {
          const lanes = [...document.querySelectorAll(".ve-lane")];
          const targetLane = lanes.find((ln) => {
            const r = ln.getBoundingClientRect();
            return ev.clientY >= r.top && ev.clientY <= r.bottom;
          });
          if (targetLane) {
            const targetTrack = state.project.tracks.find((t) => t.id === targetLane.dataset.trackId);
            if (targetTrack && !targetTrack.locked && isTrackCompatible(clip, targetTrack)) {
              clip.trackId = targetTrack.id;
            }
          }
        }
      } else if (mode === "trim-l") {
        const maxShift = origDur - 0.15;
        let shift = Math.min(maxShift, dt);
        if (clip.type === "video" || clip.type === "audio") {
          shift = Math.max(-origTrim / (clip.speed || 1), shift);
        } else {
          shift = Math.max(-origStart, shift);
        }
        const res = snapTime(origStart + shift, clip.id);
        const appliedShift = res.t - origStart;
        if (origDur - appliedShift >= 0.15) {
          clip.start = Number((origStart + appliedShift).toFixed(3));
          clip.duration = Number((origDur - appliedShift).toFixed(3));
          if (clip.type === "video" || clip.type === "audio") {
            clip.trimStart = Math.max(0, Number((origTrim + appliedShift * (clip.speed || 1)).toFixed(3)));
          }
        }
      } else if (mode === "trim-r") {
        let maxDur = 300;
        if (clip.type === "video" || clip.type === "audio") {
          maxDur = Math.max(0.2, ((clip.sourceDuration || origDur) - (clip.trimStart || 0)) / (clip.speed || 1));
        }
        const rawEnd = Math.min(origStart + maxDur, Math.max(origStart + 0.15, origStart + origDur + dt));
        const res = snapTime(rawEnd, clip.id);
        clip.duration = Number(Math.max(0.15, Math.min(maxDur, res.t - clip.start)).toFixed(3));
      }
      renderTimeline();
      requestPreviewRender();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      snapLine.hidden = true;
      pushHistory();
      renderTimeline();
      renderInspector();
      requestPreviewRender();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  el.addEventListener("pointerdown", (e) => {
    if (e.target === hL || e.target === hR) return;
    startDrag("move", e);
  });
  hL.addEventListener("pointerdown", (e) => startDrag("trim-l", e));
  hR.addEventListener("pointerdown", (e) => startDrag("trim-r", e));
}

function isTrackCompatible(clip, track) {
  if (clip.type === "audio") return track.type === "audio";
  if (clip.type === "text") return track.type === "text" || track.type === "overlay";
  if (clip.type === "sticker") return track.type === "overlay" || track.type === "text";
  return track.type === "video" || track.type === "overlay";
}

// === Split / Duplicate / Delete / Ripple Delete ===
function splitSelectedClip() {
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) {
    showToast("분할할 클립을 먼저 선택하세요.");
    return;
  }
  const t = state.currentTime;
  if (t <= clip.start + 0.08 || t >= clip.start + clip.duration - 0.08) {
    showToast("빨간 재생선(플레이헤드)을 선택한 클립 안쪽으로 옮겨주세요.");
    return;
  }
  const leftDur = Number((t - clip.start).toFixed(3));
  const rightDur = Number((clip.duration - leftDur).toFixed(3));

  const rightClip = JSON.parse(JSON.stringify(clip, (k, v) => (k === "_lastBox" ? undefined : v)));
  rightClip.id = uid("clip");
  rightClip.start = Number(t.toFixed(3));
  rightClip.duration = rightDur;
  rightClip.transitionIn = "none";
  if (clip.type === "video" || clip.type === "audio") {
    rightClip.trimStart = Number(((clip.trimStart || 0) + leftDur * (clip.speed || 1)).toFixed(3));
  }
  rightClip.keyframes = (clip.keyframes || [])
    .filter((k) => k.time >= leftDur)
    .map((k) => ({ ...k, time: Number((k.time - leftDur).toFixed(3)) }));

  clip.duration = leftDur;
  clip.keyframes = (clip.keyframes || []).filter((k) => k.time <= leftDur);

  state.project.clips.push(rightClip);
  state.selectedClipId = rightClip.id;
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  showToast("클립을 두 개로 분할했습니다.");
}

function duplicateSelectedClip() {
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) return;
  const copy = JSON.parse(JSON.stringify(clip, (k, v) => (k === "_lastBox" ? undefined : v)));
  copy.id = uid("clip");
  copy.start = Number((clip.start + clip.duration + 0.05).toFixed(3));
  state.project.clips.push(copy);
  state.selectedClipId = copy.id;
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  showToast("클립을 복제했습니다.");
}

function deleteSelectedClip(ripple = false) {
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) return;
  const { trackId, start, duration } = clip;
  state.project.clips = state.project.clips.filter((c) => c.id !== clip.id);
  if (ripple) {
    for (const other of state.project.clips) {
      if (other.trackId === trackId && other.start > start) {
        other.start = Math.max(0, Number((other.start - duration).toFixed(3)));
      }
    }
  }
  state.selectedClipId = null;
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  showToast(ripple ? "리플 삭제했습니다." : "클립을 삭제했습니다.");
}

// === Right Inspector Panel (Dynamic per Clip Type) ===
function renderInspector() {
  const body = $("inspBody");
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) {
    $("inspTitle").textContent = "클립 속성";
    $("inspTypeBadge").textContent = "";
    body.innerHTML = `<div class="ve-empty-insp">타임라인에서 클립을 클릭하면<br>변형 · 키프레임 · 속도 · 색보정 · 자막 · 오디오 · AI 모자이크를 세밀하게 조절할 수 있습니다.</div>`;
    return;
  }

  const typeLabels = {
    video: "동영상",
    image: "이미지",
    colorcard: "컬러 배경",
    text: "자막·텍스트",
    sticker: "스티커",
    audio: "오디오",
  };
  $("inspTitle").textContent = clip.type === "text" ? clip.text.slice(0, 14) : clip.name;
  $("inspTypeBadge").textContent = typeLabels[clip.type] || clip.type;

  const isVisual = ["video", "image", "sticker", "text", "colorcard"].includes(clip.type);
  const isMediaVisual = ["video", "image"].includes(clip.type);
  const isAudible = ["video", "audio"].includes(clip.type);
  const localTime = Math.max(0, Math.min(clip.duration, state.currentTime - clip.start));
  const curProps = evaluateClipProps(clip, localTime);

  let html = "";

  // 1) Text editing section
  if (clip.type === "text") {
    html += `
      <div class="ve-sec">
        <h3>자막 · 텍스트 편집</h3>
        <label class="ve-field">자막 문구<textarea id="inText">${escapeHtml(clip.text || "")}</textarea></label>
        <div class="ve-grid-2">
          <label class="ve-field">글자 크기<input type="number" id="inFontSize" min="14" max="180" value="${clip.fontSize || 44}"></label>
          <label class="ve-field">등장 애니메이션
            <select id="inAnimIn">${TEXT_ANIMS.map((a) => `<option value="${a.id}" ${clip.animIn === a.id ? "selected" : ""}>${a.name}</option>`).join("")}</select>
          </label>
        </div>
        <div class="ve-grid-2">
          <label class="ve-field">글자 색<input type="color" id="inTextColor" value="${toHexColor(clip.color, "#ffffff")}"></label>
          <label class="ve-field">외곽선 색<input type="color" id="inStrokeColor" value="${toHexColor(clip.strokeColor, "#0f172a")}"></label>
        </div>
        <div class="ve-slider"><label>외곽선 두께</label><output id="inStrokeWVal">${clip.strokeWidth ?? 6}px</output><input type="range" id="inStrokeW" min="0" max="16" value="${clip.strokeWidth ?? 6}"></div>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.78rem;margin-top:4px;"><input type="checkbox" id="inTextBg" ${clip.bgEnabled ? "checked" : ""}> 반투명 자막 배경 박스 표시</label>
      </div>
    `;
  }

  // 2) Color card colors
  if (clip.type === "colorcard") {
    html += `
      <div class="ve-sec">
        <h3>배경 그라데이션 색상</h3>
        <div class="ve-grid-2">
          <label class="ve-field">시작 색<input type="color" id="inCardA" value="${clip.colorA || "#0f294a"}"></label>
          <label class="ve-field">끝 색<input type="color" id="inCardB" value="${clip.colorB || "#1d4ed8"}"></label>
        </div>
      </div>
    `;
  }

  // 3) Transform + Keyframe Animation
  if (isVisual) {
    html += `
      <div class="ve-sec">
        <h3>변형 · 키프레임 애니메이션 <button type="button" class="ve-btn ve-btn-sm ve-btn-primary" id="btnAddKf">◆ 키프레임 추가</button></h3>
        <div class="ve-slider"><label>크기 (확대/축소)</label><output id="inScaleVal">${Math.round(curProps.scale * 100)}%</output><input type="range" id="inScale" min="15" max="280" value="${Math.round(curProps.scale * 100)}"></div>
        <div class="ve-slider"><label>가로 위치 X</label><output id="inXVal">${Math.round(curProps.x * 100)}%</output><input type="range" id="inX" min="0" max="100" value="${Math.round(curProps.x * 100)}"></div>
        <div class="ve-slider"><label>세로 위치 Y</label><output id="inYVal">${Math.round(curProps.y * 100)}%</output><input type="range" id="inY" min="0" max="100" value="${Math.round(curProps.y * 100)}"></div>
        <div class="ve-slider"><label>회전</label><output id="inRotVal">${Math.round(curProps.rotation)}°</output><input type="range" id="inRot" min="-180" max="180" value="${Math.round(curProps.rotation)}"></div>
        <div class="ve-slider"><label>불투명도</label><output id="inOpVal">${Math.round(curProps.opacity * 100)}%</output><input type="range" id="inOp" min="0" max="100" value="${Math.round(curProps.opacity * 100)}"></div>
        ${
          isMediaVisual
            ? `<div class="ve-grid-2" style="margin-top:6px;">
                <label class="ve-field" style="margin:0;">화면 맞춤
                  <select id="inFit">
                    <option value="contain" ${clip.fit === "contain" ? "selected" : ""}>비율 맞춤</option>
                    <option value="cover" ${clip.fit === "cover" ? "selected" : ""}>화면 꽉 채우기</option>
                    <option value="original" ${clip.fit === "original" ? "selected" : ""}>원본 크기</option>
                  </select>
                </label>
                <label class="ve-field" style="margin:0;">블렌드
                  <select id="inBlend">
                    <option value="source-over" ${clip.blendMode === "source-over" ? "selected" : ""}>보통</option>
                    <option value="screen" ${clip.blendMode === "screen" ? "selected" : ""}>스크린</option>
                    <option value="multiply" ${clip.blendMode === "multiply" ? "selected" : ""}>곱하기</option>
                    <option value="overlay" ${clip.blendMode === "overlay" ? "selected" : ""}>오버레이</option>
                  </select>
                </label>
              </div>
              <div class="ve-grid-2" style="margin-top:7px;">
                <button type="button" class="ve-btn ve-btn-sm" id="btnFlipClipH">⇄ 좌우 반전</button>
                <button type="button" class="ve-btn ve-btn-sm" id="btnFlipClipV">⇅ 상하 반전</button>
              </div>`
            : ""
        }
        <div class="ve-kf-list" id="inspKfList">
          ${(clip.keyframes || [])
            .map(
              (k, i) =>
                `<span class="ve-kf-chip">◆ ${k.time.toFixed(2)}초 <button type="button" data-kf-jump="${i}" style="background:none;border:0;color:#fff;padding:0 2px;">이동</button><button type="button" data-kf-del="${i}" style="background:none;border:0;color:#fca5a5;padding:0 2px;">✕</button></span>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  // 4) Speed & Transition & Color Grading & AI Tools (for Video / Image)
  if (isMediaVisual || clip.type === "colorcard") {
    html += `
      <div class="ve-sec">
        <h3>전환 · 속도 · 색보정</h3>
        ${
          clip.type === "video"
            ? `<div class="ve-slider"><label>재생 속도 (배속)</label><output id="inSpeedVal">${(clip.speed || 1).toFixed(2)}x</output><input type="range" id="inSpeed" min="25" max="400" step="25" value="${Math.round((clip.speed || 1) * 100)}"></div>`
            : ""
        }
        <div class="ve-grid-2">
          <label class="ve-field" style="margin:0;">시작 전환
            <select id="inTrans">${VIDEO_TRANSITIONS.map((t) => `<option value="${t.id}" ${clip.transitionIn === t.id ? "selected" : ""}>${t.name}</option>`).join("")}</select>
          </label>
          <label class="ve-field" style="margin:0;">전환 시간(초)
            <input type="number" id="inTransDur" min="0.2" max="2.5" step="0.1" value="${clip.transitionDur ?? 0.6}">
          </label>
        </div>
        <div class="ve-slider" style="margin-top:8px;"><label>밝기</label><output id="inBrVal">${clip.brightness || 0}</output><input type="range" id="inBr" min="-60" max="60" value="${clip.brightness || 0}"></div>
        <div class="ve-slider"><label>대비</label><output id="inCtVal">${clip.contrast || 0}</output><input type="range" id="inCt" min="-60" max="60" value="${clip.contrast || 0}"></div>
        <div class="ve-slider"><label>채도</label><output id="inStVal">${clip.saturate || 0}</output><input type="range" id="inSt" min="-100" max="100" value="${clip.saturate || 0}"></div>
        <div class="ve-slider"><label>색온도</label><output id="inTmpVal">${clip.temp || 0}</output><input type="range" id="inTmp" min="-50" max="50" value="${clip.temp || 0}"></div>
      </div>
    `;
  }

  if (isMediaVisual) {
    html += `
      <div class="ve-sec">
        <h3>AI 얼굴 모자이크 · 크로마키</h3>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:7px;">
          <input type="checkbox" id="inFaceMosaic" ${clip.faceMosaic ? "checked" : ""}> AI 얼굴 자동 모자이크 (초상권 보호)
        </label>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:7px;">
          <input type="checkbox" id="inBlurBg" ${clip.blurBg ? "checked" : ""}> 세로·가로 여백 흐림 배경 채우기
        </label>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:7px;">
          <input type="checkbox" id="inChroma" ${clip.chromaKey ? "checked" : ""}> 크로마키 (그린스크린 투명 제거)
        </label>
        <div id="chromaSubWrap" ${clip.chromaKey ? "" : "hidden"}>
          <label class="ve-field">제거할 배경색<input type="color" id="inChromaColor" value="${clip.chromaColor || "#00b140"}"></label>
          <div class="ve-slider"><label>유사도 범위</label><output id="inChromaSimVal">${clip.chromaSimilarity ?? 38}</output><input type="range" id="inChromaSim" min="10" max="90" value="${clip.chromaSimilarity ?? 38}"></div>
        </div>
      </div>
    `;
  }

  // 5) Audio Controls
  if (isAudible) {
    html += `
      <div class="ve-sec">
        <h3>오디오 볼륨 · 페이드</h3>
        <div class="ve-slider"><label>음량</label><output id="inVolVal">${Math.round((clip.volume ?? 1) * 100)}%</output><input type="range" id="inVol" min="0" max="200" value="${Math.round((clip.volume ?? 1) * 100)}"></div>
        <div class="ve-slider"><label>페이드 인 (초)</label><output id="inFadeInVal">${(clip.fadeIn || 0).toFixed(1)}s</output><input type="range" id="inFadeIn" min="0" max="4" step="0.1" value="${clip.fadeIn || 0}"></div>
        <div class="ve-slider"><label>페이드 아웃 (초)</label><output id="inFadeOutVal">${(clip.fadeOut || 0).toFixed(1)}s</output><input type="range" id="inFadeOut" min="0" max="4" step="0.1" value="${clip.fadeOut || 0}"></div>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;"><input type="checkbox" id="inClipMute" ${clip.muted ? "checked" : ""}> 이 클립 음소거</label>
      </div>
    `;
  }

  body.innerHTML = html;

  // Bind inspector inputs cleanly
  const refresh = (saveHist = false) => {
    if (saveHist) pushHistory();
    renderTimeline();
    requestPreviewRender();
  };

  $("inText")?.addEventListener("input", (e) => {
    clip.text = e.target.value;
    refresh(false);
  });
  $("inFontSize")?.addEventListener("input", (e) => {
    clip.fontSize = Math.max(12, Number(e.target.value) || 44);
    refresh(false);
  });
  $("inAnimIn")?.addEventListener("change", (e) => {
    clip.animIn = e.target.value;
    refresh(true);
  });
  $("inTextColor")?.addEventListener("input", (e) => {
    clip.color = e.target.value;
    refresh(false);
  });
  $("inStrokeColor")?.addEventListener("input", (e) => {
    clip.strokeColor = e.target.value;
    refresh(false);
  });
  $("inStrokeW")?.addEventListener("input", (e) => {
    clip.strokeWidth = Number(e.target.value);
    $("inStrokeWVal").textContent = `${clip.strokeWidth}px`;
    refresh(false);
  });
  $("inTextBg")?.addEventListener("change", (e) => {
    clip.bgEnabled = e.target.checked;
    refresh(true);
  });

  $("inCardA")?.addEventListener("input", (e) => {
    clip.colorA = e.target.value;
    refresh(false);
  });
  $("inCardB")?.addEventListener("input", (e) => {
    clip.colorB = e.target.value;
    refresh(false);
  });

  $("inScale")?.addEventListener("input", (e) => {
    const v = Number(e.target.value) / 100;
    $("inScaleVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "scale", v);
    requestPreviewRender();
  });
  $("inX")?.addEventListener("input", (e) => {
    const v = Number(e.target.value) / 100;
    $("inXVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "x", v);
    requestPreviewRender();
  });
  $("inY")?.addEventListener("input", (e) => {
    const v = Number(e.target.value) / 100;
    $("inYVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "y", v);
    requestPreviewRender();
  });
  $("inRot")?.addEventListener("input", (e) => {
    const v = Number(e.target.value);
    $("inRotVal").textContent = `${v}°`;
    updateClipAnimProp(clip, "rotation", v);
    requestPreviewRender();
  });
  $("inOp")?.addEventListener("input", (e) => {
    const v = Number(e.target.value) / 100;
    $("inOpVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "opacity", v);
    requestPreviewRender();
  });

  $("btnAddKf")?.addEventListener("click", () => {
    const lt = Number(Math.max(0, Math.min(clip.duration, state.currentTime - clip.start)).toFixed(3));
    const cur = evaluateClipProps(clip, lt);
    clip.keyframes = clip.keyframes || [];
    const existing = clip.keyframes.find((k) => Math.abs(k.time - lt) < 0.05);
    if (existing) {
      existing.props = { ...cur };
    } else {
      clip.keyframes.push({ time: lt, props: { ...cur }, easing: "easeInOut" });
      clip.keyframes.sort((a, b) => a.time - b.time);
    }
    pushHistory();
    renderTimeline();
    renderInspector();
    showToast(`${lt.toFixed(2)}초 위치에 키프레임(◆)을 찍었습니다.`);
  });

  body.querySelectorAll("[data-kf-jump]").forEach((b) => {
    b.addEventListener("click", () => {
      const kf = clip.keyframes[Number(b.dataset.kfJump)];
      if (kf) seekTo(clip.start + kf.time);
    });
  });
  body.querySelectorAll("[data-kf-del]").forEach((b) => {
    b.addEventListener("click", () => {
      clip.keyframes.splice(Number(b.dataset.kfDel), 1);
      pushHistory();
      renderTimeline();
      renderInspector();
      requestPreviewRender();
    });
  });

  $("inFit")?.addEventListener("change", (e) => {
    clip.fit = e.target.value;
    refresh(true);
  });
  $("inBlend")?.addEventListener("change", (e) => {
    clip.blendMode = e.target.value;
    refresh(true);
  });
  $("btnFlipClipH")?.addEventListener("click", () => {
    clip.flipH = !clip.flipH;
    refresh(true);
  });
  $("btnFlipClipV")?.addEventListener("click", () => {
    clip.flipV = !clip.flipV;
    refresh(true);
  });

  $("inSpeed")?.addEventListener("input", (e) => {
    const oldSpeed = clip.speed || 1;
    const newSpeed = Number(e.target.value) / 100;
    clip.speed = newSpeed;
    clip.duration = Math.max(0.2, Number(((clip.duration * oldSpeed) / newSpeed).toFixed(3)));
    $("inSpeedVal").textContent = `${newSpeed.toFixed(2)}x`;
    refresh(false);
  });

  $("inTrans")?.addEventListener("change", (e) => {
    clip.transitionIn = e.target.value;
    refresh(true);
  });
  $("inTransDur")?.addEventListener("change", (e) => {
    clip.transitionDur = Math.max(0.2, Math.min(2.5, Number(e.target.value) || 0.6));
    refresh(true);
  });

  const bindNumSlider = (id, key, suffix = "") => {
    $(id)?.addEventListener("input", (e) => {
      clip[key] = Number(e.target.value);
      $(`${id}Val`).textContent = `${clip[key]}${suffix}`;
      requestPreviewRender();
    });
  };
  bindNumSlider("inBr", "brightness");
  bindNumSlider("inCt", "contrast");
  bindNumSlider("inSt", "saturate");
  bindNumSlider("inTmp", "temp");

  $("inFaceMosaic")?.addEventListener("change", (e) => {
    clip.faceMosaic = e.target.checked;
    refresh(true);
    if (clip.faceMosaic) showToast("AI 얼굴 자동 모자이크가 활성화되었습니다.");
  });
  $("inBlurBg")?.addEventListener("change", (e) => {
    clip.blurBg = e.target.checked;
    refresh(true);
  });
  $("inChroma")?.addEventListener("change", (e) => {
    clip.chromaKey = e.target.checked;
    $("chromaSubWrap").hidden = !clip.chromaKey;
    refresh(true);
  });
  $("inChromaColor")?.addEventListener("input", (e) => {
    clip.chromaColor = e.target.value;
    requestPreviewRender();
  });
  $("inChromaSim")?.addEventListener("input", (e) => {
    clip.chromaSimilarity = Number(e.target.value);
    $("inChromaSimVal").textContent = String(clip.chromaSimilarity);
    requestPreviewRender();
  });

  $("inVol")?.addEventListener("input", (e) => {
    clip.volume = Number(e.target.value) / 100;
    $("inVolVal").textContent = `${e.target.value}%`;
  });
  $("inFadeIn")?.addEventListener("input", (e) => {
    clip.fadeIn = Number(e.target.value);
    $("inFadeInVal").textContent = `${clip.fadeIn.toFixed(1)}s`;
  });
  $("inFadeOut")?.addEventListener("input", (e) => {
    clip.fadeOut = Number(e.target.value);
    $("inFadeOutVal").textContent = `${clip.fadeOut.toFixed(1)}s`;
  });
  $("inClipMute")?.addEventListener("change", (e) => {
    clip.muted = e.target.checked;
    refresh(true);
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toHexColor(c, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(c || "") ? c : fallback;
}

// === SRT Subtitle Import & Export ===
function parseSrtTime(ts) {
  const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

function formatSrtTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function importSrtText(srt) {
  const blocks = srt.replace(/\r/g, "").trim().split(/\n\s*\n/);
  const track = findDefaultTrack("text");
  let count = 0;
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim());
    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx].split("-->");
    const start = parseSrtTime(a);
    const end = parseSrtTime(b);
    const text = lines.slice(timeIdx + 1).join("\n").trim();
    if (!text || end <= start) continue;
    state.project.clips.push({
      id: uid("srt"),
      trackId: track.id,
      type: "text",
      name: text.slice(0, 14),
      text,
      start: Number(start.toFixed(3)),
      duration: Number((end - start).toFixed(3)),
      sourceDuration: 60,
      trimStart: 0,
      x: 0.5,
      y: 0.86,
      scale: 1,
      rotation: 0,
      opacity: 1,
      fontSize: 42,
      fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif",
      bold: true,
      italic: false,
      color: "#ffffff",
      strokeColor: "#0f172a",
      strokeWidth: 6,
      bgEnabled: true,
      bgColor: "rgba(15, 23, 42, 0.72)",
      animIn: "fade",
      animOut: "fade",
      animDur: 0.25,
      keyframes: [],
    });
    count++;
  }
  if (count > 0) {
    pushHistory();
    renderTimeline();
    requestPreviewRender();
    showToast(`SRT 자막 ${count}개를 타임라인에 불러왔습니다.`);
  } else {
    showToast("유효한 SRT 자막 항목을 찾지 못했습니다.");
  }
}

function exportSrtFile() {
  const texts = state.project.clips
    .filter((c) => c.type === "text")
    .sort((a, b) => a.start - b.start);
  if (!texts.length) {
    showToast("내보낼 자막 클립이 없습니다.");
    return;
  }
  const body = texts
    .map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.start + c.duration)}\n${c.text}\n`)
    .join("\n");
  const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.project.name || "subtitles"}.srt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  showToast(`SRT 자막 파일(${texts.length}줄)을 저장했습니다.`);
}

// === Render Left Library Panels ===
function renderMediaLibrary() {
  const grid = $("mediaGrid");
  grid.innerHTML = "";
  for (const asset of mediaMap.values()) {
    const card = document.createElement("div");
    card.className = "ve-media-card";
    card.innerHTML = `
      <div class="ve-media-thumb">
        ${asset.thumb ? `<img src="${asset.thumb}" alt="${escapeHtml(asset.name)}">` : `<span style="font-size:1.5rem;">🎵</span>`}
        <span class="ve-media-dur">${asset.duration.toFixed(1)}s</span>
      </div>
      <div class="ve-media-foot">
        <span title="${escapeHtml(asset.name)}">${escapeHtml(asset.name)}</span>
        <button type="button" class="ve-btn ve-btn-sm ve-btn-primary">+</button>
      </div>
    `;
    card.querySelector("button").addEventListener("click", () => addMediaClipToTimeline(asset));
    grid.appendChild(card);
  }
}

function populateStaticLibraries() {
  // Text presets
  const tpWrap = $("textPresetList");
  for (const preset of TEXT_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-preset-item";
    b.innerHTML = `<span><strong>${preset.name}</strong><small>${preset.text}</small></span><span>+ 추가</span>`;
    b.addEventListener("click", () => addTextClipFromPreset(preset));
    tpWrap.appendChild(b);
  }

  // Built-in commercial-free BGM & SFX
  const bgmWrap = $("bgmList");
  for (const item of BUILTIN_BGM) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-preset-item";
    b.innerHTML = `<span><strong>${item.name}</strong><small>${item.desc} (${item.duration}s)</small></span><span>+ 넣기</span>`;
    b.addEventListener("click", () => addSynthAudioPreset(item.id));
    bgmWrap.appendChild(b);
  }

  const sfxWrap = $("sfxList");
  for (const item of BUILTIN_SFX) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-preset-item";
    b.innerHTML = `<span><strong>${item.name}</strong><small>${item.desc} (${item.duration}s)</small></span><span>+ 넣기</span>`;
    b.addEventListener("click", () => addSynthAudioPreset(item.id));
    sfxWrap.appendChild(b);
  }

  // Stickers
  const stGrid = $("veStickerGrid");
  for (const st of STICKERS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-sticker-btn";
    b.title = st.name;
    b.innerHTML = `<img src="${st.dataUrl}" alt="${st.name}">`;
    b.addEventListener("click", () => addStickerClip(st));
    stGrid.appendChild(b);
  }

  // Filters
  const fltGrid = $("veFilterGrid");
  for (const f of VIDEO_FILTERS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-btn ve-btn-sm";
    b.textContent = f.name;
    b.addEventListener("click", () => {
      const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
      if (!clip || clip.type === "audio" || clip.type === "text") {
        showToast("필터를 적용할 영상 또는 이미지 클립을 먼저 선택하세요.");
        return;
      }
      clip.filter = f.id;
      pushHistory();
      requestPreviewRender();
      showToast(`'${f.name}' 필터를 적용했습니다.`);
    });
    fltGrid.appendChild(b);
  }

  // VFX
  const vfxGrid = $("veVfxGrid");
  for (const v of VIDEO_VFX) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-btn ve-btn-sm";
    b.textContent = v.name;
    b.addEventListener("click", () => {
      const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
      if (!clip || !["video", "image", "colorcard"].includes(clip.type)) {
        showToast("효과를 적용할 영상 또는 이미지 클립을 먼저 선택하세요.");
        return;
      }
      clip.vfx = v.id;
      pushHistory();
      requestPreviewRender();
      showToast(`'${v.name}' 특수 효과를 적용했습니다.`);
    });
    vfxGrid.appendChild(b);
  }

  // Transitions
  const trGrid = $("veTransGrid");
  for (const tr of VIDEO_TRANSITIONS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-btn ve-btn-sm";
    b.textContent = tr.name;
    b.addEventListener("click", () => {
      const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
      if (!clip || !["video", "image", "colorcard"].includes(clip.type)) {
        showToast("전환 효과를 적용할 영상·이미지 클립을 선택하세요.");
        return;
      }
      clip.transitionIn = tr.id;
      pushHistory();
      renderTimeline();
      renderInspector();
      requestPreviewRender();
      showToast(`'${tr.name}' 전환을 적용했습니다.`);
    });
    trGrid.appendChild(b);
  }
}

// === Export Modal Flow ===
async function startExportFlow() {
  if (!state.project.clips.length) {
    showToast("타임라인에 내보낼 클립이 없습니다.");
    return;
  }
  stopPlayback();
  const format = $("veExpFormat").value;
  const targetShort = Number($("veExpRes").value) || 1080;
  const fps = Number($("veExpFps").value) || 30;
  const bitrate = Number($("veExpBitrate").value) || 8000000;
  const name = ($("veExpName").value || state.project.name || "welfarego-video").trim();

  // Compute resolution matching project aspect ratio cleanly
  const ar = state.project.width / state.project.height;
  let ew, eh;
  if (ar >= 1) {
    eh = targetShort;
    ew = Math.round(eh * ar);
  } else {
    ew = targetShort;
    eh = Math.round(ew / ar);
  }
  ew = Math.round(ew / 2) * 2;
  eh = Math.round(eh / 2) * 2;

  const totalDuration = getTotalDuration();

  $("veExpProgressBox").hidden = false;
  $("veExpResultBox").hidden = true;
  $("btnDownloadExport").hidden = true;
  $("btnStartExport").disabled = true;
  $("btnCancelExport").hidden = false;
  $("veExpFill").style.width = "2%";
  $("veExpPct").textContent = "2%";
  $("veExpMsg").textContent = "렌더링을 시작하는 중...";

  state.exportAbort = new AbortController();

  try {
    const result = await exportProjectVideo({
      project: state.project,
      mediaMap,
      stickerImages,
      width: ew,
      height: eh,
      fps,
      bitrate,
      format,
      totalDuration,
      signal: state.exportAbort.signal,
      onProgress: (pct, msg) => {
        $("veExpFill").style.width = `${pct}%`;
        $("veExpPct").textContent = `${pct}%`;
        $("veExpMsg").textContent = msg;
      },
    });

    if (state.exportUrl) URL.revokeObjectURL(state.exportUrl);
    state.exportUrl = URL.createObjectURL(result.blob);
    const fname = `${name.replace(/\.(mp4|webm)$/i, "")}.${result.ext}`;
    $("veExpPreviewVideo").src = state.exportUrl;
    $("veExpResultBox").hidden = false;
    const dl = $("btnDownloadExport");
    dl.href = state.exportUrl;
    dl.download = fname;
    dl.hidden = false;
    showToast(`${fname} (${(result.blob.size / 1024 / 1024).toFixed(2)} MB) 렌더링이 완료되었습니다!`, 4500);
  } catch (err) {
    if (err?.name === "AbortError") {
      $("veExpMsg").textContent = "내보내기를 취소했습니다.";
    } else {
      console.error(err);
      $("veExpMsg").textContent = `내보내기 오류: ${err.message || err}`;
    }
  } finally {
    $("btnStartExport").disabled = false;
    $("btnCancelExport").hidden = true;
    state.exportAbort = null;
  }
}

// === Event Wiring & Init ===
function init() {
  populateStaticLibraries();

  // Left asset tabs
  document.querySelectorAll(".ve-atab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const k = tab.dataset.atab;
      document.querySelectorAll(".ve-atab").forEach((t) => t.classList.toggle("is-active", t === tab));
      document.querySelectorAll(".ve-apane").forEach((p) => (p.hidden = p.dataset.apane !== k));
    });
  });

  // Media upload
  const dropZone = $("mediaDropZone");
  const fileIn = $("fileMediaUpload");
  dropZone.addEventListener("click", () => fileIn.click());
  dropZone.addEventListener("dragover", (e) => e.preventDefault());
  dropZone.addEventListener("drop", async (e) => {
    e.preventDefault();
    for (const f of e.dataTransfer?.files || []) {
      try {
        const asset = await importMediaFile(f);
        addMediaClipToTimeline(asset);
      } catch (err) {
        showToast(err.message);
      }
    }
  });
  fileIn.addEventListener("change", async (e) => {
    for (const f of e.target.files || []) {
      try {
        const asset = await importMediaFile(f);
        addMediaClipToTimeline(asset);
      } catch (err) {
        showToast(err.message);
      }
    }
    e.target.value = "";
  });

  $("btnAddTitleCard").addEventListener("click", () => addColorCardClip());
  $("btnAddSamplePhotoClip").addEventListener("click", async () => {
    const asset = await importImageFromUrl("/static/workspace/photo/sample-group.jpg", "샘플 단체사진.jpg");
    addMediaClipToTimeline(asset);
  });

  // Top bar
  $("projName").addEventListener("input", (e) => (state.project.name = e.target.value));
  $("projAspect").addEventListener("change", (e) => {
    state.project.aspect = e.target.value;
    syncAspectCanvas();
    pushHistory();
    requestPreviewRender();
  });
  $("btnVeUndo").addEventListener("click", undo);
  $("btnVeRedo").addEventListener("click", redo);
  $("btnDemoProject").addEventListener("click", loadDemoProject);

  // Project save/load
  $("btnSaveProj").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(cloneProjectClean(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.project.name || "project"}.wgproj.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast("프로젝트 파일을 저장했습니다.");
  });
  $("btnLoadProj").addEventListener("click", () => $("fileLoadProj").click());
  $("fileLoadProj").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data && Array.isArray(data.tracks) && Array.isArray(data.clips)) {
        state.project = data;
        $("projName").value = data.name || "불러온 프로젝트";
        $("projAspect").value = data.aspect || "16:9";
        syncAspectCanvas();
        pushHistory();
        renderTimeline();
        renderInspector();
        requestPreviewRender();
        showToast("프로젝트를 불러왔습니다.");
      }
    } catch {
      showToast("프로젝트 파일 형식이 올바르지 않습니다.");
    }
    e.target.value = "";
  });

  // Transport controls
  $("btnPlayPause").addEventListener("click", () => (state.playing ? stopPlayback() : startPlayback()));
  $("btnGoStart").addEventListener("click", () => seekTo(0));
  $("btnGoEnd").addEventListener("click", () => seekTo(getTotalDuration()));
  $("btnStepBack").addEventListener("click", () => seekTo(state.currentTime - 1 / state.project.fps));
  $("btnStepFwd").addEventListener("click", () => seekTo(state.currentTime + 1 / state.project.fps));
  $("btnLoop").addEventListener("click", () => {
    state.loop = !state.loop;
    $("btnLoop").classList.toggle("is-active", state.loop);
  });
  $("btnSnapshot").addEventListener("click", () => {
    previewCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${state.project.name || "frame"}-${state.currentTime.toFixed(2)}s.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast("현재 장면을 PNG 정지 이미지로 저장했습니다.");
    }, "image/png");
  });

  // Timeline toolbar
  $("btnSplitClip").addEventListener("click", splitSelectedClip);
  $("btnDupClip").addEventListener("click", duplicateSelectedClip);
  $("btnDelClip").addEventListener("click", () => deleteSelectedClip(false));
  $("btnRippleDel").addEventListener("click", () => deleteSelectedClip(true));
  $("btnToggleSnap").addEventListener("click", () => {
    state.snapEnabled = !state.snapEnabled;
    $("btnToggleSnap").classList.toggle("is-active", state.snapEnabled);
  });
  $("btnAddVideoTrack").addEventListener("click", () => {
    const n = state.project.tracks.filter((t) => t.type === "video" || t.type === "overlay").length + 1;
    state.project.tracks.splice(1, 0, {
      id: uid("t-vid"),
      name: `V${n} 오버레이`,
      type: "overlay",
      hidden: false,
      muted: false,
      locked: false,
    });
    pushHistory();
    renderTimeline();
  });
  $("btnAddTextTrack").addEventListener("click", () => {
    const n = state.project.tracks.filter((t) => t.type === "text").length + 1;
    state.project.tracks.unshift({
      id: uid("t-txt"),
      name: `T${n} 자막`,
      type: "text",
      hidden: false,
      muted: false,
      locked: false,
    });
    pushHistory();
    renderTimeline();
  });
  $("btnAddAudioTrack").addEventListener("click", () => {
    const n = state.project.tracks.filter((t) => t.type === "audio").length + 1;
    state.project.tracks.push({
      id: uid("t-aud"),
      name: `A${n} 오디오`,
      type: "audio",
      hidden: false,
      muted: false,
      locked: false,
    });
    pushHistory();
    renderTimeline();
  });

  $("tlZoom").addEventListener("input", (e) => {
    state.pxPerSec = Number(e.target.value);
    renderTimeline();
  });
  $("btnTlFit").addEventListener("click", () => {
    const avail = Math.max(300, $("tlScroll").clientWidth - 40);
    state.pxPerSec = Math.max(24, Math.min(220, Math.round(avail / Math.max(6, getTotalDuration()))));
    $("tlZoom").value = state.pxPerSec;
    renderTimeline();
  });

  // Sync vertical scroll between track headers and timeline lanes
  $("tlScroll").addEventListener("scroll", () => {
    $("tlHeaderList").style.transform = `translateY(${-$("tlScroll").scrollTop}px)`;
  });

  // Ruler scrubbing
  const ruler = $("tlRuler");
  const scrubFromPointer = (e) => {
    const rect = ruler.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left);
    seekTo(x / state.pxPerSec);
  };
  ruler.addEventListener("pointerdown", (e) => {
    ruler.setPointerCapture(e.pointerId);
    scrubFromPointer(e);
    const onMove = (ev) => scrubFromPointer(ev);
    const onUp = () => {
      ruler.removeEventListener("pointermove", onMove);
      ruler.removeEventListener("pointerup", onUp);
    };
    ruler.addEventListener("pointermove", onMove);
    ruler.addEventListener("pointerup", onUp);
  });

  // SRT buttons
  $("btnImportSrt").addEventListener("click", () => $("fileImportSrt").click());
  $("fileImportSrt").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (f) importSrtText(await f.text());
    e.target.value = "";
  });
  $("btnExportSrt").addEventListener("click", exportSrtFile);

  // AI Quick Buttons
  $("btnAiFaceMosaicClip").addEventListener("click", () => {
    const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
    if (!clip || !["video", "image"].includes(clip.type)) {
      showToast("영상 또는 사진 클립을 먼저 선택하세요.");
      return;
    }
    clip.faceMosaic = !clip.faceMosaic;
    pushHistory();
    renderInspector();
    requestPreviewRender();
    showToast(`AI 얼굴 자동 모자이크 ${clip.faceMosaic ? "켜짐" : "꺼짐"}`);
  });
  $("btnAiChromaClip").addEventListener("click", () => {
    const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
    if (!clip || !["video", "image"].includes(clip.type)) {
      showToast("영상 또는 사진 클립을 먼저 선택하세요.");
      return;
    }
    clip.chromaKey = !clip.chromaKey;
    pushHistory();
    renderInspector();
    requestPreviewRender();
    showToast(`크로마키(그린스크린) ${clip.chromaKey ? "켜짐" : "꺼짐"}`);
  });
  $("btnAiBlurBgClip").addEventListener("click", () => {
    const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
    if (!clip || !["video", "image"].includes(clip.type)) {
      showToast("영상 또는 사진 클립을 먼저 선택하세요.");
      return;
    }
    clip.blurBg = !clip.blurBg;
    pushHistory();
    renderInspector();
    requestPreviewRender();
    showToast(`스마트 블러 배경 채우기 ${clip.blurBg ? "켜짐" : "꺼짐"}`);
  });

  // Export Modal
  $("btnExportModal").addEventListener("click", () => {
    $("veExpName").value = state.project.name || "welfarego-video";
    $("veExportModal").hidden = false;
  });
  $("btnCloseExport").addEventListener("click", () => {
    if (state.exportAbort) state.exportAbort.abort();
    $("veExportModal").hidden = true;
  });
  $("btnStartExport").addEventListener("click", startExportFlow);
  $("btnCancelExport").addEventListener("click", () => state.exportAbort?.abort());

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.code === "Space") {
      e.preventDefault();
      state.playing ? stopPlayback() : startPlayback();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelectedClip();
    } else if (e.key.toLowerCase() === "s" || e.key.toLowerCase() === "b") {
      e.preventDefault();
      splitSelectedClip();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelectedClip(false);
    } else if (e.key === ",") {
      seekTo(state.currentTime - 1 / state.project.fps);
    } else if (e.key === ".") {
      seekTo(state.currentTime + 1 / state.project.fps);
    } else if (e.key === "Home") {
      seekTo(0);
    } else if (e.key === "End") {
      seekTo(getTotalDuration());
    }
  });

  window.addEventListener("resize", fitPreviewWrap);

  syncAspectCanvas();
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
}

init();
