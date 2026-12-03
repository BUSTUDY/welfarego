"""Public workspace directory and browser tools."""

from flask import Blueprint, render_template, request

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
    return render_template(
        "workspace/hub.html",
        title="무료 오피스 · 압축 · 동영상 플레이어 · AI 사진·영상 편집",
        description="개인·기업·기관 누구나 상업적 평생 무료로 쓰는 광고 없는 PC 프로그램(Welfarego OFFICE 무료 오피스, Welfarego ZIP 무료 압축 프로그램, Welfarego PLAYER 초경량 동영상 플레이어)과 브라우저 AI 사진·영상·한글 문서 편집 도구를 한곳에서 이용하세요.",
    )


@workspace_bp.get("/photo")
def photo():
    return render_template(
        "workspace/photo.html",
        title="사진 편집",
        description="원클릭 AI 배경 투명 PNG 만들기, 그림판 그리기·도형·텍스트, AI 얼굴 자동·개별 모자이크, 스티커, AI 동안·주름 보정을 브라우저에서 무료로 이용하세요.",
    )


@workspace_bp.get("/video")
def video():
    return render_template(
        "workspace/video.html",
        title="영상 편집",
        description="캡컷 스타일 멀티트랙 타임라인, 한글 자막·애니메이션, 전환 효과, 색보정, 크로마키, AI 얼굴 자동 모자이크, 키프레임, 워터마크 없는 MP4·WebM 내보내기를 브라우저에서 무료로 이용하세요.",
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
    return render_template(
        "workspace/writer.html",
        title="한글 문서 편집",
        description="한국어 업무 문서를 작성하고 한글 문서 형식으로 저장하세요.",
    )
