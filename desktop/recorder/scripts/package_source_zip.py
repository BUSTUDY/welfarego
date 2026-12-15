#!/usr/bin/env python3
"""Package the complete corresponding source archive for 화면녹화기 (0BSD)."""

from __future__ import annotations

import argparse
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

INCLUDE_ROOTS = [
    "LICENSE",
    "NOTICE",
    "README.md",
    "app.manifest",
    "branding",
    "legal",
    "src",
    "installer",
    "scripts",
]


def build_source_zip(output_path: Path, version: str | None = None) -> Path:
    brand = json.loads((ROOT / "branding" / "brand.json").read_text(encoding="utf-8"))
    ver = version or brand["package_version"]
    output_path.parent.mkdir(parents=True, exist_ok=True)
    prefix = f"WelfaregoRECORDER_{ver}_Source"

    with zipfile.ZipFile(output_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in INCLUDE_ROOTS:
            p = ROOT / rel
            if p.is_file():
                zf.write(p, arcname=f"{prefix}/{rel}")
            elif p.is_dir():
                for sub in sorted(p.rglob("*")):
                    if sub.is_file() and "__pycache__" not in sub.parts and sub.suffix != ".pyc":
                        zf.write(sub, arcname=f"{prefix}/{sub.relative_to(ROOT).as_posix()}")
    return output_path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    ap.add_argument("--output", required=True)
    args = ap.parse_args()
    out = build_source_zip(Path(args.output), args.version)
    print(f"[OK] Packaged {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
