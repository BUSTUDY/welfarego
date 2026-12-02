/**
 * 웰페어고 영상 편집기 — 워터마크 없는 MP4(H.264+AAC) · WebM(VP9+Opus) 내보내기 엔진
 * - 1순위: 브라우저 WebCodecs (VideoEncoder + AudioEncoder) + mp4-muxer(MIT) / webm-muxer(MIT)
 *   → 프레임 정확 렌더링 + OfflineAudioContext 멀티트랙 오디오 믹싱
 * - 2순위 자동 폴백: canvas.captureStream + MediaRecorder + Web Audio
 */

import { renderFrame, mapClipSourceTime } from "./compositor.js";

const VENDOR = "/static/workspace-vendor";

export function connectVoiceEnhanceChain(audioCtx, inputNode, outputNode, enabled) {
  if (!enabled) {
    inputNode.connect(outputNode);
    return;
  }
  // CapCut-style voice clarity / noise cleanup: 110Hz rumble cut + 3.2kHz voice boost + gentle compressor
  const hp = audioCtx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 110;
  hp.Q.value = 0.7;

  const presence = audioCtx.createBiquadFilter();
  presence.type = "peaking";
  presence.frequency.value = 3200;
  presence.gain.value = 4.2;
  presence.Q.value = 1.1;

  const comp = audioCtx.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.knee.value = 12;
  comp.ratio.value = 3.5;
  comp.attack.value = 0.008;
  comp.release.value = 0.16;

  inputNode.connect(hp).connect(presence).connect(comp).connect(outputNode);
}

function seekVideoElement(video, targetSec) {
  return new Promise((resolve) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetSec + 1;
    const clamped = Math.max(0, Math.min(dur - 0.01, targetSec));
    if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener("seeked", finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 450);
    video.addEventListener("seeked", finish, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

export async function mixProjectAudio(project, mediaMap, totalDuration, sampleRate = 48000) {
  const mutedTracks = new Set(project.tracks.filter((t) => t.muted).map((t) => t.id));
  const audibleClips = project.clips.filter((c) => {
    if (mutedTracks.has(c.trackId) || c.muted || (c.volume ?? 1) <= 0.001) return false;
    if (c.type !== "audio" && c.type !== "video") return false;
    const asset = mediaMap.get(c.mediaId);
    return Boolean(asset?.audioBuffer);
  });
  if (!audibleClips.length) return null;

  const length = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const offline = new OfflineAudioContext(2, length, sampleRate);

  for (const clip of audibleClips) {
    const asset = mediaMap.get(clip.mediaId);
    if (!asset?.audioBuffer) continue;
    const src = offline.createBufferSource();
    src.buffer = asset.audioBuffer;
    const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
    src.playbackRate.value = speed;

    const gain = offline.createGain();
    const vol = Math.max(0, Math.min(2, clip.volume ?? 1));
    const start = Math.max(0, clip.start);
    const dur = Math.max(0.05, clip.duration);
    const fadeIn = Math.min(clip.fadeIn || 0, dur * 0.45);
    const fadeOut = Math.min(clip.fadeOut || 0, dur * 0.45);

    if (fadeIn > 0.01) {
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(vol, start + fadeIn);
    } else {
      gain.gain.setValueAtTime(vol, start);
    }
    if (fadeOut > 0.01) {
      gain.gain.setValueAtTime(vol, Math.max(start + fadeIn, start + dur - fadeOut));
      gain.gain.linearRampToValueAtTime(0.0001, start + dur);
    }

    connectVoiceEnhanceChain(offline, src, gain, Boolean(clip.voiceEnhance));
    gain.connect(offline.destination);
    const trimOffset = Math.max(0, clip.trimStart || 0);
    const sourceDur = dur * speed;
    try {
      src.start(start, trimOffset, Math.min(sourceDur, Math.max(0.02, asset.audioBuffer.duration - trimOffset)));
    } catch {
      // Ignore clips trimmed past audio buffer end
    }
  }

  return offline.startRendering();
}

async function pickVideoCodec(format, width, height, fps, bitrate) {
  const candidates =
    format === "mp4"
      ? ["avc1.64002a", "avc1.640028", "avc1.4d002a", "avc1.42001f", "avc1.42e01e"]
      : ["vp09.00.10.08", "vp8"];

  for (const codec of candidates) {
    try {
      const cfg = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        ...(format === "mp4" ? { avc: { format: "avc" } } : {}),
      };
      const sup = await VideoEncoder.isConfigSupported(cfg);
      if (sup.supported) return cfg;
    } catch {
      // try next codec
    }
  }
  return null;
}

async function pickAudioCodec(format, sampleRate, channels) {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return null;
  const codec = format === "mp4" ? "mp4a.40.2" : "opus";
  try {
    const cfg = {
      codec,
      sampleRate,
      numberOfChannels: channels,
      bitrate: 128_000,
    };
    const sup = await AudioEncoder.isConfigSupported(cfg);
    if (sup.supported) return cfg;
  } catch {
    return null;
  }
  return null;
}

/**
 * WebCodecs + mp4-muxer / webm-muxer 기반 프레임 정확 내보내기
 */
async function exportWithWebCodecs({
  project,
  mediaMap,
  stickerImages,
  width,
  height,
  fps,
  bitrate,
  format,
  totalDuration,
  onProgress,
  signal,
}) {
  const evenW = Math.max(64, Math.round(width / 2) * 2);
  const evenH = Math.max(64, Math.round(height / 2) * 2);
  const vCfg = await pickVideoCodec(format, evenW, evenH, fps, bitrate);
  if (!vCfg) return null;

  onProgress(2, "멀티트랙 오디오를 믹싱하는 중...");
  const sampleRate = 48000;
  const mixedAudio = await mixProjectAudio(project, mediaMap, totalDuration, sampleRate);
  const aCfg = mixedAudio ? await pickAudioCodec(format, sampleRate, mixedAudio.numberOfChannels) : null;

  const muxMod =
    format === "mp4"
      ? await import(`${VENDOR}/mp4-muxer/build/mp4-muxer.mjs`)
      : await import(`${VENDOR}/webm-muxer/build/webm-muxer.mjs`);

  const target = new muxMod.ArrayBufferTarget();
  const muxer = new muxMod.Muxer({
    target,
    video: {
      codec: format === "mp4" ? "avc" : vCfg.codec.startsWith("vp09") ? "V_VP9" : "V_VP8",
      width: evenW,
      height: evenH,
      ...(format === "webm" ? { frameRate: fps } : {}),
    },
    ...(aCfg
      ? {
          audio: {
            codec: format === "mp4" ? "aac" : "A_OPUS",
            sampleRate: aCfg.sampleRate,
            numberOfChannels: aCfg.numberOfChannels,
          },
        }
      : {}),
    ...(format === "mp4" ? { fastStart: "in-memory" } : {}),
  });

  let encodeError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err;
    },
  });
  videoEncoder.configure(vCfg);

  let audioEncoder = null;
  if (aCfg && mixedAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err;
      },
    });
    audioEncoder.configure(aCfg);
  }

  // Pause any playing video elements before deterministic export stepping
  for (const asset of mediaMap.values()) {
    if (asset.type === "video" && asset.element) {
      asset.element.pause();
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = evenW;
  canvas.height = evenH;
  const ctx = canvas.getContext("2d");

  const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);

  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) {
      videoEncoder.close();
      audioEncoder?.close();
      throw new DOMException("내보내기가 취소되었습니다.", "AbortError");
    }
    if (encodeError) throw encodeError;

    const t = i / fps;
    // Seek every active video clip at time t
    const activeVideos = project.clips.filter(
      (c) => c.type === "video" && t >= c.start && t < c.start + c.duration
    );
    for (const c of activeVideos) {
      const asset = mediaMap.get(c.mediaId);
      if (asset?.element) {
        const srcTime = mapClipSourceTime(c, t - c.start);
        await seekVideoElement(asset.element, srcTime);
      }
    }

    await renderFrame({
      ctx,
      width: evenW,
      height: evenH,
      project,
      mediaMap,
      stickerImages,
      projectTime: t,
      exactSync: true,
    });

    const frame = new VideoFrame(canvas, {
      timestamp: i * frameDurationUs,
      duration: frameDurationUs,
    });
    videoEncoder.encode(frame, { keyFrame: i % Math.round(fps * 2) === 0 });
    frame.close();

    // Prevent encoder queue backpressure
    while (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 8));
    }

    const pct = Math.min(90, Math.round(4 + ((i + 1) / totalFrames) * 86));
    if (i % 3 === 0 || i === totalFrames - 1) {
      onProgress(pct, `영상 프레임 인코딩 중... (${i + 1} / ${totalFrames})`);
    }
  }

  if (audioEncoder && mixedAudio) {
    onProgress(92, "오디오 트랙 인코딩 중...");
    const numCh = mixedAudio.numberOfChannels;
    const totalSamples = mixedAudio.length;
    const chunkSamples = 4096;
    const channels = [];
    for (let c = 0; c < numCh; c++) channels.push(mixedAudio.getChannelData(c));

    for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
      if (signal?.aborted) throw new DOMException("내보내기가 취소되었습니다.", "AbortError");
      const count = Math.min(chunkSamples, totalSamples - offset);
      const planar = new Float32Array(count * numCh);
      for (let c = 0; c < numCh; c++) {
        planar.set(channels[c].subarray(offset, offset + count), c * count);
      }
      const ad = new AudioData({
        format: "f32-planar",
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: numCh,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(ad);
      ad.close();
      while (audioEncoder.encodeQueueSize > 16) {
        await new Promise((r) => setTimeout(r, 4));
      }
    }
    await audioEncoder.flush();
    audioEncoder.close();
  }

  onProgress(97, "최종 파일 패키징 중...");
  await videoEncoder.flush();
  videoEncoder.close();
  muxer.finalize();

  const mime = format === "mp4" ? "video/mp4" : "video/webm";
  const ext = format === "mp4" ? "mp4" : "webm";
  onProgress(100, "완료되었습니다!");
  return { blob: new Blob([target.buffer], { type: mime }), mime, ext };
}

/**
 * 폴백: MediaRecorder 실시간 캡처 내보내기
 */
async function exportWithMediaRecorder({
  project,
  mediaMap,
  stickerImages,
  width,
  height,
  fps,
  bitrate,
  totalDuration,
  onProgress,
  signal,
}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const stream = canvas.captureStream(fps);
  let audioCtx = null;
  const mixed = await mixProjectAudio(project, mediaMap, totalDuration, 44100);
  if (mixed) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const src = audioCtx.createBufferSource();
    src.buffer = mixed;
    src.connect(dest);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    src.start(0);
  }

  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
    ? "video/webm;codecs=vp9,opus"
    : "video/webm";
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const donePromise = new Promise((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(200);

  const startMs = performance.now();
  while (true) {
    if (signal?.aborted) {
      recorder.stop();
      audioCtx?.close();
      throw new DOMException("내보내기가 취소되었습니다.", "AbortError");
    }
    const elapsed = (performance.now() - startMs) / 1000;
    if (elapsed >= totalDuration) break;

    const activeVideos = project.clips.filter(
      (c) => c.type === "video" && elapsed >= c.start && elapsed < c.start + c.duration
    );
    for (const c of activeVideos) {
      const asset = mediaMap.get(c.mediaId);
      if (asset?.element) {
        const srcTime = (c.trimStart || 0) + (elapsed - c.start) * (c.speed || 1);
        await seekVideoElement(asset.element, srcTime);
      }
    }

    await renderFrame({
      ctx,
      width,
      height,
      project,
      mediaMap,
      stickerImages,
      projectTime: elapsed,
      exactSync: false,
    });
    onProgress(Math.min(98, Math.round((elapsed / totalDuration) * 98)), "실시간 녹화 방식으로 내보내는 중...");
    await new Promise((r) => setTimeout(r, Math.max(10, Math.round(1000 / fps))));
  }

  recorder.stop();
  await donePromise;
  audioCtx?.close();
  onProgress(100, "완료되었습니다!");
  return { blob: new Blob(chunks, { type: "video/webm" }), mime: "video/webm", ext: "webm" };
}

export async function exportProjectVideo(opts) {
  if (typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined") {
    try {
      const res = await exportWithWebCodecs(opts);
      if (res) return res;
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      console.warn("WebCodecs 내보내기 폴백 전환:", err);
    }
  }
  return exportWithMediaRecorder(opts);
}
