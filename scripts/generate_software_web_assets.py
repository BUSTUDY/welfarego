#!/usr/bin/env python3
"""Generate 1200x630 OG images and crisp Korean desktop UI previews for Welfarego ZIP, PLAYER & RECORDER (화면녹화기)."""

from __future__ import annotations

import shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OG_DIR = ROOT / "static" / "og"
SW_DIR = ROOT / "static" / "software"

FONT_BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
FONT_REG = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    path = FONT_BOLD if bold else FONT_REG
    if Path(path).exists():
        # Index 1 in NotoSansCJK-*.ttc is Korean (KR)
        return ImageFont.truetype(path, size, index=1)
    return ImageFont.load_default()


def draw_gradient(w: int, h: int, c1: tuple[int, int, int], c2: tuple[int, int, int]) -> Image.Image:
    img = Image.new("RGB", (w, h), c1)
    px = img.load()
    denom = float(w * 0.65 + h * 0.35)
    for y in range(h):
        for x in range(w):
            t = (x * 0.65 + y * 0.35) / denom
            px[x, y] = (
                int(c1[0] * (1 - t) + c2[0] * t),
                int(c1[1] * (1 - t) + c2[1] * t),
                int(c1[2] * (1 - t) + c2[2] * t),
            )
    return img


def draw_pill(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, bg, fg, fnt) -> int:
    bbox = draw.textbbox((0, 0), text, font=fnt)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad_x, pad_y = 18, 10
    w = tw + pad_x * 2
    h = th + pad_y * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, fill=bg)
    draw.text((x + pad_x - bbox[0], y + pad_y - bbox[1]), text, font=fnt, fill=fg)
    return w


def build_zip_og(icon_path: Path) -> None:
    img = draw_gradient(1200, 630, (11, 61, 66), (15, 118, 110))
    draw = ImageDraw.Draw(img)

    # Subtle decorative geometric rings
    draw.ellipse([860, -90, 1340, 390], outline=(45, 212, 191), width=2)
    draw.ellipse([930, 320, 1290, 680], outline=(94, 234, 212), width=2)

    # Right white feature card
    draw.rounded_rectangle([770, 74, 1136, 556], radius=28, fill=(255, 255, 255))
    icon = Image.open(icon_path).convert("RGBA").resize((124, 124), Image.Resampling.LANCZOS)
    img.paste(icon, (892, 112), icon)
    f_card_t = font(28, True)
    f_card_s = font(19, False)
    draw.text((846, 256), "Welfarego ZIP", font=f_card_t, fill=(15, 23, 42))
    draw.text((844, 298), "Windows 10/11 64-bit", font=f_card_s, fill=(71, 85, 105))
    features = [
        "✓ 개인·기업·기관 상업적 무료",
        "✓ 알아서 풀기 · 한글 깨짐 복구",
        "✓ ZIP · 7Z · RAR · TAR · ISO",
        "✓ AES-256 암호 · 분할 압축",
        "✓ 실행파일(.exe) 보안 경고",
    ]
    fy = 348
    for feat in features:
        draw.text((806, fy), feat, font=font(18, True), fill=(15, 118, 110))
        fy += 36

    # Left hero copy
    f_pill = font(20, True)
    w1 = draw_pill(draw, 72, 78, "기업 · 개인 · 기관 상업적 무료", (204, 251, 241), (17, 94, 89), f_pill)
    draw_pill(draw, 72 + w1 + 14, 78, "7-Zip 오픈소스", (245, 158, 11), (15, 23, 42), f_pill)

    draw.text((72, 152), "초경량 고속", font=font(60, True), fill=(255, 255, 255))
    draw.text((72, 228), "무료 압축 프로그램", font=font(60, True), fill=(153, 246, 228))
    draw.text((72, 326), "A사·B사 대신 가볍고 안전하게 — 7-Zip 엔진 기반", font=font(25, False), fill=(224, 242, 254))
    draw.text((72, 366), "탐색기 우클릭 알아서 풀기 · 압축 미리보기 · 오픈소스 라이선스 안내", font=font(22, False), fill=(204, 251, 241))

    # Bottom bar
    draw.rounded_rectangle([72, 466, 680, 546], radius=16, fill=(17, 94, 89))
    draw.text((100, 490), "welfarego.co.kr/zip   ·   Windows x64 원클릭 .exe", font=font(23, True), fill=(255, 255, 255))

    OG_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OG_DIR / "welfarego-zip-2026.png", format="PNG")


def build_player_og(icon_path: Path) -> None:
    img = draw_gradient(1200, 630, (11, 17, 32), (49, 46, 129))
    draw = ImageDraw.Draw(img)

    draw.ellipse([850, -80, 1340, 410], outline=(99, 102, 241), width=2)
    draw.ellipse([930, 310, 1290, 670], outline=(56, 189, 248), width=2)

    # Right dark-glass card
    draw.rounded_rectangle([770, 74, 1136, 556], radius=28, fill=(17, 24, 39), outline=(99, 102, 241), width=2)
    icon = Image.open(icon_path).convert("RGBA").resize((124, 124), Image.Resampling.LANCZOS)
    img.paste(icon, (892, 112), icon)
    draw.text((806, 256), "Welfarego PLAYER 2.0", font=font(24, True), fill=(255, 255, 255))
    draw.text((844, 296), "Windows 10/11 64-bit", font=font(19, False), fill=(165, 180, 252))
    features = [
        "✓ 개인·기업·기관 상업적 무료",
        "✓ 약 2MB 초경량 · 번들 설치 없음",
        "✓ MP4 · MOV · WMV · AVI · MP3",
        "✓ SMI·SRT 한글 자막 자동 복구",
        "✓ 0.25~4x 배속 · A-B 반복 · 캡처",
    ]
    fy = 348
    for feat in features:
        draw.text((800, fy), feat, font=font(18, True), fill=(199, 210, 254))
        fy += 36

    # Left hero copy
    f_pill = font(20, True)
    w1 = draw_pill(draw, 72, 78, "기업 · 개인 · 기관 상업적 무료", (224, 231, 255), (49, 46, 129), f_pill)
    draw_pill(draw, 72 + w1 + 14, 78, "MIT 오픈소스", (56, 189, 248), (15, 23, 42), f_pill)

    draw.text((72, 152), "초경량 고속", font=font(60, True), fill=(255, 255, 255))
    draw.text((72, 228), "무료 동영상 플레이어", font=font(60, True), fill=(165, 180, 252))
    draw.text((72, 326), "G사·P사 대신 가볍고 빠르게 — 약 2MB 단독 설치", font=font(24, False), fill=(226, 232, 240))
    draw.text((72, 366), "MP4 · MOV · WMV · AVI · SMI 자막 복구 · A-B 반복 · 90° 회전", font=font(22, False), fill=(199, 210, 254))

    draw.rounded_rectangle([72, 466, 695, 546], radius=16, fill=(55, 48, 163))
    draw.text((98, 490), "welfarego.co.kr/player  ·  Windows x64 원클릭 .exe", font=font(22, True), fill=(255, 255, 255))

    OG_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OG_DIR / "welfarego-player-2026.png", format="PNG")


def build_zip_preview(icon_path: Path) -> None:
    w, h = 1160, 740
    img = Image.new("RGB", (w, h), (241, 245, 249))
    draw = ImageDraw.Draw(img)

    # Outer desktop window frame
    draw.rounded_rectangle([24, 20, w - 24, h - 20], radius=16, fill=(255, 255, 255), outline=(203, 213, 225), width=2)
    # Title bar
    draw.rounded_rectangle([24, 20, w - 24, 64], radius=16, fill=(15, 118, 110))
    draw.rectangle([24, 48, w - 24, 64], fill=(15, 118, 110))
    icon = Image.open(icon_path).convert("RGBA").resize((26, 26), Image.Resampling.LANCZOS)
    img.paste(icon, (42, 30), icon)
    draw.text((78, 32), "2026_회사_행사자료_및_보고서.zip — Welfarego ZIP 1.0.0", font=font(16, True), fill=(255, 255, 255))
    draw.text((w - 115, 32), "—   □   ×", font=font(15, True), fill=(204, 251, 241))

    # Action toolbar
    draw.rectangle([26, 65, w - 26, 122], fill=(255, 255, 255))
    draw.line([26, 122, w - 26, 122], fill=(226, 232, 240), width=1)
    btns = [
        ("열기", True), ("새 압축", False), ("알아서 풀기", True), ("여기에 풀기", False),
        ("선택 풀기", False), ("무결성 검사", False), ("한글 인코딩: 자동 복구 ✓", False),
    ]
    bx = 42
    for label, primary in btns:
        f_b = font(14, True)
        tw = draw.textbbox((0, 0), label, font=f_b)[2]
        bw = tw + 26
        bg = (15, 118, 110) if primary else (241, 245, 249)
        fg = (255, 255, 255) if primary else (15, 23, 42)
        draw.rounded_rectangle([bx, 78, bx + bw, 110], radius=8, fill=bg, outline=(203, 213, 225) if not primary else bg)
        draw.text((bx + 13, 84), label, font=f_b, fill=fg)
        bx += bw + 10

    # Meta strip
    draw.rectangle([26, 123, w - 26, 174], fill=(248, 250, 252))
    draw.line([26, 174, w - 26, 174], fill=(226, 232, 240), width=1)
    draw.text((44, 132), "2026_회사_행사자료_및_보고서.zip", font=font(16, True), fill=(15, 23, 42))
    draw.text((44, 154), "항목 7개 · 원본 18.4 MB · 압축 11.2 MB · 한글 파일명(CP949) 자동 복구됨", font=font(12, False), fill=(15, 118, 110))
    draw.rounded_rectangle([w - 280, 135, w - 46, 164], radius=7, fill=(255, 255, 255), outline=(203, 213, 225))
    draw.text((w - 266, 141), "파일명 검색...", font=font(13, False), fill=(148, 163, 184))

    # Security warning banner
    draw.rectangle([26, 175, w - 26, 213], fill=(254, 242, 242))
    draw.line([26, 213, w - 26, 213], fill=(252, 165, 165), width=1)
    draw.text((44, 185), "⚠ 보안 주의: 압축 파일 안에 위장 실행파일 1건(청구서_확인.pdf.exe)이 감지되었습니다. 출처를 확인하세요.", font=font(13, True), fill=(185, 28, 28))

    # Split body: Left file table (26..780), Right instant preview (780..w-26)
    draw.line([780, 214, 780, h - 56], fill=(226, 232, 240), width=1)

    # Table header
    draw.rectangle([26, 214, 779, 248], fill=(241, 245, 249))
    headers = [(44, "경로 / 파일명"), (360, "크기"), (450, "압축 크기"), (545, "수정 날짜"), (655, "보안 · 비고")]
    for hx, ht in headers:
        draw.text((hx, 223), ht, font=font(13, True), fill=(51, 65, 85))

    rows = [
        ("01_2026_업무보고서.hwpx", "1.4 MB", "620 KB", "2026-12-01", "정상", False, False),
        ("02_분기_매출집계표.xlsx", "842 KB", "310 KB", "2026-12-01", "암호화", False, False),
        ("03_행사_단체사진_원본.jpg", "4.8 MB", "4.6 MB", "2026-11-30", "정상", True, False),
        ("04_회의록_요약.txt", "18.4 KB", "6.2 KB", "2026-12-02", "정상", False, False),
        ("05_발표자료_최종.pptx", "9.6 MB", "5.1 MB", "2026-11-29", "정상", False, False),
        ("06_안내포스터_고화질.png", "1.7 MB", "540 KB", "2026-11-28", "정상", False, False),
        ("청구서_확인.pdf.exe", "384 KB", "178 KB", "2026-12-02", "주의: 이중 확장자", False, True),
    ]
    ry = 252
    for name, sz, pk, dt, note, selected, danger in rows:
        if selected:
            draw.rectangle([26, ry, 779, ry + 48], fill=(204, 251, 241))
        elif danger:
            draw.rectangle([26, ry, 779, ry + 48], fill=(254, 242, 242))
        draw.line([26, ry + 48, 779, ry + 48], fill=(241, 245, 249), width=1)
        fg = (185, 28, 28) if danger else (15, 23, 42)
        draw.text((44, ry + 15), name, font=font(13.5, selected or danger), fill=fg)
        draw.text((360, ry + 15), sz, font=font(13, False), fill=(71, 85, 105))
        draw.text((450, ry + 15), pk, font=font(13, False), fill=(71, 85, 105))
        draw.text((545, ry + 15), dt, font=font(12.5, False), fill=(71, 85, 105))
        draw.text((655, ry + 15), note, font=font(12.5, danger), fill=(185, 28, 28) if danger else (15, 118, 110))
        ry += 48

    # Right preview pane
    draw.rectangle([781, 214, w - 26, h - 56], fill=(248, 250, 252))
    draw.text((800, 228), "즉시 미리보기 · 03_행사_단체사진_원본.jpg", font=font(13.5, True), fill=(15, 23, 42))
    # Stylized photo thumbnail inside preview card
    draw.rounded_rectangle([800, 258, w - 44, 494], radius=12, fill=(224, 242, 254), outline=(186, 230, 253), width=2)
    # Scenic sunset/mountains illustration inside thumbnail
    draw.ellipse([1015, 284, 1075, 344], fill=(251, 191, 36))
    draw.polygon([(802, 492), (910, 355), (1025, 492)], fill=(15, 118, 110))
    draw.polygon([(940, 492), (1040, 382), (w - 46, 492)], fill=(17, 94, 89))
    draw.rounded_rectangle([818, 444, 1005, 478], radius=8, fill=(255, 255, 255))
    draw.text((832, 452), "압축 풀기 없이 바로 확인 ✓", font=font(13, True), fill=(15, 118, 110))

    draw.rounded_rectangle([800, 514, w - 44, 658], radius=10, fill=(255, 255, 255), outline=(226, 232, 240))
    draw.text((818, 528), "파일 정보 (즉시 추출 없음)", font=font(13, True), fill=(15, 23, 42))
    draw.text((818, 558), "• 형식: JPEG 고화질 이미지 (4.8 MB)", font=font(12.5, False), fill=(71, 85, 105))
    draw.text((818, 584), "• 인코딩: 한글 파일명 정상 (UTF-8 / CP949)", font=font(12.5, False), fill=(71, 85, 105))
    draw.text((818, 610), "• 보안 상태: 안전 (실행 코드 없음)", font=font(12.5, True), fill=(15, 118, 110))

    # Bottom status bar
    draw.rectangle([26, h - 55, w - 26, h - 22], fill=(255, 255, 255))
    draw.line([26, h - 55, w - 26, h - 55], fill=(226, 232, 240), width=1)
    draw.text((44, h - 46), "준비 완료 · 7-Zip 26.06 x64 엔진 · 기업·개인·기관 상업적 무료", font=font(12.5, False), fill=(71, 85, 105))

    SW_DIR.mkdir(parents=True, exist_ok=True)
    img.save(SW_DIR / "zip-preview-1.0.0.png", format="PNG")


def build_player_preview(icon_path: Path) -> None:
    w, h = 1160, 740
    img = Image.new("RGB", (w, h), (15, 23, 42))
    draw = ImageDraw.Draw(img)

    # Outer dark cinema window
    draw.rounded_rectangle([24, 20, w - 24, h - 20], radius=16, fill=(11, 17, 32), outline=(51, 65, 85), width=2)

    # Top bar
    draw.rounded_rectangle([24, 20, w - 24, 72], radius=16, fill=(15, 23, 42))
    draw.rectangle([24, 52, w - 24, 72], fill=(15, 23, 42))
    draw.line([26, 72, w - 26, 72], fill=(30, 41, 59), width=1)
    icon = Image.open(icon_path).convert("RGBA").resize((26, 26), Image.Resampling.LANCZOS)
    img.paste(icon, (42, 34), icon)
    draw.text((78, 36), "2026_직무교육_안내영상.mp4 — Welfarego PLAYER 2.0.0", font=font(15, True), fill=(226, 232, 240))
    top_btns = ["열기", "자막 열기", "좌우 반전", "화면: 맞춤", "항상 위", "재생목록"]
    f_b = font(13, True)
    btn_widths = [draw.textbbox((0, 0), label, font=f_b)[2] + 22 for label in top_btns]
    total_bw = sum(btn_widths) + 8 * (len(top_btns) - 1)
    tbx = (w - 40) - total_bw
    for idx, (label, bw) in enumerate(zip(top_btns, btn_widths)):
        bg = (79, 70, 229) if idx == 0 else (30, 41, 59)
        draw.rounded_rectangle([tbx, 31, tbx + bw, 61], radius=7, fill=bg, outline=(71, 85, 105))
        draw.text((tbx + 11, 37), label, font=f_b, fill=(255, 255, 255))
        tbx += bw + 8

    # Video canvas (left 26..870, top 73..596) — cinema sunset horizon + crisp Korean subtitle!
    v_w, v_h = 844, 523
    cinema = draw_gradient(v_w, v_h, (13, 27, 58), (38, 66, 126))
    cdraw = ImageDraw.Draw(cinema)
    # Widescreen landscape silhouette inside cinema screen
    cdraw.ellipse([545, 76, 655, 186], fill=(253, 186, 116))
    cdraw.polygon([(0, 395), (190, 238), (390, 395)], fill=(23, 37, 84))
    cdraw.polygon([(270, 395), (505, 195), (760, 395)], fill=(30, 58, 138))
    cdraw.polygon([(590, 395), (745, 265), (844, 395)], fill=(23, 37, 84))
    cdraw.rectangle([0, 395, v_w, v_h], fill=(15, 23, 42))
    # Subtle OSD top-left badge
    osd_text = "재생 배속 1.25x · 다크 시네마 모드"
    f_osd = font(14, True)
    osd_w = cdraw.textbbox((0, 0), osd_text, font=f_osd)[2]
    cdraw.rounded_rectangle([24, 22, 24 + osd_w + 28, 62], radius=10, fill=(15, 23, 42))
    cdraw.text((38, 32), osd_text, font=f_osd, fill=(165, 180, 252))
    # Centered crisp Korean subtitle overlay (SMI auto-recovered!)
    cdraw.rounded_rectangle([96, 412, 748, 494], radius=12, fill=(9, 13, 24))
    f_sub = font(21, True)
    line1 = "번들 설치 없이 동영상과 한글 자막(SMI·SRT)을"
    line2 = "가장 가볍고 선명하게 재생합니다."
    w1 = cdraw.textbbox((0, 0), line1, font=f_sub)[2]
    w2 = cdraw.textbbox((0, 0), line2, font=f_sub)[2]
    cdraw.text(((v_w - w1) // 2, 424), line1, font=f_sub, fill=(255, 255, 255))
    cdraw.text(((v_w - w2) // 2, 458), line2, font=f_sub, fill=(253, 224, 71))
    img.paste(cinema, (26, 73))

    # Right playlist sidebar (871..w-26)
    draw.rectangle([871, 73, w - 26, 596], fill=(17, 24, 39))
    draw.line([871, 73, 871, 596], fill=(30, 41, 59), width=1)
    draw.text((888, 88), "재생목록 (5)", font=font(14, True), fill=(255, 255, 255))
    tracks = [
        ("▶ 01. 2026_직무교육_안내영상.mp4", "18:42", True),
        ("   02. 안전수칙_교육자료.mov", "06:15", False),
        ("   03. 행사_스케치_원본.wmv", "12:08", False),
        ("   04. 어르신_건강체조.avi", "24:30", False),
        ("   05. 힐링_배경음악.mp3", "42:10", False),
    ]
    ty = 122
    for title, dur, active in tracks:
        if active:
            draw.rounded_rectangle([884, ty, w - 38, ty + 46], radius=8, fill=(49, 46, 129))
        draw.text((894, ty + 8), title, font=font(12.5, active), fill=(255, 255, 255) if active else (203, 213, 225))
        draw.text((898, ty + 26), dur, font=font(11, False), fill=(165, 180, 252) if active else (100, 116, 139))
        ty += 54

    draw.rounded_rectangle([886, 488, w - 40, 578], radius=10, fill=(15, 23, 42), outline=(51, 65, 85))
    draw.text((898, 500), "자막 자동 복구 (CP949 → UTF-8)", font=font(12.5, True), fill=(56, 189, 248))
    draw.text((898, 526), "• 2026_직무교육_안내영상.smi", font=font(12, False), fill=(226, 232, 240))
    draw.text((898, 548), "• 싱크: +0.0초 · 크기: 26pt", font=font(12, False), fill=(148, 163, 184))

    # Bottom Control Deck (597..h-22)
    draw.rectangle([26, 597, w - 26, h - 22], fill=(15, 23, 42))
    draw.line([26, 597, w - 26, 597], fill=(30, 41, 59), width=1)

    # Seek bar
    draw.rounded_rectangle([46, 616, 986, 626], radius=5, fill=(51, 65, 85))
    draw.rounded_rectangle([46, 616, 460, 626], radius=5, fill=(99, 102, 241))
    draw.ellipse([452, 612, 468, 630], fill=(255, 255, 255))
    draw.text((1002, 612), "08:14 / 18:42", font=font(14, True), fill=(203, 213, 225))

    # Controls row
    ctrls = [
        ("◀ 이전", False), ("II 일시정지", True), ("다음 ▶", False),
        ("1.25x", False), ("A-B 반복", False), ("90° 회전", False), ("캡처 PNG", False), ("자막 ±0.1s", False),
    ]
    cx = 46
    for label, accent in ctrls:
        f_c = font(13, True)
        tw = draw.textbbox((0, 0), label, font=f_c)[2]
        bw = tw + 22
        bg = (79, 70, 229) if accent else (30, 41, 59)
        draw.rounded_rectangle([cx, 650, cx + bw, 686], radius=8, fill=bg, outline=(71, 85, 105))
        draw.text((cx + 11, 658), label, font=f_c, fill=(255, 255, 255))
        cx += bw + 8

    # Volume 0~100% gauge on right
    draw.text((838, 658), "볼륨", font=font(13, True), fill=(203, 213, 225))
    draw.rounded_rectangle([880, 664, 992, 672], radius=4, fill=(51, 65, 85))
    draw.rounded_rectangle([880, 664, 975, 672], radius=4, fill=(56, 189, 248))
    draw.text((1002, 658), "85%", font=font(14, True), fill=(56, 189, 248))
    draw.rounded_rectangle([1056, 650, w - 42, 686], radius=8, fill=(79, 70, 229))
    draw.text((1068, 658), "전체", font=font(13, True), fill=(255, 255, 255))

    SW_DIR.mkdir(parents=True, exist_ok=True)
    img.save(SW_DIR / "player-preview-2.0.0.png", format="PNG")


def build_recorder_og(icon_path: Path) -> None:
    img = draw_gradient(1200, 630, (11, 19, 28), (18, 78, 70))
    draw = ImageDraw.Draw(img)

    draw.ellipse([850, -80, 1340, 410], outline=(52, 211, 153), width=2)
    draw.ellipse([930, 310, 1290, 670], outline=(110, 231, 183), width=2)

    # Right dark-glass card
    draw.rounded_rectangle([770, 74, 1136, 556], radius=28, fill=(16, 22, 31), outline=(97, 231, 174), width=2)
    icon = Image.open(icon_path).convert("RGBA").resize((124, 124), Image.Resampling.LANCZOS)
    img.paste(icon, (892, 112), icon)
    draw.text((866, 256), "화면녹화기", font=font(30, True), fill=(255, 255, 255))
    draw.text((844, 300), "Windows 10/11 64-bit", font=font(19, False), fill=(167, 243, 208))
    features = [
        "✓ 개인·기업·기관 상업적 무료",
        "✓ 모니터 · 창 · 영역 녹화",
        "✓ PC 소리 + 마이크 동시 녹음",
        "✓ 480p~4K · 30~120fps MP4",
        "✓ 단축키 Ctrl+Shift+F9",
    ]
    fy = 348
    for feat in features:
        draw.text((800, fy), feat, font=font(18, True), fill=(209, 250, 229))
        fy += 36

    f_pill = font(20, True)
    w1 = draw_pill(draw, 72, 78, "기업 · 개인 · 기관 상업적 무료", (209, 250, 229), (6, 78, 59), f_pill)
    draw_pill(draw, 72 + w1 + 14, 78, "0BSD 오픈소스", (97, 231, 174), (15, 23, 42), f_pill)

    draw.text((72, 152), "가볍고 간편한", font=font(60, True), fill=(255, 255, 255))
    draw.text((72, 228), "무료 화면녹화기", font=font(60, True), fill=(110, 231, 183))
    draw.text((72, 326), "화면 · 게임 · 특정 창을 선명한 MP4로 저장", font=font(24, False), fill=(226, 232, 240))
    draw.text((72, 366), "회원가입·워터마크 없이 단축키 한 번으로 시작·종료", font=font(22, False), fill=(167, 243, 208))

    draw.rounded_rectangle([72, 466, 700, 546], radius=16, fill=(6, 95, 70))
    draw.text((98, 490), "welfarego.co.kr/recorder  ·  Windows x64 원클릭 .exe", font=font(22, True), fill=(255, 255, 255))

    OG_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OG_DIR / "welfarego-recorder-2026.png", format="PNG")


def build_recorder_preview(icon_path: Path) -> None:
    """Faithful mock of the 화면녹화기 main window (748x722 client) used on /recorder."""
    bg, card, field = (16, 22, 31), (26, 34, 47), (35, 46, 61)
    outline, text, muted = (58, 73, 94), (237, 242, 250), (177, 190, 208)
    accent, ink = (97, 231, 174), (14, 35, 29)
    w, h = 800, 800
    ox, oy = 26, 54  # client-area origin on the canvas
    img = Image.new("RGB", (w, h), (12, 17, 26))
    draw = ImageDraw.Draw(img)

    draw.rounded_rectangle([ox, 22, ox + 748, oy + 722], radius=10, fill=bg, outline=(51, 65, 85), width=2)
    draw.rounded_rectangle([ox, 22, ox + 748, oy], radius=10, fill=(24, 31, 43))
    draw.rectangle([ox + 1, oy - 10, ox + 747, oy], fill=(24, 31, 43))
    small_icon = Image.open(icon_path).convert("RGBA").resize((18, 18), Image.Resampling.LANCZOS)
    img.paste(small_icon, (ox + 12, 29), small_icon)
    draw.text((ox + 38, 28), "화면녹화기", font=font(14, True), fill=text)
    draw.line([ox + 748 - 28, 32, ox + 748 - 18, 42], fill=muted, width=2)
    draw.line([ox + 748 - 28, 42, ox + 748 - 18, 32], fill=muted, width=2)
    draw.line([ox + 748 - 62, 38, ox + 748 - 52, 38], fill=muted, width=2)

    def box(x, y, bw, bh, fill, line=None, radius=7):
        draw.rounded_rectangle([ox + x, oy + y, ox + x + bw, oy + y + bh], radius=radius, fill=fill, outline=line)

    def label(x, y, value, fnt, fill):
        draw.text((ox + x, oy + y), value, font=fnt, fill=fill)

    def right_label(right, y, value, fnt, fill):
        width = draw.textbbox((0, 0), value, font=fnt)[2]
        draw.text((ox + right - width, oy + y), value, font=fnt, fill=fill)

    def combo(x, y, bw, bh, value):
        box(x, y, bw, bh, field, outline)
        label(x + 12, y + 7, value, font(14, False), text)
        mx, my = ox + x + bw - 22, oy + y + bh // 2
        draw.line([mx, my - 3, mx + 5, my + 3, mx + 10, my - 3], fill=muted, width=2)

    def button(x, y, bw, bh, value, fill=field, fg=text, fnt=None, line=outline):
        box(x, y, bw, bh, fill, line)
        fnt = fnt or font(13, True)
        tw = draw.textbbox((0, 0), value, font=fnt)[2]
        label(x + (bw - tw) // 2, y + (bh - 18) // 2, value, fnt, fg)

    def check(x, y, value, checked):
        box(x, y + 3, 18, 18, accent if checked else field, None if checked else outline, radius=4)
        if checked:
            draw.line([ox + x + 4, oy + y + 13, ox + x + 8, oy + y + 17, ox + x + 15, oy + y + 7], fill=ink, width=3)
        label(x + 28, y + 2, value, font(14, False), text)

    # Header
    box(25, 26, 50, 50, bg, None)
    img.paste(Image.open(icon_path).convert("RGBA").resize((50, 50), Image.Resampling.LANCZOS), (ox + 25, oy + 26),
              Image.open(icon_path).convert("RGBA").resize((50, 50), Image.Resampling.LANCZOS))
    label(88, 14, "화면녹화기", font(33, True), text)
    label(91, 68, "모니터, 창, 지정 영역을 MP4로 저장", font(12, False), muted)
    mono = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
    timer_font = ImageFont.truetype(mono, 28) if Path(mono).exists() else font(28, True)
    right_label(723, 26, "00:00:00", timer_font, text)
    right_label(723, 66, "●  대기 중", font(14, True), accent)

    # Capture card
    box(24, 108, 700, 427, card, outline, radius=10)
    cx, cy = 24, 108
    label(cx + 22, cy + 15, "녹화 대상", font(14, True), text)
    label(cx + 440, cy + 15, "전역 단축키", font(14, True), text)
    combo(cx + 22, cy + 48, 390, 34, "활성 창 모니터 (자동)")
    combo(cx + 440, cy + 48, 238, 34, "Ctrl + Shift + F9")
    label(cx + 22, cy + 91, "활성 창이 있는 모니터를 녹화합니다", font(12, False), muted)
    button(cx + 297, cy + 87, 115, 31, "대상 선택")
    label(cx + 440, cy + 92, "같은 키로 시작 · 종료", font(12, False), muted)

    label(cx + 22, cy + 128, "화질", font(14, True), text)
    presets = [("중간화질", "기본 720p · 30 fps"), ("고화질", "기본 1080p · 60 fps"),
               ("매우 고화질", "기본 1440p · 60 fps"), ("초고화질", "기본 4K · 60 fps")]
    for i, (name, detail) in enumerate(presets):
        active = i == 1
        box(cx + 22 + i * 165, cy + 160, 161, 63, (30, 70, 62) if active else field, accent if active else outline)
        label(cx + 36 + i * 165, cy + 172, name, font(14, True), text)
        label(cx + 36 + i * 165, cy + 196, detail, font(12, False), muted)

    label(cx + 22, cy + 236, "최대 해상도", font(14, True), text)
    combo(cx + 22, cy + 263, 310, 34, "프리셋 기본 (1080p)")
    label(cx + 361, cy + 236, "프레임 속도 (FPS)", font(14, True), text)
    box(cx + 361, cy + 266, 122, 30, field, outline, radius=3)
    label(cx + 410, cy + 271, "60", font(14, False), text)
    button(cx + 498, cy + 263, 130, 32, "프리셋값으로")

    label(cx + 22, cy + 312, "소리", font(14, True), text)
    check(cx + 22, cy + 338, "PC 소리 (앱 · 게임)", True)
    check(cx + 253, cy + 338, "마이크", False)
    draw.line([ox + cx + 22, oy + cy + 378, ox + cx + 678, oy + cy + 378], fill=outline, width=1)
    check(cx + 22, cy + 388, "녹화 시작 시 창 숨기기", True)
    check(cx + 253, cy + 388, "GPU 인코딩 우선", True)

    # Storage card
    box(24, 545, 700, 92, card, outline, radius=10)
    label(24 + 22, 545 + 10, "저장 폴더", font(14, True), text)
    box(24 + 22, 545 + 40, 398, 32, field, outline, radius=3)
    label(24 + 34, 545 + 46, "C:\\Users\\사용자\\Videos\\화면 녹화", font(13, False), text)
    button(24 + 432, 545 + 38, 116, 35, "폴더 변경")
    button(24 + 560, 545 + 38, 118, 35, "폴더 열기")

    button(24, 649, 263, 46, "●  녹화 시작", fill=accent, fg=ink, fnt=font(16, True), line=accent)
    button(300, 649, 152, 46, "최근 영상 재생", fnt=font(14, True))

    SW_DIR.mkdir(parents=True, exist_ok=True)
    img.save(SW_DIR / "recorder-preview-1.2.0.png", format="PNG")


def build_office_og(icon_path: Path) -> None:
    img = draw_gradient(1200, 630, (23, 37, 84), (33, 81, 200))
    draw = ImageDraw.Draw(img)

    draw.ellipse([860, -90, 1340, 390], outline=(96, 165, 250), width=2)
    draw.ellipse([930, 320, 1290, 680], outline=(147, 197, 253), width=2)

    # Right white feature card
    draw.rounded_rectangle([770, 74, 1136, 556], radius=28, fill=(255, 255, 255))
    icon = Image.open(icon_path).convert("RGBA").resize((118, 118), Image.Resampling.LANCZOS)
    img.paste(icon, (894, 110), icon)
    draw.text((826, 248), "Welfarego OFFICE", font=font(26, True), fill=(15, 23, 42))
    draw.text((844, 288), "Windows 10/11 64-bit", font=font(19, False), fill=(71, 85, 105))
    features = [
        "✓ 워드·엑셀·PPT·PDF 호환",
        "✓ 100% 한국어 모던 리본 UI",
        "✓ 상업적 무료 · PC 대수 무제한",
        "✓ 오프라인 로컬 문서 보관",
        "✓ 오픈소스 라이선스 안내서 발급",
    ]
    fy = 340
    for feat in features:
        draw.text((804, fy), feat, font=font(18, True), fill=(29, 78, 216))
        fy += 36

    # Left hero copy
    f_pill = font(20, True)
    w1 = draw_pill(draw, 72, 78, "기업 · 개인 · 기관 상업적 무료", (219, 234, 254), (30, 58, 138), f_pill)
    draw_pill(draw, 72 + w1 + 14, 78, "MPL-2.0 오픈소스", (250, 204, 21), (15, 23, 42), f_pill)

    draw.text((72, 152), "비용·저작권 걱정 없는", font=font(58, True), fill=(255, 255, 255))
    draw.text((72, 228), "무료 오피스 프로그램", font=font(58, True), fill=(191, 219, 254))
    draw.text((72, 326), "MS 워드(.docx)·엑셀(.xlsx)·파워포인트(.pptx) 호환", font=font(24, False), fill=(224, 242, 254))
    draw.text((72, 366), "100% 한국어 모던 리본 UI · 오픈소스 라이선스 안내서 발급", font=font(22, False), fill=(191, 219, 254))

    draw.rounded_rectangle([72, 466, 695, 546], radius=16, fill=(30, 58, 138))
    draw.text((98, 490), "welfarego.co.kr/office  ·  Windows x64 원클릭 .exe", font=font(22, True), fill=(255, 255, 255))

    OG_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OG_DIR / "welfarego-office-2026.png", format="PNG")


def patch_portal_og_pill() -> None:
    """Update the green badge inside static/og/welfarego-2026.png to '무료 설치'."""
    portal_og = OG_DIR / "welfarego-2026.png"
    if not portal_og.exists():
        return
    im = Image.open(portal_og).convert("RGB")
    draw = ImageDraw.Draw(im)
    x0, y0, x1, y1 = 1022, 470, 1098, 501
    draw.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=(21, 128, 61))
    f_btn = font(14, True)
    label = "무료 설치"
    bbox = draw.textbbox((0, 0), label, font=f_btn)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = x0 + (x1 - x0 - tw) // 2 - bbox[0]
    ty = y0 + (y1 - y0 - th) // 2 - bbox[1]
    draw.text((tx, ty), label, font=f_btn, fill=(255, 255, 255))
    im.save(portal_og, format="PNG")
    shutil.copy2(portal_og, OG_DIR / "welfare.png")


def build_childcenter_og() -> None:
    img = draw_gradient(1200, 630, (13, 74, 70), (15, 118, 110))
    draw = ImageDraw.Draw(img)

    # Subtle decorative geometric rings
    draw.ellipse([860, -90, 1340, 390], outline=(94, 234, 212), width=2)
    draw.ellipse([930, 320, 1290, 680], outline=(167, 243, 208), width=2)

    # Right white feature card
    draw.rounded_rectangle([762, 66, 1138, 564], radius=28, fill=(255, 255, 255))
    # Minimal house + child icon badge
    draw.rounded_rectangle([896, 98, 1004, 206], radius=24, fill=(209, 250, 229))
    draw.polygon([(950, 116), (914, 148), (986, 148)], fill=(15, 118, 110))
    draw.rectangle([924, 148, 976, 190], fill=(15, 118, 110))
    draw.ellipse([942, 154, 958, 170], fill=(255, 255, 255))
    draw.pieslice([934, 172, 966, 198], 180, 360, fill=(255, 255, 255))

    draw.text((806, 224), "2026 지역아동센터 포털", font=font(27, True), fill=(15, 23, 42))
    draw.text((834, 266), "제5기 평가 · 2026 사업안내", font=font(18, False), fill=(71, 85, 105))
    features = [
        "✓ 제5기 17개 지표(100점) 자가진단",
        "✓ 2026 인건비·우선돌봄 50% 판정",
        "✓ 관찰·상담·급식·귀가 자동화 4종",
        "✓ 표준서식 20종 HWPX·DOCX·XLSX",
        "✓ 가입·서버전송 없이 100% 무료",
    ]
    fy = 318
    for feat in features:
        draw.text((792, fy), feat, font=font(18, True), fill=(15, 118, 110))
        fy += 42

    # Left hero copy
    f_pill = font(20, True)
    w1 = draw_pill(draw, 72, 78, "제5기 정기평가 (2024~2026)", (209, 250, 229), (15, 95, 89), f_pill)
    draw_pill(draw, 72 + w1 + 14, 78, "2026 사업안내 반영", (254, 240, 138), (15, 23, 42), f_pill)

    draw.text((72, 152), "2026 지역아동센터", font=font(60, True), fill=(255, 255, 255))
    draw.text((72, 228), "평가 · 운영 · 표준서식", font=font(58, True), fill=(167, 243, 208))
    draw.text((72, 326), "17개 평가지표 자가진단 · 2026 인건비/10대 개정사항", font=font(24, False), fill=(224, 242, 254))
    draw.text((72, 366), "센터명 자동 기입 표준서식 20종(한글·워드·엑셀) 무료 제공", font=font(22, False), fill=(209, 250, 229))

    draw.rounded_rectangle([72, 466, 706, 546], radius=16, fill=(11, 92, 86))
    draw.text((98, 490), "welfarego.co.kr/childcenter  ·  무료 실무 지원 포털", font=font(22, True), fill=(255, 255, 255))

    OG_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OG_DIR / "welfarego-childcenter-2026.png", format="PNG")


def main() -> None:
    zip_ico = ROOT / "desktop" / "zip" / "branding" / "images" / "welfarego-zip-256.png"
    player_ico = ROOT / "desktop" / "player" / "branding" / "images" / "welfarego-player-256.png"
    recorder_ico = ROOT / "desktop" / "recorder" / "branding" / "images" / "welfarego-recorder-256.png"
    office_ico = ROOT / "office" / "branding" / "images" / "soffice.png"
    SW_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(zip_ico, SW_DIR / "zip-icon.png")
    shutil.copy2(player_ico, SW_DIR / "player-icon.png")
    shutil.copy2(recorder_ico, SW_DIR / "recorder-icon.png")
    build_zip_og(zip_ico)
    build_player_og(player_ico)
    build_recorder_og(recorder_ico)
    build_office_og(office_ico)
    build_childcenter_og()
    patch_portal_og_pill()
    build_zip_preview(zip_ico)
    build_player_preview(player_ico)
    build_recorder_preview(recorder_ico)
    print("[OK] Generated OG images (1200x630) and UI previews in static/og/ and static/software/")


if __name__ == "__main__":
    main()
