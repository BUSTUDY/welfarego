/**
 * 웰페어고 영상 편집 스튜디오 — 메인 NLE 컨트롤러
 * 100% 브라우저 로컬 처리 · 워터마크 없음 · 상업적 이용 가능 (MIT · Apache-2.0)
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
  CLIP_ANIM_IN,
  CLIP_ANIM_OUT,
  CLIP_ANIM_COMBO,
  VIDEO_MASKS,
  SPEED_CURVES,
  TEXT_PRESETS,
  TEXT_ANIMS,
  mapClipSourceTime,
  instantSpeedAt,
  evaluateClipProps,
  renderFrame,
} from "./compositor.js";
import {
  exportProjectVideo,
  mixProjectAudio,
  connectVoiceEnhanceChain,
} from "./exporter.js";
import { generateAutoCaptionsAI } from "./ai-captions.js";
import {
  saveMediaBlobDB,
  saveProjectStateDB,
  loadWorkspaceDB,
  clearWorkspaceDB,
} from "./storage.js";

const $ = (id) => document.getElementById(id);

const ASPECT_MAP = {
  "16:9": { w: 1280, h: 720 },
  "16:9-fhd": { w: 1920, h: 1080 },
  "9:16": { w: 720, h: 1280 },
  "1:1": { w: 1080, h: 1080 },
  "4:3": { w: 1200, h: 900 },
  "4:5": { w: 960, h: 1200 },
};

const mediaMap = new Map();
const stickerImages = new Map();

const state = {
  project: createEmptyProject(),
  currentTime: 0,
  playing: false,
  loop: false,
  pxPerSec: 76,
  snapEnabled: true,
  selectedClipId: null,
  activeInspTab: "basic",
  history: [],
  historyIndex: -1,
  exportAbort: null,
  exportUrl: null,
};

let audioCtx = null;
let vuAnalyser = null;
let vuData = null;
let activeAudioNodes = [];
let rafId = null;
let lastFrameWall = 0;
let renderBusy = false;
let pendingRender = false;
let toastTimer = null;
let autosaveTimer = null;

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
    markers: [],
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

// === Auto-Save (IndexedDB) & History ===
function cloneProjectClean() {
  return JSON.parse(JSON.stringify(state.project, (k, v) => (k === "_lastBox" ? undefined : v)));
}

function scheduleAutoSave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(async () => {
    const usedIds = [...new Set(state.project.clips.map((c) => c.mediaId).filter(Boolean))];
    const ok = await saveProjectStateDB(cloneProjectClean(), usedIds);
    const pill = $("autosavePill");
    if (pill && ok) {
      const d = new Date();
      pill.textContent = `자동 저장됨 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    }
  }, 600);
}

function pushHistory() {
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push({ project: cloneProjectClean(), selectedClipId: state.selectedClipId });
  if (state.history.length > 35) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateUndoButtons();
  scheduleAutoSave();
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
  scheduleAutoSave();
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
  scheduleAutoSave();
  showToast("다시 실행했습니다.");
}

// === Audio Context + Live VU Meter ===
function ensureAudioCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    vuAnalyser = audioCtx.createAnalyser();
    vuAnalyser.fftSize = 256;
    vuData = new Uint8Array(vuAnalyser.frequencyBinCount);
    vuAnalyser.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function updateVuMeter(active) {
  const barL = $("vuBarL");
  const barR = $("vuBarR");
  if (!barL || !barR) return;
  if (!active || !vuAnalyser || !vuData) {
    barL.style.width = "0%";
    barR.style.width = "0%";
    return;
  }
  vuAnalyser.getByteTimeDomainData(vuData);
  let peak = 0;
  for (let i = 0; i < vuData.length; i++) {
    const v = Math.abs(vuData[i] - 128) / 128;
    if (v > peak) peak = v;
  }
  const pct = Math.min(100, Math.round(peak * 145));
  barL.style.width = `${pct}%`;
  barR.style.width = `${Math.max(0, Math.min(100, pct - 4))}%`;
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
  updateVuMeter(false);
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

    connectVoiceEnhanceChain(ctx, src, gain, Boolean(clip.voiceEnhance));
    gain.connect(vuAnalyser);
    try {
      src.start(playStart, bufOffset, Math.min(remainTimeline * speed, asset.audioBuffer.duration - bufOffset));
      activeAudioNodes.push(src);
    } catch {
      // ignore boundary
    }
  }
}

// === Media Import, Multi-Frame Filmstrip & Waveform Extraction ===
async function decodeAudioSafe(arrayBuffer) {
  try {
    const ctx = ensureAudioCtx();
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    return null;
  }
}

function captureVideoFilmstrip(video, count = 6) {
  return new Promise(async (resolve) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const w = 112;
    const h = 68;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    const frames = [];

    for (let i = 0; i < count; i++) {
      const t = Math.min(dur - 0.02, (dur * (i + 0.3)) / count);
      await new Promise((res) => {
        let done = false;
        const fin = () => {
          if (done) return;
          done = true;
          clearTimeout(tm);
          try {
            ctx.drawImage(video, 0, 0, w, h);
            frames.push(c.toDataURL("image/jpeg", 0.65));
          } catch {
            // ignore
          }
          res();
        };
        const tm = setTimeout(fin, 450);
        video.addEventListener("seeked", fin, { once: true });
        try {
          video.currentTime = Math.max(0, t);
        } catch {
          fin();
        }
      });
    }
    try {
      video.currentTime = 0;
    } catch {
      // ignore
    }
    resolve(frames);
  });
}

async function importMediaBlob(blob, name, forcedId = null, persist = true) {
  const id = forcedId || uid("m");
  const url = URL.createObjectURL(blob);
  const mime = blob.type || "";

  if (mime.startsWith("video/")) {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("동영상을 읽을 수 없습니다."));
    });
    const strip = await captureVideoFilmstrip(video, 6);
    const thumb = strip[0] || "";
    const ab = await blob.arrayBuffer();
    const audioBuffer = await decodeAudioSafe(ab);
    const peaks = audioBuffer ? extractWaveformPeaks(audioBuffer, 88) : null;
    const asset = {
      id,
      type: "video",
      name,
      url,
      blob,
      duration: Math.max(0.2, video.duration || 5),
      width: video.videoWidth || 1280,
      height: video.videoHeight || 720,
      thumb,
      strip,
      element: video,
      audioBuffer,
      peaks,
    };
    mediaMap.set(id, asset);
    if (persist) saveMediaBlobDB(id, { name, type: mime }, blob);
    renderMediaLibrary();
    return asset;
  }

  if (mime.startsWith("image/")) {
    const img = new Image();
    img.src = url;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
    });
    const asset = {
      id,
      type: "image",
      name,
      url,
      blob,
      duration: 4.0,
      width: img.naturalWidth || 1280,
      height: img.naturalHeight || 720,
      thumb: url,
      strip: null,
      element: img,
      audioBuffer: null,
      peaks: null,
    };
    mediaMap.set(id, asset);
    if (persist) saveMediaBlobDB(id, { name, type: mime }, blob);
    renderMediaLibrary();
    return asset;
  }

  if (mime.startsWith("audio/")) {
    const ab = await blob.arrayBuffer();
    const audioBuffer = await decodeAudioSafe(ab);
    if (!audioBuffer) throw new Error("오디오 형식을 디코딩하지 못했습니다.");
    const asset = {
      id,
      type: "audio",
      name,
      url,
      blob,
      duration: Math.max(0.2, audioBuffer.duration),
      width: 0,
      height: 0,
      thumb: "",
      strip: null,
      element: null,
      audioBuffer,
      peaks: extractWaveformPeaks(audioBuffer, 96),
    };
    mediaMap.set(id, asset);
    if (persist) saveMediaBlobDB(id, { name, type: mime }, blob);
    renderMediaLibrary();
    return asset;
  }

  throw new Error("지원하지 않는 파일 형식입니다.");
}

async function importImageFromUrl(url, name) {
  const resp = await fetch(url);
  const blob = await resp.blob();
  return importMediaBlob(blob, name, null, true);
}

// === Clip Factories ===
function findDefaultTrack(kind) {
  return state.project.tracks.find((t) => t.type === kind) || state.project.tracks[0];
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
    speedCurve: "constant",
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
    clipAnimIn: "none",
    clipAnimOut: "none",
    clipAnimCombo: "none",
    clipAnimDur: 0.6,
    maskType: "none",
    maskSize: 78,
    maskX: 0.5,
    maskY: 0.5,
    maskFeather: 0,
    maskInvert: false,
    cropTop: 0,
    cropBottom: 0,
    cropLeft: 0,
    cropRight: 0,
    filter: "none",
    vfx: "none",
    brightness: 0,
    contrast: 0,
    saturate: 0,
    temp: 0,
    exposure: 0,
    sharpen: 0,
    fade: 0,
    vignette: 0,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
    voiceEnhance: false,
    chromaKey: false,
    chromaColor: "#00b140",
    chromaSimilarity: 38,
    chromaSmooth: 18,
    aiCutout: false,
    aiBgBlur: false,
    aiBgBlurStrength: 14,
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
    clipAnimIn: "none",
    clipAnimOut: "none",
    clipAnimCombo: "none",
    clipAnimDur: 0.6,
    maskType: "none",
    maskSize: 78,
    maskX: 0.5,
    maskY: 0.5,
    maskFeather: 0,
    maskInvert: false,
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

function addTextClipFromPreset(preset, startAt = null, duration = 3.2, targetTrackId = null) {
  const track = targetTrackId
    ? state.project.tracks.find((t) => t.id === targetTrackId)
    : findDefaultTrack("text");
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
    karaoke: Boolean(preset.karaoke),
    karaokeColor: preset.karaokeColor || "#fde047",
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
      clipAnimIn: "pop",
      clipAnimOut: "fade",
      clipAnimCombo: "none",
      clipAnimDur: 0.5,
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
      blob: res.blob,
      duration: res.duration,
      width: 0,
      height: 0,
      thumb: "",
      strip: null,
      element: null,
      audioBuffer: res.audioBuffer,
      peaks: res.peaks,
    };
    mediaMap.set(id, asset);
    saveMediaBlobDB(id, { name: res.name, type: "audio/wav" }, res.blob);
    renderMediaLibrary();
    return addMediaClipToTimeline(asset, null, startAt !== null ? startAt : state.currentTime);
  } catch (err) {
    console.error(err);
    showToast(`오디오 생성 오류: ${err.message}`);
    return null;
  }
}

// === Pro Tools: Detach Audio, Freeze Frame, AI Auto-Captions, Batch Subtitle Style ===
function extractAudioFromSelectedClip() {
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip || clip.type !== "video") {
    showToast("오디오를 분리할 동영상 클립을 먼저 선택하세요.");
    return;
  }
  const asset = mediaMap.get(clip.mediaId);
  if (!asset?.audioBuffer) {
    showToast("이 동영상에는 오디오 트랙이 없습니다.");
    return;
  }
  const audTrack = findDefaultTrack("audio");
  const audClip = {
    id: uid("aud"),
    trackId: audTrack.id,
    mediaId: clip.mediaId,
    type: "audio",
    name: `${clip.name} (분리 오디오)`,
    start: clip.start,
    duration: clip.duration,
    sourceDuration: clip.sourceDuration,
    trimStart: clip.trimStart || 0,
    speed: clip.speed || 1,
    volume: clip.volume ?? 1,
    fadeIn: clip.fadeIn || 0,
    fadeOut: clip.fadeOut || 0,
    muted: false,
    voiceEnhance: Boolean(clip.voiceEnhance),
    keyframes: [],
  };
  clip.muted = true;
  state.project.clips.push(audClip);
  state.selectedClipId = audClip.id;
  pushHistory();
  renderTimeline();
  renderInspector();
  showToast("동영상에서 오디오 트랙을 분리했습니다!");
}

async function insertFreezeFrameAtPlayhead() {
  const t = state.currentTime;
  // Capture exact current composite frame or selected video frame as a crisp PNG asset
  await requestPreviewRender();
  const blob = await new Promise((resolve) => previewCanvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const asset = await importMediaBlob(blob, `정지화면_${t.toFixed(1)}초.png`, null, true);
  const vidTrack = findDefaultTrack("video");

  // If playhead is inside a video/image clip on V1, split it and shift right half by 2.5s!
  const freezeDur = 2.5;
  const hitClip = state.project.clips.find(
    (c) => c.trackId === vidTrack.id && t > c.start + 0.08 && t < c.start + c.duration - 0.08
  );
  if (hitClip) {
    state.selectedClipId = hitClip.id;
    splitSelectedClip();
    // Shift everything on vidTrack starting at >= t by freezeDur
    for (const c of state.project.clips) {
      if (c.trackId === vidTrack.id && c.start >= t - 0.02) {
        c.start = Number((c.start + freezeDur).toFixed(3));
      }
    }
    const fClip = addMediaClipToTimeline(asset, vidTrack.id, t);
    fClip.duration = freezeDur;
    fClip.fit = "cover";
  } else {
    const ovTrack = findDefaultTrack("overlay");
    const fClip = addMediaClipToTimeline(asset, ovTrack.id, t);
    fClip.duration = freezeDur;
    fClip.fit = "cover";
  }
  pushHistory();
  renderTimeline();
  renderInspector();
  requestPreviewRender();
  showToast("현재 장면을 2.5초 정지 화면(프리즈 프레임)으로 삽입했습니다!");
}

async function runAutoCaptionsFlow() {
  const progWrap = $("aiCapProgWrap");
  const fill = $("aiCapFill");
  const msgEl = $("aiCapMsg");
  const btn = $("btnAutoCaption");

  // Pick audio source: selected clip's audio OR full timeline mixed audio!
  let targetBuf = null;
  let offsetSec = 0;
  const selClip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (selClip && (selClip.type === "video" || selClip.type === "audio")) {
    const asset = mediaMap.get(selClip.mediaId);
    if (asset?.audioBuffer) {
      targetBuf = asset.audioBuffer;
      offsetSec = selClip.start;
    }
  }
  if (!targetBuf) {
    const total = getTotalDuration();
    targetBuf = await mixProjectAudio(state.project, mediaMap, total, 16000);
    offsetSec = 0;
  }
  if (!targetBuf) {
    showToast("먼저 음성이 포함된 동영상 또는 오디오 파일을 타임라인에 넣어주세요.", 3600);
    return;
  }

  progWrap.hidden = false;
  btn.disabled = true;
  fill.style.width = "4%";
  msgEl.textContent = "한국어 음성 자동 자막 AI를 준비 중...";

  try {
    const model = $("aiCaptionModel").value;
    const karaoke = $("aiCaptionKaraoke").checked;
    const segments = await generateAutoCaptionsAI(targetBuf, {
      model,
      language: "korean",
      offsetSec,
      onProgress: (pct, msg) => {
        fill.style.width = `${pct}%`;
        msgEl.textContent = msg;
      },
    });
    if (!segments.length) {
      showToast("인식된 한국어 발화가 없습니다. 음성이 또렷한 클립을 선택해 주세요.", 3800);
      return;
    }
    const track = findDefaultTrack("text");
    const basePreset = karaoke ? TEXT_PRESETS[1] : TEXT_PRESETS[0];
    for (const seg of segments) {
      const c = addTextClipFromPreset(basePreset, seg.start, Math.max(0.4, seg.end - seg.start), track.id);
      c.text = seg.text;
      c.name = seg.text.slice(0, 14);
      c.karaoke = karaoke;
    }
    pushHistory();
    renderTimeline();
    renderInspector();
    requestPreviewRender();
    showToast(`AI 한국어 자동 자막 ${segments.length}줄을 타임라인에 배치했습니다!`, 4200);
  } catch (err) {
    console.error(err);
    msgEl.textContent = `안내: ${err.message || err}`;
    showToast(err.message || "자동 자막 생성 중 오류가 발생했습니다.", 4200);
  } finally {
    btn.disabled = false;
  }
}

function applyStyleToAllSubtitles(sourceClip) {
  if (!sourceClip || sourceClip.type !== "text") return;
  let count = 0;
  for (const c of state.project.clips) {
    if (c.type !== "text") continue;
    c.fontSize = sourceClip.fontSize;
    c.fontFamily = sourceClip.fontFamily;
    c.bold = sourceClip.bold;
    c.italic = sourceClip.italic;
    c.color = sourceClip.color;
    c.strokeColor = sourceClip.strokeColor;
    c.strokeWidth = sourceClip.strokeWidth;
    c.bgEnabled = sourceClip.bgEnabled;
    c.bgColor = sourceClip.bgColor;
    c.animIn = sourceClip.animIn;
    c.animOut = sourceClip.animOut;
    c.karaoke = sourceClip.karaoke;
    c.karaokeColor = sourceClip.karaokeColor;
    c.y = sourceClip.y;
    count++;
  }
  pushHistory();
  requestPreviewRender();
  showToast(`타임라인의 모든 자막(${count}개)에 동일한 스타일을 일괄 적용했습니다!`);
}

// === Sample Multi-Track CapCut 2.0 Demo Project ===
async function loadDemoProject() {
  stopPlayback();
  showToast("웰페어고 영상 편집 데모를 구성하는 중...");
  state.project = createEmptyProject();
  state.currentTime = 0;

  const sampleImg = await importImageFromUrl("/static/workspace/photo/welfarego-garden-sample.jpg", "웰페어고 정원 일러스트.jpg");
  const vidTrack = findDefaultTrack("video");
  const ovTrack = findDefaultTrack("overlay");
  const audTrack = findDefaultTrack("audio");

  addColorCardClip("오프닝 타이틀 배경", "#0f294a", "#0284c7", 3.0, 0);

  const photoClip = addMediaClipToTimeline(sampleImg, vidTrack.id, 3.0);
  photoClip.duration = 5.0;
  photoClip.fit = "cover";
  photoClip.transitionIn = "crossfade";
  photoClip.transitionDur = 0.7;
  photoClip.filter = "warm-vlog";
  photoClip.clipAnimCombo = "kenBurns";
  photoClip.keyframes = [
    { time: 0, props: { x: 0.5, y: 0.5, scale: 1.0, rotation: 0, opacity: 1 }, easing: "easeInOut" },
    { time: 5.0, props: { x: 0.5, y: 0.48, scale: 1.1, rotation: 0, opacity: 1 }, easing: "easeInOut" },
  ];

  // Clean non-overlapping multi-track subtitles + dynamic karaoke caption!
  const t1 = addTextClipFromPreset(TEXT_PRESETS[4], 0.25, 2.5);
  t1.text = "2026 우리 센터 봄 나들이";
  const subTrack2 = { id: uid("t-txt"), name: "T2 보조 자막", type: "text", hidden: false, muted: false, locked: false };
  state.project.tracks.splice(1, 0, subTrack2);
  const t2 = addTextClipFromPreset(TEXT_PRESETS[5], 0.55, 2.2, subTrack2.id);
  t2.text = "웰페어고 스튜디오 · 무료 영상 편집";
  t2.y = 0.68;

  // Dynamic word-highlight karaoke subtitle on the photo scene!
  const t3 = addTextClipFromPreset(TEXT_PRESETS[1], 3.3, 4.4);
  t3.text = "어르신과 함께하는 웃음 가득한 하루!";
  t3.y = 0.85;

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
    rotation: -6,
    opacity: 1,
    flipH: false,
    clipAnimIn: "pop",
    clipAnimOut: "fade",
    clipAnimCombo: "float",
    clipAnimDur: 0.5,
    keyframes: [],
  });

  const bgmClip = await addSynthAudioPreset("bgm-piano", 0);
  if (bgmClip) {
    bgmClip.trackId = audTrack.id;
    bgmClip.duration = 8.0;
    bgmClip.volume = 0.65;
    bgmClip.fadeIn = 0.6;
    bgmClip.fadeOut = 1.2;
  }

  state.project.markers = [
    { id: uid("mk"), time: 3.0, label: "장면 전환" },
    { id: uid("mk"), time: 5.5, label: "하이라이트" },
  ];

  state.selectedClipId = photoClip.id;
  state.history = [];
  state.historyIndex = -1;
  pushHistory();
  syncAspectCanvas();
  renderTimeline();
  renderInspector();
  await requestPreviewRender();
  showToast("웰페어고 영상 편집 데모가 준비되었습니다! ▶ 재생 또는 MP4 내보내기를 체험해 보세요.", 4200);
}

// === Preview Canvas Rendering & Direct Move / Resize / Rotate ===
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
      const local = t - clip.start;
      const target = Math.max(0, Math.min((video.duration || 999) - 0.02, mapClipSourceTime(clip, local)));
      video.playbackRate = instantSpeedAt(clip, local);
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

  // 4 Corner Resize Handles
  previewOverlayCtx.fillStyle = "#ffffff";
  for (const [cx, cy] of [
    [-b.w / 2, -b.h / 2],
    [b.w / 2, -b.h / 2],
    [b.w / 2, b.h / 2],
    [-b.w / 2, b.h / 2],
  ]) {
    previewOverlayCtx.fillRect(cx - 7, cy - 7, 14, 14);
    previewOverlayCtx.strokeRect(cx - 7, cy - 7, 14, 14);
  }

  // Top Rotation Handle Knob
  const rotY = -b.h / 2 - 34;
  previewOverlayCtx.beginPath();
  previewOverlayCtx.moveTo(0, -b.h / 2);
  previewOverlayCtx.lineTo(0, rotY);
  previewOverlayCtx.stroke();
  previewOverlayCtx.beginPath();
  previewOverlayCtx.arc(0, rotY, 9, 0, Math.PI * 2);
  previewOverlayCtx.fillStyle = "#2563eb";
  previewOverlayCtx.fill();
  previewOverlayCtx.strokeStyle = "#ffffff";
  previewOverlayCtx.lineWidth = 2.5;
  previewOverlayCtx.stroke();

  previewOverlayCtx.restore();
}

// Direct On-Canvas Move / Resize / Rotate!
let previewDrag = null;

function hitTestPreviewClip(px, py) {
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

  for (const c of active) {
    const b = c._lastBox;
    const rad = -((b.rotation || 0) * Math.PI) / 180;
    const dx = px - b.cx;
    const dy = py - b.cy;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);

    if (c.id === state.selectedClipId) {
      if (Math.hypot(lx, ly - (-b.h / 2 - 34)) <= 22) return { clip: c, mode: "rotate" };
      for (const [hx, hy] of [
        [-b.w / 2, -b.h / 2],
        [b.w / 2, -b.h / 2],
        [b.w / 2, b.h / 2],
        [-b.w / 2, b.h / 2],
      ]) {
        if (Math.hypot(lx - hx, ly - hy) <= 22) return { clip: c, mode: "scale" };
      }
    }
    if (Math.abs(lx) <= b.w / 2 + 16 && Math.abs(ly) <= b.h / 2 + 16) {
      return { clip: c, mode: "move" };
    }
  }
  return null;
}

previewOverlay.addEventListener("pointerdown", (e) => {
  const rect = previewOverlay.getBoundingClientRect();
  const px = ((e.clientX - rect.left) / rect.width) * previewOverlay.width;
  const py = ((e.clientY - rect.top) / rect.height) * previewOverlay.height;
  const hit = hitTestPreviewClip(px, py);
  if (!hit) return;

  previewOverlay.setPointerCapture(e.pointerId);
  state.selectedClipId = hit.clip.id;
  renderTimeline();
  renderInspector();
  const local = state.currentTime - hit.clip.start;
  const props = evaluateClipProps(hit.clip, local);
  const b = hit.clip._lastBox;
  previewDrag = {
    clip: hit.clip,
    mode: hit.mode,
    startPx: px,
    startPy: py,
    startDist: Math.max(20, Math.hypot(px - b.cx, py - b.cy)),
    origX: props.x,
    origY: props.y,
    origScale: props.scale,
    origRot: props.rotation || 0,
    cx: b.cx,
    cy: b.cy,
  };
});

previewOverlay.addEventListener("pointermove", (e) => {
  if (!previewDrag) return;
  const rect = previewOverlay.getBoundingClientRect();
  const px = ((e.clientX - rect.left) / rect.width) * previewOverlay.width;
  const py = ((e.clientY - rect.top) / rect.height) * previewOverlay.height;
  const d = previewDrag;

  if (d.mode === "move") {
    let nx = d.origX + (px - d.startPx) / previewOverlay.width;
    let ny = d.origY + (py - d.startPy) / previewOverlay.height;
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
    updateClipAnimProp(d.clip, "x", Number(nx.toFixed(4)));
    updateClipAnimProp(d.clip, "y", Number(ny.toFixed(4)));
    requestPreviewRender().then(() => drawPreviewSelectionOverlay(snapX, snapY));
  } else if (d.mode === "scale") {
    const curDist = Math.max(12, Math.hypot(px - d.cx, py - d.cy));
    const ns = Math.max(0.15, Math.min(3.0, d.origScale * (curDist / d.startDist)));
    updateClipAnimProp(d.clip, "scale", Number(ns.toFixed(3)));
    requestPreviewRender();
  } else if (d.mode === "rotate") {
    const deg = Math.round((Math.atan2(py - d.cy, px - d.cx) * 180) / Math.PI + 90);
    const snappedDeg = Math.abs(deg % 90) < 4 ? Math.round(deg / 90) * 90 : deg;
    updateClipAnimProp(d.clip, "rotation", ((snappedDeg + 180) % 360) - 180);
    requestPreviewRender();
  }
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
    updateVuMeter(true);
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

// === Timeline Rendering, Markers, Multi-Frame Filmstrip & Context Menu ===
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

function renderMarkers() {
  const wrap = $("tlMarkers");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const mk of state.project.markers || []) {
    const pin = document.createElement("div");
    pin.className = "ve-marker-pin";
    pin.style.left = `${Math.round(mk.time * state.pxPerSec)}px`;
    pin.title = `${mk.label || "마커"} (${mk.time.toFixed(2)}초) — 클릭: 이동 · 우클릭: 삭제`;
    pin.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      if (e.button === 0) seekTo(mk.time);
    });
    pin.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.project.markers = state.project.markers.filter((m) => m.id !== mk.id);
      pushHistory();
      renderMarkers();
      showToast("마커를 삭제했습니다.");
    });
    wrap.appendChild(pin);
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
  for (const mk of state.project.markers || []) pts.push(mk.time);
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
  renderMarkers();

  const headerList = $("tlHeaderList");
  const lanesWrap = $("tlLanes");
  headerList.innerHTML = "";
  lanesWrap.innerHTML = "";

  for (const track of state.project.tracks) {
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
      if (asset?.strip?.length && clip.type === "video") {
        // Real multi-frame scene filmstrip!
        const strip = document.createElement("div");
        strip.className = "ve-clip-strip";
        const count = Math.max(1, Math.min(asset.strip.length, Math.ceil(widthPx / 56)));
        for (let i = 0; i < count; i++) {
          const im = document.createElement("img");
          im.src = asset.strip[Math.floor((i / count) * asset.strip.length)];
          im.alt = "";
          strip.appendChild(im);
        }
        el.appendChild(strip);
      } else if (asset?.thumb) {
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

      if (clip.transitionIn && clip.transitionIn !== "none") {
        const tb = document.createElement("span");
        tb.className = "ve-clip-trans";
        tb.title = `전환: ${clip.transitionIn}`;
        tb.textContent = "⇄";
        el.appendChild(tb);
      }

      for (const kf of clip.keyframes || []) {
        const dot = document.createElement("span");
        dot.className = "ve-clip-kf";
        dot.style.left = `${Math.round(kf.time * state.pxPerSec)}px`;
        el.appendChild(dot);
      }

      const hL = document.createElement("div");
      hL.className = "ve-trim-handle left";
      const hR = document.createElement("div");
      hR.className = "ve-trim-handle right";
      el.appendChild(hL);
      el.appendChild(hR);

      // Right-click context menu on every clip
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        state.selectedClipId = clip.id;
        renderTimeline();
        renderInspector();
        openContextMenu(e.clientX, e.clientY);
      });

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

function openContextMenu(x, y) {
  const menu = $("veCtxMenu");
  menu.hidden = false;
  const mw = 196;
  const mh = 240;
  menu.style.left = `${Math.min(window.innerWidth - mw - 8, x)}px`;
  menu.style.top = `${Math.min(window.innerHeight - mh - 8, y)}px`;
}

function closeContextMenu() {
  $("veCtxMenu").hidden = true;
}

function bindClipTimelineInteractions(el, hL, hR, clip) {
  const startDrag = (mode, e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    closeContextMenu();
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

// === Split / Duplicate / Delete / Ripple / Keyframe ===
function addKeyframeToSelected() {
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip || clip.type === "audio") {
    showToast("키프레임을 추가할 영상·자막·스티커 클립을 선택하세요.");
    return;
  }
  const lt = Number(Math.max(0, Math.min(clip.duration, state.currentTime - clip.start)).toFixed(3));
  const cur = evaluateClipProps(clip, lt);
  clip.keyframes = clip.keyframes || [];
  const existing = clip.keyframes.find((k) => Math.abs(k.time - lt) < 0.05);
  if (existing) existing.props = { ...cur };
  else {
    clip.keyframes.push({ time: lt, props: { ...cur }, easing: "easeInOut" });
    clip.keyframes.sort((a, b) => a.time - b.time);
  }
  pushHistory();
  renderTimeline();
  renderInspector();
  showToast(`${lt.toFixed(2)}초 위치에 키프레임(◆)을 찍었습니다.`);
}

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

// === Tabbed Right Inspector (CapCut 2.0) ===
function renderInspector() {
  const body = $("inspBody");
  const tabsEl = $("inspTabs");
  const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) {
    $("inspTitle").textContent = "클립 속성";
    $("inspTypeBadge").textContent = "";
    tabsEl.hidden = true;
    body.innerHTML = `<div class="ve-empty-insp">타임라인에서 클립을 클릭하면<br>변형 · 키프레임 · 클립 애니메이션 · 원형/분할 마스크 · 크롭 · 속도 곡선 · 색보정 · AI 인물 누끼/모자이크 · 오디오 소음 제거를 세밀하게 조절할 수 있습니다.</div>`;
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

  tabsEl.hidden = clip.type === "audio";
  if (clip.type === "audio") state.activeInspTab = "color";
  document.querySelectorAll("#inspTabs .ve-itab").forEach((t) => {
    t.classList.toggle("is-active", t.dataset.itab === state.activeInspTab);
  });

  const localTime = Math.max(0, Math.min(clip.duration, state.currentTime - clip.start));
  const curProps = evaluateClipProps(clip, localTime);
  const tab = state.activeInspTab;
  let html = "";

  // TAB 1: 기본 (텍스트 + 변형 + 키프레임)
  if (tab === "basic" && isVisual) {
    if (clip.type === "text") {
      html += `
        <div class="ve-sec">
          <h3>자막 · 텍스트 스타일</h3>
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
          <label style="display:flex;align-items:center;gap:6px;font-size:0.78rem;margin:4px 0;"><input type="checkbox" id="inTextBg" ${clip.bgEnabled ? "checked" : ""}> 반투명 자막 배경 박스</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.78rem;margin:4px 0;"><input type="checkbox" id="inKaraoke" ${clip.karaoke ? "checked" : ""}> 단어별 강조 동적 자막 (쇼츠 스타일)</label>
          <button type="button" class="ve-btn ve-btn-sm" id="btnApplyAllSubs" style="width:100%;margin-top:6px;">모든 자막에 현재 스타일 일괄 적용</button>
        </div>
      `;
    }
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
    html += `
      <div class="ve-sec">
        <h3>변형 · 키프레임 <button type="button" class="ve-btn ve-btn-sm ve-btn-primary" id="btnAddKf">◆ 키프레임</button></h3>
        <div class="ve-slider"><label>크기 (화면 모서리 드래그 가능)</label><output id="inScaleVal">${Math.round(curProps.scale * 100)}%</output><input type="range" id="inScale" min="15" max="280" value="${Math.round(curProps.scale * 100)}"></div>
        <div class="ve-slider"><label>가로 위치 X</label><output id="inXVal">${Math.round(curProps.x * 100)}%</output><input type="range" id="inX" min="0" max="100" value="${Math.round(curProps.x * 100)}"></div>
        <div class="ve-slider"><label>세로 위치 Y</label><output id="inYVal">${Math.round(curProps.y * 100)}%</output><input type="range" id="inY" min="0" max="100" value="${Math.round(curProps.y * 100)}"></div>
        <div class="ve-slider"><label>회전 (상단 손잡이 드래그 가능)</label><output id="inRotVal">${Math.round(curProps.rotation)}°</output><input type="range" id="inRot" min="-180" max="180" value="${Math.round(curProps.rotation)}"></div>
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
        <div class="ve-kf-list">
          ${(clip.keyframes || [])
            .map(
              (k, i) =>
                `<span class="ve-kf-chip">◆ ${k.time.toFixed(2)}s <button type="button" data-kf-jump="${i}" style="background:none;border:0;color:#fff;padding:0 2px;">이동</button><button type="button" data-kf-del="${i}" style="background:none;border:0;color:#fca5a5;padding:0 2px;">✕</button></span>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  // TAB 2: 애니메이션 & 전환
  if (tab === "anim" && isVisual) {
    html += `
      <div class="ve-sec">
        <h3>클립 인 · 아웃 · 콤보 애니메이션</h3>
        ${
          clip.type === "text"
            ? `<label class="ve-field">등장 애니메이션<select id="inAnimIn">${TEXT_ANIMS.map((a) => `<option value="${a.id}" ${clip.animIn === a.id ? "selected" : ""}>${a.name}</option>`).join("")}</select></label>
               <label class="ve-field">퇴장 애니메이션<select id="inAnimOut">${TEXT_ANIMS.filter((a) => a.id !== "typewriter").map((a) => `<option value="${a.id}" ${clip.animOut === a.id ? "selected" : ""}>${a.name}</option>`).join("")}</select></label>`
            : `<label class="ve-field">인 (등장 모션)<select id="inClipAnimIn">${CLIP_ANIM_IN.map((a) => `<option value="${a.id}" ${clip.clipAnimIn === a.id ? "selected" : ""}>${a.name}</option>`).join("")}</select></label>
               <label class="ve-field">아웃 (퇴장 모션)<select id="inClipAnimOut">${CLIP_ANIM_OUT.map((a) => `<option value="${a.id}" ${clip.clipAnimOut === a.id ? "selected" : ""}>${a.name}</option>`).join("")}</select></label>
               <label class="ve-field">콤보 (전체 구간 움직임)<select id="inClipAnimCombo">${CLIP_ANIM_COMBO.map((a) => `<option value="${a.id}" ${clip.clipAnimCombo === a.id ? "selected" : ""}>${a.name}</option>`).join("")}</select></label>
               <div class="ve-slider"><label>애니메이션 길이</label><output id="inClipAnimDurVal">${(clip.clipAnimDur ?? 0.6).toFixed(1)}s</output><input type="range" id="inClipAnimDur" min="0.2" max="2.5" step="0.1" value="${clip.clipAnimDur ?? 0.6}"></div>`
        }
      </div>
    `;
    if (isMediaVisual || clip.type === "colorcard") {
      html += `
        <div class="ve-sec">
          <h3>앞 클립 연결 전환 (트랜지션)</h3>
          <div class="ve-grid-2">
            <label class="ve-field" style="margin:0;">전환 종류
              <select id="inTrans">${VIDEO_TRANSITIONS.map((t) => `<option value="${t.id}" ${clip.transitionIn === t.id ? "selected" : ""}>${t.name}</option>`).join("")}</select>
            </label>
            <label class="ve-field" style="margin:0;">전환 시간(초)
              <input type="number" id="inTransDur" min="0.2" max="2.5" step="0.1" value="${clip.transitionDur ?? 0.6}">
            </label>
          </div>
        </div>
      `;
    }
  }

  // TAB 3: 모양 마스크 & 4방향 크롭
  if (tab === "mask" && isVisual) {
    html += `
      <div class="ve-sec">
        <h3>모양 마스크 (PIP · 분할화면)</h3>
        <label class="ve-field">마스크 모양
          <select id="inMaskType">${VIDEO_MASKS.map((m) => `<option value="${m.id}" ${(clip.maskType || "none") === m.id ? "selected" : ""}>${m.name}</option>`).join("")}</select>
        </label>
        <div class="ve-slider"><label>마스크 크기</label><output id="inMaskSizeVal">${clip.maskSize ?? 78}%</output><input type="range" id="inMaskSize" min="15" max="120" value="${clip.maskSize ?? 78}"></div>
        <div class="ve-slider"><label>마스크 가로 위치</label><output id="inMaskXVal">${Math.round((clip.maskX ?? 0.5) * 100)}%</output><input type="range" id="inMaskX" min="5" max="95" value="${Math.round((clip.maskX ?? 0.5) * 100)}"></div>
        <div class="ve-slider"><label>마스크 세로 위치</label><output id="inMaskYVal">${Math.round((clip.maskY ?? 0.5) * 100)}%</output><input type="range" id="inMaskY" min="5" max="95" value="${Math.round((clip.maskY ?? 0.5) * 100)}"></div>
        <div class="ve-slider"><label>경계 부드럽게 (페더)</label><output id="inMaskFeatherVal">${clip.maskFeather ?? 0}px</output><input type="range" id="inMaskFeather" min="0" max="40" value="${clip.maskFeather ?? 0}"></div>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.78rem;"><input type="checkbox" id="inMaskInvert" ${clip.maskInvert ? "checked" : ""}> 마스크 영역 반전</label>
      </div>
    `;
    if (isMediaVisual) {
      html += `
        <div class="ve-sec">
          <h3>영상 · 사진 4방향 자르기 (크롭)</h3>
          <div class="ve-slider"><label>위쪽 자르기</label><output id="inCropTVal">${clip.cropTop || 0}%</output><input type="range" id="inCropT" min="0" max="45" value="${clip.cropTop || 0}"></div>
          <div class="ve-slider"><label>아래쪽 자르기</label><output id="inCropBVal">${clip.cropBottom || 0}%</output><input type="range" id="inCropB" min="0" max="45" value="${clip.cropBottom || 0}"></div>
          <div class="ve-slider"><label>왼쪽 자르기</label><output id="inCropLVal">${clip.cropLeft || 0}%</output><input type="range" id="inCropL" min="0" max="45" value="${clip.cropLeft || 0}"></div>
          <div class="ve-slider"><label>오른쪽 자르기</label><output id="inCropRVal">${clip.cropRight || 0}%</output><input type="range" id="inCropR" min="0" max="45" value="${clip.cropRight || 0}"></div>
        </div>
      `;
    }
  }

  // TAB 4: 색상 · AI · 속도 곡선 · 오디오
  if (tab === "color") {
    if (isMediaVisual) {
      html += `
        <div class="ve-sec">
          <h3>AI 인물 누끼 · 모자이크 · 크로마키</h3>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:6px;"><input type="checkbox" id="inAiCutout" ${clip.aiCutout ? "checked" : ""}> AI 인물 자동 누끼 (배경 투명 제거)</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:6px;"><input type="checkbox" id="inAiBgBlur" ${clip.aiBgBlur ? "checked" : ""}> AI 배경 흐림 (DSLR 아웃포커싱)</label>
          <div class="ve-slider" id="aiBgBlurSliderWrap" ${clip.aiBgBlur ? "" : "hidden"}><label>배경 흐림 강도</label><output id="inAiBgBlurVal">${clip.aiBgBlurStrength ?? 14}px</output><input type="range" id="inAiBgBlurStr" min="4" max="30" value="${clip.aiBgBlurStrength ?? 14}"></div>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:6px;"><input type="checkbox" id="inFaceMosaic" ${clip.faceMosaic ? "checked" : ""}> AI 얼굴 자동 모자이크 (초상권 보호)</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:6px;"><input type="checkbox" id="inBlurBg" ${clip.blurBg ? "checked" : ""}> 세로·가로 여백 블러 채우기</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:6px;"><input type="checkbox" id="inChroma" ${clip.chromaKey ? "checked" : ""}> 크로마키 (그린스크린 투명 제거)</label>
          <div id="chromaSubWrap" ${clip.chromaKey ? "" : "hidden"}>
            <label class="ve-field">제거할 배경색<input type="color" id="inChromaColor" value="${clip.chromaColor || "#00b140"}"></label>
            <div class="ve-slider"><label>유사도 범위</label><output id="inChromaSimVal">${clip.chromaSimilarity ?? 38}</output><input type="range" id="inChromaSim" min="10" max="90" value="${clip.chromaSimilarity ?? 38}"></div>
          </div>
        </div>
        <div class="ve-sec">
          <h3>정밀 색보정 (컬러 그레이딩)</h3>
          <div class="ve-slider"><label>노출</label><output id="inExpVal">${clip.exposure || 0}</output><input type="range" id="inExp" min="-50" max="50" value="${clip.exposure || 0}"></div>
          <div class="ve-slider"><label>밝기</label><output id="inBrVal">${clip.brightness || 0}</output><input type="range" id="inBr" min="-60" max="60" value="${clip.brightness || 0}"></div>
          <div class="ve-slider"><label>대비</label><output id="inCtVal">${clip.contrast || 0}</output><input type="range" id="inCt" min="-60" max="60" value="${clip.contrast || 0}"></div>
          <div class="ve-slider"><label>채도</label><output id="inStVal">${clip.saturate || 0}</output><input type="range" id="inSt" min="-100" max="100" value="${clip.saturate || 0}"></div>
          <div class="ve-slider"><label>색온도</label><output id="inTmpVal">${clip.temp || 0}</output><input type="range" id="inTmp" min="-50" max="50" value="${clip.temp || 0}"></div>
          <div class="ve-slider"><label>선명도 (샤픈)</label><output id="inShpVal">${clip.sharpen || 0}</output><input type="range" id="inShp" min="0" max="100" value="${clip.sharpen || 0}"></div>
          <div class="ve-slider"><label>필름 페이드</label><output id="inFadVal">${clip.fade || 0}</output><input type="range" id="inFad" min="0" max="80" value="${clip.fade || 0}"></div>
          <div class="ve-slider"><label>비네팅</label><output id="inVigVal">${clip.vignette || 0}</output><input type="range" id="inVig" min="0" max="100" value="${clip.vignette || 0}"></div>
        </div>
      `;
    }
    if (clip.type === "video") {
      html += `
        <div class="ve-sec">
          <h3>배속 · 속도 곡선 (스피드 램핑)</h3>
          <div class="ve-slider"><label>기본 배속</label><output id="inSpeedVal">${(clip.speed || 1).toFixed(2)}x</output><input type="range" id="inSpeed" min="25" max="400" step="25" value="${Math.round((clip.speed || 1) * 100)}"></div>
          <label class="ve-field">속도 곡선 프리셋
            <select id="inSpeedCurve">${SPEED_CURVES.map((s) => `<option value="${s.id}" ${(clip.speedCurve || "constant") === s.id ? "selected" : ""}>${s.name}</option>`).join("")}</select>
          </label>
        </div>
      `;
    }
    if (isAudible) {
      html += `
        <div class="ve-sec">
          <h3>오디오 볼륨 · 소음 정리 · 페이드</h3>
          <div class="ve-slider"><label>음량</label><output id="inVolVal">${Math.round((clip.volume ?? 1) * 100)}%</output><input type="range" id="inVol" min="0" max="200" value="${Math.round((clip.volume ?? 1) * 100)}"></div>
          <div class="ve-slider"><label>페이드 인 (초)</label><output id="inFadeInVal">${(clip.fadeIn || 0).toFixed(1)}s</output><input type="range" id="inFadeIn" min="0" max="4" step="0.1" value="${clip.fadeIn || 0}"></div>
          <div class="ve-slider"><label>페이드 아웃 (초)</label><output id="inFadeOutVal">${(clip.fadeOut || 0).toFixed(1)}s</output><input type="range" id="inFadeOut" min="0" max="4" step="0.1" value="${clip.fadeOut || 0}"></div>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;margin-bottom:6px;"><input type="checkbox" id="inVoiceEnhance" ${clip.voiceEnhance ? "checked" : ""}> 목소리 선명화 · 저음 잡음 제거</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.79rem;"><input type="checkbox" id="inClipMute" ${clip.muted ? "checked" : ""}> 이 클립 음소거</label>
        </div>
      `;
    }
  }

  body.innerHTML = html || `<div class="ve-empty-insp">이 클립 유형에서는 다른 탭의 속성을 이용하세요.</div>`;

  // Bind inspector inputs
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
  $("inAnimOut")?.addEventListener("change", (e) => {
    clip.animOut = e.target.value;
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
  $("inKaraoke")?.addEventListener("change", (e) => {
    clip.karaoke = e.target.checked;
    refresh(true);
  });
  $("btnApplyAllSubs")?.addEventListener("click", () => applyStyleToAllSubtitles(clip));

  $("inCardA")?.addEventListener("input", (e) => {
    clip.colorA = e.target.value;
    refresh(false);
  });
  $("inCardB")?.addEventListener("input", (e) => {
    clip.colorB = e.target.value;
    refresh(false);
  });

  $("inScale")?.addEventListener("input", (e) => {
    $("inScaleVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "scale", Number(e.target.value) / 100);
    requestPreviewRender();
  });
  $("inX")?.addEventListener("input", (e) => {
    $("inXVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "x", Number(e.target.value) / 100);
    requestPreviewRender();
  });
  $("inY")?.addEventListener("input", (e) => {
    $("inYVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "y", Number(e.target.value) / 100);
    requestPreviewRender();
  });
  $("inRot")?.addEventListener("input", (e) => {
    $("inRotVal").textContent = `${e.target.value}°`;
    updateClipAnimProp(clip, "rotation", Number(e.target.value));
    requestPreviewRender();
  });
  $("inOp")?.addEventListener("input", (e) => {
    $("inOpVal").textContent = `${e.target.value}%`;
    updateClipAnimProp(clip, "opacity", Number(e.target.value) / 100);
    requestPreviewRender();
  });

  $("btnAddKf")?.addEventListener("click", addKeyframeToSelected);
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

  // Animation tab bindings
  $("inClipAnimIn")?.addEventListener("change", (e) => {
    clip.clipAnimIn = e.target.value;
    refresh(true);
  });
  $("inClipAnimOut")?.addEventListener("change", (e) => {
    clip.clipAnimOut = e.target.value;
    refresh(true);
  });
  $("inClipAnimCombo")?.addEventListener("change", (e) => {
    clip.clipAnimCombo = e.target.value;
    refresh(true);
  });
  $("inClipAnimDur")?.addEventListener("input", (e) => {
    clip.clipAnimDur = Number(e.target.value);
    $("inClipAnimDurVal").textContent = `${clip.clipAnimDur.toFixed(1)}s`;
    requestPreviewRender();
  });
  $("inTrans")?.addEventListener("change", (e) => {
    clip.transitionIn = e.target.value;
    refresh(true);
  });
  $("inTransDur")?.addEventListener("change", (e) => {
    clip.transitionDur = Math.max(0.2, Math.min(2.5, Number(e.target.value) || 0.6));
    refresh(true);
  });

  // Mask & Crop bindings
  $("inMaskType")?.addEventListener("change", (e) => {
    clip.maskType = e.target.value;
    refresh(true);
  });
  $("inMaskSize")?.addEventListener("input", (e) => {
    clip.maskSize = Number(e.target.value);
    $("inMaskSizeVal").textContent = `${clip.maskSize}%`;
    requestPreviewRender();
  });
  $("inMaskX")?.addEventListener("input", (e) => {
    clip.maskX = Number(e.target.value) / 100;
    $("inMaskXVal").textContent = `${e.target.value}%`;
    requestPreviewRender();
  });
  $("inMaskY")?.addEventListener("input", (e) => {
    clip.maskY = Number(e.target.value) / 100;
    $("inMaskYVal").textContent = `${e.target.value}%`;
    requestPreviewRender();
  });
  $("inMaskFeather")?.addEventListener("input", (e) => {
    clip.maskFeather = Number(e.target.value);
    $("inMaskFeatherVal").textContent = `${clip.maskFeather}px`;
    requestPreviewRender();
  });
  $("inMaskInvert")?.addEventListener("change", (e) => {
    clip.maskInvert = e.target.checked;
    refresh(true);
  });

  const bindNum = (id, key, suffix = "") => {
    $(id)?.addEventListener("input", (e) => {
      clip[key] = Number(e.target.value);
      $(`${id}Val`).textContent = `${clip[key]}${suffix}`;
      requestPreviewRender();
    });
  };
  bindNum("inCropT", "cropTop", "%");
  bindNum("inCropB", "cropBottom", "%");
  bindNum("inCropL", "cropLeft", "%");
  bindNum("inCropR", "cropRight", "%");
  bindNum("inExp", "exposure");
  bindNum("inBr", "brightness");
  bindNum("inCt", "contrast");
  bindNum("inSt", "saturate");
  bindNum("inTmp", "temp");
  bindNum("inShp", "sharpen");
  bindNum("inFad", "fade");
  bindNum("inVig", "vignette");

  // AI & Chroma bindings
  $("inAiCutout")?.addEventListener("change", (e) => {
    clip.aiCutout = e.target.checked;
    if (clip.aiCutout) clip.aiBgBlur = false;
    refresh(true);
    renderInspector();
    if (clip.aiCutout) showToast("AI 인물 자동 누끼가 적용되었습니다.");
  });
  $("inAiBgBlur")?.addEventListener("change", (e) => {
    clip.aiBgBlur = e.target.checked;
    if (clip.aiBgBlur) clip.aiCutout = false;
    refresh(true);
    renderInspector();
    if (clip.aiBgBlur) showToast("AI 배경 흐림(아웃포커싱)이 적용되었습니다.");
  });
  $("inAiBgBlurStr")?.addEventListener("input", (e) => {
    clip.aiBgBlurStrength = Number(e.target.value);
    $("inAiBgBlurVal").textContent = `${clip.aiBgBlurStrength}px`;
    requestPreviewRender();
  });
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

  // Speed & Audio bindings
  $("inSpeed")?.addEventListener("input", (e) => {
    const oldSpeed = clip.speed || 1;
    const newSpeed = Number(e.target.value) / 100;
    clip.speed = newSpeed;
    clip.duration = Math.max(0.2, Number(((clip.duration * oldSpeed) / newSpeed).toFixed(3)));
    $("inSpeedVal").textContent = `${newSpeed.toFixed(2)}x`;
    refresh(false);
  });
  $("inSpeedCurve")?.addEventListener("change", (e) => {
    clip.speedCurve = e.target.value;
    refresh(true);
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
  $("inVoiceEnhance")?.addEventListener("change", (e) => {
    clip.voiceEnhance = e.target.checked;
    refresh(true);
    if (clip.voiceEnhance) showToast("목소리 선명화·저음 잡음 제거가 적용되었습니다.");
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
    const c = addTextClipFromPreset(TEXT_PRESETS[0], start, end - start, track.id);
    c.text = text;
    c.name = text.slice(0, 14);
    count++;
  }
  if (count > 0) showToast(`SRT 자막 ${count}개를 타임라인에 불러왔습니다.`);
  else showToast("유효한 SRT 자막 항목을 찾지 못했습니다.");
}

function exportSrtFile() {
  const texts = state.project.clips.filter((c) => c.type === "text").sort((a, b) => a.start - b.start);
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
  const tpWrap = $("textPresetList");
  for (const preset of TEXT_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-preset-item";
    b.innerHTML = `<span><strong>${preset.name}</strong><small>${preset.text}</small></span><span>+ 추가</span>`;
    b.addEventListener("click", () => {
      addTextClipFromPreset(preset);
      showToast(`'${preset.name}' 자막을 추가했습니다.`);
    });
    tpWrap.appendChild(b);
  }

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

  const qaGrid = $("veQuickAnimGrid");
  for (const anim of CLIP_ANIM_IN) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ve-btn ve-btn-sm";
    b.textContent = anim.name;
    b.addEventListener("click", () => {
      const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
      if (!clip || clip.type === "audio" || clip.type === "text") {
        showToast("클립 모션을 적용할 영상·이미지·스티커 클립을 선택하세요.");
        return;
      }
      clip.clipAnimIn = anim.id;
      pushHistory();
      renderInspector();
      requestPreviewRender();
      showToast(`'${anim.name}' 등장 모션을 적용했습니다.`);
    });
    qaGrid.appendChild(b);
  }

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

// === Auto-Restore Previous Workspace from IndexedDB ===
async function tryRestoreWorkspace() {
  const saved = await loadWorkspaceDB();
  if (!saved || !saved.project || !saved.project.clips?.length) return false;
  for (const item of saved.mediaEntries || []) {
    try {
      await importMediaBlob(item.blob, item.meta?.name || "복구 미디어", item.id, false);
    } catch {
      // skip corrupted blob
    }
  }
  state.project = saved.project;
  state.project.markers = state.project.markers || [];
  // Preload sticker images used in restored project
  for (const c of state.project.clips) {
    if (c.type === "sticker" && c.src && !stickerImages.has(c.src)) {
      loadStickerImage(c.src).then((im) => {
        stickerImages.set(c.src, im);
        requestPreviewRender();
      });
    }
  }
  $("projName").value = state.project.name || "복구된 프로젝트";
  $("projAspect").value = state.project.aspect || "16:9";
  $("autosavePill").textContent = "이전 작업 자동 복구됨";
  syncAspectCanvas();
  renderTimeline();
  renderInspector();
  await requestPreviewRender();
  return true;
}

// === Event Wiring & Init ===
async function init() {
  populateStaticLibraries();

  // Left asset tabs
  const switchAssetTab = (k) => {
    document.querySelectorAll(".ve-atab").forEach((t) => t.classList.toggle("is-active", t.dataset.atab === k));
    document.querySelectorAll(".ve-apane").forEach((p) => (p.hidden = p.dataset.apane !== k));
  };
  document.querySelectorAll(".ve-atab").forEach((tab) => {
    tab.addEventListener("click", () => switchAssetTab(tab.dataset.atab));
  });

  // Inspector sub-tabs
  document.querySelectorAll("#inspTabs .ve-itab").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.activeInspTab = tab.dataset.itab;
      renderInspector();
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
        const asset = await importMediaBlob(f, f.name);
        addMediaClipToTimeline(asset);
      } catch (err) {
        showToast(err.message);
      }
    }
  });
  fileIn.addEventListener("change", async (e) => {
    for (const f of e.target.files || []) {
      try {
        const asset = await importMediaBlob(f, f.name);
        addMediaClipToTimeline(asset);
      } catch (err) {
        showToast(err.message);
      }
    }
    e.target.value = "";
  });

  $("btnAddTitleCard").addEventListener("click", () => addColorCardClip());
  $("btnAddSamplePhotoClip").addEventListener("click", async () => {
    const asset = await importImageFromUrl("/static/workspace/photo/welfarego-garden-sample.jpg", "웰페어고 정원 일러스트.jpg");
    addMediaClipToTimeline(asset);
  });

  // Top bar
  $("projName").addEventListener("input", (e) => {
    state.project.name = e.target.value;
    scheduleAutoSave();
  });
  $("projAspect").addEventListener("change", (e) => {
    state.project.aspect = e.target.value;
    syncAspectCanvas();
    pushHistory();
    requestPreviewRender();
  });
  $("btnVeUndo").addEventListener("click", undo);
  $("btnVeRedo").addEventListener("click", redo);
  $("btnDemoProject").addEventListener("click", loadDemoProject);
  $("btnNewProject").addEventListener("click", async () => {
    stopPlayback();
    await clearWorkspaceDB();
    state.project = createEmptyProject();
    state.currentTime = 0;
    state.selectedClipId = null;
    $("projName").value = state.project.name;
    $("projAspect").value = "16:9";
    $("autosavePill").textContent = "새 프로젝트";
    syncAspectCanvas();
    state.history = [];
    state.historyIndex = -1;
    pushHistory();
    renderTimeline();
    renderInspector();
    requestPreviewRender();
    showToast("새 빈 프로젝트를 시작했습니다.");
  });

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
        state.project.markers = data.markers || [];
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

  // Timeline Pro Toolbar
  $("btnSplitClip").addEventListener("click", splitSelectedClip);
  $("btnDupClip").addEventListener("click", duplicateSelectedClip);
  $("btnExtractAudio").addEventListener("click", extractAudioFromSelectedClip);
  $("btnFreezeFrame").addEventListener("click", insertFreezeFrameAtPlayhead);
  $("btnDelClip").addEventListener("click", () => deleteSelectedClip(false));
  $("btnRippleDel").addEventListener("click", () => deleteSelectedClip(true));
  $("btnAddMarker").addEventListener("click", () => {
    state.project.markers = state.project.markers || [];
    state.project.markers.push({
      id: uid("mk"),
      time: Number(state.currentTime.toFixed(3)),
      label: `마커 ${state.project.markers.length + 1}`,
    });
    pushHistory();
    renderMarkers();
    showToast(`${state.currentTime.toFixed(2)}초 위치에 마커를 추가했습니다.`);
  });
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
    if (e.target.classList.contains("ve-marker-pin")) return;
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

  // Context Menu actions
  window.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#veCtxMenu")) closeContextMenu();
  });
  document.querySelectorAll("#veCtxMenu [data-ctx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.ctx;
      closeContextMenu();
      if (act === "split") splitSelectedClip();
      else if (act === "dup") duplicateSelectedClip();
      else if (act === "kf") addKeyframeToSelected();
      else if (act === "audio") extractAudioFromSelectedClip();
      else if (act === "freeze") insertFreezeFrameAtPlayhead();
      else if (act === "del") deleteSelectedClip(false);
      else if (act === "ripple") deleteSelectedClip(true);
    });
  });

  // AI Auto-Captions & SRT buttons
  $("btnAutoCaption").addEventListener("click", runAutoCaptionsFlow);
  $("btnAiAutoCaptionQuick").addEventListener("click", () => {
    switchAssetTab("text");
    runAutoCaptionsFlow();
  });
  $("btnImportSrt").addEventListener("click", () => $("fileImportSrt").click());
  $("fileImportSrt").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (f) importSrtText(await f.text());
    e.target.value = "";
  });
  $("btnExportSrt").addEventListener("click", exportSrtFile);

  // AI Quick Tool Buttons
  const toggleSelectedVisualFlag = (prop, label, clearOther = null) => {
    const clip = state.project.clips.find((c) => c.id === state.selectedClipId);
    if (!clip || !["video", "image"].includes(clip.type)) {
      showToast("영상 또는 사진 클립을 먼저 선택하세요.");
      return;
    }
    clip[prop] = !clip[prop];
    if (clip[prop] && clearOther) clip[clearOther] = false;
    state.activeInspTab = "color";
    pushHistory();
    renderInspector();
    requestPreviewRender();
    showToast(`${label} ${clip[prop] ? "켜짐" : "꺼짐"}`);
  };
  $("btnAiPersonCutoutClip").addEventListener("click", () =>
    toggleSelectedVisualFlag("aiCutout", "AI 영상 인물 자동 누끼", "aiBgBlur")
  );
  $("btnAiBgBlurClip").addEventListener("click", () =>
    toggleSelectedVisualFlag("aiBgBlur", "AI 배경 흐림(아웃포커싱)", "aiCutout")
  );
  $("btnAiFaceMosaicClip").addEventListener("click", () =>
    toggleSelectedVisualFlag("faceMosaic", "AI 얼굴 자동 모자이크")
  );
  $("btnAiChromaClip").addEventListener("click", () =>
    toggleSelectedVisualFlag("chromaKey", "크로마키(그린스크린)")
  );
  $("btnAiBlurBgClip").addEventListener("click", () =>
    toggleSelectedVisualFlag("blurBg", "스마트 블러 배경 채우기")
  );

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
    } else if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      $("btnAddMarker").click();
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
  const restored = await tryRestoreWorkspace();
  pushHistory();
  if (!restored) {
    renderTimeline();
    renderInspector();
    requestPreviewRender();
  }
}

init();
