#!/usr/bin/env python3
"""Generate the Inno Setup wizard bitmaps for 화면녹화기 from its icon (re-runnable)."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "branding" / "images" / "welfarego-recorder-256.png"
WIZARD_DIR = ROOT / "branding" / "wizard"
BG_TOP, BG_BOTTOM = (16, 22, 31), (26, 52, 56)
FONT_CANDIDATES = [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "C:/Windows/Fonts/malgunbd.ttf",
]


def load_font(size: int) -> ImageFont.ImageFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size, index=1 if path.endswith(".ttc") else 0)
            except OSError:
                return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def vertical_gradient(width: int, height: int) -> Image.Image:
    img = Image.new("RGB", (width, height), BG_TOP)
    draw = ImageDraw.Draw(img)
    for y in range(height):
        t = y / max(1, height - 1)
        draw.line(
            [(0, y), (width, y)],
            fill=tuple(int(BG_TOP[i] * (1 - t) + BG_BOTTOM[i] * t) for i in range(3)),
        )
    return img


def build_wizard_image() -> None:
    img = vertical_gradient(164, 314)
    icon = Image.open(ICON).convert("RGBA").resize((96, 96), Image.Resampling.LANCZOS)
    img.paste(icon, (34, 60), icon)
    draw = ImageDraw.Draw(img)
    for text, y, size, color in (
        ("화면녹화기", 176, 22, (237, 242, 250)),
        ("Welfarego", 210, 13, (97, 231, 174)),
        ("화면 · 창 · 영역 → MP4", 250, 11, (177, 190, 208)),
    ):
        font = load_font(size)
        width = draw.textbbox((0, 0), text, font=font)[2]
        draw.text(((164 - width) // 2, y), text, font=font, fill=color)
    img.save(WIZARD_DIR / "WizardImage.bmp", format="BMP")


def build_wizard_small() -> None:
    img = Image.new("RGB", (55, 58), BG_TOP)
    icon = Image.open(ICON).convert("RGBA").resize((44, 44), Image.Resampling.LANCZOS)
    img.paste(icon, (5, 7), icon)
    img.save(WIZARD_DIR / "WizardSmall.bmp", format="BMP")


def main() -> None:
    WIZARD_DIR.mkdir(parents=True, exist_ok=True)
    build_wizard_image()
    build_wizard_small()
    print("[OK] Generated wizard bitmaps for 화면녹화기")


if __name__ == "__main__":
    main()
