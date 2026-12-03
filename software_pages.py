# -*- coding: utf-8 -*-
"""Welfarego ZIP (무료 압축 프로그램) 및 Welfarego PLAYER (초경량 무료 동영상 플레이어) 배포·안내 라우트."""

from __future__ import annotations

import io
import json
import os
import zipfile
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

from flask import Blueprint, Response, current_app, redirect, render_template, request

from office_log import (
    allocate_certificate_no,
    record_software_certificate,
    record_software_download,
    validate_org_name,
    validate_user_count,
)

software_bp = Blueprint("software", __name__)

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent
DESKTOP_DIR = ROOT / "desktop"

DEFAULT_ZIP_VERSION = "1.0.0"
DEFAULT_ZIP_TAG = "zip-v1.0.0"
DEFAULT_ZIP_EXE_URL = (
    f"https://github.com/BUSTUDY/welfarego/releases/download/{DEFAULT_ZIP_TAG}/"
    f"WelfaregoZIP_{DEFAULT_ZIP_VERSION}_Setup_x64.exe"
)

DEFAULT_PLAYER_VERSION = "1.0.0"
DEFAULT_PLAYER_TAG = "player-v1.0.0"
DEFAULT_PLAYER_EXE_URL = (
    f"https://github.com/BUSTUDY/welfarego/releases/download/{DEFAULT_PLAYER_TAG}/"
    f"WelfaregoPLAYER_{DEFAULT_PLAYER_VERSION}_Setup_x64.exe"
)


def _korea_today():
    return datetime.now(KST).date()


def _load_brand(slug: str) -> dict:
    brand_path = DESKTOP_DIR / slug / "branding" / "brand.json"
    try:
        return json.loads(brand_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        if slug == "zip":
            return {
                "product_name": "Welfarego ZIP",
                "package_version": DEFAULT_ZIP_VERSION,
                "release_tag": DEFAULT_ZIP_TAG,
                "upstream_engine_name": "7-Zip",
                "upstream_engine_version": "26.06",
                "upstream_source_url": "https://github.com/ip7z/7zip/releases/tag/26.06",
                "release_notes_url": "https://github.com/BUSTUDY/welfarego/releases",
            }
        return {
            "product_name": "Welfarego PLAYER",
            "package_version": DEFAULT_PLAYER_VERSION,
            "release_tag": DEFAULT_PLAYER_TAG,
            "upstream_engine_name": "libmpv / FFmpeg",
            "upstream_engine_version": "20261111",
            "upstream_winbuild_url": "https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261111",
            "release_notes_url": "https://github.com/BUSTUDY/welfarego/releases",
        }


def _attachment_response(payload_bytes: bytes, filename: str, mimetype: str) -> Response:
    encoded = quote(filename)
    headers = {
        "Content-Disposition": f"attachment; filename*=UTF-8''{encoded}",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
    }
    return Response(payload_bytes, mimetype=mimetype, headers=headers)


@lru_cache(maxsize=4)
def _build_desktop_source_zip(slug: str, ver: str) -> bytes:
    app_dir = DESKTOP_DIR / slug
    prefix = f"Welfarego{slug.upper()}_{ver}_Source"
    include_roots = [
        "LICENSE",
        "NOTICE",
        "README.md",
        "branding/brand.json",
        "legal",
        "src",
        "installer",
        "scripts",
    ]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for item in include_roots:
            p = app_dir / item
            if p.is_file():
                zf.write(p, arcname=f"{prefix}/{item}")
            elif p.is_dir():
                for sub in sorted(p.rglob("*")):
                    if sub.is_file() and "__pycache__" not in sub.parts and sub.suffix != ".pyc":
                        rel = sub.relative_to(app_dir).as_posix()
                        zf.write(sub, arcname=f"{prefix}/{rel}")
    return buf.getvalue()


ZIP_FAQS = [
    (
        "회사·기업·소상공인·관공서에서 상업적으로 무료 사용해도 100% 합법인가요?",
        "네, 개인·일반 기업·소상공인·공공기관·학교·사회복지시설 구분 없이 상업적·업무적 사용이 100% 합법이며 무료입니다. Welfarego ZIP 본체는 MPL-2.0, 내장된 공식 7-Zip 엔진은 GNU LGPL-2.1+ 라이선스로 배포되며 PC 대수 제한이 전혀 없습니다. 요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.",
    ),
    (
        "6개월마다 재설치가 필요한가요? 유료로 전환되는 건 아닌가요?",
        "요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다. 컴퓨터에 설치한 날로부터 최대 6개월간 사용할 수 있고, 만료 5일 전부터 실행할 때마다 팝업으로 미리 안내해 드리며 홈페이지(welfarego.co.kr/zip)에서 최신 무료 버전을 받아 덮어 설치하면 바로 이어서 사용할 수 있습니다.",
    ),
    (
        "A사·B사 압축 프로그램과 비교해서 어떤 점이 다른가요?",
        "A사 압축 프로그램은 기업/기관 무료 사용이 불가능하고, B사 무료판에는 배너 광고가 표시됩니다. Welfarego ZIP은 광고·팝업·제휴 프로그램이 0%이며, 탐색기 우클릭 '알아서 풀기', 한글 파일명 깨짐(CP949/macOS NFD) 자동 복구, 압축 안 풀고 사진·텍스트 즉시 미리보기, 위장 실행파일(.pdf.exe 등) 보안 경고를 모두 무료로 제공합니다.",
    ),
    (
        "압축을 풀 때 한글 파일명이 깨지지 않나요?",
        "네. 구형 Windows(CP949/EUC-KR)나 macOS(UTF-8 NFD 자모 분리)에서 만들어진 ZIP 파일의 한글 깨짐을 자동으로 감지해 복구합니다. 툴바에서 '한글 인코딩: 자동 복구 / 한국어(CP949) / UTF-8'을 직접 전환할 수도 있습니다.",
    ),
    (
        "어떤 압축 파일 형식을 지원하나요?",
        "압축 해제는 ZIP, 7Z, RAR, TAR, GZ, TGZ, BZ2, XZ, ISO, CAB, ZSTD, WIM 등 거의 모든 포맷을 지원합니다. 압축 생성은 호환성 최강 ZIP, 초고압축 7Z, 무압축 TAR과 AES-256 암호화 및 이메일 첨부용 분할 압축(10MB/20MB/100MB/700MB)을 지원합니다.",
    ),
    (
        "설치 파일 실행 시 Windows SmartScreen 경고가 뜨는 이유는 무엇인가요?",
        "무료 오픈소스 배포 특성상 유료 코드서명 인증서(EV)가 적용되지 않아 초기 배포 단계에서 Windows SmartScreen('Windows의 PC 보호') 안내가 표시될 수 있습니다. '추가 정보 → 실행'으로 설치할 수 있으며, GitHub Actions 공개 빌드 기록과 SHA-256 체크섬, 전체 소스코드를 투명하게 공개합니다.",
    ),
    (
        "회사·기관 소프트웨어 저작권 점검용 정품 확인서를 받을 수 있나요?",
        "네. 본 페이지 하단의 '기업·기관 비치용 정품 오픈소스 라이선스 확인서 발급' 양식에 회사·기관명과 설치 인원을 입력하시면 발급번호와 직인(福祉高印)이 포함된 A4 확인서를 즉시 인쇄하거나 PDF로 보관할 수 있습니다.",
    ),
]

PLAYER_FAQS = [
    (
        "회사·기업·학원·학교·기관 PC에서 상업적으로 무료 사용해도 합법인가요?",
        "네, 100% 합법이며 무료입니다. Welfarego PLAYER는 GNU GPL-2.0+ 및 libmpv·FFmpeg(GPL-2.0+/LGPL-2.1+) 오픈소스 라이선스로 배포되며, 영리 기업·개인사업자·교육기관·비영리단체·개인 모두 PC 대수 제한 없이 무료로 설치해 업무·상업 용도로 사용할 수 있습니다. 요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.",
    ),
    (
        "6개월마다 재설치가 필요한가요? 유료로 전환되는 건 아닌가요?",
        "요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다. 컴퓨터에 설치한 날로부터 최대 6개월간 사용할 수 있고, 만료 5일 전부터 실행할 때마다 팝업으로 미리 안내해 드리며 홈페이지(welfarego.co.kr/player)에서 최신 무료 버전을 받아 덮어 설치하면 바로 이어서 사용할 수 있습니다.",
    ),
    (
        "G사 플레이어보다 정말 가볍고 광고가 없나요?",
        "네. 실행·종료 팝업 광고, 배너, 스폰서 제휴 프로그램이 0%입니다. 세계에서 가장 가벼운 미디어 코어인 libmpv와 Windows GPU 하드웨어 가속(D3D11/DXVA2)을 사용해 실행이 0.3초 수준으로 빠르고, 4K 고화질 영상도 저사양 업무 PC에서 CPU 점유율을 최소화해 부드럽게 재생합니다.",
    ),
    (
        "별도로 코덱을 설치해야 하나요?",
        "아니요. FFmpeg와 dav1d(AV1) 코덱이 기본 내장되어 있어 MP4, MKV, AVI, WMV, MOV, TS, FLV, WebM, H.265(HEVC), AV1 동영상과 MP3, FLAC, M4A, WAV, OGG 음악 파일을 별도 코덱 설치 없이 바로 재생할 수 있습니다.",
    ),
    (
        "한국어 SMI·SRT 자막 깨짐이나 싱크 조절도 지원하나요?",
        "네. 한국에서 많이 쓰이는 구형 EUC-KR/CP949 인코딩 SMI(SAMI) 자막을 자동으로 감지해 선명한 UTF-8 자막으로 변환해 표시합니다. 영상과 같은 폴더의 자막을 자동 불러오며, < / > 키로 0.1초 단위 싱크 조절과 글씨 크기·표시 전환(Alt+H)을 지원합니다.",
    ),
    (
        "소리가 작게 녹화된 영상도 크게 들을 수 있나요?",
        "네. 기본 100%를 넘어 최대 300%까지 볼륨 증폭을 지원합니다. 회의 녹화본, 강의 영상, 소리가 작은 휴대폰 촬영본이나 교육 상영 시 매우 유용하며, 0.25~4.0배속 재생 시에도 음정이 왜곡되지 않도록 보정됩니다.",
    ),
    (
        "설치 파일 실행 시 Windows SmartScreen 안내가 뜨면 안전한가요?",
        "유료 코드서명 인증서 없이 무료 공개 빌드되는 오픈소스 설치파일 특성상 초기에는 Windows SmartScreen 안내가 표시될 수 있습니다. '추가 정보 → 실행'으로 설치하실 수 있으며, GitHub Actions 공개 빌드·SHA-256 해시·전체 소스코드를 상시 검증할 수 있습니다.",
    ),
]


@software_bp.get("/zip")
def zip_page():
    brand = _load_brand("zip")
    site = current_app.config["SITE_BASE"].rstrip("/")
    ver = brand.get("package_version", DEFAULT_ZIP_VERSION)
    tag = brand.get("release_tag", DEFAULT_ZIP_TAG)
    cert_err = (request.args.get("cert_err") or "").strip()[:140]
    app_schema = {
        "@type": "SoftwareApplication",
        "name": "Welfarego ZIP",
        "alternateName": ["웰페어고 ZIP", "광고 없는 무료 압축 프로그램", "기업용 무료 압축 프로그램"],
        "applicationCategory": "UtilitiesApplication",
        "operatingSystem": "Windows 10, Windows 11 (64-bit)",
        "softwareVersion": ver,
        "inLanguage": "ko-KR",
        "isAccessibleForFree": True,
        "license": "https://spdx.org/licenses/MPL-2.0.html",
        "url": f"{site}/zip",
        "downloadUrl": f"{site}/zip/download/setup",
        "screenshot": f"{site}/static/software/zip-preview-1.0.0.png",
        "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "KRW",
            "availability": "https://schema.org/InStock",
        },
        "publisher": {"@type": "Organization", "name": "Welfarego", "url": f"{site}/"},
        "featureList": [
            "개인·기업·기관 상업적 무료 · 광고 및 제휴 프로그램 0%",
            "공식 7-Zip 26.06 x64 엔진 기반 ZIP·7Z·RAR·TAR·GZ·XZ·ISO 고속 지원",
            "윈도우 탐색기 우클릭 알아서 풀기 · 여기에 풀기 · ZIP 바로 압축",
            "한글 파일명 깨짐(CP949 · EUC-KR · macOS NFD) 자동 복구",
            "압축 해제 없이 사진·텍스트 즉시 미리보기",
            "위장 실행파일(.exe · .pdf.exe) 보안 위험 자동 경고",
            "AES-256 암호 압축 및 이메일용 분할 압축(10MB/20MB/100MB)",
        ],
    }
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in ZIP_FAQS
        ],
    }
    return render_template(
        "workspace/zip.html",
        brand=brand,
        release_tag=tag,
        faqs=ZIP_FAQS,
        cert_err=cert_err,
        title="무료 압축 프로그램 다운로드 — 광고 없는 기업용·상업용 압축 풀기 (Welfarego ZIP)",
        page_crumb_name="무료 압축 프로그램 (Welfarego ZIP)",
        description=(
            "A사·B사 압축 프로그램 대신 광고 없이 가볍게 쓰는 기업용·개인용 상업적 무료 압축 프로그램 Welfarego ZIP. "
            "7-Zip x64 엔진 기반 ZIP·7Z·RAR·TAR·ISO 해제, 탐색기 우클릭 알아서 풀기, 한글 파일명 깨짐 자동 복구, "
            "압축 미리보기, AES-256 암호·분할 압축과 정품 오픈소스 확인서 발급을 무료 제공합니다."
        ),
        og_title="광고 없는 무료 압축 프로그램 다운로드 (Welfarego ZIP) — 기업·개인 상업적 무료",
        og_description="A사·B사 대체 초경량 Windows 64비트 무료 압축 프로그램. 알아서 풀기, 한글 깨짐 복구, 압축 미리보기, AES-256 암호·분할 압축 지원.",
        og_image=f"{site}/static/og/welfarego-zip-2026.png",
        og_image_alt="Welfarego ZIP — 광고 없는 초경량 기업용·개인용 무료 압축 프로그램",
        extra_schemas=[app_schema, faq_schema],
    )


@software_bp.route("/zip/download/setup", methods=["GET", "HEAD"])
def download_zip_setup():
    brand = _load_brand("zip")
    ver = brand.get("package_version", DEFAULT_ZIP_VERSION)
    if request.method == "GET" and not current_app.config.get("TESTING"):
        raw_org = (request.args.get("org") or "").strip()
        ok_org, org_res = validate_org_name(raw_org) if raw_org else (False, "")
        ok_u, u_res = validate_user_count(request.args.get("users") or "1")
        record_software_download(
            product="ZIP",
            org_name=org_res if ok_org else "일반 다운로드",
            user_count=int(u_res) if ok_u else 1,
            version=ver,
            fmt="exe",
        )
    custom = os.environ.get("WELFAREGO_ZIP_EXE_URL", "").strip()
    if custom.startswith(("https://", "http://")):
        return redirect(custom)
    return redirect(DEFAULT_ZIP_EXE_URL)


@software_bp.get("/zip/download/source.zip")
def download_zip_source():
    brand = _load_brand("zip")
    ver = brand.get("package_version", DEFAULT_ZIP_VERSION)
    return _attachment_response(
        _build_desktop_source_zip("zip", ver),
        f"WelfaregoZIP_{ver}_Source.zip",
        "application/zip",
    )


@software_bp.get("/zip/license-certificate")
def zip_license_certificate():
    ok_org, org_res = validate_org_name(request.args.get("org"))
    if not ok_org:
        return redirect(f"/zip?cert_err={quote(org_res)}#zipCertSection")
    ok_users, users_res = validate_user_count(request.args.get("users"))
    if not ok_users:
        return redirect(f"/zip?cert_err={quote(str(users_res))}#zipCertSection")

    brand = _load_brand("zip")
    ver = brand.get("package_version", DEFAULT_ZIP_VERSION)
    rep = (request.args.get("rep") or "").strip()[:40] or "대표자"
    user_count = int(users_res)
    is_testing = bool(current_app.config.get("TESTING"))
    cert_no = allocate_certificate_no(year=_korea_today().year, sync_github=not is_testing)
    if not is_testing:
        record_software_certificate(
            product="ZIP",
            cert_no=cert_no,
            org_name=org_res,
            rep_name=rep,
            user_count=user_count,
            version=ver,
        )
    return render_template(
        "workspace/software_certificate.html",
        product_slug="zip",
        back_url="/zip",
        back_label="무료 압축 프로그램 페이지로 돌아가기",
        accent_color="#0F766E",
        cert_title="무료 오픈소스 압축 프로그램 정품 라이선스 비치 확인서",
        software_display=f"Welfarego ZIP {ver} (공식 7-Zip {brand.get('upstream_engine_version', '26.06')} 엔진 기반, Windows 64-bit)",
        license_summary="Mozilla Public License Version 2.0 (MPL-2.0) 및 GNU LGPL v2.1+ (7-Zip 공식 엔진 · unRAR 해제 조항 포함)",
        legal_basis=(
            "본 회사·기관이 업무용으로 설치·사용하는 상기 압축 소프트웨어는 Mozilla Public License 2.0 (MPL-2.0) 및 "
            "GNU LGPL v2.1+(공식 7-Zip 엔진) 라이선스로 배포되는 정품 무료 오픈소스 소프트웨어입니다. "
            "해당 라이선스는 영리 기업, 개인사업자, 공공기관, 학교, 사회복지시설 및 비영리단체에서의 무상 설치, 복제, "
            "상업적·업무적 활용을 PC 대수 제한 없이 합법적으로 허가합니다."
        ),
        source_notice=(
            "본 소프트웨어는 별도 크랙·불법 복제·광고 모듈 없이 공식 오픈소스 배포판으로 설치되었으며, "
            "외부 파일 전송이나 텔레메트리 수집 없이 오프라인 PC 내에서 안전하게 동작합니다. "
            "전체 소스코드와 서드파티 라이선스 전문은 welfarego.co.kr/zip 및 설치 폴더 내 welfarego-legal에서 상시 확인할 수 있습니다."
        ),
        issuer_name="Welfarego ZIP 대표",
        cert_no=cert_no,
        org_name=org_res,
        rep_name=rep,
        user_count=user_count,
        today=_korea_today(),
    )


@software_bp.get("/player")
def player_page():
    brand = _load_brand("player")
    site = current_app.config["SITE_BASE"].rstrip("/")
    ver = brand.get("package_version", DEFAULT_PLAYER_VERSION)
    tag = brand.get("release_tag", DEFAULT_PLAYER_TAG)
    cert_err = (request.args.get("cert_err") or "").strip()[:140]
    app_schema = {
        "@type": "SoftwareApplication",
        "name": "Welfarego PLAYER",
        "alternateName": ["웰페어고 플레이어", "광고 없는 무료 동영상 플레이어", "초경량 무료 동영상 플레이어"],
        "applicationCategory": "MultimediaApplication",
        "operatingSystem": "Windows 10, Windows 11 (64-bit)",
        "softwareVersion": ver,
        "inLanguage": "ko-KR",
        "isAccessibleForFree": True,
        "license": "https://spdx.org/licenses/GPL-2.0-or-later.html",
        "url": f"{site}/player",
        "downloadUrl": f"{site}/player/download/setup",
        "screenshot": f"{site}/static/software/player-preview-1.0.0.png",
        "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "KRW",
            "availability": "https://schema.org/InStock",
        },
        "publisher": {"@type": "Organization", "name": "Welfarego", "url": f"{site}/"},
        "featureList": [
            "개인·기업·기관 상업적 무료 · 광고·팝업·제휴 프로그램 0%",
            "libmpv · FFmpeg 내장 — 코덱 설치 없이 MP4·MKV·AVI·WMV·MOV·HEVC·AV1·FLAC 재생",
            "Windows GPU 하드웨어 가속(D3D11/DXVA2)으로 4K 영상 초경량 재생",
            "한국어 SMI(CP949 깨짐 자동 복구)·SRT·ASS·VTT 자막 및 0.1초 싱크 조절",
            "소리 최대 300% 볼륨 증폭 · 0.25~4.0배속 음정 유지 · A-B 구간 반복",
            "화면 90도 회전 · 밝기/대비 보정 · 고화질 PNG 캡처 · 이어보기 · 재생목록",
            "G사·P사 플레이어 호환 단축키 기본 지원",
        ],
    }
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in PLAYER_FAQS
        ],
    }
    return render_template(
        "workspace/player.html",
        brand=brand,
        release_tag=tag,
        faqs=PLAYER_FAQS,
        cert_err=cert_err,
        title="무료 동영상 플레이어 다운로드 — 광고 없는 초경량 기업용·상업용 플레이어 (Welfarego PLAYER)",
        page_crumb_name="무료 동영상 플레이어 (Welfarego PLAYER)",
        description=(
            "G사 플레이어 대신 광고 없이 초경량으로 쓰는 기업용·개인용 상업적 무료 동영상 플레이어 Welfarego PLAYER. "
            "libmpv·FFmpeg 기반 코덱 설치 없이 MP4·MKV·AVI·HEVC·AV1 4K GPU 가속 재생, SMI·SRT 한글 자막 자동 복구, "
            "볼륨 300% 증폭, A-B 구간 반복, 배속·회전·캡처를 무료 제공합니다."
        ),
        og_title="광고 없는 초경량 무료 동영상 플레이어 다운로드 (Welfarego PLAYER) — 기업·개인 상업적 무료",
        og_description="G사 플레이어 대체 Windows 64비트 무광고 초경량 플레이어. 4K GPU 가속, SMI·SRT 한글 자막 복구, 볼륨 300% 증폭, 구간반복·배속 지원.",
        og_image=f"{site}/static/og/welfarego-player-2026.png",
        og_image_alt="Welfarego PLAYER — 광고 없는 초경량 기업용·개인용 무료 동영상 플레이어",
        extra_schemas=[app_schema, faq_schema],
    )


@software_bp.route("/player/download/setup", methods=["GET", "HEAD"])
def download_player_setup():
    brand = _load_brand("player")
    ver = brand.get("package_version", DEFAULT_PLAYER_VERSION)
    if request.method == "GET" and not current_app.config.get("TESTING"):
        raw_org = (request.args.get("org") or "").strip()
        ok_org, org_res = validate_org_name(raw_org) if raw_org else (False, "")
        ok_u, u_res = validate_user_count(request.args.get("users") or "1")
        record_software_download(
            product="PLAYER",
            org_name=org_res if ok_org else "일반 다운로드",
            user_count=int(u_res) if ok_u else 1,
            version=ver,
            fmt="exe",
        )
    custom = os.environ.get("WELFAREGO_PLAYER_EXE_URL", "").strip()
    if custom.startswith(("https://", "http://")):
        return redirect(custom)
    return redirect(DEFAULT_PLAYER_EXE_URL)


@software_bp.get("/player/download/source.zip")
def download_player_source():
    brand = _load_brand("player")
    ver = brand.get("package_version", DEFAULT_PLAYER_VERSION)
    return _attachment_response(
        _build_desktop_source_zip("player", ver),
        f"WelfaregoPLAYER_{ver}_Source.zip",
        "application/zip",
    )


@software_bp.get("/player/license-certificate")
def player_license_certificate():
    ok_org, org_res = validate_org_name(request.args.get("org"))
    if not ok_org:
        return redirect(f"/player?cert_err={quote(org_res)}#playerCertSection")
    ok_users, users_res = validate_user_count(request.args.get("users"))
    if not ok_users:
        return redirect(f"/player?cert_err={quote(str(users_res))}#playerCertSection")

    brand = _load_brand("player")
    ver = brand.get("package_version", DEFAULT_PLAYER_VERSION)
    rep = (request.args.get("rep") or "").strip()[:40] or "대표자"
    user_count = int(users_res)
    is_testing = bool(current_app.config.get("TESTING"))
    cert_no = allocate_certificate_no(year=_korea_today().year, sync_github=not is_testing)
    if not is_testing:
        record_software_certificate(
            product="PLAYER",
            cert_no=cert_no,
            org_name=org_res,
            rep_name=rep,
            user_count=user_count,
            version=ver,
        )
    return render_template(
        "workspace/software_certificate.html",
        product_slug="player",
        back_url="/player",
        back_label="무료 동영상 플레이어 페이지로 돌아가기",
        accent_color="#4F46E5",
        cert_title="무료 오픈소스 동영상 플레이어 정품 라이선스 비치 확인서",
        software_display=f"Welfarego PLAYER {ver} (libmpv · FFmpeg {brand.get('upstream_engine_version', '20261111')} 기반, Windows 64-bit)",
        license_summary="GNU General Public License Version 2 이상 (GPL-2.0-or-later) 및 GNU LGPL v2.1+",
        legal_basis=(
            "본 회사·기관이 업무용으로 설치·사용하는 상기 동영상·음악 재생 소프트웨어는 GNU GPL v2+ 및 GNU LGPL v2.1+ "
            "오픈소스 라이선스로 배포되는 정품 무료 소프트웨어입니다. 해당 라이선스는 영리 기업, 개인사업자, 학원, 학교, "
            "공공기관, 사회복지시설 및 비영리단체에서의 무상 설치, 복제, 상업적·업무적 활용을 PC 대수 제한 없이 합법적으로 허가합니다."
        ),
        source_notice=(
            "본 소프트웨어는 광고·팝업·제휴 프로그램 및 외부 텔레메트리 없이 오프라인 PC에서 안전하게 동작하는 공식 오픈소스 배포판입니다. "
            "전체 소스코드와 상위 mpv·FFmpeg 출처 및 라이선스 전문은 welfarego.co.kr/player 및 설치 폴더 내 welfarego-legal에서 상시 확인할 수 있습니다."
        ),
        issuer_name="Welfarego PLAYER 대표",
        cert_no=cert_no,
        org_name=org_res,
        rep_name=rep,
        user_count=user_count,
        today=_korea_today(),
    )
