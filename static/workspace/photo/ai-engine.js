/**
 * 웰페어고 브라우저 AI 비전 엔진 (100% 상업적 이용 가능 오픈소스 · 서버 전송 없음)
 * - @mediapipe/tasks-vision (Apache-2.0): FaceDetector, FaceLandmarker(478), ImageSegmenter
 * - onnxruntime-web (MIT): MODNet(Apache-2.0), U2NetP(Apache-2.0)
 */

const VENDOR_BASE = "/static/workspace-vendor";

let ortPromise = null;
let mpPromise = null;
let visionFilesetPromise = null;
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
        minDetectionConfidence: 0.28,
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
        numFaces: 16,
        minFaceDetectionConfidence: 0.28,
        minFacePresenceConfidence: 0.28,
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

/**
 * AI 얼굴 인식 + 478 랜드마크 통합 분석 (MediaPipe Apache-2.0)
 * 단체 사진에서도 작은 얼굴·가장자리 얼굴을 놓치지 않도록 전체 스캔 + 중첩 타일 스캔 + 개별 얼굴 478점 정밀 추출을 수행한다.
 */
export async function detectFacesAndLandmarks(sourceCanvas, onProgress = () => {}) {
  onProgress("AI 얼굴 인식 및 478개 랜드마크 모델을 준비 중...");
  const [detector, landmarker] = await Promise.all([getFaceDetector(), getFaceLandmarker()]);
  onProgress("사진 속 모든 얼굴과 표정 포인트를 정밀 분석하는 중...");

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  const faces = [];

  const mergeCandidate = (candBox, candLandmarks, score) => {
    const existing = faces.find((f) => boxIoU(f.box, candBox) > 0.28);
    if (!existing) {
      faces.push({ box: candBox, landmarks: candLandmarks, score });
    } else {
      if (!existing.landmarks && candLandmarks) {
        existing.landmarks = candLandmarks;
        existing.box = candBox;
      }
      if (score > existing.score) existing.score = score;
    }
  };

  const scanTile = (ox, oy, tw, th, runLandmarker = true) => {
    let tileCanvas = sourceCanvas;
    if (ox !== 0 || oy !== 0 || tw !== w || th !== h) {
      tileCanvas = document.createElement("canvas");
      tileCanvas.width = tw;
      tileCanvas.height = th;
      tileCanvas.getContext("2d").drawImage(sourceCanvas, ox, oy, tw, th, 0, 0, tw, th);
    }

    if (runLandmarker) {
      const lmRes = landmarker.detect(tileCanvas);
      for (const pts of lmRes.faceLandmarks || []) {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        const pxPts = pts.map((p) => {
          const px = ox + p.x * tw;
          const py = oy + p.y * th;
          if (px < minX) minX = px;
          if (py < minY) minY = py;
          if (px > maxX) maxX = px;
          if (py > maxY) maxY = py;
          return { x: px, y: py, z: p.z || 0 };
        });
        const bw = maxX - minX;
        const bh = maxY - minY;
        const topPad = bh * 0.14;
        mergeCandidate(
          {
            x: Math.max(0, minX - bw * 0.06),
            y: Math.max(0, minY - topPad),
            w: Math.min(w, bw * 1.12),
            h: Math.min(h, bh + topPad + bh * 0.05),
          },
          pxPts,
          0.99
        );
      }
    }

    const detRes = detector.detect(tileCanvas);
    for (const d of detRes.detections || []) {
      const bb = d.boundingBox;
      if (!bb || bb.width < 12 || bb.height < 12) continue;
      mergeCandidate(
        {
          x: Math.max(0, ox + bb.originX),
          y: Math.max(0, oy + bb.originY),
          w: bb.width,
          h: bb.height,
        },
        null,
        d.categories?.[0]?.score ?? 0.8
      );
    }
  };

  // Pass 1: Full image scan
  scanTile(0, 0, w, h, true);

  // Pass 2: Overlapping 2x1 or 2x2 tiles for wide / group photos so smaller faces are never missed
  if (w >= 500 || h >= 500) {
    const tileW = Math.round(w * 0.56);
    const tileH = Math.round(h * 0.72);
    const xs = [0, Math.round((w - tileW) / 2), Math.max(0, w - tileW)];
    const ys = h > w * 0.85 ? [0, Math.max(0, h - tileH)] : [0];
    for (const ty of ys) {
      for (const tx of xs) {
        scanTile(tx, ty, tileW, Math.min(h - ty, tileH), true);
      }
    }
  }

  // Pass 3: For any detected face still missing 478 landmarks, run FaceLandmarker on a tight padded crop!
  for (const face of faces) {
    if (face.landmarks) continue;
    const padX = Math.round(face.box.w * 0.5);
    const padY = Math.round(face.box.h * 0.5);
    const cx = Math.max(0, Math.floor(face.box.x - padX));
    const cy = Math.max(0, Math.floor(face.box.y - padY));
    const cw = Math.min(w - cx, Math.ceil(face.box.w + padX * 2));
    const ch = Math.min(h - cy, Math.ceil(face.box.h + padY * 2));
    if (cw < 24 || ch < 24) continue;
    const crop = document.createElement("canvas");
    crop.width = cw;
    crop.height = ch;
    crop.getContext("2d").drawImage(sourceCanvas, cx, cy, cw, ch, 0, 0, cw, ch);
    const lm = landmarker.detect(crop);
    if (lm.faceLandmarks?.[0]) {
      face.landmarks = lm.faceLandmarks[0].map((p) => ({
        x: cx + p.x * cw,
        y: cy + p.y * ch,
        z: p.z || 0,
      }));
    }
  }

  // Sort left-to-right, top-to-bottom for intuitive Korean numbering (얼굴 1, 얼굴 2...)
  faces.sort((a, b) => {
    const rowDiff = Math.abs(a.box.y - b.box.y);
    if (rowDiff > Math.min(a.box.h, b.box.h) * 0.65) {
      return a.box.y - b.box.y;
    }
    return a.box.x - b.box.x;
  });

  return faces.map((f, idx) => ({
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
 * 영상 편집 실시간 얼굴 자동 모자이크용 고속 얼굴 검출 (가로 와이드 단체 화면 대응)
 */
export async function detectFacesFast(sourceCanvas) {
  const detector = await getFaceDetector();
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const found = [];
  const addDet = (det, ox, oy) => {
    for (const d of det.detections || []) {
      const bb = d.boundingBox;
      if (!bb) continue;
      const cand = { x: ox + bb.originX, y: oy + bb.originY, w: bb.width, h: bb.height, score: d.categories?.[0]?.score ?? 0.8 };
      if (!found.some((f) => boxIoU(f, cand) > 0.28)) found.push(cand);
    }
  };
  addDet(detector.detect(sourceCanvas), 0, 0);
  if (w > h * 1.15 && w >= 240) {
    const tw = Math.round(w * 0.6);
    const tile = document.createElement("canvas");
    tile.width = tw;
    tile.height = h;
    const tctx = tile.getContext("2d");
    for (const ox of [0, w - tw]) {
      tctx.clearRect(0, 0, tw, h);
      tctx.drawImage(sourceCanvas, ox, 0, tw, h, 0, 0, tw, h);
      addDet(detector.detect(tile), ox, 0);
    }
  }
  return found;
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
