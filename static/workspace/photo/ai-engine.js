/**
 * 웰페어고 브라우저 AI 비전 엔진 (100% 상업적 이용 가능 오픈소스 · 서버 전송 없음)
 * - OpenCV YuNet (MIT) + onnxruntime-web (MIT): 정밀 다중·원거리·측면·마스크 얼굴 인식
 * - @mediapipe/tasks-vision (Apache-2.0): FaceLandmarker(478), ImageSegmenter, FaceDetector(보조)
 * - onnxruntime-web (MIT): MODNet(Apache-2.0), U2NetP(Apache-2.0)
 */

const VENDOR_BASE = "/static/workspace-vendor";

let ortPromise = null;
let mpPromise = null;
let visionFilesetPromise = null;
let yunetSessionPromise = null;
let faceDetectorPromise = null;
let faceLandmarkerPromise = null;
let selfieSegmenterPromise = null;
let u2netSessionPromise = null;
let modnetSessionPromise = null;

async function getOrt() {
  if (!ortPromise) {
    ortPromise = import(`${VENDOR_BASE}/onnxruntime-web/dist/ort.wasm.min.mjs`).then((ort) => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = `${VENDOR_BASE}/onnxruntime-web/dist/`;
      return ort;
    });
  }
  return ortPromise;
}

async function getYunetSession() {
  if (!yunetSessionPromise) {
    yunetSessionPromise = getOrt().then((ort) =>
      ort.InferenceSession.create(`${VENDOR_BASE}/ai-models/face_detection_yunet_2023mar.onnx`, {
        executionProviders: ["wasm"],
      })
    );
  }
  return yunetSessionPromise;
}

async function getMediaPipe() {
  if (!mpPromise) {
    mpPromise = import(`${VENDOR_BASE}/mediapipe-vision/vision_bundle.mjs`);
  }
  return mpPromise;
}

async function getVisionFileset() {
  if (!visionFilesetPromise) {
    visionFilesetPromise = getMediaPipe().then((mp) =>
      mp.FilesetResolver.forVisionTasks(`${VENDOR_BASE}/mediapipe-vision/wasm`)
    );
  }
  return visionFilesetPromise;
}

async function getFaceDetector() {
  if (!faceDetectorPromise) {
    faceDetectorPromise = Promise.all([getMediaPipe(), getVisionFileset()]).then(([mp, vision]) =>
      mp.FaceDetector.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${VENDOR_BASE}/mediapipe-vision/models/blaze_face_short_range.tflite`,
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.56,
      })
    );
  }
  return faceDetectorPromise;
}

async function getFaceLandmarker() {
  if (!faceLandmarkerPromise) {
    faceLandmarkerPromise = Promise.all([getMediaPipe(), getVisionFileset()]).then(([mp, vision]) =>
      mp.FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${VENDOR_BASE}/mediapipe-vision/models/face_landmarker.task`,
        },
        runningMode: "IMAGE",
        numFaces: 4,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
      })
    );
  }
  return faceLandmarkerPromise;
}

async function getSelfieSegmenter() {
  if (!selfieSegmenterPromise) {
    selfieSegmenterPromise = Promise.all([getMediaPipe(), getVisionFileset()]).then(([mp, vision]) =>
      mp.ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${VENDOR_BASE}/mediapipe-vision/models/selfie_segmenter.tflite`,
        },
        runningMode: "IMAGE",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      })
    );
  }
  return selfieSegmenterPromise;
}

async function getU2NetSession() {
  if (!u2netSessionPromise) {
    u2netSessionPromise = getOrt().then((ort) =>
      ort.InferenceSession.create(`${VENDOR_BASE}/ai-models/u2netp.onnx`, {
        executionProviders: ["wasm"],
      })
    );
  }
  return u2netSessionPromise;
}

async function getModnetSession() {
  if (!modnetSessionPromise) {
    modnetSessionPromise = getOrt().then((ort) =>
      ort.InferenceSession.create(`${VENDOR_BASE}/ai-models/modnet_quantized.onnx`, {
        executionProviders: ["wasm"],
      })
    );
  }
  return modnetSessionPromise;
}

function resizeAlphaFloatToCanvas(alphaFloat, mw, mh, targetW, targetH) {
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = mw;
  maskCanvas.height = mh;
  const mctx = maskCanvas.getContext("2d");
  const img = mctx.createImageData(mw, mh);
  for (let i = 0; i < mw * mh; i++) {
    const v = Math.max(0, Math.min(255, Math.round(alphaFloat[i] * 255)));
    const p = i * 4;
    img.data[p] = 255;
    img.data[p + 1] = 255;
    img.data[p + 2] = 255;
    img.data[p + 3] = v;
  }
  mctx.putImageData(img, 0, 0);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const octx = outCanvas.getContext("2d");
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(maskCanvas, 0, 0, targetW, targetH);
  const outData = octx.getImageData(0, 0, targetW, targetH).data;
  const alpha = new Uint8ClampedArray(targetW * targetH);
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = outData[i * 4 + 3];
  }
  return alpha;
}

/**
 * 원클릭 AI 배경 투명화 (PNG 누끼)
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {'modnet'|'u2net'|'selfie'} mode
 * @param {(msg: string) => void} onProgress
 * @returns {Promise<Uint8ClampedArray>} alpha mask [0..255] of size width*height
 */
export async function removeBackgroundAI(sourceCanvas, mode = "modnet", onProgress = () => {}) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  if (mode === "selfie") {
    onProgress("초고속 AI 인물 분리 모델을 불러오는 중...");
    const segmenter = await getSelfieSegmenter();
    onProgress("인물 영역을 정밀 분석하고 있습니다...");
    const res = segmenter.segment(sourceCanvas);
    const masks = res.confidenceMasks;
    if (!masks || masks.length === 0) {
      throw new Error("배경 분리 마스크를 생성하지 못했습니다.");
    }
    // selfie_segmenter outputs confidence mask for person (index 0 or 1 depending on model)
    const maskObj = masks.length > 1 ? masks[1] : masks[0];
    const mw = maskObj.width;
    const mh = maskObj.height;
    const raw = maskObj.getAsFloat32Array();
    const copy = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      // Gentle S-curve to clean faint haze while preserving soft edges
      const v = raw[i];
      copy[i] = v < 0.08 ? 0 : v > 0.92 ? 1 : (v - 0.08) / 0.84;
    }
    masks.forEach((m) => m.close?.());
    res.close?.();
    return resizeAlphaFloatToCanvas(copy, mw, mh, w, h);
  }

  const ort = await getOrt();

  if (mode === "u2net") {
    onProgress("사물·인물 통합 AI(U²-Net) 모델을 불러오는 중...");
    const session = await getU2NetSession();
    onProgress("피사체 윤곽을 AI로 분석하고 있습니다...");
    const size = 320;
    const tmp = document.createElement("canvas");
    tmp.width = size;
    tmp.height = size;
    const tctx = tmp.getContext("2d");
    tctx.drawImage(sourceCanvas, 0, 0, size, size);
    const rgba = tctx.getImageData(0, 0, size, size).data;

    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    const hw = size * size;
    const input = new Float32Array(3 * hw);
    for (let i = 0; i < hw; i++) {
      const p = i * 4;
      input[i] = (rgba[p] / 255 - mean[0]) / std[0];
      input[hw + i] = (rgba[p + 1] / 255 - mean[1]) / std[1];
      input[2 * hw + i] = (rgba[p + 2] / 255 - mean[2]) / std[2];
    }

    const tensor = new ort.Tensor("float32", input, [1, 3, size, size]);
    const out = await session.run({ [session.inputNames[0]]: tensor });
    const d0 = out[session.outputNames[0]].data;

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < d0.length; i++) {
      if (d0[i] < min) min = d0[i];
      if (d0[i] > max) max = d0[i];
    }
    const span = max - min || 1;
    const norm = new Float32Array(hw);
    for (let i = 0; i < hw; i++) {
      const v = (d0[i] - min) / span;
      // Clean residual background noise softly
      norm[i] = v < 0.08 ? 0 : v > 0.88 ? 1 : (v - 0.08) / 0.8;
    }
    return resizeAlphaFloatToCanvas(norm, size, size, w, h);
  }

  // Default: MODNet high-precision portrait matting (Apache-2.0)
  onProgress("인물 정밀 누끼 AI(MODNet) 모델을 불러오는 중...");
  const session = await getModnetSession();
  onProgress("머리카락과 윤곽선을 정밀하게 분리하는 중...");

  const refSize = 512;
  let rw, rh;
  if (Math.min(w, h) >= refSize || Math.max(w, h) > 640) {
    if (w >= h) {
      rh = refSize;
      rw = Math.round((w / h) * refSize);
    } else {
      rw = refSize;
      rh = Math.round((h / w) * refSize);
    }
  } else {
    rw = w;
    rh = h;
  }
  rw = Math.max(32, Math.min(768, Math.round(rw / 32) * 32));
  rh = Math.max(32, Math.min(768, Math.round(rh / 32) * 32));

  const tmp = document.createElement("canvas");
  tmp.width = rw;
  tmp.height = rh;
  const tctx = tmp.getContext("2d");
  tctx.drawImage(sourceCanvas, 0, 0, rw, rh);
  const rgba = tctx.getImageData(0, 0, rw, rh).data;

  const hw = rw * rh;
  const input = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    input[i] = (rgba[p] / 255 - 0.5) / 0.5;
    input[hw + i] = (rgba[p + 1] / 255 - 0.5) / 0.5;
    input[2 * hw + i] = (rgba[p + 2] / 255 - 0.5) / 0.5;
  }

  const tensor = new ort.Tensor("float32", input, [1, 3, rh, rw]);
  const out = await session.run({ [session.inputNames[0]]: tensor });
  const matte = out[session.outputNames[0]].data;
  const cleaned = new Float32Array(hw);
  for (let i = 0; i < hw; i++) {
    const v = matte[i];
    cleaned[i] = v < 0.04 ? 0 : v > 0.96 ? 1 : (v - 0.04) / 0.92;
  }
  return resizeAlphaFloatToCanvas(cleaned, rw, rh, w, h);
}

/**
 * 알파 마스크 경계 확장/축소 및 부드럽게(페더) 후처리
 */
export function refineAlphaMask(baseAlpha, width, height, { feather = 0, expand = 0 } = {}) {
  let mask = new Uint8ClampedArray(baseAlpha);

  if (expand !== 0) {
    const steps = Math.min(8, Math.abs(Math.round(expand)));
    const dilate = expand > 0;
    let src = mask;
    let dst = new Uint8ClampedArray(mask.length);
    for (let s = 0; s < steps; s++) {
      for (let y = 0; y < height; y++) {
        const y0 = Math.max(0, y - 1);
        const y1 = Math.min(height - 1, y + 1);
        for (let x = 0; x < width; x++) {
          const x0 = Math.max(0, x - 1);
          const x1 = Math.min(width - 1, x + 1);
          let best = dilate ? 0 : 255;
          for (let yy = y0; yy <= y1; yy++) {
            const row = yy * width;
            for (let xx = x0; xx <= x1; xx++) {
              const v = src[row + xx];
              if (dilate ? v > best : v < best) best = v;
            }
          }
          dst[y * width + x] = best;
        }
      }
      const tmp = src;
      src = dst;
      dst = tmp;
    }
    mask = src;
  }

  if (feather > 0) {
    const r = Math.min(12, Math.round(feather));
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(width, height);
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      img.data[p] = 255;
      img.data[p + 1] = 255;
      img.data[p + 2] = 255;
      img.data[p + 3] = mask[i];
    }
    ctx.putImageData(img, 0, 0);

    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const octx = out.getContext("2d");
    octx.filter = `blur(${r}px)`;
    octx.drawImage(c, 0, 0);
    const blurred = octx.getImageData(0, 0, width, height).data;
    for (let i = 0; i < mask.length; i++) {
      mask[i] = blurred[i * 4 + 3];
    }
  }

  return mask;
}

function boxIoU(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

function boxContainment(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const minArea = Math.min(a.w * a.h, b.w * b.h);
  return minArea > 0 ? inter / minArea : 0;
}

const YUNET_SIZE = 640;
const YUNET_STRIDES = [8, 16, 32];
let yunetCanvas = null;
let yunetInputBuf = null;

function isValidYuNetFace(box, kps, score, tileW, tileH) {
  if (box.w < 10 || box.h < 10) return false;
  const ratio = box.w / box.h;
  if (ratio < 0.42 || ratio > 2.15) return false;
  // Reject implausibly huge full-frame boxes unless confidence is very high (close-up selfie)
  const areaRatio = (box.w * box.h) / Math.max(1, tileW * tileH);
  if (areaRatio > 0.78 && score < 0.82) return false;

  // Validate 5 facial keypoints (rightEye, leftEye, nose, rightMouth, leftMouth)
  if (kps && kps.length === 5) {
    const margin = Math.max(box.w, box.h) * 0.25;
    let inside = 0;
    for (const [kx, ky] of kps) {
      if (
        kx >= box.x - margin &&
        kx <= box.x + box.w + margin &&
        ky >= box.y - margin &&
        ky <= box.y + box.h + margin
      ) {
        inside += 1;
      }
    }
    if (inside < 4) return false;

    // For moderate-confidence detections, verify basic vertical facial anatomy (eyes above mouth)
    if (score < 0.72) {
      const eyeMidY = (kps[0][1] + kps[1][1]) * 0.5;
      const mouthMidY = (kps[3][1] + kps[4][1]) * 0.5;
      if (mouthMidY < eyeMidY - box.h * 0.08) return false;
    }
  }
  return true;
}

function nmsFaces(candidates, iouThreshold = 0.32, containThreshold = 0.68) {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const kept = [];
  for (const cand of sorted) {
    const dup = kept.some(
      (k) => boxIoU(k.box, cand.box) > iouThreshold || boxContainment(k.box, cand.box) > containThreshold
    );
    if (!dup) kept.push(cand);
  }
  return kept;
}

/**
 * OpenCV YuNet ONNX (MIT) 단일 캔버스 추론 (640×640 레터박스, BGR float32)
 */
async function runYuNetOnCanvas(canvas, scoreThreshold = 0.5) {
  const [ort, session] = await Promise.all([getOrt(), getYunetSession()]);
  const cw = canvas.width;
  const ch = canvas.height;
  if (cw < 8 || ch < 8) return [];

  const scale = YUNET_SIZE / Math.max(cw, ch);
  const inW = Math.max(1, Math.round(cw * scale));
  const inH = Math.max(1, Math.round(ch * scale));

  if (!yunetCanvas) {
    yunetCanvas = document.createElement("canvas");
    yunetCanvas.width = YUNET_SIZE;
    yunetCanvas.height = YUNET_SIZE;
  }
  const tctx = yunetCanvas.getContext("2d", { willReadFrequently: true });
  tctx.fillStyle = "#000000";
  tctx.fillRect(0, 0, YUNET_SIZE, YUNET_SIZE);
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = "high";
  tctx.drawImage(canvas, 0, 0, cw, ch, 0, 0, inW, inH);

  const rgba = tctx.getImageData(0, 0, YUNET_SIZE, YUNET_SIZE).data;
  const hw = YUNET_SIZE * YUNET_SIZE;
  if (!yunetInputBuf) yunetInputBuf = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    // OpenCV YuNet expects BGR channel order in [0..255]
    yunetInputBuf[i] = rgba[p + 2];
    yunetInputBuf[hw + i] = rgba[p + 1];
    yunetInputBuf[2 * hw + i] = rgba[p];
  }

  const tensor = new ort.Tensor("float32", yunetInputBuf, [1, 3, YUNET_SIZE, YUNET_SIZE]);
  const out = await session.run({ [session.inputNames[0]]: tensor });

  const raw = [];
  for (const s of YUNET_STRIDES) {
    const cols = YUNET_SIZE / s;
    const rows = YUNET_SIZE / s;
    const cls = out[`cls_${s}`].data;
    const obj = out[`obj_${s}`].data;
    const bbox = out[`bbox_${s}`].data;
    const kpsData = out[`kps_${s}`].data;

    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const idx = r * cols + col;
        const cs = cls[idx] < 0 ? 0 : cls[idx] > 1 ? 1 : cls[idx];
        const os = obj[idx] < 0 ? 0 : obj[idx] > 1 ? 1 : obj[idx];
        const score = Math.sqrt(cs * os);
        if (score < scoreThreshold) continue;

        const cx = (col + bbox[idx * 4 + 0]) * s;
        const cy = (r + bbox[idx * 4 + 1]) * s;
        const bw = Math.exp(bbox[idx * 4 + 2]) * s;
        const bh = Math.exp(bbox[idx * 4 + 3]) * s;

        // Ignore detections centered in the zero-padded border area
        if (cx > inW + 4 || cy > inH + 4) continue;

        const rawX = (cx - bw * 0.5) / scale;
        const rawY = (cy - bh * 0.5) / scale;
        const rawW = bw / scale;
        const rawH = bh / scale;

        const x1 = Math.max(0, rawX);
        const y1 = Math.max(0, rawY);
        const x2 = Math.min(cw, rawX + rawW);
        const y2 = Math.min(ch, rawY + rawH);
        const box = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };

        const kps = [];
        for (let k = 0; k < 5; k++) {
          kps.push([
            ((kpsData[idx * 10 + 2 * k] + col) * s) / scale,
            ((kpsData[idx * 10 + 2 * k + 1] + r) * s) / scale,
          ]);
        }

        if (!isValidYuNetFace(box, kps, score, cw, ch)) continue;
        raw.push({ box, kps, score });
      }
    }
  }

  return nmsFaces(raw, 0.32, 0.68);
}

/**
 * AI 얼굴 인식 + 478 랜드마크 통합 분석
 * - 1차: OpenCV YuNet (MIT) 640×640 전체 스캔 + 고해상도 중첩 타일 스캔으로 원거리·고개 숙임·옆모습·마스크 얼굴까지 정밀 검출 (포스터·가구 등 오인식 제거)
 * - 2차: 인식된 얼굴 영역에 한해 MediaPipe FaceLandmarker(Apache-2.0)로 478개 정밀 랜드마크 추출 (동안·주름 보정용)
 */
export async function detectFacesAndLandmarks(sourceCanvas, onProgress = () => {}, options = {}) {
  const sensitivity = options.sensitivity || "standard";
  const includeLandmarks = options.includeLandmarks !== false;
  const thresholds =
    sensitivity === "high"
      ? { full: 0.42, tile: 0.5 }
      : sensitivity === "strict"
        ? { full: 0.62, tile: 0.68 }
        : { full: 0.5, tile: 0.58 };

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const allCandidates = [];

  let usedYuNet = false;
  try {
    onProgress("고정밀 AI 얼굴 인식 모델(YuNet)을 준비 중...");
    await getYunetSession();
    usedYuNet = true;

    onProgress("사진 속 사람 얼굴을 정밀하게 찾는 중...");
    const fullDets = await runYuNetOnCanvas(sourceCanvas, thresholds.full);
    for (const d of fullDets) {
      allCandidates.push(d);
    }

    // Pass 2: High-res overlapping tiles for large / group photos so small distant faces are caught
    if (Math.max(w, h) >= 840) {
      const cols = w >= 840 ? 2 : 1;
      const rows = h >= 840 ? 2 : 1;
      const tileW = cols === 2 ? Math.round(w * 0.58) : w;
      const tileH = rows === 2 ? Math.round(h * 0.58) : h;
      const xs = cols === 2 ? [0, w - tileW] : [0];
      const ys = rows === 2 ? [0, h - tileH] : [0];

      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = tileW;
      tileCanvas.height = tileH;
      const tctx = tileCanvas.getContext("2d");

      for (const ty of ys) {
        for (const tx of xs) {
          tctx.clearRect(0, 0, tileW, tileH);
          tctx.drawImage(sourceCanvas, tx, ty, tileW, tileH, 0, 0, tileW, tileH);
          const tileDets = await runYuNetOnCanvas(tileCanvas, thresholds.tile);
          for (const d of tileDets) {
            // Skip detections clipped tightly against an internal tile seam (full/adjacent tile sees it intact)
            const cutLeft = tx > 0 && d.box.x < 6;
            const cutTop = ty > 0 && d.box.y < 6;
            const cutRight = tx + tileW < w && d.box.x + d.box.w > tileW - 6;
            const cutBottom = ty + tileH < h && d.box.y + d.box.h > tileH - 6;
            if ((cutLeft || cutTop || cutRight || cutBottom) && d.score < 0.8) continue;

            allCandidates.push({
              box: {
                x: Math.max(0, tx + d.box.x),
                y: Math.max(0, ty + d.box.y),
                w: Math.min(w - Math.max(0, tx + d.box.x), d.box.w),
                h: Math.min(h - Math.max(0, ty + d.box.y), d.box.h),
              },
              kps: d.kps.map(([kx, ky]) => [tx + kx, ty + ky]),
              score: d.score,
            });
          }
        }
      }
    }
  } catch (err) {
    console.warn("YuNet unavailable, falling back to MediaPipe FaceDetector:", err);
  }

  // Fallback to MediaPipe FaceDetector (strict confidence) only if YuNet failed to load
  if (!usedYuNet) {
    onProgress("보조 AI 얼굴 인식 모델로 분석하는 중...");
    const detector = await getFaceDetector();
    const detRes = detector.detect(sourceCanvas);
    for (const d of detRes.detections || []) {
      const bb = d.boundingBox;
      if (!bb || bb.width < 16 || bb.height < 16) continue;
      allCandidates.push({
        box: {
          x: Math.max(0, bb.originX),
          y: Math.max(0, bb.originY),
          w: Math.min(w - Math.max(0, bb.originX), bb.width),
          h: Math.min(h - Math.max(0, bb.originY), bb.height),
        },
        kps: null,
        score: d.categories?.[0]?.score ?? 0.65,
      });
    }
  }

  // Merge full-image & tile detections cleanly (no nested duplicates)
  const merged = nmsFaces(allCandidates, 0.32, 0.68).map((f) => {
    // Gently frame YuNet's tight eyebrows-to-chin box so forehead & chin are naturally covered
    const padX = f.box.w * 0.04;
    const padTop = f.box.h * 0.07;
    const padBot = f.box.h * 0.03;
    const nx = Math.max(0, f.box.x - padX);
    const ny = Math.max(0, f.box.y - padTop);
    const nw = Math.min(w - nx, f.box.w + padX * 2);
    const nh = Math.min(h - ny, f.box.h + padTop + padBot);
    return {
      box: { x: nx, y: ny, w: nw, h: nh },
      kps: f.kps,
      landmarks: null,
      score: f.score,
    };
  });

  // Pass 3: Extract 478 landmarks ONLY on tight crops of confirmed human faces (for Portrait Retouch AI)
  if (includeLandmarks && merged.length > 0) {
    try {
      onProgress("얼굴 윤곽·478개 랜드마크를 정밀 추출하는 중...");
      const landmarker = await getFaceLandmarker();
      for (const face of merged) {
        if (Math.min(face.box.w, face.box.h) < 26) continue;
        const padX = Math.round(face.box.w * 0.45);
        const padY = Math.round(face.box.h * 0.45);
        const cx = Math.max(0, Math.floor(face.box.x - padX));
        const cy = Math.max(0, Math.floor(face.box.y - padY));
        const cw = Math.min(w - cx, Math.ceil(face.box.w + padX * 2));
        const ch = Math.min(h - cy, Math.ceil(face.box.h + padY * 2));
        if (cw < 28 || ch < 28) continue;

        const crop = document.createElement("canvas");
        crop.width = cw;
        crop.height = ch;
        crop.getContext("2d").drawImage(sourceCanvas, cx, cy, cw, ch, 0, 0, cw, ch);

        const lm = landmarker.detect(crop);
        for (const pts of lm.faceLandmarks || []) {
          let minX = Infinity,
            minY = Infinity,
            maxX = -Infinity,
            maxY = -Infinity;
          const mapped = pts.map((p) => {
            const px = cx + p.x * cw;
            const py = cy + p.y * ch;
            if (px < minX) minX = px;
            if (py < minY) minY = py;
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
            return { x: px, y: py, z: p.z || 0 };
          });
          const lmBox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
          if (boxIoU(face.box, lmBox) >= 0.25 || boxContainment(face.box, lmBox) >= 0.55) {
            face.landmarks = mapped;
            break;
          }
        }
      }
    } catch (err) {
      console.warn("FaceLandmarker crop pass skipped:", err);
    }
  }

  // Sort left-to-right, top-to-bottom for intuitive Korean numbering (얼굴 1, 얼굴 2...)
  merged.sort((a, b) => {
    const rowDiff = Math.abs(a.box.y - b.box.y);
    if (rowDiff > Math.min(a.box.h, b.box.h) * 0.65) {
      return a.box.y - b.box.y;
    }
    return a.box.x - b.box.x;
  });

  return merged.map((f, idx) => ({
    id: `face-${idx + 1}-${Date.now()}`,
    index: idx + 1,
    label: `얼굴 ${idx + 1}`,
    box: f.box,
    landmarks: f.landmarks,
    score: f.score,
    manual: false,
  }));
}

/**
 * 영상 편집 실시간 얼굴 자동 모자이크용 고속 얼굴 검출 (YuNet 우선 · MediaPipe 보조)
 */
export async function detectFacesFast(sourceCanvas) {
  try {
    const dets = await runYuNetOnCanvas(sourceCanvas, 0.52);
    return dets.map((d) => ({
      x: d.box.x,
      y: d.box.y,
      w: d.box.w,
      h: d.box.h,
      score: d.score,
    }));
  } catch {
    const detector = await getFaceDetector();
    const det = detector.detect(sourceCanvas);
    return (det.detections || [])
      .filter((d) => d.boundingBox && d.boundingBox.width >= 12 && d.boundingBox.height >= 12)
      .map((d) => ({
        x: d.boundingBox.originX,
        y: d.boundingBox.originY,
        w: d.boundingBox.width,
        h: d.boundingBox.height,
        score: d.categories?.[0]?.score ?? 0.7,
      }));
  }
}

/**
 * 영상 편집 실시간 AI 인물 누끼 / 배경 흐림용 초고속 인물 분리 마스크 (MediaPipe Apache-2.0)
 * @returns {Promise<{ mask: Uint8ClampedArray, width: number, height: number }>}
 */
export async function segmentPersonFast(sourceCanvas) {
  const segmenter = await getSelfieSegmenter();
  const res = segmenter.segment(sourceCanvas);
  const masks = res.confidenceMasks;
  if (!masks || !masks.length) {
    res.close?.();
    return null;
  }
  const maskObj = masks.length > 1 ? masks[1] : masks[0];
  const mw = maskObj.width;
  const mh = maskObj.height;
  const raw = maskObj.getAsFloat32Array();
  const alpha = new Uint8ClampedArray(mw * mh);
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    const clean = v < 0.14 ? 0 : v > 0.86 ? 1 : (v - 0.14) / 0.72;
    alpha[i] = Math.round(clean * 255);
  }
  masks.forEach((m) => m.close?.());
  res.close?.();
  return { mask: alpha, width: mw, height: mh };
}

// === Canonical MediaPipe 478 Face Mesh Landmark Polygons ===
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const LEFT_EYE = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
const RIGHT_EYE = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382];
const LEFT_BROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const RIGHT_BROW = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const LIPS_OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const FOREHEAD_POLY = [103, 67, 109, 10, 338, 297, 332, 284, 293, 334, 296, 336, 9, 107, 66, 105, 63, 70, 54];
const GLABELLA_POLY = [107, 9, 336, 285, 417, 168, 193, 55];
const LEFT_CROWS_FEET = [130, 33, 25, 110, 24, 111, 116, 143, 35, 124, 46, 70];
const RIGHT_CROWS_FEET = [359, 263, 255, 339, 254, 340, 345, 372, 265, 353, 276, 300];
const LEFT_UNDER_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 243, 112, 26, 22, 23, 24, 110, 25, 111, 117, 118, 100, 120, 121, 128];
const RIGHT_UNDER_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 463, 341, 256, 252, 253, 254, 339, 255, 340, 346, 347, 329, 349, 350, 357];
const LEFT_NASOLABIAL = [98, 203, 206, 216, 212, 202];
const RIGHT_NASOLABIAL = [327, 423, 426, 436, 432, 422];
const JAW_LEFT = [132, 58, 172, 136, 150, 149, 176];
const JAW_RIGHT = [361, 288, 397, 365, 379, 378, 400];

function tracePoly(ctx, landmarks, indices, ox, oy, extraUpForehead = 0) {
  if (!indices.length) return;
  ctx.beginPath();
  indices.forEach((idx, i) => {
    const p = landmarks[idx];
    if (!p) return;
    let py = p.y - oy;
    if (extraUpForehead && [10, 109, 67, 103, 338, 297, 332].includes(idx)) {
      py -= extraUpForehead;
    }
    const px = p.x - ox;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

function buildMaskAlpha(rw, rh, drawFn, blurPx = 4) {
  const c = document.createElement("canvas");
  c.width = rw;
  c.height = rh;
  const ctx = c.getContext("2d");
  if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
  drawFn(ctx);
  const data = ctx.getImageData(0, 0, rw, rh).data;
  const out = new Float32Array(rw * rh);
  for (let i = 0; i < out.length; i++) {
    out[i] = data[i * 4 + 3] / 255;
  }
  return out;
}

/**
 * 빠른 경계 보존 필터 (Edge-Preserving Surface/Bilateral Approximation)
 * 얼굴 ROI 크기에서만 동작하여 4K 사진에서도 즉각적으로 부드러운 피부/주름 보정을 수행한다.
 */
function edgePreservingSmooth(srcData, w, h, radius, colorSigma) {
  const out = new Uint8ClampedArray(srcData.length);
  const r = Math.max(2, Math.min(10, Math.round(radius)));
  const invTwoSigma2 = 1 / (2 * colorSigma * colorSigma);
  const step = r >= 7 ? 2 : 1;

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const cr = srcData[idx];
      const cg = srcData[idx + 1];
      const cb = srcData[idx + 2];
      let sr = cr,
        sg = cg,
        sb = cb,
        wsum = 1;

      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      for (let yy = y0; yy <= y1; yy += step) {
        const row = yy * w;
        for (let xx = x0; xx <= x1; xx += step) {
          const j = (row + xx) * 4;
          const dr = srcData[j] - cr;
          const dg = srcData[j + 1] - cg;
          const db = srcData[j + 2] - cb;
          const dist2 = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
          const wt = Math.exp(-dist2 * invTwoSigma2);
          sr += srcData[j] * wt;
          sg += srcData[j + 1] * wt;
          sb += srcData[j + 2] * wt;
          wsum += wt;
        }
      }
      out[idx] = sr / wsum;
      out[idx + 1] = sg / wsum;
      out[idx + 2] = sb / wsum;
      out[idx + 3] = srcData[idx + 3];
    }
  }
  return out;
}

function applyJawLiftWarp(imgData, rw, rh, landmarks, ox, oy, faceW, faceH, liftStrength) {
  if (liftStrength <= 0.005 || !landmarks) return imgData;
  const nose = landmarks[1] || landmarks[4];
  if (!nose) return imgData;
  const cx = nose.x - ox;
  const cy = nose.y - oy - faceH * 0.08;

  const controls = [];
  // Ultra-gentle, natural cheek/jawline firming (never pinches chin into a V-point)
  const maxShift = faceW * 0.014 * liftStrength;
  const radius = faceW * 0.28;
  const r2 = radius * radius;

  // Use upper-mid jawline points only (exclude sharp chin tip landmarks)
  const gentleJaw = [132, 58, 172, 136, 361, 288, 397, 365];
  for (const idx of gentleJaw) {
    const p = landmarks[idx];
    if (!p) continue;
    const px = p.x - ox;
    const py = p.y - oy;
    const dx = cx - px;
    const dy = cy - py;
    const len = Math.hypot(dx, dy) || 1;
    controls.push({
      x: px,
      y: py,
      vx: (dx / len) * maxShift * 0.7,
      vy: (dy / len) * maxShift * 0.35 - maxShift * 0.3,
    });
  }

  const src = imgData.data;
  const dst = new Uint8ClampedArray(src.length);

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      let dispX = 0;
      let dispY = 0;
      for (let k = 0; k < controls.length; k++) {
        const c = controls[k];
        const d2 = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
        if (d2 < r2) {
          const t = 1 - d2 / r2;
          const w = t * t;
          dispX += c.vx * w;
          dispY += c.vy * w;
        }
      }
      const sx = Math.max(0, Math.min(rw - 1.001, x - dispX));
      const sy = Math.max(0, Math.min(rh - 1.001, y - dispY));
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * rw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + rw * 4;
      const i11 = i01 + 4;
      const di = (y * rw + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const top = src[i00 + ch] * (1 - fx) + src[i10 + ch] * fx;
        const bot = src[i01 + ch] * (1 - fx) + src[i11 + ch] * fx;
        dst[di + ch] = top * (1 - fy) + bot * fy;
      }
    }
  }
  return new ImageData(dst, rw, rh);
}

/**
 * AI 478-랜드마크 기반 인물 동안·주름 삭제·피부 보정 파이프라인
 */
export function applyPortraitRetouchAI(sourceCanvas, faces, settings) {
  const out = document.createElement("canvas");
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext("2d");
  ctx.drawImage(sourceCanvas, 0, 0);

  if (!faces || faces.length === 0) return out;

  const youth = (settings.youth || 0) / 100;
  const wrinkle = Math.min(1, (settings.wrinkle || 0) / 100 + youth * 0.45);
  const nasolabial = Math.min(1, (settings.nasolabial || 0) / 100 + youth * 0.4);
  const darkCircle = Math.min(1, (settings.darkCircle || 0) / 100 + youth * 0.4);
  const smooth = Math.min(1, (settings.smooth || 0) / 100 + youth * 0.35);
  const brighten = Math.min(1, (settings.brighten || 0) / 100 + youth * 0.25);
  const lift = Math.min(1, (settings.lift || 0) / 100 + youth * 0.12);
  const vitality = Math.min(1, (settings.vitality || 0) / 100 + youth * 0.25);

  if (
    wrinkle <= 0.005 &&
    nasolabial <= 0.005 &&
    darkCircle <= 0.005 &&
    smooth <= 0.005 &&
    brighten <= 0.005 &&
    lift <= 0.005 &&
    vitality <= 0.005
  ) {
    return out;
  }

  for (const face of faces) {
    if (settings.targetFaceIds && !settings.targetFaceIds.has(face.id)) continue;

    const { box, landmarks } = face;
    const padX = Math.round(box.w * 0.2);
    const padY = Math.round(box.h * 0.22);
    const ox = Math.max(0, Math.floor(box.x - padX));
    const oy = Math.max(0, Math.floor(box.y - padY));
    const rw = Math.min(out.width - ox, Math.ceil(box.w + padX * 2));
    const rh = Math.min(out.height - oy, Math.ceil(box.h + padY * 2));
    if (rw < 16 || rh < 16) continue;

    let roi = ctx.getImageData(ox, oy, rw, rh);

    // 1) Landmark-guided subtle facial contour lift
    if (lift > 0.01 && landmarks) {
      roi = applyJawLiftWarp(roi, rw, rh, landmarks, ox, oy, box.w, box.h, lift);
    }

    const src = roi.data;
    const faceScale = Math.max(24, Math.min(box.w, box.h));
    const featherPx = Math.max(2, Math.round(faceScale * 0.032));

    // 2) Build precise landmark masks (or elliptical fallback if face was very small)
    let skinMask, wrinkleMask, nasoMask, underEyeMask, eyeMask, lipMask;
    if (landmarks) {
      const foreheadBoost = box.h * 0.09;
      skinMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.fillStyle = "#fff";
          tracePoly(mctx, landmarks, FACE_OVAL, ox, oy, foreheadBoost);
          mctx.fill();
          // Exclude eyes, eyebrows, and lips so details stay razor sharp!
          mctx.globalCompositeOperation = "destination-out";
          tracePoly(mctx, landmarks, LEFT_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, LEFT_BROW, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_BROW, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, LIPS_OUTER, ox, oy);
          mctx.fill();
        },
        featherPx
      );

      wrinkleMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.fillStyle = "#fff";
          tracePoly(mctx, landmarks, FOREHEAD_POLY, ox, oy, foreheadBoost);
          mctx.fill();
          tracePoly(mctx, landmarks, GLABELLA_POLY, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, LEFT_CROWS_FEET, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_CROWS_FEET, ox, oy);
          mctx.fill();
          mctx.globalCompositeOperation = "destination-out";
          tracePoly(mctx, landmarks, LEFT_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, LEFT_BROW, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_BROW, ox, oy);
          mctx.fill();
        },
        featherPx
      );

      nasoMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.strokeStyle = "#fff";
          mctx.lineCap = "round";
          mctx.lineJoin = "round";
          mctx.lineWidth = Math.max(6, faceScale * 0.085);
          for (const chain of [LEFT_NASOLABIAL, RIGHT_NASOLABIAL]) {
            mctx.beginPath();
            chain.forEach((idx, i) => {
              const p = landmarks[idx];
              if (!p) return;
              if (i === 0) mctx.moveTo(p.x - ox, p.y - oy);
              else mctx.lineTo(p.x - ox, p.y - oy);
            });
            mctx.stroke();
          }
          mctx.globalCompositeOperation = "destination-out";
          tracePoly(mctx, landmarks, LIPS_OUTER, ox, oy);
          mctx.fill();
        },
        featherPx
      );

      underEyeMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.fillStyle = "#fff";
          tracePoly(mctx, landmarks, LEFT_UNDER_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_UNDER_EYE, ox, oy);
          mctx.fill();
          mctx.globalCompositeOperation = "destination-out";
          tracePoly(mctx, landmarks, LEFT_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_EYE, ox, oy);
          mctx.fill();
        },
        Math.max(2, Math.round(featherPx * 0.9))
      );

      eyeMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.fillStyle = "#fff";
          tracePoly(mctx, landmarks, LEFT_EYE, ox, oy);
          mctx.fill();
          tracePoly(mctx, landmarks, RIGHT_EYE, ox, oy);
          mctx.fill();
        },
        1
      );

      lipMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.fillStyle = "#fff";
          tracePoly(mctx, landmarks, LIPS_OUTER, ox, oy);
          mctx.fill();
        },
        2
      );
    } else {
      // Elliptical fallback when only BlazeFace box is available
      const cx = box.x + box.w / 2 - ox;
      const cy = box.y + box.h / 2 - oy;
      skinMask = buildMaskAlpha(
        rw,
        rh,
        (mctx) => {
          mctx.fillStyle = "#fff";
          mctx.beginPath();
          mctx.ellipse(cx, cy, box.w * 0.44, box.h * 0.48, 0, 0, Math.PI * 2);
          mctx.fill();
        },
        featherPx * 2
      );
      wrinkleMask = skinMask;
      nasoMask = new Float32Array(rw * rh);
      underEyeMask = new Float32Array(rw * rh);
      eyeMask = new Float32Array(rw * rh);
      lipMask = new Float32Array(rw * rh);
    }

    // 3) Compute edge-preserving smoothed version of face ROI (downscale slightly if ROI is huge for speed)
    const maxRoiSide = 420;
    const scale = Math.min(1, maxRoiSide / Math.max(rw, rh));
    let smoothRgba;
    if (scale < 0.98) {
      const sw = Math.max(16, Math.round(rw * scale));
      const sh = Math.max(16, Math.round(rh * scale));
      const c1 = document.createElement("canvas");
      c1.width = rw;
      c1.height = rh;
      c1.getContext("2d").putImageData(roi, 0, 0);
      const c2 = document.createElement("canvas");
      c2.width = sw;
      c2.height = sh;
      c2.getContext("2d").drawImage(c1, 0, 0, sw, sh);
      const small = c2.getContext("2d").getImageData(0, 0, sw, sh);
      const smSmall = edgePreservingSmooth(
        small.data,
        sw,
        sh,
        Math.max(3, Math.round(sw * 0.032)),
        24 + wrinkle * 18
      );
      c2.getContext("2d").putImageData(new ImageData(smSmall, sw, sh), 0, 0);
      const c3 = document.createElement("canvas");
      c3.width = rw;
      c3.height = rh;
      const c3ctx = c3.getContext("2d");
      c3ctx.imageSmoothingEnabled = true;
      c3ctx.imageSmoothingQuality = "high";
      c3ctx.drawImage(c2, 0, 0, rw, rh);
      smoothRgba = c3ctx.getImageData(0, 0, rw, rh).data;
    } else {
      smoothRgba = edgePreservingSmooth(
        src,
        rw,
        rh,
        Math.max(3, Math.round(faceScale * 0.035)),
        24 + wrinkle * 18
      );
    }

    // 4) Frequency-Separation Wrinkle Removal + Skin Smoothing + Tone + Vitality
    const outData = new Uint8ClampedArray(src);
    const total = rw * rh;

    for (let i = 0; i < total; i++) {
      const p = i * 4;
      let r = src[p];
      let g = src[p + 1];
      let b = src[p + 2];

      const sr = smoothRgba[p];
      const sg = smoothRgba[p + 1];
      const sb = smoothRgba[p + 2];

      const origL = 0.299 * r + 0.587 * g + 0.114 * b;
      const smoothL = 0.299 * sr + 0.587 * sg + 0.114 * sb;

      // A) Wrinkle & Nasolabial crease lifting (targets darker linear folds while preserving natural pore micro-texture!)
      const wMask = Math.max(wrinkleMask[i] * wrinkle, nasoMask[i] * nasolabial);
      if (wMask > 0.01) {
        const creaseDrop = Math.max(0, smoothL - origL);
        const creaseBoost = Math.min(1, creaseDrop / 26);
        // Stronger smoothing right inside shadowed crease lines, gentler on smooth skin to keep realism
        const blend = Math.min(0.92, wMask * (0.48 + 0.44 * creaseBoost));
        // Keep ~18% of subtle positive high-frequency micro-detail
        const microR = (r - sr) * 0.18;
        const microG = (g - sg) * 0.18;
        const microB = (b - sb) * 0.18;
        r = r * (1 - blend) + (sr + microR) * blend;
        g = g * (1 - blend) + (sg + microG) * blend;
        b = b * (1 - blend) + (sb + microB) * blend;
        // Subtle shadow lift right inside deep wrinkles
        const liftVal = creaseDrop * wMask * 0.38;
        r += liftVal * 1.04;
        g += liftVal * 0.99;
        b += liftVal * 0.94;
      }

      // B) Under-eye dark circle neutralization & lift
      const dcMask = underEyeMask[i] * darkCircle;
      if (dcMask > 0.01) {
        const shadowDeficit = Math.max(0, smoothL - origL + 8);
        const blend = Math.min(0.75, dcMask * 0.65);
        r = r * (1 - blend) + sr * blend + shadowDeficit * dcMask * 0.42 + dcMask * 11;
        g = g * (1 - blend) + sg * blend + shadowDeficit * dcMask * 0.34 + dcMask * 7.5;
        b = b * (1 - blend) + sb * blend + shadowDeficit * dcMask * 0.22 + dcMask * 3.5;
      }

      // C) Skin-only edge-preserving smoothing & brightening
      const sm = skinMask[i];
      if (sm > 0.01) {
        if (smooth > 0.01) {
          const sbAmt = Math.min(0.74, sm * smooth * 0.72);
          r = r * (1 - sbAmt) + sr * sbAmt;
          g = g * (1 - sbAmt) + sg * sbAmt;
          b = b * (1 - sbAmt) + sb * sbAmt;
        }
        if (brighten > 0.01) {
          // Midtone-weighted gentle skin brightening + healthy warm glow
          const midWeight = 1 - Math.abs(origL / 255 - 0.5) * 0.7;
          const bAmt = sm * brighten * midWeight;
          r += bAmt * 22;
          g += bAmt * 18.5;
          b += bAmt * 15.5;
        }
      }

      // D) Eye clarity (unsharp contrast boost inside eye sockets)
      const em = eyeMask[i] * vitality;
      if (em > 0.02) {
        const sharp = em * 0.65;
        r += (r - sr) * sharp + em * 6;
        g += (g - sg) * sharp + em * 6;
        b += (b - sb) * sharp + em * 7;
      }

      // E) Natural lip vitality (subtle healthy rose tint)
      const lm = lipMask[i] * vitality;
      if (lm > 0.02) {
        r = r * (1 - lm * 0.16) + 218 * (lm * 0.16);
        g = g * (1 - lm * 0.12) + 102 * (lm * 0.12);
        b = b * (1 - lm * 0.12) + 114 * (lm * 0.12);
      }

      outData[p] = r < 0 ? 0 : r > 255 ? 255 : r;
      outData[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      outData[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }

    ctx.putImageData(new ImageData(outData, rw, rh), ox, oy);
  }

  return out;
}
