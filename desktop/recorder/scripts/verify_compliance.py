#!/usr/bin/env python3
"""Verify 화면녹화기 0BSD license files, build assets and the 6-month renewal wiring."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = [
    "LICENSE",
    "NOTICE",
    "README.md",
    "app.manifest",
    "branding/brand.json",
    "branding/icons/welfarego-recorder.ico",
    "branding/images/welfarego-recorder-256.png",
    "branding/wizard/WizardImage.bmp",
    "branding/wizard/WizardSmall.bmp",
    "legal/INSTALLER-LICENSE-KO.txt",
    "legal/PRIVACY.md",
    "legal/SOURCE-OFFER.md",
    "legal/THIRD-PARTY-LICENSES.md",
    "installer/WelfaregoRECORDER.iss",
    "installer/Korean.isl",
    "scripts/build-app.ps1",
    "src/Program.cs",
    "src/ExpiryGuard.cs",
    "src/RecorderWindow.cs",
]


def main() -> int:
    errors: list[str] = []
    for rel in REQUIRED_FILES:
        p = ROOT / rel
        if not p.is_file() or p.stat().st_size == 0:
            errors.append(f"Missing or empty required file: {rel}")
    if errors:
        for err in errors:
            print(f"[FAIL] {err}", file=sys.stderr)
        return 1

    if "Zero-Clause BSD" not in (ROOT / "LICENSE").read_text(encoding="utf-8"):
        errors.append("LICENSE must be the Zero-Clause BSD (0BSD) license")

    brand = json.loads((ROOT / "branding" / "brand.json").read_text(encoding="utf-8"))
    for key in ("product_name", "package_version", "release_tag", "app_license"):
        if not brand.get(key):
            errors.append(f"Missing brand.json field: {key}")
    if brand.get("app_license") != "0BSD":
        errors.append(f"Expected brand.json app_license='0BSD', got {brand.get('app_license')!r}")
    if brand.get("product_name") != "화면녹화기":
        errors.append("brand.json product_name mismatch")

    assembly = (ROOT / "src" / "AssemblyInfo.cs").read_text(encoding="utf-8")
    if f'AssemblyVersion("{brand.get("package_version", "")}.0")' not in assembly:
        errors.append("AssemblyInfo.cs version must match brand.json package_version")

    window = (ROOT / "src" / "RecorderWindow.cs").read_text(encoding="utf-8")
    if "ExpiryGuard.AllowNewRecording" not in window:
        errors.append("RecorderWindow must check ExpiryGuard before starting a recording")
    if "ExpiryGuard.CheckOrPrompt" not in (ROOT / "src" / "Program.cs").read_text(encoding="utf-8"):
        errors.append("Program must run ExpiryGuard.CheckOrPrompt at startup")

    iss = (ROOT / "installer" / "WelfaregoRECORDER.iss").read_text(encoding="utf-8")
    if "Software\\Welfarego\\RECORDER" not in iss or "InstallDate" not in iss:
        errors.append("Installer must stamp the InstallDate used by the 6-month ExpiryGuard")
    guard = (ROOT / "src" / "ExpiryGuard.cs").read_text(encoding="utf-8")
    if 'Software\\Welfarego\\RECORDER' not in guard:
        errors.append("ExpiryGuard registry key must match the installer")

    for dll in ROOT.rglob("*.dll"):
        errors.append(f"Third-party binary must not be bundled: {dll.relative_to(ROOT)}")

    if errors:
        for err in errors:
            print(f"[FAIL] {err}", file=sys.stderr)
        return 1
    print(f"[OK] Welfarego RECORDER {brand['package_version']} (0BSD) compliance verification passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
