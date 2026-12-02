/**
 * 웰페어고 영상 편집기 — 100% 브라우저 로컬 AI 한국어 자동 자막 생성기
 * - @huggingface/transformers (Apache-2.0) + OpenAI Whisper ONNX (Xenova/whisper-tiny · whisper-base, Apache-2.0 / MIT)
 * - 오디오가 외부 서버로 전송되지 않으며, 첫 실행 시 브라우저 캐시에 모델이 저장되어 이후 빠르게 동작합니다.
 */

const TRANSFORMERS_CDNS = [
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js",
  "https://unpkg.com/@huggingface/transformers@4.3.2/dist/transformers.min.js",
];

const pipelineCache = new Map();

async function importTransformers() {
  let lastErr = null;
  for (const url of TRANSFORMERS_CDNS) {
    try {
      return await import(url);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Transformers.js 음성 인식 엔진을 불러오지 못했습니다.");
}

async function getWhisperPipeline(modelId, onProgress = () => {}) {
  if (pipelineCache.has(modelId)) return pipelineCache.get(modelId);
  onProgress(5, "브라우저 AI 음성 인식 엔진을 초기화하는 중...");
  const tf = await importTransformers();
  tf.env.allowLocalModels = false;
  tf.env.useBrowserCache = true;
  if (tf.env.backends?.onnx?.wasm) {
    tf.env.backends.onnx.wasm.numThreads = 1;
  }

  const fileProgress = new Map();
  const pipe = await tf.pipeline("automatic-speech-recognition", modelId, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (info) => {
      if (info.status === "progress" && info.file) {
        fileProgress.set(info.file, info.progress || 0);
        const vals = [...fileProgress.values()];
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        onProgress(Math.min(72, Math.round(8 + avg * 0.62)), `한국어 AI 모델 불러오는 중... (${Math.round(avg)}%)`);
      } else if (info.status === "ready") {
        onProgress(75, "AI 음성 인식 모델 준비 완료!");
      }
    },
  });
  pipelineCache.set(modelId, pipe);
  return pipe;
}

/**
 * AudioBuffer를 Whisper 입력 규격(16kHz 모노 Float32Array)으로 변환한다.
 */
export async function resampleTo16kMono(audioBuffer) {
  const targetRate = 16000;
  const targetLen = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
  const offline = new OfflineAudioContext(1, targetLen, targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * 긴 문장 자막을 캡컷 스타일의 읽기 편한 한국어 1~2줄 단위(최대 약 20자)로 자동 분할한다.
 */
function splitLongCaptionChunk(text, start, end) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= 22 || end - start < 1.4) {
    return [{ text: clean, start, end }];
  }
  const words = clean.split(" ");
  const pieces = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > 20) {
      pieces.push(cur);
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) pieces.push(cur);

  const totalChars = pieces.reduce((acc, p) => acc + p.length, 0) || 1;
  const span = Math.max(0.4, end - start);
  let cursor = start;
  return pieces.map((p, idx) => {
    const dur = idx === pieces.length - 1 ? Math.max(0.3, end - cursor) : Math.max(0.35, (p.length / totalChars) * span);
    const seg = { text: p, start: Number(cursor.toFixed(3)), end: Number((cursor + dur).toFixed(3)) };
    cursor += dur;
    return seg;
  });
}

/**
 * 오디오 버퍼에서 타임스탬프가 포함된 한국어 자막 세그먼트를 생성한다.
 * @param {AudioBuffer} audioBuffer
 * @param {{ model?: 'tiny'|'base', language?: string, offsetSec?: number, onProgress?: (pct:number, msg:string)=>void }} opts
 */
export async function generateAutoCaptionsAI(audioBuffer, opts = {}) {
  const modelKey = opts.model === "base" ? "Xenova/whisper-base" : "Xenova/whisper-tiny";
  const language = opts.language || "korean";
  const offsetSec = opts.offsetSec || 0;
  const onProgress = opts.onProgress || (() => {});

  const asr = await getWhisperPipeline(modelKey, onProgress);
  onProgress(78, "오디오를 16kHz 음성 신호로 변환 중...");
  const mono16k = await resampleTo16kMono(audioBuffer);

  // Silent track check (prevents Whisper hallucination on pure silence)
  let energySum = 0;
  for (let i = 0; i < mono16k.length; i += 4) energySum += mono16k[i] * mono16k[i];
  const rms = Math.sqrt(energySum / Math.max(1, mono16k.length / 4));
  if (rms < 0.0025) {
    throw new Error("인식할 음성 소리가 너무 작거나 무음 구간입니다. 목소리가 담긴 영상·오디오를 선택해 주세요.");
  }

  onProgress(84, "AI가 음성을 분석해 한국어 자막을 생성하는 중...");
  const result = await asr(mono16k, {
    language,
    task: "transcribe",
    return_timestamps: true,
    chunk_length_s: 28,
    stride_length_s: 5,
    no_repeat_ngram_size: 3,
    condition_on_prev_tokens: false,
  });

  onProgress(96, "자막 타임코드를 정리하는 중...");
  const rawChunks = Array.isArray(result?.chunks) && result.chunks.length
    ? result.chunks
    : result?.text?.trim()
      ? [{ text: result.text.trim(), timestamp: [0, audioBuffer.duration] }]
      : [];

  const captions = [];
  for (const ch of rawChunks) {
    const txt = (ch.text || "").trim();
    if (!txt) continue;
    // Drop classic Whisper non-speech hallucination loops
    if (/(.{2,14})\s*\1\s*\1/.test(txt)) continue;
    const t0 = (ch.timestamp?.[0] ?? 0) + offsetSec;
    const t1Raw = ch.timestamp?.[1];
    const t1 = (t1Raw != null ? t1Raw : Math.min(audioBuffer.duration, (ch.timestamp?.[0] ?? 0) + 2.5)) + offsetSec;
    if (t1 <= t0 + 0.08) continue;
    captions.push(...splitLongCaptionChunk(txt, t0, t1));
  }

  onProgress(100, `총 ${captions.length}개의 한국어 자막을 생성했습니다!`);
  return captions;
}
