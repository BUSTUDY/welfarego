"""Public workspace directory and browser tools."""

from flask import Blueprint, current_app, render_template, request

from release_downloads import release_downloads

workspace_bp = Blueprint("workspace", __name__)

DESIGN_EDITORS = {
    "photo": {
        "name": "고급 사진·레이어 편집",
        "project": "miniPaint",
        "url": "https://viliusle.github.io/miniPaint/",
        "source": "https://github.com/viliusle/miniPaint",
        "description": "레이어·마스크·필터를 세밀하게 조합해 홍보 포스터와 전문 이미지를 제작하세요.",
    },
    "vector": {
        "name": "SVG 벡터 편집",
        "project": "SVGEdit",
        "url": "https://unpkg.com/svgedit@7.4.2/dist/editor/index.html",
        "source": "https://github.com/SVG-Edit/svgedit",
        "description": "도형과 패스로 로고·안내 표지·픽토그램을 그리고 SVG로 저장하세요.",
    },
}


@workspace_bp.get("/")
def hub():
    site = current_app.config["SITE_BASE"].rstrip("/")
    org_schema = {
        "@type": "Organization",
        "name": "웰페어고 (Welfarego)",
        "url": f"{site}/",
        "logo": f"{site}/static/portal/favicon.svg",
        "email": "sllwe7@gmail.com",
        "description": "개인·기업·소상공인·기관 누구나 상업적 무료로 사용하는 PC 프로그램(Welfarego OFFICE·ZIP·PLAYER·화면녹화기·Writer), 브라우저 AI 편집 도구, 2026 주·야간보호 및 지역아동센터 실무 포털.",
    }
    services_list = [
        ("Welfarego OFFICE 무료 오피스", f"{site}/office", "MS Word·Excel·PowerPoint·PDF 호환 상업적 무료 PC 오피스 및 오픈소스 라이선스 안내서 발급"),
        ("Welfarego ZIP 무료 압축 프로그램", f"{site}/zip", "공식 7-Zip 26.06 엔진 기반 ZIP·7Z·RAR·TAR·GZ·XZ·ISO·CAB·ZSTD 포맷 지원 상업적 무료 PC 압축 프로그램"),
        ("Welfarego PLAYER 무료 동영상 플레이어", f"{site}/player", "MIT 오픈소스 기반 초경량 Windows PC 무료 동영상 플레이어 및 SMI·SRT 한글 자막 복구"),
        ("화면녹화기 무료 화면·게임 녹화 프로그램", f"{site}/recorder", "0BSD 오픈소스 기반 Windows PC 무료 화면녹화기 · 모니터·창·영역 녹화, PC 소리+마이크, MP4 저장"),
        ("브라우저 AI 사진 편집", f"{site}/photo", "여러 장 AI 얼굴 일괄 인식·모자이크·크기/필터 일괄 변경·ZIP 저장, 원클릭 AI 배경 투명화(누끼), 동안·주름 보정, 그림판 도구"),
        ("브라우저 멀티트랙 영상 편집", f"{site}/video", "한글 자막·전환효과·크로마키·AI 얼굴 모자이크·워터마크 없는 MP4 내보내기"),
        ("고급 디자인·SVG 벡터 편집", f"{site}/design", "레이어·마스크 기반 이미지 편집(miniPaint) 및 SVG 벡터 일러스트(SVGEdit)"),
        ("한글 문서 편집 (Welfarego Writer)", f"{site}/writer", "rHWP(MIT) 기반 브라우저 HWP·HWPX 편집 및 Windows 64비트 설치판 제공"),
        ("브라우저 PDF 편집기", f"{site}/pdf", "PDF 합치기·분할·페이지 회전/삭제·순서 변경, 한글 텍스트 추가·화이트아웃·개인정보 가리기·전자서명·도장·워터마크·쪽 번호"),
        ("PDF·이미지 파일 변환", f"{site}/convert", "PDF 페이지별 이미지 추출 및 다중 이미지 PDF 병합"),
        ("2026 주·야간보호 실무 포털", f"{site}/daycare", "장기요양 정기평가 36개 지표 자가진단, 2026 고시 운영매뉴얼, 실무 자동화, 20종 표준서식"),
        ("2026 지역아동센터 실무 포털", f"{site}/childcenter", "제5기 정기평가 17개 지표 자가진단, 2026 지원 사업안내 운영매뉴얼, 실무 자동화, 20종 표준서식"),
    ]
    directory_schema = {
        "@type": "ItemList",
        "name": "웰페어고 주요 무료 소프트웨어 및 실무 포털 목록",
        "numberOfItems": len(services_list),
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": idx,
                "name": name,
                "url": url,
                "description": desc,
            }
            for idx, (name, url, desc) in enumerate(services_list, start=1)
        ],
    }
    return render_template(
        "workspace/hub.html",
        title="무료 오피스 · 압축 · 동영상 플레이어 · PDF·AI 사진·영상 편집",
        description="개인·기업·기관 누구나 상업적 무료로 쓰는 PC 프로그램(Welfarego OFFICE·ZIP·PLAYER·화면녹화기·Writer)과 브라우저 PDF·AI 사진·영상 편집, 2026 주·야간보호·지역아동센터 실무 포털을 한곳에서 이용하세요.",
        extra_schemas=[org_schema, directory_schema],
    )


@workspace_bp.get("/photo")
def photo():
    return render_template(
        "workspace/photo.html",
        title="사진 편집",
        description="여러 장 사진 불러오기·AI 얼굴 일괄 인식·모자이크/스티커/필터/크기 일괄 변경·ZIP 저장, 원클릭 AI 배경 투명 PNG, 그림판, AI 동안·주름 보정을 브라우저에서 무료로 이용하세요.",
    )


@workspace_bp.get("/video")
def video():
    return render_template(
        "workspace/video.html",
        title="영상 편집",
        description="멀티트랙 타임라인, 한글 자막·애니메이션, 전환 효과, 색보정, 크로마키, AI 얼굴 자동 모자이크, 키프레임, 워터마크 없는 MP4·WebM 내보내기를 브라우저에서 무료로 이용하세요.",
    )


@workspace_bp.get("/pdf")
def pdf_editor():
    return render_template(
        "workspace/pdf.html",
        title="PDF 편집",
        description="PDF 합치기·분할·페이지 회전·순서 변경, 한글 텍스트 추가·화이트아웃 덮어쓰기, 개인정보 가리기, 전자서명·한글 도장, 스탬프, 워터마크·쪽 번호를 서버 업로드 없이 브라우저에서 무료로 편집하세요.",
    )


@workspace_bp.get("/convert")
def convert():
    return render_template(
        "workspace/convert.html",
        title="파일 변환",
        description="PDF를 페이지별 이미지로 저장하고 여러 장의 JPEG·PNG를 하나의 PDF로 묶으세요.",
    )


@workspace_bp.get("/design")
def design():
    mode = request.args.get("mode", "photo")
    editor = DESIGN_EDITORS.get(mode, DESIGN_EDITORS["photo"])
    return render_template(
        "workspace/design.html",
        title="고급 디자인 편집실",
        description="브라우저에서 레이어 기반 전문 이미지 편집과 SVG 벡터 일러스트 작업을 진행하세요.",
        editor=editor,
        editors=DESIGN_EDITORS,
    )


@workspace_bp.get("/writer")
def writer():
    version = "1.0.0"
    tag = f"writer-v{version}"
    installer, source = release_downloads("WRITER", version, tag)
    return render_template(
        "workspace/writer.html",
        writer_version=version,
        writer_installer=installer,
        writer_source=source,
        writer_release_url=f"https://github.com/BUSTUDY/welfarego/releases/tag/{tag}",
        title="한글 문서 편집",
        description="한국어 업무 문서를 작성하고 한글 문서 형식으로 저장하세요.",
    )
