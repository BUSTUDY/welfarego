"""Download and verify commercial-use-safe (MIT / Apache-2.0) AI & media browser assets."""
import hashlib
import io
import json
import tarfile
from pathlib import Path
from urllib.request import urlopen

OUT = Path(__file__).resolve().parents[2] / "static" / "workspace-vendor"

NPM_PACKAGES = {
    "@mediapipe/tasks-vision": (
        "1.2.3",
        "mediapipe-vision",
        (
            "vision_bundle.mjs",
            "wasm/vision_wasm_internal.js",
            "wasm/vision_wasm_internal.wasm",
        ),
    ),
    "onnxruntime-web": (
        "1.31.1",
        "onnxruntime-web",
        (
            "dist/ort.wasm.min.mjs",
            "dist/ort-wasm-simd-threaded.mjs",
            "dist/ort-wasm-simd-threaded.wasm",
        ),
    ),
    "mp4-muxer": (
        "5.2.2",
        "mp4-muxer",
        ("build/mp4-muxer.mjs", "LICENSE"),
    ),
    "webm-muxer": (
        "5.1.4",
        "webm-muxer",
        ("build/webm-muxer.mjs", "LICENSE"),
    ),
    "@huggingface/transformers": (
        "4.3.2",
        "transformers",
        ("LICENSE",),
    ),
}

DIRECT_FILES = [
    (
        "mediapipe-vision/models/blaze_face_short_range.tflite",
        "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
    ),
    (
        "mediapipe-vision/models/face_landmarker.task",
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    ),
    (
        "mediapipe-vision/models/selfie_segmenter.tflite",
        "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
    ),
    (
        "mediapipe-vision/LICENSE",
        "https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/LICENSE",
    ),
    (
        "ai-models/u2netp.onnx",
        "https://huggingface.co/openpixels-app/browser-models/resolve/main/u2netp.onnx",
    ),
    (
        "ai-models/modnet_quantized.onnx",
        "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model_quantized.onnx",
    ),
    (
        "ai-models/LICENSE-U2NET",
        "https://raw.githubusercontent.com/xuebinqin/U-2-Net/master/LICENSE",
    ),
    (
        "ai-models/LICENSE-MODNET",
        "https://raw.githubusercontent.com/ZHKKKe/MODNet/master/LICENSE",
    ),
    (
        "ai-models/face_detection_yunet_2023mar.onnx",
        "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
    ),
    (
        "ai-models/LICENSE-YUNET",
        "https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/face_detection_yunet/LICENSE",
    ),
]

ONNXRUNTIME_MIT_LICENSE = """MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
"""


def fetch(url: str) -> bytes:
    with urlopen(url, timeout=180) as resp:
        return resp.read()


def main():
    hashes = {}
    for pkg, (version, dest_dir, paths) in NPM_PACKAGES.items():
        meta = json.loads(fetch(f"https://registry.npmjs.org/{pkg}/{version}"))
        tgz_url = meta["dist"]["tarball"]
        data = fetch(tgz_url)
        hashes[f"npm:{pkg}@{version}"] = hashlib.sha256(data).hexdigest()
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            for entry in archive:
                rel = entry.name.removeprefix("package/")
                if not entry.isfile() or ".." in Path(rel).parts or Path(rel).is_absolute():
                    continue
                if rel not in paths:
                    continue
                dest = OUT / dest_dir / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(archive.extractfile(entry).read())
        for rel in paths:
            if not (OUT / dest_dir / rel).is_file():
                raise FileNotFoundError(f"Missing {dest_dir}/{rel}")
        print(f"OK npm {pkg}@{version} -> {dest_dir}")

    for rel, url in DIRECT_FILES:
        data = fetch(url)
        dest = OUT / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        hashes[rel] = hashlib.sha256(data).hexdigest()
        print(f"OK file {rel} ({len(data)/1024/1024:.2f} MB)")

    ort_lic = OUT / "onnxruntime-web" / "LICENSE"
    ort_lic.write_text(ONNXRUNTIME_MIT_LICENSE, encoding="utf-8")

    manifest_path = OUT / "ai-media-manifest.json"
    manifest_path.write_text(json.dumps(hashes, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote manifest to {manifest_path}")


if __name__ == "__main__":
    main()
