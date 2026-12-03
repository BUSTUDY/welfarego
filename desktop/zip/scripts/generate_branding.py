#!/usr/bin/env python3
"""Generate 100% original branding icons & Inno Setup wizard bitmaps for Welfarego ZIP."""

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


def draw_zip_app_icon(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = int(size * 0.06)
    radius = int(size * 0.22)

    # Diagonal teal-emerald gradient tile
    tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = tile.load()
    c1 = (15, 118, 110)   # #0F766E
    c2 = (13, 148, 136)   # #0D9488
    c3 = (17, 94, 89)     # #115E59
    for y in range(size):
        for x in range(size):
            t = (x * 0.55 + y * 0.45) / float(size)
            r = int(c2[0] * (1 - t) + c3[0] * t)
            g = int(c2[1] * (1 - t) + c3[1] * t)
            b = int(c2[2] * (1 - t) + c3[2] * t)
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([pad, pad, size - pad, size - pad], radius=radius, fill=255)
    img.paste(tile, (0, 0), mask)

    # Stylized clean archive box + zipper track in white & warm amber
    bx0, by0 = int(size * 0.22), int(size * 0.20)
    bx1, by1 = int(size * 0.78), int(size * 0.80)
    draw.rounded_rectangle([bx0, by0, bx1, by1], radius=int(size * 0.08), fill=(255, 255, 255, 245))

    # Top lid flap
    flap_h = int(size * 0.14)
    draw.rounded_rectangle([bx0, by0, bx1, by0 + flap_h], radius=int(size * 0.06), fill=(204, 251, 241, 255))

    # Zipper teeth along center
    cx = size // 2
    tooth_w = int(size * 0.055)
    tooth_h = int(size * 0.036)
    for idx in range(7):
        ty = int(size * 0.24) + idx * int(size * 0.052)
        if idx % 2 == 0:
            draw.rounded_rectangle([cx - tooth_w - 2, ty, cx + 2, ty + tooth_h], radius=4, fill=(15, 118, 110, 255))
        else:
            draw.rounded_rectangle([cx - 2, ty, cx + tooth_w + 2, ty + tooth_h], radius=4, fill=(15, 118, 110, 255))

    # Amber zipper slider pull tab
    slider_y = int(size * 0.60)
    draw.rounded_rectangle(
        [cx - int(size * 0.075), slider_y, cx + int(size * 0.075), slider_y + int(size * 0.14)],
        radius=int(size * 0.035),
        fill=(245, 158, 11, 255),
    )
    draw.ellipse(
        [cx - int(size * 0.028), slider_y + int(size * 0.072), cx + int(size * 0.028), slider_y + int(size * 0.128)],
        fill=(255, 255, 255, 255),
    )
    return img


def draw_archive_file_icon(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    x0, y0, x1, y1 = int(size * 0.14), int(size * 0.08), int(size * 0.86), int(size * 0.92)
    draw.rounded_rectangle([x0, y0, x1, y1], radius=int(size * 0.08), fill=(255, 255, 255, 255), outline=(15, 118, 110, 255), width=max(4, size // 28))
    # Bottom teal badge
    draw.rounded_rectangle([x0 + 18, int(size * 0.60), x1 - 18, y1 - 18], radius=int(size * 0.05), fill=(15, 118, 110, 255))
    font = load_font(int(size * 0.19))
    bbox = draw.textbbox((0, 0), "ZIP", font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(((size - tw) // 2, int(size * 0.65) - bbox[1]), "ZIP", font=font, fill=(255, 255, 255, 255))
    # Zipper strip above badge
    cx = size // 2
    for idx in range(5):
        ty = int(size * 0.16) + idx * int(size * 0.075)
        dx = -int(size * 0.05) if idx % 2 == 0 else 0
        draw.rounded_rectangle([cx + dx, ty, cx + dx + int(size * 0.06), ty + int(size * 0.045)], radius=4, fill=(245, 158, 11, 255))
    return img


def draw_wizard_images(icon_img: Image.Image) -> None:
    WIZARD_DIR.mkdir(parents=True, exist_ok=True)
    # 164x314 side banner
    wiz = Image.new("RGB", (164, 314), (15, 118, 110))
    px = wiz.load()
    for y in range(314):
        t = y / 313.0
        r = int(17 * (1 - t) + 15 * t)
        g = int(94 * (1 - t) + 118 * t)
        b = int(89 * (1 - t) + 110 * t)
        for x in range(164):
            px[x, y] = (r, g, b)
    small_icon = icon_img.resize((88, 88), Image.Resampling.LANCZOS)
    wiz.paste(small_icon, (38, 42), small_icon)
    draw = ImageDraw.Draw(wiz)
    f1 = load_font(18)
    f2 = load_font(12)
    draw.text((22, 148), "Welfarego ZIP", font=f1, fill=(255, 255, 255))
    draw.text((22, 178), "광고 없는 무료 압축", font=f2, fill=(204, 251, 241))
    draw.text((22, 198), "기업·개인 상업적 무료", font=f2, fill=(204, 251, 241))
    wiz.save(WIZARD_DIR / "WizardImage.bmp", format="BMP")

    # 55x58 top-right small icon
    wsmall = Image.new("RGB", (55, 58), (255, 255, 255))
    ico48 = icon_img.resize((48, 48), Image.Resampling.LANCZOS)
    wsmall.paste(ico48, (3, 5), ico48)
    wsmall.save(WIZARD_DIR / "WizardSmall.bmp", format="BMP")


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    app_icon = draw_zip_app_icon(512)
    app_icon.resize((256, 256), Image.Resampling.LANCZOS).save(IMAGES_DIR / "welfarego-zip-256.png")
    app_icon.save(ICONS_DIR / "welfarego-zip.ico", format="ICO", sizes=ICO_SIZES)

    file_icon = draw_archive_file_icon(512)
    file_icon.resize((256, 256), Image.Resampling.LANCZOS).save(IMAGES_DIR / "archive-file-256.png")
    file_icon.save(ICONS_DIR / "archive-file.ico", format="ICO", sizes=ICO_SIZES)

    draw_wizard_images(app_icon)
    brand = json.loads((BRAND_DIR / "brand.json").read_text(encoding="utf-8"))
    print(f"[OK] Generated branding assets for {brand['product_name']} {brand['package_version']}")


if __name__ == "__main__":
    main()
