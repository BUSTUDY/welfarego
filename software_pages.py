# -*- coding: utf-8 -*-
"""Welfarego ZIP (무료 압축 프로그램), Welfarego PLAYER 2.0 (순수 MIT 무료 동영상 플레이어), 화면녹화기 (Welfarego RECORDER) 배포·안내 라우트."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from flask import Blueprint, current_app, redirect, render_template, request, send_from_directory

from office_log import (
    allocate_certificate_no,
    record_software_certificate,
    record_software_download,
    validate_org_name,
    validate_user_count,
)
from release_downloads import release_downloads

software_bp = Blueprint("software", __name__)

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent
DESKTOP_DIR = ROOT / "desktop"

DEFAULT_ZIP_VERSION = "1.0.0"
DEFAULT_ZIP_TAG = "zip-v1.0.0"
DEFAULT_PLAYER_VERSION = "2.0.0"
DEFAULT_PLAYER_TAG = "player-v2.0.0"
DEFAULT_RECORDER_VERSION = "1.2.0"
DEFAULT_RECORDER_TAG = "recorder-v1.2.0"


def _korea_today():
    return datetime.now(KST).date()


def _load_zip_brand() -> dict:
    brand_path = DESKTOP_DIR / "zip" / "branding" / "brand.json"
    try:
        return json.loads(brand_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {
            "product_name": "Welfarego ZIP",
            "package_version": DEFAULT_ZIP_VERSION,
            "release_tag": DEFAULT_ZIP_TAG,
            "upstream_engine_name": "7-Zip",
            "upstream_engine_version": "26.06",
            "upstream_source_url": "https://github.com/ip7z/7zip/releases/tag/26.06",
            "release_notes_url": "https://github.com/BUSTUDY/welfarego/releases",
        }


def _load_player_brand() -> dict:
    brand_path = DESKTOP_DIR / "player" / "branding" / "brand.json"
    try:
        return json.loads(brand_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {
            "product_name": "Welfarego PLAYER",
            "package_version": DEFAULT_PLAYER_VERSION,
            "release_tag": DEFAULT_PLAYER_TAG,
            "engine_name": "Windows Media Foundation (OS 내장)",
            "app_license": "MIT",
            "release_notes_url": "https://github.com/BUSTUDY/welfarego/releases",
            "source_repo_url": "https://github.com/BUSTUDY/welfarego",
        }


def _load_recorder_brand() -> dict:
    brand_path = DESKTOP_DIR / "recorder" / "branding" / "brand.json"
    try:
        return json.loads(brand_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {
            "product_name": "화면녹화기",
            "product_name_en": "Welfarego RECORDER",
            "package_version": DEFAULT_RECORDER_VERSION,
            "release_tag": DEFAULT_RECORDER_TAG,
            "app_license": "0BSD",
            "release_notes_url": "https://github.com/BUSTUDY/welfarego/releases",
            "source_repo_url": "https://github.com/BUSTUDY/welfarego",
        }


ZIP_FAQS = [
    (
        "회사·기업·소상공인·관공서에서 업무용으로 무료로 사용할 수 있나요?",
        "네, 개인·일반 기업·소상공인·공공기관·학교·사회복지시설 구분 없이 상업적·업무적으로 무료로 사용할 수 있습니다. Welfarego ZIP 본체는 MPL-2.0, 내장된 공식 7-Zip 엔진은 GNU LGPL-2.1+ 라이선스로 배포되며 PC 대수 제한이 전혀 없습니다. 설치 후 6개월이 지나면 앱 실행이 종료되며 무료 재설치로 계속 사용할 수 있습니다.",
    ),
    (
        "6개월마다 재설치가 필요한가요? 유료로 전환되는 건 아닌가요?",
        "설치 후 6개월이 지나면 앱 실행이 종료되며 무료 재설치로 계속 사용할 수 있습니다. 컴퓨터에 설치한 날로부터 최대 6개월간 사용할 수 있고, 만료 5일 전부터 실행할 때마다 팝업으로 미리 안내해 드리며 홈페이지(welfarego.co.kr/zip)에서 최신 무료 버전을 받아 덮어 설치하면 바로 이어서 사용할 수 있습니다.",
    ),
    (
        "A사·B사 압축 프로그램과 비교해서 어떤 점이 다른가요?",
        "A사 압축 프로그램은 기업/기관 무료 사용이 불가능하고, B사 무료판은 일부 고급 기능이 유료(프로)로 제한됩니다. Welfarego ZIP은 개인·기업·기관 누구나 PC 대수 제한 없이 무료이며, 탐색기 우클릭 '알아서 풀기', 한글 파일명 깨짐(CP949/macOS NFD) 자동 복구, 압축 안 풀고 사진·텍스트 즉시 미리보기, 위장 실행파일(.pdf.exe 등) 보안 경고를 모두 무료로 제공합니다.",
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
        "회사·기관 소프트웨어 저작권 점검용 라이선스 안내서를 받을 수 있나요?",
        "네. 본 페이지 하단의 '기업·기관 비치용 오픈소스 라이선스 안내서 발급' 양식에 회사·기관명과 설치 인원을 입력하시면 발급번호와 직인(福祉高印)이 포함된 A4 안내서를 즉시 인쇄하거나 PDF로 보관할 수 있습니다.",
    ),
]

PLAYER_FAQS = [
    (
        "회사·기업·학원·학교·기관 PC에서 상업적으로 무료 사용해도 문제가 없나요?",
        "네, 상업적·업무적으로 무료 사용할 수 있습니다. Welfarego PLAYER 2.0은 MIT 오픈소스 라이선스로 배포되며 Windows 10/11 기본 내장 미디어 엔진(Windows Media Foundation)을 사용해 기업·기관 PC에 대수 제한 없이 안심하고 설치할 수 있습니다.",
    ),
    (
        "6개월마다 재설치가 필요한가요? 유료로 전환되는 건 아닌가요?",
        "요금은 무료이며, 공식 설치본은 설치일로부터 6개월이 지나면 앱 실행이 종료되고 무료 재설치로 계속 사용할 수 있습니다. 만료 5일 전부터 실행할 때마다 안내 팝업이 표시되며 홈페이지(welfarego.co.kr/player)에서 최신 무료 버전을 받아 덮어 설치하면 이어보기 기록도 유지된 채 바로 사용할 수 있습니다.",
    ),
    (
        "어떤 영상·음악 형식을 재생할 수 있나요? MKV·HEVC 파일은 어떻게 되나요?",
        "Windows 10/11에 기본 포함된 미디어 엔진으로 MP4(H.264/AAC), MOV, M4V, WMV, ASF, AVI, MP3, M4A, WAV, WMA, AAC 파일을 별도 설치 없이 바로 재생합니다. HEVC(H.265), AV1, WebM(VP9), MKV 등 추가 포맷은 PC에 Microsoft Store의 공식 Windows 비디오 확장(시스템 코덱)이 설치되어 있으면 자동으로 함께 재생됩니다.",
    ),
    (
        "한국어 SMI·SRT 자막 깨짐이나 싱크·크기 조절을 지원하나요?",
        "네. 구형 Windows에서 만든 EUC-KR/CP949 인코딩 SMI(SAMI) 자막과 SRT·VTT·ASS 자막을 자동으로 감지해 깨짐 없이 선명한 한글 오버레이로 표시합니다. 영상과 같은 폴더의 자막을 자동 불러오며, < / > 키로 ±0.1초 싱크 조절, Alt+PgUp/Dn으로 글자 크기 조절, Alt+H로 자막 표시 전환이 가능합니다.",
    ),
    (
        "배속 재생, 구간 반복, 화면 회전, 캡처 같은 실무·학습 기능도 있나요?",
        "네. 0.25배속~4.0배속 재생(C/X/Z), A-B 구간 반복([ / ] / \\), 90° 화면 회전(R), 좌우 반전, 화면 맞춤/채움 전환, PNG 즉시 캡처(Ctrl+E), 항상 위 고정(Ctrl+T), 이어보기 자동 기억, 재생목록 사이드바(L)를 모두 무료로 제공합니다.",
    ),
    (
        "설치 파일 실행 시 Windows SmartScreen 경고가 뜨는 이유는 무엇인가요?",
        "유료 코드서명 인증서 없이 공개 빌드되는 무료 오픈소스 설치파일 특성상 초기 배포 단계에서 Windows SmartScreen 안내가 표시될 수 있습니다. '추가 정보 → 실행'으로 설치할 수 있으며, GitHub Actions 공개 빌드·SHA-256 해시·MIT 전체 소스코드를 상시 검증할 수 있습니다.",
    ),
    (
        "회사·기관 소프트웨어 자산관리용 오픈소스 라이선스 안내서를 받을 수 있나요?",
        "네. 본 페이지 하단의 '기업·기관 비치용 오픈소스 라이선스 안내서 발급' 양식에 회사·기관명과 설치 인원을 입력하시면 발급번호와 직인(福祉高印)이 포함된 A4 안내서를 즉시 인쇄하거나 PDF로 보관할 수 있습니다.",
    ),
]


RECORDER_FAQS = [
    (
        "회사·기업·학원·학교·기관 PC에서 상업적으로 무료 사용해도 문제가 없나요?",
        "네, 상업적·업무적으로 무료 사용할 수 있습니다. 화면녹화기는 0BSD(Zero-Clause BSD) 오픈소스 라이선스로 배포되며 광고·추적 SDK나 서드파티 DLL 없이 Windows 10/11 내장 기능만 사용해 기업·기관 PC에 대수 제한 없이 설치할 수 있습니다.",
    ),
    (
        "6개월마다 재설치가 필요한가요? 유료로 전환되는 건 아닌가요?",
        "요금은 무료이며, 공식 설치본은 설치일로부터 6개월이 지나면 앱 실행이 종료되고 무료 재설치로 계속 사용할 수 있습니다. 만료 5일 전부터 실행할 때마다 안내 창이 표시되며 홈페이지(welfarego.co.kr/recorder)에서 최신 무료 버전을 받아 덮어 설치하면 사용 기간이 새로 시작됩니다. 녹화 중에는 중단되지 않으며, 기간이 끝난 뒤에는 앱이 실행되지 않습니다.",
    ),
    (
        "무엇을 녹화할 수 있나요? 게임 화면도 되나요?",
        "모니터 전체, 열려 있는 특정 창(다른 창이 앞을 지나가도 선택한 창만 녹화), 한 모니터 안의 지정 영역을 MP4로 저장합니다. 게임·강의·회의·시연 화면을 모두 녹화할 수 있으며 PC 소리와 마이크를 함께 녹음할 수 있습니다. 보안 데스크톱, DRM 보호 영상, 일부 보호된 게임 화면은 Windows나 해당 프로그램의 화면 캡처 제한이 적용됩니다.",
    ),
    (
        "녹화 시간 제한이나 워터마크, 회원가입이 있나요?",
        "녹화 시간 제한, 워터마크, 회원가입이 없습니다. 영상은 내 PC의 저장 폴더(기본: 내 동영상 → 화면 녹화)에만 MP4로 저장되며 외부 서버로 전송되지 않습니다. 저장 공간이 허용하는 만큼 녹화할 수 있습니다.",
    ),
    (
        "화질과 프레임 속도는 어떻게 정하나요?",
        "중간화질·고화질·매우 고화질·초고화질 중에서 고르고, 최대 해상도는 480p부터 4K까지, 프레임 속도(FPS)는 30부터 120까지 직접 지정할 수 있습니다. 화면 비율을 유지하며 작은 화면을 억지로 확대하지 않습니다. 실제 프레임 속도는 모니터 주사율과 PC 성능에 따라 달라집니다.",
    ),
    (
        "녹화를 시작하고 끝내는 단축키와 트레이 동작은 어떻게 되나요?",
        "기본 전역 단축키는 Ctrl + Shift + F9이며 같은 키로 시작과 종료를 합니다. 다른 프로그램이 같은 키를 쓰면 Ctrl + Shift + F10, Ctrl + Alt + R, F8, F9, Alt + Shift + F9 중에서 바꿀 수 있습니다. 녹화를 시작하면 창이 숨고 작업 표시줄 알림 영역 아이콘으로 상태를 확인하며, 저장이 끝나면 창이 다시 나타납니다.",
    ),
    (
        "저장되는 영상 형식과 코덱 권리는 어떻게 되나요?",
        "H.264 영상과 AAC 소리를 담은 MP4로 저장하며, 인코딩은 Windows가 제공하는 인코더를 호출합니다(별도 코덱 파일을 동봉하지 않음). 녹화한 영상을 공개 상업 배포할 때는 대상 국가와 배포 방식에 적용되는 코덱 권리 조건을 확인해 주세요.",
    ),
    (
        "설치 파일 실행 시 Windows SmartScreen 경고가 뜨는 이유는 무엇인가요?",
        "유료 코드서명 인증서 없이 공개 빌드되는 무료 오픈소스 설치파일 특성상 초기 배포 단계에서 Windows SmartScreen 안내가 표시될 수 있습니다. '추가 정보 → 실행'으로 설치할 수 있으며, GitHub Actions 공개 빌드·SHA-256 해시·전체 소스코드를 상시 검증할 수 있습니다.",
    ),
    (
        "회사·기관 소프트웨어 자산관리용 오픈소스 라이선스 안내서를 받을 수 있나요?",
        "네. 본 페이지 하단의 '기업·기관 비치용 오픈소스 라이선스 안내서 발급' 양식에 회사·기관명과 설치 인원을 입력하시면 발급번호와 직인(福祉高印)이 포함된 A4 안내서를 즉시 인쇄하거나 PDF로 보관할 수 있습니다.",
    ),
]


@software_bp.get("/zip")
def zip_page():
    brand = _load_zip_brand()
    site = current_app.config["SITE_BASE"].rstrip("/")
    ver = brand.get("package_version", DEFAULT_ZIP_VERSION)
    tag = brand.get("release_tag", DEFAULT_ZIP_TAG)
    cert_err = (request.args.get("cert_err") or "").strip()[:140]
    app_schema = {
        "@type": "SoftwareApplication",
        "name": "Welfarego ZIP",
        "alternateName": ["웰페어고 ZIP", "초경량 무료 압축 프로그램", "기업용 무료 압축 프로그램"],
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
            "개인·기업·기관 상업적 무료 · PC 대수 무제한 · 단독 초경량 설치",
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
        title="무료 압축 프로그램 다운로드 · Welfarego ZIP (기업·개인 상업적 무료)",
        page_crumb_name="무료 압축 프로그램 (Welfarego ZIP)",
        description=(
            "A사·B사 대체 초경량 무료 압축 프로그램 Welfarego ZIP. 7-Zip x64 엔진 기반 ZIP·7Z·RAR·ISO 해제, "
            "알아서 풀기, 한글 깨짐 자동 복구, 미리보기, AES-256 암호·라이선스 안내서 무료 제공."
        ),
        og_title="무료 압축 프로그램 다운로드 · Welfarego ZIP (기업·개인 상업적 무료)",
        og_description="A사·B사 대체 초경량 Windows 64비트 무료 압축 프로그램. 알아서 풀기, 한글 깨짐 복구, 압축 미리보기, AES-256 암호·분할 압축 지원.",
        og_image=f"{site}/static/og/welfarego-zip-2026.png",
        og_image_alt="Welfarego ZIP — 초경량 기업용·개인용 무료 압축 프로그램",
        extra_schemas=[app_schema, faq_schema],
    )


@software_bp.route("/zip/download/setup", methods=["GET", "HEAD"])
def download_zip_setup():
    brand = _load_zip_brand()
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
    installer, _ = release_downloads("ZIP", ver, brand.get("release_tag", DEFAULT_ZIP_TAG))
    return redirect(installer)


@software_bp.get("/zip/download/source.zip")
def download_zip_source():
    brand = _load_zip_brand()
    _, source = release_downloads(
        "ZIP", brand.get("package_version", DEFAULT_ZIP_VERSION), brand.get("release_tag", DEFAULT_ZIP_TAG)
    )
    return redirect(source)


@software_bp.get("/zip/license-certificate")
def zip_license_certificate():
    ok_org, org_res = validate_org_name(request.args.get("org"))
    if not ok_org:
        return redirect(f"/zip?cert_err={quote(org_res)}#zipCertSection")
    ok_users, users_res = validate_user_count(request.args.get("users"))
    if not ok_users:
        return redirect(f"/zip?cert_err={quote(str(users_res))}#zipCertSection")

    brand = _load_zip_brand()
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
    site = current_app.config["SITE_BASE"].rstrip("/")
    return render_template(
        "workspace/software_certificate.html",
        product_slug="zip",
        back_url="/zip",
        back_label="무료 압축 프로그램 페이지로 돌아가기",
        accent_color="#0F766E",
        cert_title="무료 오픈소스 압축 프로그램 라이선스 안내서",
        software_display=f"Welfarego ZIP {ver} (공식 7-Zip {brand.get('upstream_engine_version', '26.06')} 엔진 기반, Windows 64-bit)",
        license_summary="Mozilla Public License Version 2.0 (MPL-2.0) 및 GNU LGPL v2.1+ (7-Zip 공식 엔진 · unRAR 해제 조항 포함)",
        legal_basis="Welfarego ZIP은 MPL-2.0으로, 함께 제공된 7-Zip 엔진은 LGPL 및 라이선스 고지에 명시된 조건으로 배포합니다.",
        source_url=f"{site}/zip/download/source.zip",
        source_label="이 버전의 웰페어고 소스 (.ZIP)",
        upstream_source_url="https://github.com/ip7z/7zip/releases/tag/26.06",
        upstream_source_label="7-Zip 26.06 원본 소스",
        issuer_name="Welfarego ZIP",
        cert_no=cert_no,
        org_name=org_res,
        rep_name=rep,
        user_count=user_count,
        today=_korea_today(),
    )


@software_bp.get("/player")
def player_page():
    brand = _load_player_brand()
    site = current_app.config["SITE_BASE"].rstrip("/")
    ver = brand.get("package_version", DEFAULT_PLAYER_VERSION)
    tag = brand.get("release_tag", DEFAULT_PLAYER_TAG)
    cert_err = (request.args.get("cert_err") or "").strip()[:140]
    app_schema = {
        "@type": "SoftwareApplication",
        "name": "Welfarego PLAYER",
        "alternateName": ["웰페어고 플레이어", "기업용 무료 동영상 플레이어", "상업적 무료 동영상 플레이어"],
        "applicationCategory": "MultimediaApplication",
        "operatingSystem": "Windows 10, Windows 11 (64-bit)",
        "softwareVersion": ver,
        "inLanguage": "ko-KR",
        "isAccessibleForFree": True,
        "license": "https://spdx.org/licenses/MIT.html",
        "url": f"{site}/player",
        "downloadUrl": f"{site}/player/download/setup",
        "screenshot": f"{site}/static/software/player-preview-2.0.0.png",
        "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "KRW",
            "availability": "https://schema.org/InStock",
        },
        "publisher": {"@type": "Organization", "name": "Welfarego", "url": f"{site}/"},
        "featureList": [
            "개인·영리 기업·학교·기관 상업적 무료 · MIT 오픈소스",
            "약 2MB 초경량 단독 설치 · 제휴 프로그램 없음",
            "MP4·MOV·M4V·WMV·AVI·MP3·M4A·WAV 즉시 재생 및 Windows 공식 시스템 코덱 자동 연동",
            "한국어 SMI(CP949/EUC-KR 자동 복구)·SRT·VTT·ASS 실시간 자막 오버레이 및 ±0.1초 싱크·크기 조절",
            "0.25x~4.0x 배속, A-B 구간 반복, 90도 회전, 좌우 반전, PNG 즉시 캡처, 항상 위 고정, 이어보기",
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
        title="무료 동영상 플레이어 다운로드 · Welfarego PLAYER (기업·개인 상업적 무료)",
        page_crumb_name="무료 동영상 플레이어 (Welfarego PLAYER)",
        description=(
            "초경량 무료 동영상 플레이어 Welfarego PLAYER 2.0 (MIT 오픈소스). "
            "MP4·MOV·WMV·AVI·MP3 재생, SMI·SRT 한글 자막 복구, A-B 반복, 배속·회전·PNG 캡처 무료 제공."
        ),
        og_title="무료 동영상 플레이어 다운로드 · Welfarego PLAYER 2.0 (기업·개인 상업적 무료)",
        og_description="개인·기업·기관 상업적 무료 Windows 64비트 초경량 동영상 플레이어. SMI·SRT 한글 자막 복구, 배속, A-B 구간 반복, 90° 회전, PNG 캡처 지원.",
        og_image=f"{site}/static/og/welfarego-player-2026.png",
        og_image_alt="Welfarego PLAYER 2.0 — 기업용·개인용 초경량 무료 동영상 플레이어",
        extra_schemas=[app_schema, faq_schema],
    )


@software_bp.route("/player/download/setup", methods=["GET", "HEAD"])
def download_player_setup():
    brand = _load_player_brand()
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
    installer, _ = release_downloads("PLAYER", ver, brand.get("release_tag", DEFAULT_PLAYER_TAG))
    return redirect(installer)


@software_bp.get("/player/download/source.zip")
def download_player_source():
    brand = _load_player_brand()
    _, source = release_downloads(
        "PLAYER",
        brand.get("package_version", DEFAULT_PLAYER_VERSION),
        brand.get("release_tag", DEFAULT_PLAYER_TAG),
    )
    return redirect(source)


@software_bp.get("/player/download/legacy-1.0.0-source.zip")
def download_player_legacy_source():
    # Preserve historical 1.0.0 app source archive for compliance continuity.
    return send_from_directory(
        DESKTOP_DIR / "player" / "legacy",
        "WelfaregoPLAYER_1.0.0_Source.zip",
        as_attachment=True,
    )


@software_bp.get("/player/license-certificate")
def player_license_certificate():
    ok_org, org_res = validate_org_name(request.args.get("org"))
    if not ok_org:
        return redirect(f"/player?cert_err={quote(org_res)}#playerCertSection")
    ok_users, users_res = validate_user_count(request.args.get("users"))
    if not ok_users:
        return redirect(f"/player?cert_err={quote(str(users_res))}#playerCertSection")

    brand = _load_player_brand()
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
    site = current_app.config["SITE_BASE"].rstrip("/")
    return render_template(
        "workspace/software_certificate.html",
        product_slug="player",
        back_url="/player",
        back_label="무료 동영상 플레이어 페이지로 돌아가기",
        accent_color="#4F46E5",
        cert_title="무료 오픈소스 동영상 플레이어 라이선스 안내서",
        software_display=f"Welfarego PLAYER {ver} (Windows OS 내장 Media Foundation 엔진 · 외부 코덱 미포함, Windows 64-bit)",
        license_summary="MIT License (순수 자체 C# WPF 코드 · 외부 서드파티 코덱 바이너리 미포함)",
        legal_basis="Welfarego PLAYER 2.0은 MIT 라이선스로 배포되며, 외부 특허 코덱 바이너리(FFmpeg·libmpv 등)를 포함하지 않고 사용자 PC의 Windows 기본 내장 미디어 엔진만 호출합니다.",
        source_url=f"{site}/player/download/source.zip",
        source_label=f"Welfarego PLAYER {ver} 전체 MIT 소스 (.ZIP)",
        upstream_source_url="https://github.com/BUSTUDY/welfarego/tree/main/desktop/player",
        upstream_source_label="GitHub 공개 저장소 (desktop/player)",
        issuer_name="Welfarego PLAYER",
        cert_no=cert_no,
        org_name=org_res,
        rep_name=rep,
        user_count=user_count,
        today=_korea_today(),
    )


@software_bp.get("/recorder")
def recorder_page():
    brand = _load_recorder_brand()
    site = current_app.config["SITE_BASE"].rstrip("/")
    ver = brand.get("package_version", DEFAULT_RECORDER_VERSION)
    tag = brand.get("release_tag", DEFAULT_RECORDER_TAG)
    cert_err = (request.args.get("cert_err") or "").strip()[:140]
    app_schema = {
        "@type": "SoftwareApplication",
        "name": "화면녹화기",
        "alternateName": ["Welfarego RECORDER", "웰페어고 화면녹화기", "무료 화면 녹화 프로그램", "무료 게임 녹화 프로그램"],
        "applicationCategory": "MultimediaApplication",
        "operatingSystem": "Windows 10, Windows 11 (64-bit)",
        "softwareVersion": ver,
        "inLanguage": "ko-KR",
        "isAccessibleForFree": True,
        "license": "https://spdx.org/licenses/0BSD.html",
        "url": f"{site}/recorder",
        "downloadUrl": f"{site}/recorder/download/setup",
        "screenshot": f"{site}/static/software/recorder-preview-{ver}.png",
        "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "KRW",
            "availability": "https://schema.org/InStock",
        },
        "publisher": {"@type": "Organization", "name": "Welfarego", "url": f"{site}/"},
        "featureList": [
            "개인·영리 기업·학교·기관 상업적 무료 · 0BSD 오픈소스",
            "모니터 전체·특정 창·화면 영역 녹화 후 MP4 저장",
            "PC 소리와 마이크 동시 녹음",
            "480p~4K 해상도, 30~120 FPS, 4단계 화질 프리셋",
            "전역 단축키(Ctrl+Shift+F9)로 시작·종료, 녹화 중 트레이 상주",
            "회원가입·워터마크·광고·추적 SDK 없음",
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
            for q, a in RECORDER_FAQS
        ],
    }
    return render_template(
        "workspace/recorder.html",
        brand=brand,
        release_tag=tag,
        faqs=RECORDER_FAQS,
        cert_err=cert_err,
        title="무료 화면녹화기 다운로드 · 화면 · 게임 녹화 프로그램 (기업·개인 상업적 무료)",
        page_crumb_name="화면녹화기 (무료 화면·게임 녹화 프로그램)",
        description=(
            "회원가입·워터마크 없는 무료 화면녹화기(0BSD 오픈소스). 모니터·특정 창·지정 영역을 PC 소리와 마이크까지 "
            "MP4로 저장하고, 480p~4K·30~120fps, 단축키 시작·종료를 지원하는 Windows 64비트 설치파일(.exe)."
        ),
        og_title="무료 화면녹화기 다운로드 · 화면·게임 녹화 (기업·개인 상업적 무료)",
        og_description="개인·기업·기관 상업적 무료 Windows 64비트 화면녹화기. 모니터·창·영역 녹화, PC 소리+마이크, 최대 4K·120fps MP4 저장.",
        og_image=f"{site}/static/og/welfarego-recorder-2026.png",
        og_image_alt="화면녹화기 — 기업용·개인용 무료 화면·게임 녹화 프로그램",
        extra_schemas=[app_schema, faq_schema],
    )


@software_bp.route("/recorder/download/setup", methods=["GET", "HEAD"])
def download_recorder_setup():
    brand = _load_recorder_brand()
    ver = brand.get("package_version", DEFAULT_RECORDER_VERSION)
    if request.method == "GET" and not current_app.config.get("TESTING"):
        raw_org = (request.args.get("org") or "").strip()
        ok_org, org_res = validate_org_name(raw_org) if raw_org else (False, "")
        ok_u, u_res = validate_user_count(request.args.get("users") or "1")
        record_software_download(
            product="RECORDER",
            org_name=org_res if ok_org else "일반 다운로드",
            user_count=int(u_res) if ok_u else 1,
            version=ver,
            fmt="exe",
        )
    installer, _ = release_downloads("RECORDER", ver, brand.get("release_tag", DEFAULT_RECORDER_TAG))
    return redirect(installer)


@software_bp.get("/recorder/download/source.zip")
def download_recorder_source():
    brand = _load_recorder_brand()
    _, source = release_downloads(
        "RECORDER",
        brand.get("package_version", DEFAULT_RECORDER_VERSION),
        brand.get("release_tag", DEFAULT_RECORDER_TAG),
    )
    return redirect(source)


@software_bp.get("/recorder/license-certificate")
def recorder_license_certificate():
    ok_org, org_res = validate_org_name(request.args.get("org"))
    if not ok_org:
        return redirect(f"/recorder?cert_err={quote(org_res)}#recorderCertSection")
    ok_users, users_res = validate_user_count(request.args.get("users"))
    if not ok_users:
        return redirect(f"/recorder?cert_err={quote(str(users_res))}#recorderCertSection")

    brand = _load_recorder_brand()
    ver = brand.get("package_version", DEFAULT_RECORDER_VERSION)
    rep = (request.args.get("rep") or "").strip()[:40] or "대표자"
    user_count = int(users_res)
    is_testing = bool(current_app.config.get("TESTING"))
    cert_no = allocate_certificate_no(year=_korea_today().year, sync_github=not is_testing)
    if not is_testing:
        record_software_certificate(
            product="RECORDER",
            cert_no=cert_no,
            org_name=org_res,
            rep_name=rep,
            user_count=user_count,
            version=ver,
        )
    site = current_app.config["SITE_BASE"].rstrip("/")
    return render_template(
        "workspace/software_certificate.html",
        product_slug="recorder",
        back_url="/recorder",
        back_label="화면녹화기 페이지로 돌아가기",
        accent_color="#047857",
        cert_title="무료 오픈소스 화면녹화기 라이선스 안내서",
        software_display=f"화면녹화기 (Welfarego RECORDER) {ver} (Windows 내장 캡처·Media Foundation 사용 · 서드파티 DLL 미포함, Windows 64-bit)",
        license_summary="Zero-Clause BSD License (0BSD) (순수 자체 C# WinForms 코드 · 서드파티 DLL·광고·추적 SDK 미포함)",
        legal_basis="화면녹화기는 0BSD 라이선스로 배포되며, 서드파티 바이너리를 포함하지 않고 사용자 PC의 Windows 기본 내장 캡처·오디오·미디어 기능만 호출합니다. H.264·AAC 인코딩은 Windows가 제공하는 인코더를 사용하므로 녹화물을 공개 상업 배포할 때는 대상 국가의 코덱 권리 조건을 확인해야 합니다.",
        source_url=f"{site}/recorder/download/source.zip",
        source_label=f"화면녹화기 {ver} 전체 0BSD 소스 (.ZIP)",
        upstream_source_url="https://github.com/BUSTUDY/welfarego/tree/main/desktop/recorder",
        upstream_source_label="GitHub 공개 저장소 (desktop/recorder)",
        issuer_name="화면녹화기",
        cert_no=cert_no,
        org_name=org_res,
        rep_name=rep,
        user_count=user_count,
        today=_korea_today(),
    )
