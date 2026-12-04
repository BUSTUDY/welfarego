# -*- coding: utf-8 -*-
"""웰페어고 지역아동센터 실무 포털 (홈·제5기 평가매뉴얼·2026 운영매뉴얼·실무 자동화·표준서식 20종)."""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from flask import Blueprint, Response, abort, current_app, render_template, request

from childcenter_data import (
    AUDIT_CASES_2026,
    GRANT_BANDS_2026,
    HOLIDAYS_2026_MAP,
    MONTHLY_WORK_HOURS_2026,
    OPS_SOP_2026,
    REVISION_2026_10_POINTS,
    SPECIAL_GRANTS_2026,
    STAFFING_STANDARDS_2026,
    TRAINING_MATRIX_2026,
    load_cc_eval_bundle,
)
from childcenter_forms import (
    CC_FORM_CATEGORIES,
    CC_FORM_MAP,
    CHILDCENTER_FORMS,
    build_all_cc_forms_zip,
    build_cc_form_docx,
    build_cc_form_hwpx,
    build_cc_form_xlsx,
)
from daycare import OFFICE_APP_VERSION

childcenter_bp = Blueprint("childcenter", __name__)

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent


def _compute_cc_asset_ver() -> str:
    h = hashlib.sha256()
    for rel in ("static/css/portal.css", "static/js/childcenter.js", "static/js/backup.js"):
        p = ROOT / rel
        if p.is_file():
            h.update(p.read_bytes())
    return h.hexdigest()[:8]


def _korea_today():
    return datetime.now(KST).date()


def _attachment_response(payload_bytes: bytes, filename: str, mimetype: str) -> Response:
    encoded = quote(filename)
    headers = {
        "Content-Disposition": f"attachment; filename*=UTF-8''{encoded}",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
    }
    return Response(payload_bytes, mimetype=mimetype, headers=headers)


def _cc_common_ctx(active: str, crumb_name: str, extra_schemas=None) -> dict:
    bundle = load_cc_eval_bundle()
    return {
        "cc_active": active,
        "page_crumb_name": crumb_name,
        "cc_asset_ver": _compute_cc_asset_ver(),
        "extra_schemas": extra_schemas or [],
        "cc_nav_items": [
            {"key": "home", "path": "/childcenter", "label": "지역아동센터 홈"},
            {"key": "evaluation", "path": "/childcenter/evaluation", "label": "평가매뉴얼 (17)"},
            {"key": "operations", "path": "/childcenter/operations", "label": "운영매뉴얼 (2026)"},
            {"key": "tools", "path": "/childcenter/tools", "label": "실무 자동화"},
            {"key": "forms", "path": "/childcenter/forms", "label": "서식자료실 (20종)"},
            {"key": "office", "path": "/office", "label": "무료 오피스"},
        ],
        "cc_global_summary_indicators": [
            {
                "id": ind["id"],
                "code": ind["code"],
                "domain": ind["domain"],
                "maxScore": ind["maxScore"],
                "criteria": [
                    {
                        "no": c["no"],
                        "maxScore": c["maxScore"],
                        "options": [{"score": o["score"]} for o in c["options"]],
                    }
                    for c in ind["criteria"]
                ],
                "docsCount": len(ind.get("docs", [])),
            }
            for ind in bundle["indicators"]
        ],
    }


@childcenter_bp.route("/childcenter")
def cc_home():
    bundle = load_cc_eval_bundle()
    site = current_app.config["SITE_BASE"].rstrip("/")
    modules = [
        ("제5기 지역아동센터 정기평가 17개 지표 자가진단", f"{site}/childcenter/evaluation", "아동권리보장원 제5기(2024~2026) 4개 영역 17개 지표 원점수 100점 모의채점 및 필수 증빙서류 체크리스트"),
        ("2026 지역아동센터 지원 사업안내 운영매뉴얼", f"{site}/childcenter/operations", "보건복지부 2026년 정원구간별 기본운영비·인건비 기준액, 25인 이상 생활복지사 배치기준, 10대 핵심 개정사항"),
        ("지역아동센터 실무 자동화 도구", f"{site}/childcenter/tools", "일반아동 50%·60%·70% 정원비율 계산기, 개별아동 관찰·상담기록지, 급식·간식·안전점검 일지, 출석·귀가확인 일지"),
        ("2026 지역아동센터 최신 표준서식 20종", f"{site}/childcenter/forms", "센터명·시설신고번호 자동 삽입 HWPX·DOCX·XLSX·A4 인쇄·전체 ZIP 무료 다운로드"),
        ("Welfarego OFFICE 무료 오피스", f"{site}/office", "지역아동센터·사회복지시설·기업·개인 상업적 무료 PC 오피스 및 오픈소스 라이선스 안내서 발급"),
    ]
    item_list_schema = {
        "@type": "ItemList",
        "name": "2026 지역아동센터 실무 포털 주요 메뉴",
        "numberOfItems": len(modules),
        "itemListElement": [
            {"@type": "ListItem", "position": idx, "name": name, "url": url, "description": desc}
            for idx, (name, url, desc) in enumerate(modules, start=1)
        ],
    }
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": "2026년 지역아동센터 제5기 정기평가 통과 기준과 정원별 지원금 기준은?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "제5기(2024~2026) 정기평가는 4개 영역 17개 지표 원점수 100점 기준으로 70점 이상 통과, 60~69점 통과(컨설팅 의무), 60점 미만 미통과로 판정됩니다. 2026년 기본운영비 월 지원금은 정원 구간에 따라 10인 미만 3,662천원부터 30인 이상 12,860천원(인건비·운영비 합계)이 지원됩니다.",
                },
            },
            {
                "@type": "Question",
                "name": "지역아동센터 실무 포털의 서식 20종과 자동화 도구는 무료로 사용할 수 있나요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "네, 회원가입 없이 누구나 무료로 이용할 수 있으며, 20종 표준서식을 센터명·신고번호가 자동 입력된 HWPX·DOCX·XLSX·ZIP으로 즉시 내려받을 수 있습니다.",
                },
            },
        ],
    }
    return render_template(
        "childcenter/home.html",
        **_cc_common_ctx("home", "2026 지역아동센터 실무 포털", extra_schemas=[item_list_schema, faq_schema]),
        eval_bundle=bundle,
        forms_count=len(CHILDCENTER_FORMS),
        featured_forms=CHILDCENTER_FORMS[:6],
        revisions_preview=REVISION_2026_10_POINTS[:5],
        office_version=OFFICE_APP_VERSION,
    )


@childcenter_bp.route("/childcenter/evaluation")
def cc_evaluation():
    bundle = load_cc_eval_bundle()
    forms_lite = [
        {
            "slug": f["slug"],
            "no": f["no"],
            "title": f["title"],
            "code_badge": f["code_badge"],
        }
        for f in CHILDCENTER_FORMS
    ]
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": "제5기(2024~2026) 지역아동센터 정기평가 통과 기준과 등급은 어떻게 되나요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "4개 영역 17개 지표(원점수 100점) 기준으로 70점 이상은 '통과', 60점 이상~70점 미만은 '통과(컨설팅 의무 · 자부담 45만원)', 60점 미만은 '미통과(의무컨설팅 12개월 및 자부담 90만원 후 재평가)'로 결정됩니다. 시·도별 최상위 10% 이내 시설은 차기 평가 시 프로그램·개별아동지원 대상기간이 3년에서 1년으로 단축됩니다.",
                },
            },
            {
                "@type": "Question",
                "name": "제5기 평가에서 신설되거나 크게 바뀐 지표는 무엇인가요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "가중치가 삭제되어 원점수 100점으로 통합되었으며, '이용자 만족도(3-5, 6점)'와 '안전 관리(준비 4-3 · 대응 4-4, 각 3점)' 지표가 신설·분리되었습니다. 개별아동지원(3-1~3-4) 표본은 시설 선정 2명 + 평가위원 현장 선정 1명(총 3명)으로 변경되었고, 아동학대 판단 확정 시 수시평가가 즉시 실시됩니다.",
                },
            },
            {
                "@type": "Question",
                "name": "지자체 지도점검 결과가 직접 반영되는 6개 평가지표는 무엇인가요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "1-1 아동의 권리보장(10점), 1-2 개인정보보호(5점), 4-3 안전 관리(준비)(3점), 4-5 종사자 의무교육(4점), 4-6 회계 관리(4점), 4-7 후원금 관리(4점) 등 총 6개 지표(30점)에 지자체 지도점검(평가) 결과가 반영됩니다.",
                },
            },
        ],
    }
    return render_template(
        "childcenter/evaluation.html",
        **_cc_common_ctx("evaluation", "2026 지역아동센터 제5기 평가매뉴얼", extra_schemas=[faq_schema]),
        eval_bundle=bundle,
        forms_lite=forms_lite,
    )


@childcenter_bp.route("/childcenter/operations")
def cc_operations():
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": "2026년 지역아동센터 정원별 법정 종사자 배치기준과 인건비 기준액은?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "2025.1.1. 아동복지법 시행령 개정 시행으로 정원 25인 이상 시설은 시설장 1명 + 생활복지사 2명(총 3명), 30인 이상은 시설장 1명 + 생활복지사 3명(총 4명)을 배치합니다. 2026년 월 인건비 기준액은 10인 미만 3,222천원, 10~24인 6,048천원, 25~29인 8,874천원, 30인 이상 11,700천원입니다.",
                },
            },
            {
                "@type": "Question",
                "name": "2026년 지역아동센터 지원 사업안내에서 가장 중요한 안전·시설 의무 변화는 무엇인가요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "2025.12.25.부터 연면적과 무관하게 모든 지역아동센터가 석면조사 의무대상에 포함되고 집단지도실이 어린이활동공간 환경유해인자 검사 대상이 되었습니다. 또한 비품관리대장 등재 기준이 내구연수 1년 이상 또는 10만원 이상(OR 조건)으로 명확화되었으며, 타 시·군·구 이전은 신규 신고로 처리됩니다.",
                },
            },
        ],
    }
    return render_template(
        "childcenter/operations.html",
        **_cc_common_ctx("operations", "2026 지역아동센터 운영매뉴얼", extra_schemas=[faq_schema]),
        grant_bands=GRANT_BANDS_2026,
        special_grants=SPECIAL_GRANTS_2026,
        staffing_standards=STAFFING_STANDARDS_2026,
        revisions_10=REVISION_2026_10_POINTS,
        ops_sop=OPS_SOP_2026,
        training_matrix=TRAINING_MATRIX_2026,
        audit_cases=AUDIT_CASES_2026,
    )


@childcenter_bp.route("/childcenter/tools")
def cc_tools():
    today = _korea_today()
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": "지역아동센터 일반아동 최대 등록 인원(50%·60%·70%)은 어떻게 계산하나요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "신고정원의 50%(지자체 승인 시 60%, 농어촌·도서벽지 70%)에 해당하는 숫자의 소수점 이하를 올림하여 산정합니다. 예를 들어 신고정원 29명 시설의 50%는 14.5명이므로 올림하여 최대 15명까지 일반아동을 등록할 수 있습니다.",
                },
            },
            {
                "@type": "Question",
                "name": "실무 자동화 도구에 입력한 아동 관찰기록·출석·귀가 일지는 서버에 저장되나요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "아니요. 모든 입력 자료는 서버로 일절 전송되지 않으며 현재 기기 브라우저(localStorage)에만 저장됩니다. 상단·하단 '내 자료 백업'에서 엑셀(.xlsx)로 안전하게 백업·복원할 수 있습니다.",
                },
            },
        ],
    }
    return render_template(
        "childcenter/tools.html",
        **_cc_common_ctx("tools", "지역아동센터 실무 자동화 도구", extra_schemas=[faq_schema]),
        default_month=today.month,
        monthly_work_hours=MONTHLY_WORK_HOURS_2026,
        holidays_map=HOLIDAYS_2026_MAP,
        grant_bands=GRANT_BANDS_2026,
    )


@childcenter_bp.route("/childcenter/forms")
def cc_forms_library():
    site = current_app.config["SITE_BASE"].rstrip("/")
    collection_schema = {
        "@type": "CollectionPage",
        "name": "2026 지역아동센터 최신 표준서식 20종 자료실",
        "url": f"{site}/childcenter/forms",
        "description": "제5기 지역아동센터 정기평가 및 2026년 운영에 필요한 법정·표준서식 20종을 센터명·시설신고번호 자동 삽입 HWPX·DOCX·XLSX·A4 인쇄·ZIP으로 무료 제공합니다.",
        "mainEntity": {
            "@type": "ItemList",
            "numberOfItems": len(CHILDCENTER_FORMS),
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": idx,
                    "name": f"{f['no']}. {f['title']}",
                    "description": f["summary"],
                    "url": f"{site}/childcenter/forms#form-{f['slug']}",
                }
                for idx, f in enumerate(CHILDCENTER_FORMS, start=1)
            ],
        },
    }
    faq_schema = {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": "지역아동센터 최신 표준서식 20종은 어떤 형식으로 다운로드할 수 있나요?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": "20종 모든 서식을 한컴오피스 표준 HWPX, MS Word DOCX, Excel XLSX, 브라우저 A4 바로 인쇄로 무료 다운로드할 수 있으며, 센터명과 시설신고번호를 입력하면 모든 서식 상단에 자동 삽입됩니다. 20종 일괄 ZIP 패키지도 한 번에 받을 수 있습니다.",
                },
            },
        ],
    }
    return render_template(
        "childcenter/forms.html",
        **_cc_common_ctx(
            "forms",
            "2026 지역아동센터 최신 표준 서식자료실",
            extra_schemas=[collection_schema, faq_schema],
        ),
        categories=CC_FORM_CATEGORIES,
        forms=CHILDCENTER_FORMS,
    )


@childcenter_bp.route("/childcenter/forms/<slug>/print")
def cc_form_print(slug):
    form = CC_FORM_MAP.get(slug)
    if not form:
        abort(404)
    org = (request.args.get("org") or "").strip()[:80] or "○○지역아동센터"
    code = (request.args.get("code") or "").strip()[:40] or "시설신고번호 미입력"
    return render_template("childcenter/form_print.html", form=form, org_name=org, org_code=code)


@childcenter_bp.route("/childcenter/forms/<slug>.hwpx")
def cc_download_form_hwpx(slug):
    form = CC_FORM_MAP.get(slug)
    if not form:
        abort(404)
    org = request.args.get("org", "")
    code = request.args.get("code", "")
    data = build_cc_form_hwpx(form, org_name=org, org_code=code)
    filename = f"2026_지역아동센터_서식{form['no']}_{form['slug']}.hwpx"
    return _attachment_response(data, filename, "application/hwp+zip")


@childcenter_bp.route("/childcenter/forms/<slug>.docx")
def cc_download_form_docx(slug):
    form = CC_FORM_MAP.get(slug)
    if not form:
        abort(404)
    org = request.args.get("org", "")
    code = request.args.get("code", "")
    data = build_cc_form_docx(form, org_name=org, org_code=code)
    filename = f"2026_지역아동센터_서식{form['no']}_{form['slug']}.docx"
    return _attachment_response(
        data,
        filename,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@childcenter_bp.route("/childcenter/forms/<slug>.xlsx")
def cc_download_form_xlsx(slug):
    form = CC_FORM_MAP.get(slug)
    if not form:
        abort(404)
    org = request.args.get("org", "")
    code = request.args.get("code", "")
    data = build_cc_form_xlsx(form, org_name=org, org_code=code)
    filename = f"2026_지역아동센터_서식{form['no']}_{form['slug']}.xlsx"
    return _attachment_response(
        data,
        filename,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@childcenter_bp.route("/childcenter/forms/bundle.zip")
def cc_download_forms_bundle():
    org = request.args.get("org", "")
    code = request.args.get("code", "")
    data = build_all_cc_forms_zip(org_name=org, org_code=code)
    return _attachment_response(
        data,
        "2026_지역아동센터_최신표준서식_20종_전체패키지.zip",
        "application/zip",
    )
