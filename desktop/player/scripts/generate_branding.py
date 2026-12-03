#!/usr/bin/env python3
"""Generate 100% original branding icons & Inno Setup wizard bitmaps for Welfarego PLAYER."""

from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
BRAND_DIR = ROOT / "branding"
ICONS_DIR = BRAND_DIR / "icons"
IMAGES_DIR = BRAND_DIR / "images"
WIZARD_DIR = BRAND_DIR / "wizard"

ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]

FONT_BOLD_CANDIDATES = [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "C:/Windows/Fonts/malgunbd.ttf",
    "C:/Windows/Fonts/segoeuib.ttf",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_BOLD_CANDIDATES:
        if Path(path).exists():
            try:
                idx = 1 if path.endswith(".ttc") else 0
                return ImageFont.truetype(path, size, index=idx)
            except Exception:
                return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def draw_player_app_icon(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = int(size * 0.06)
    radius = int(size * 0.22)

    tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = tile.load()
    c1 = (79, 70, 229)    # #4F46E5
    c2 = (14, 165, 233)   # #0EA5E9
    for y in range(size):
        for x in range(size):
            t = (x * 0.6 + y * 0.4) / float(size)
            r = int(c1[0] * (1 - t) + c2[0] * t)
            g = int(c1[1] * (1 - t) + c2[1] * t)
            b = int(c1[2] * (1 - t) + c2[2] * t)
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([pad, pad, size - pad, size - pad], radius=radius, fill=255)
    img.paste(tile, (0, 0), mask)

    # Outer luminous ring
    ring_pad = int(size * 0.19)
    draw.ellipse(
        [ring_pad, ring_pad, size - ring_pad, size - ring_pad],
        outline=(255, 255, 255, 195),
        width=max(6, size // 28),
    )

    # Crisp centered play triangle
    tri = [
        (int(size * 0.41), int(size * 0.32)),
        (int(size * 0.41), int(size * 0.68)),
        (int(size * 0.71), int(size * 0.50)),
    ]
    draw.polygon(tri, fill=(255, 255, 255, 255))
    return img


def draw_media_file_icon(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    x0, y0, x1, y1 = int(size * 0.14), int(size * 0.08), int(size * 0.86), int(size * 0.92)
    draw.rounded_rectangle(
        [x0, y0, x1, y1],
        radius=int(size * 0.08),
        fill=(15, 23, 42, 255),
        outline=(79, 70, 229, 255),
        width=max(4, size // 28),
    )
    tri = [
        (int(size * 0.39), int(size * 0.25)),
        (int(size * 0.39), int(size * 0.57)),
        (int(size * 0.67), int(size * 0.41)),
    ]
    draw.polygon(tri, fill=(129, 140, 248, 255))
    draw.rounded_rectangle([x0 + 22, int(size * 0.66), x1 - 22, y1 - 20], radius=int(size * 0.05), fill=(79, 70, 229, 255))
    font = load_font(int(size * 0.15))
    bbox = draw.textbbox((0, 0), "PLAY", font=font)
    tw = bbox[2] - bbox[0]
    draw.text(((size - tw) // 2, int(size * 0.70) - bbox[1]), "PLAY", font=font, fill=(255, 255, 255, 255))
    return img


def draw_wizard_images(icon_img: Image.Image) -> None:
    WIZARD_DIR.mkdir(parents=True, exist_ok=True)
    wiz = Image.new("RGB", (164, 314), (15, 23, 42))
    px = wiz.load()
    for y in range(314):
        t = y / 313.0
        r = int(15 * (1 - t) + 49 * t)
        g = int(23 * (1 - t) + 46 * t)
        b = int(42 * (1 - t) + 129 * t)
        for x in range(164):
            px[x, y] = (r, g, b)
    small_icon = icon_img.resize((88, 88), Image.Resampling.LANCZOS)
    wiz.paste(small_icon, (38, 42), small_icon)
    draw = ImageDraw.Draw(wiz)
    f1 = load_font(16)
    f2 = load_font(12)
    draw.text((14, 148), "Welfarego PLAYER", font=f1, fill=(255, 255, 255))
    draw.text((22, 178), "광고 없는 초경량 재생", font=f2, fill=(199, 210, 254))
    draw.text((22, 198), "기업·개인 상업적 무료", font=f2, fill=(199, 210, 254))
    wiz.save(WIZARD_DIR / "WizardImage.bmp", format="BMP")

    wsmall = Image.new("RGB", (55, 58), (255, 255, 255))
    ico48 = icon_img.resize((48, 48), Image.Resampling.LANCZOS)
    wsmall.paste(ico48, (3, 5), ico48)
    wsmall.save(WIZARD_DIR / "WizardSmall.bmp", format="BMP")


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    app_icon = draw_player_app_icon(512)
    app_icon.resize((256, 256), Image.Resampling.LANCZOS).save(IMAGES_DIR / "welfarego-player-256.png")
    app_icon.save(ICONS_DIR / "welfarego-player.ico", format="ICO", sizes=ICO_SIZES)

    file_icon = draw_media_file_icon(512)
    file_icon.resize((256, 256), Image.Resampling.LANCZOS).save(IMAGES_DIR / "media-file-256.png")
    file_icon.save(ICONS_DIR / "media-file.ico", format="ICO", sizes=ICO_SIZES)

    draw_wizard_images(app_icon)
    brand = json.loads((BRAND_DIR / "brand.json").read_text(encoding="utf-8"))
    print(f"[OK] Generated branding assets for {brand['product_name']} {brand['package_version']}")


if __name__ == "__main__":
    main()
