#!/usr/bin/env python3
"""Verify Welfarego PLAYER open-source license notices, icons, and source integrity."""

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
    "legal/LGPL-2.1.txt",
    "legal/PRIVACY.md",
    "legal/SOURCE-OFFER.md",
    "legal/THIRD-PARTY-LICENSES.md",
    "installer/WelfaregoPLAYER.iss",
    "installer/Korean.isl",
    "src/Program.cs",
    "src/ExpiryGuard.cs",
    "src/MpvInterop.cs",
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

    brand = json.loads((ROOT / "branding" / "brand.json").read_text(encoding="utf-8"))
    for key in ("product_name", "package_version", "upstream_engine_version", "upstream_winbuild_url"):
        if not brand.get(key):
            errors.append(f"Missing brand.json field: {key}")

    if errors:
        for err in errors:
            print(f"[FAIL] {err}", file=sys.stderr)
        return 1
    print(f"[OK] Welfarego PLAYER {brand['package_version']} compliance verification passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
