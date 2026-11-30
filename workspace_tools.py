"""Public workspace directory and browser tools."""

from flask import Blueprint, render_template, request

workspace_bp = Blueprint("workspace", __name__)

DESIGN_EDITORS = {
    "photo": {
        "name": "사진 편집", "project": "miniPaint",
        "url": "https://viliusle.github.io/miniPaint/",
        "source": "https://github.com/viliusle/miniPaint",
        "description": "사진을 자르고 색상을 보정하거나, 레이어를 겹쳐 홍보 이미지를 만드세요.",
    },
    "vector": {
        "name": "벡터 편집", "project": "SVGEdit",
        "url": "https://unpkg.com/svgedit@7.4.2/dist/editor/index.html",
        "source": "https://github.com/SVG-Edit/svgedit",
        "description": "도형과 패스로 로고나 안내 표지를 그리고 SVG로 저장하세요.",
    },
}


@workspace_bp.get("/")
def hub():
    return render_template("workspace/hub.html", title="사회복지 실무 도구",
                           description="주·야간보호시설 매뉴얼, 웰페어고 오피스, 파일 변환, 디자인과 한글 문서 편집을 한곳에서 이용하세요.")


@workspace_bp.get("/convert")
def convert():
    return render_template("workspace/convert.html", title="파일 변환",
                           description="PDF를 페이지별 이미지로 저장하고 여러 장의 JPEG·PNG를 하나의 PDF로 묶으세요.")


@workspace_bp.get("/design")
def design():
    mode = request.args.get("mode", "photo")
    editor = DESIGN_EDITORS.get(mode, DESIGN_EDITORS["photo"])
    return render_template("workspace/design.html", title="디자인 편집실",
                           description="브라우저에서 사진을 보정하고 벡터 일러스트를 그리세요.",
                           editor=editor, editors=DESIGN_EDITORS)


@workspace_bp.get("/writer")
def writer():
    return render_template("workspace/writer.html", title="한글 문서 편집",
                           description="한국어 업무 문서를 작성하고 한글 문서 형식으로 저장하세요.")
