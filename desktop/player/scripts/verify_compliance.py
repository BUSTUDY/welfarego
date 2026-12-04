#!/usr/bin/env python3
"""Verify Welfarego PLAYER 2.0.0 MIT open-source license, zero bundled codecs, and build assets."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = [
    "LICENSE",
    "NOTICE",
    "README.md",
    "branding/brand.json",
    "branding/icons/welfarego-player.ico",
    "branding/icons/media-file.ico",
    "branding/wizard/WizardImage.bmp",
    "branding/wizard/WizardSmall.bmp",
    "legal/INSTALLER-LICENSE-KO.txt",
    "legal/PRIVACY.md",
    "legal/SOURCE-OFFER.md",
    "legal/THIRD-PARTY-LICENSES.md",
    "installer/WelfaregoPLAYER.iss",
    "installer/Korean.isl",
    "src/Program.cs",
    "src/ExpiryGuard.cs",
    "src/SubtitleHelper.cs",
    "src/ResumeStore.cs",
    "src/MainWindow.cs",
]


def main() -> int:
    errors: list[str] = []
    for rel in REQUIRED_FILES:
        p = ROOT / rel
        if not p.is_file() or p.stat().st_size == 0:
            errors.append(f"Missing or empty required file: {rel}")

    lic_text = (ROOT / "LICENSE").read_text(encoding="utf-8") if (ROOT / "LICENSE").is_file() else ""
    if "MIT License" not in lic_text:
        errors.append("LICENSE must be MIT License for Welfarego PLAYER 2.0.0")

    brand = json.loads((ROOT / "branding" / "brand.json").read_text(encoding="utf-8"))
    for key in ("product_name", "package_version", "release_tag", "engine_name", "app_license"):
        if not brand.get(key):
            errors.append(f"Missing brand.json field: {key}")
    if brand.get("app_license") != "MIT":
        errors.append(f"Expected brand.json app_license='MIT', got {brand.get('app_license')!r}")

    # Guarantee zero libmpv / FFmpeg / Vulkan DLL bundling in [Files] or active source
    iss_text = (ROOT / "installer" / "WelfaregoPLAYER.iss").read_text(encoding="utf-8")
    files_section = iss_text.split("[Files]", 1)[1].split("[Icons]", 1)[0] if "[Files]" in iss_text else iss_text
    for banned in ("libmpv", "vulkan-1.dll", "MpvDir", "avcodec", "LGPL-2.1"):
        if banned in files_section or "MpvDir" in iss_text:
            errors.append(f"Forbidden legacy codec/copyleft reference {banned!r} found in WelfaregoPLAYER.iss [Files]")

    if (ROOT / "src" / "MpvInterop.cs").exists():
        errors.append("Legacy src/MpvInterop.cs must not exist in v2.0.0")

    for cs in sorted((ROOT / "src").glob("*.cs")):
        txt = cs.read_text(encoding="utf-8")
        if "GPL-2.0" in txt or "mpv_create" in txt or "DllImport(\"libmpv" in txt:
            errors.append(f"Forbidden legacy GPL/libmpv reference in {cs.name}")

    if errors:
        for err in errors:
            print(f"[FAIL] {err}", file=sys.stderr)
        return 1
    print(f"[OK] Welfarego PLAYER {brand['package_version']} (MIT, zero bundled codecs) compliance verification passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
