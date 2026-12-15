import io
import re
import unittest
import zipfile
from unittest.mock import patch
from xml.etree import ElementTree as ET

import welfare_app
from daycare_forms import DAYCARE_FORMS


class DaycareAndOfficeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        welfare_app.app.config.update(TESTING=True, SITE_BASE="https://welfarego.co.kr")
        cls.client = welfare_app.app.test_client()

    def test_all_four_tools_have_saved_history_and_edit_controls(self):
        html = self.client.get("/tools").get_data(as_text=True)
        for elem_id in (
            "btnWtSaveHistory", "wtEditBanner", "wtHistoryList",
            "recEditBanner", "recSavedList",
            "btnCalSaveHistory", "calEditBanner", "calHistoryList",
            "btnShSaveHistory", "shEditBanner", "shHistoryList",
        ):
            self.assertIn(f'id="{elem_id}"', html)

    def test_record_tool_has_a4_print_button_and_print_area(self):
        html = self.client.get("/tools").get_data(as_text=True)
        self.assertIn('id="btnRecPrint"', html)
        self.assertIn('id="recPrintArea"', html)
        self.assertIn('id="recPrintBody"', html)

    def test_tools_page_shows_excel_backup_and_restore_buttons(self):
        html = self.client.get("/tools").get_data(as_text=True)
        self.assertIn("data-backup-export", html)
        self.assertIn("data-backup-import", html)
        self.assertIn("엑셀로 백업하기", html)
        self.assertIn("백업 불러오기", html)

    def test_backup_menu_and_assets_are_served_on_every_page(self):
        for path in ("/daycare", "/tools", "/about"):
            html = self.client.get(path).get_data(as_text=True)
            self.assertIn("data-backup-open", html)
            self.assertIn("js/backup.js", html)
            self.assertIn("vendor/xlsx.mini.min.js", html)
        for asset in ("/static/js/backup.js", "/static/vendor/xlsx.mini.min.js"):
            resp = self.client.get(asset)
            self.assertEqual(resp.status_code, 200, asset)
            resp.close()
        # 백업 스크립트는 사용자 자료를 서버로 보내는 네트워크 호출을 하지 않는다.
        src = self.client.get("/static/js/backup.js").get_data(as_text=True)
        for needle in ("fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket"):
            self.assertNotIn(needle, src)

    def test_workspace_directory_and_tools(self):
        home = self.client.get("/").get_data(as_text=True)
        self.assertIn('class="brand-mark" src="/static/portal/favicon.svg"', home)
        self.assertNotIn("i-brand", home)
        for path in ("/photo", "/video", "/design", "/writer", "/pdf", "/convert", "/office", "/daycare"):
            self.assertIn(f'href="{path}"', home)
        self.assertIn("사진 편집", home)
        self.assertIn("영상 편집", home)
        self.assertIn("PDF 편집", home)
        self.assertIn("고급 디자인 편집실", home)
        self.assertIn("<h3>주·야간보호시설</h3>", home)
        self.assertIn('id="service-search"', home)
        primary_nav = home.split('<nav class="primary-nav"', 1)[1].split("</nav>", 1)[0]
        menus = re.findall(r"<summary>([^<]+).*?</summary>(.*?)</details>", primary_nav, re.S)
        self.assertEqual(
            [(label, re.findall(r'<a href="([^"]+)"', links)) for label, links in menus],
            [
                ("업무용 프로그램", ["/office", "/zip", "/player", "/recorder", "/writer", "/pdf", "/convert"]),
                ("시설 실무자료", ["/daycare", "/childcenter"]),
                ("미디어 편집", ["/photo", "/video"]),
            ],
        )
        writer = self.client.get("/writer").get_data(as_text=True)
        for suffix in ("WelfaregoWRITER_1.0.0_Setup_x64.exe", "WelfaregoWRITER_1.0.0_Source.zip"):
            self.assertIn(f"/releases/download/writer-v1.0.0/{suffix}", writer)

        shortcuts = home.split('<ul class="quick-grid">', 1)[1].split("</ul>", 1)[0]
        self.assertEqual(shortcuts.count("<li>"), 12)
        for path, icon in (
            ("/zip", "ic-hub-zip"),
            ("/player", "ic-hub-player"),
            ("/pdf", "ic-hub-pdf"),
            ("/office", "ic-office"),
        ):
            self.assertIn(f'href="{path}"', shortcuts)
            self.assertIn(f'<use href="#{icon}"', shortcuts)
            self.assertIn(f'<symbol id="{icon}"', home)
        self.assertNotIn("무료 프로그램·편집 도구", home)
        for path in ("/evaluation", "/operations", "/forms", "/zip", "/player"):
            self.assertIn(f'href="{path}"', home)
        self.assertNotIn('class="feature"', home)
        self.assertNotIn('id="homeSearchForm"', home)
        self.assertIn('id="homeSearchForm"', self.client.get("/daycare").get_data(as_text=True))

        design_html = self.client.get("/design").get_data(as_text=True)
        self.assertIn("고급 디자인 편집실", design_html)
        self.assertIn("miniPaint", design_html)
        self.assertIn("svgedit@7.4.2", self.client.get("/design?mode=vector").get_data(as_text=True))

        photo_html = self.client.get("/photo").get_data(as_text=True)
        for needle in (
            "원클릭 배경 제거",
            "AI 얼굴 자동 인식하기",
            "인물 어려보이게",
            "주름 삭제",
            "스티커",
            "투명 PNG 저장",
            "일반지우개",
            "배경지우개",
            "사진 열기 (여러 장)",
            "여러 장 일괄 편집",
            "선택 사진 얼굴 일괄 인식 + 모자이크",
            "스타일·강도 일괄 변경",
            "선택 사진 크기 일괄 변경",
            "ZIP으로 한 번에 저장",
            "/static/workspace-vendor/fflate/LICENSE",
            "/static/workspace-vendor/ai-models/LICENSE-YUNET",
            "id=\"faceDetectSensitivity\"",
            "id=\"mobileDock\"",
        ):
            self.assertIn(needle, photo_html)

        video_html = self.client.get("/video").get_data(as_text=True)
        for needle in (
            "내보내기 (MP4 · WebM)",
            "한글 자막 편집",
            "AI 한국어 음성 자동 자막",
            "AI 영상 인물 자동 누끼",
            "AI 배경 흐림",
            "AI 얼굴 자동 모자이크",
            "오디오 분리",
            "정지화면",
            "멀티트랙 타임라인",
        ):
            self.assertIn(needle, video_html)

        for asset in (
            "/static/rhwp/index.html",
            "/static/rhwp/notices/rhwp-LICENSE.txt",
            "/static/workspace-vendor/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
            "/static/workspace-vendor/pdf-lib/dist/pdf-lib.min.js",
            "/static/workspace-vendor/fflate/esm/browser.js",
            "/static/workspace-vendor/mediapipe-vision/vision_bundle.mjs",
            "/static/workspace-vendor/mediapipe-vision/LICENSE",
            "/static/workspace-vendor/mediapipe-vision/models/blaze_face_short_range.tflite",
            "/static/workspace-vendor/mediapipe-vision/models/face_landmarker.task",
            "/static/workspace-vendor/mediapipe-vision/models/selfie_segmenter.tflite",
            "/static/workspace-vendor/onnxruntime-web/dist/ort.wasm.min.mjs",
            "/static/workspace-vendor/onnxruntime-web/LICENSE",
            "/static/workspace-vendor/ai-models/u2netp.onnx",
            "/static/workspace-vendor/ai-models/modnet_quantized.onnx",
            "/static/workspace-vendor/ai-models/face_detection_yunet_2023mar.onnx",
            "/static/workspace-vendor/ai-models/LICENSE-U2NET",
            "/static/workspace-vendor/ai-models/LICENSE-MODNET",
            "/static/workspace-vendor/ai-models/LICENSE-YUNET",
            "/static/workspace-vendor/mp4-muxer/build/mp4-muxer.mjs",
            "/static/workspace-vendor/mp4-muxer/LICENSE",
            "/static/workspace-vendor/webm-muxer/build/webm-muxer.mjs",
            "/static/workspace-vendor/webm-muxer/LICENSE",
            "/static/workspace-vendor/transformers/LICENSE",
            "/static/workspace/photo/photo-app.js",
            "/static/workspace/photo/ai-engine.js",
            "/static/workspace/photo/stickers.js",
            "/static/workspace/photo/welfarego-garden-sample.jpg",
            "/static/workspace/video/video-app.js",
            "/static/workspace/video/compositor.js",
            "/static/workspace/video/exporter.js",
            "/static/workspace/video/audio-synth.js",
            "/static/workspace/video/ai-captions.js",
            "/static/workspace/video/storage.js",
        ):
            with self.client.get(asset) as response:
                self.assertEqual(response.status_code, 200, asset)

    def test_homepage_uses_gov_portal_design_and_links_to_subsites(self):
        resp = self.client.get("/daycare")
        self.assertEqual(resp.status_code, 200)
        html = resp.get_data(as_text=True)
        for path in ("/evaluation", "/operations", "/forms", "/office", "/about"):
            self.assertIn(f'href="{path}"', html)
        self.assertIn("site-header", html)
        self.assertIn("id=\"drawer\"", html)
        self.assertIn("hdrScore", html)
        self.assertIn('id="btnTheme"', html)
        # 기본은 밝은 화면: 서버가 어두운 테마를 미리 지정하지 않는다.
        self.assertNotIn('<html lang="ko" data-theme', html)
        self.assertIn("평가매뉴얼", html)
        self.assertIn("운영매뉴얼", html)
        self.assertIn("서식자료실", html)
        self.assertIn("무료 오피스", html)
        self.assertIn("26.8.3 · Windows", html)
        self.assertIn("기능개선건의 sllwe7@gmail.com", html)
        self.assertIn('href="mailto:sllwe7@gmail.com"', html)
        self.assertIn("48.6%", html)
        self.assertNotIn("복지시설 일자리", html)
        self.assertNotIn("우리 동네 복지혜택", html)

    def test_daycare_pages_render_latest_2026_content(self):
        ev = self.client.get("/evaluation")
        self.assertEqual(ev.status_code, 200)
        ev_html = ev.get_data(as_text=True)
        self.assertIn("급여제공 결과평가", ev_html)
        self.assertIn("기능회복훈련", ev_html)
        self.assertIn("dc-eval-data", ev_html)
        self.assertIn('id="tab-checklist"', ev_html)
        self.assertIn("36개 평가지표 준비완료 통합 자가점검표", ev_html)

        ops = self.client.get("/operations")
        self.assertEqual(ops.status_code, 200)
        ops_html = ops.get_data(as_text=True)
        self.assertIn("2,512,900원", ops_html)
        self.assertIn("69,730", ops_html)
        self.assertIn("81,270", ops_html)
        self.assertIn("제2026-189호", ops_html)
        self.assertIn("48.6%", ops_html)
        self.assertIn('id="stfActCareGen"', ops_html)
        self.assertIn('id="stfPresetBar"', ops_html)

        forms = self.client.get("/forms")
        self.assertEqual(forms.status_code, 200)
        forms_html = forms.get_data(as_text=True)
        self.assertEqual(len(DAYCARE_FORMS), 20)
        self.assertIn("별지 제15호서식", forms_html)
        self.assertIn("/forms/bundle.zip", forms_html)
        self.assertIn('href="/evaluation#indicator-8"', forms_html)
        self.assertNotIn('href="https://www.longtermcare.or.kr"', forms_html)

        home_html = self.client.get("/daycare").get_data(as_text=True)
        self.assertNotIn('href="https://www.longtermcare.or.kr"', home_html)

        for form in DAYCARE_FORMS:
            self.assertRegex(form["eval_url"], r"^/evaluation#indicator-([1-9]|[12][0-9]|3[0-6])$")
            self.assertTrue(form["eval_label"])
            self.assertNotIn(
                form["gov_url"].rstrip("/"),
                {"https://www.longtermcare.or.kr", "https://www.nid.or.kr", "https://lst.go.kr"},
            )

    def test_all_20_forms_generate_valid_hwpx_docx_xlsx_and_print(self):
        from hwpx import HwpxDocument, validate_editor_open_safety, validate_package

        gov_hwp_count = 0
        for form in DAYCARE_FORMS:
            slug = form["slug"]
            with self.subTest(slug=slug):
                hwpx_resp = self.client.get(f"/forms/{slug}.hwpx?org=행복주야간센터&code=2-11000-12345")
                self.assertEqual(hwpx_resp.status_code, 200)
                self.assertTrue(validate_package(hwpx_resp.data).ok)
                self.assertTrue(validate_editor_open_safety(hwpx_resp.data).ok)
                hwpx_txt = HwpxDocument.open(hwpx_resp.data).text.plain()
                self.assertIn("행복주야간센터", hwpx_txt)
                self.assertIn("2-11000-12345", hwpx_txt)

                gov_resp = self.client.get(f"/forms/{slug}/gov.hwp")
                if form.get("gov_hwp_file"):
                    gov_hwp_count += 1
                    self.assertEqual(gov_resp.status_code, 200)
                    self.assertEqual(gov_resp.data[:8], b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
                else:
                    self.assertEqual(gov_resp.status_code, 404)

                docx = self.client.get(f"/forms/{slug}.docx?org=행복주야간센터&code=2-11000-12345")
                self.assertEqual(docx.status_code, 200)
                with zipfile.ZipFile(io.BytesIO(docx.data)) as zf:
                    doc_xml = zf.read("word/document.xml").decode("utf-8")
                    doc_tree = ET.fromstring(doc_xml)
                    self.assertIn("행복주야간센터", doc_xml)
                    self.assertIn("2-11000-12345", doc_xml)
                    rel = ET.fromstring(zf.read("word/_rels/document.xml.rels"))[0]
                    package_ns = "{http://schemas.openxmlformats.org/package/2006/relationships}"
                    self.assertEqual(rel.tag, f"{package_ns}Relationship")
                    self.assertEqual(rel.attrib["Target"], "styles.xml")
                    word_ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
                    for properties in doc_tree.iter(f"{word_ns}pPr"):
                        self.assertEqual(properties[0].tag, f"{word_ns}spacing")
                        self.assertEqual(properties[0].attrib[f"{word_ns}lineRule"], "exact")
                    for table in doc_tree.iter(f"{word_ns}tbl"):
                        self.assertEqual(table[1].tag, f"{word_ns}tblGrid")
                        grid_widths = [col.attrib[f"{word_ns}w"] for col in table[1]]
                        for row in table.findall(f"{word_ns}tr"):
                            cell_widths = [cell.attrib[f"{word_ns}w"] for cell in row.findall(
                                f"{word_ns}tc/{word_ns}tcPr/{word_ns}tcW"
                            )]
                            self.assertEqual(cell_widths, grid_widths)

                xlsx = self.client.get(f"/forms/{slug}.xlsx?org=행복주야간센터&code=2-11000-12345")
                self.assertEqual(xlsx.status_code, 200)
                with zipfile.ZipFile(io.BytesIO(xlsx.data)) as zf:
                    sheet_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
                    ET.fromstring(sheet_xml)
                    self.assertIn("행복주야간센터", sheet_xml)

                pr = self.client.get(f"/forms/{slug}/print?org=행복주야간센터")
                self.assertEqual(pr.status_code, 200)
                self.assertIn("행복주야간센터", pr.get_data(as_text=True))

        self.assertEqual(gov_hwp_count, 4)
        self.assertEqual(self.client.get("/forms/nonexistent.hwpx").status_code, 404)
        self.assertEqual(self.client.get("/forms/nonexistent.docx").status_code, 404)
        self.assertEqual(self.client.get("/forms/nonexistent.xlsx").status_code, 404)
        self.assertEqual(self.client.get("/forms/nonexistent/print").status_code, 404)

    def test_forms_bundle_zip_contains_all_65_files_and_readme(self):
        resp = self.client.get("/forms/bundle.zip?org=샘플센터")
        self.assertEqual(resp.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(resp.data)) as zf:
            names = zf.namelist()
            self.assertEqual(len(names), 65)
            self.assertIn("00_서식목록_및_사용안내.txt", names)
            self.assertEqual(sum(1 for n in names if n.endswith(".hwpx")), 20)
            self.assertEqual(sum(1 for n in names if n.endswith(".docx")), 20)
            self.assertEqual(sum(1 for n in names if n.endswith(".xlsx")), 20)
            self.assertEqual(sum(1 for n in names if n.endswith(".hwp")), 4)

    def test_free_office_routes_assets_certificate_and_mpl2_zip(self):
        office = self.client.get("/office")
        self.assertEqual(office.status_code, 200)
        self.assertIn("Welfarego OFFICE", office.get_data(as_text=True))

        preview = self.client.get("/office/preview")
        self.assertEqual(preview.status_code, 200)
        self.assertIn("Fluent Ribbon UI", preview.get_data(as_text=True))

        from office_log import validate_org_name, validate_user_count

        for bad_org in ("", "가", "행복", "adfaffdk", "1230120", "ㅁㄴㅇㄹ", "ㅋㅋㅋ센터", "가가가센터", "테스트기관", "asdf센터"):
            ok, _ = validate_org_name(bad_org)
            self.assertFalse(ok, f"Should reject invalid org name: {bad_org!r}")
        for good_org in ("사랑돌봄센터", "행복주·야간보호센터", "서울강남데이케어"):
            ok, cleaned = validate_org_name(good_org)
            self.assertTrue(ok, f"Should accept valid org name: {good_org!r}")
            self.assertEqual(cleaned, good_org)

        self.assertFalse(validate_user_count("0")[0])
        self.assertFalse(validate_user_count("abc")[0])
        self.assertEqual(validate_user_count("15"), (True, 15))

        # 이상한 기관명·인원 누락 시 확인서 및 다운로드 차단 (오피스 폼으로 리다이렉트)
        bad_cert = self.client.get("/office/license-certificate?org=ㅁㄴㅇㄹ&users=10")
        self.assertEqual(bad_cert.status_code, 302)
        self.assertIn("/office?cert_err=", bad_cert.location)

        bad_setup = self.client.get("/office/download/setup?org=adfaffdk&users=10")
        self.assertEqual(bad_setup.status_code, 302)
        self.assertIn("/office?dl_err=", bad_setup.location)

        no_org_setup = self.client.get("/office/download/setup")
        self.assertEqual(no_org_setup.status_code, 302)
        self.assertIn("/office?dl_err=", no_org_setup.location)

        cert = self.client.get("/office/license-certificate?org=사랑돌봄센터&rep=김복지&users=12")
        self.assertEqual(cert.status_code, 200)
        cert_html = cert.get_data(as_text=True)
        self.assertIn("사랑돌봄센터", cert_html)
        self.assertIn("김복지", cert_html)
        self.assertIn("12명", cert_html)
        self.assertIn("발행자 · 웰페어고", cert_html)
        self.assertIn("福祉高印", cert_html)
        self.assertIn("MPL-2.0", cert_html)
        self.assertIn("LGPLv3", cert_html)
        self.assertIn("26.8.3", cert_html)
        self.assertIn("LibreOffice 26.8.3", cert_html)
        self.assertRegex(cert_html, r"제\s*20\d{2}-\d{2,}\s*호")

        office_page = self.client.get("/office")
        self.assertEqual(office_page.status_code, 200)
        office_html = office_page.get_data(as_text=True)
        self.assertIn("https://download.documentfoundation.org/libreoffice/src/26.8.3/", office_html)
        self.assertIn("Microsoft Office에서 본 인쇄 모양이나 합계가 다르면 어떻게 하나요?", office_html)
        self.assertIn('id="office-start-screen"', office_html)
        self.assertIn("/static/office/start-screen-26.8.3.png", office_html)
        self.assertIn("https://github.com/BUSTUDY/welfarego/releases/tag/v26.8.3", office_html)
        self.assertNotIn("MPL-2.0 Subset", office_html)

        from office_log import _scan_max_cert_seq, allocate_certificate_no

        sample_csv = (
            "발급확인번호,일시(KST),기관명,시설장(대표자),설치인원(명),오피스버전\n"
            "2026-01,2026-11-27 11:30:00,사랑돌봄센터,김복지,12,26.2.7\n"
            "2026-02,2026-11-27 11:35:00,행복주야간센터,이대표,8,26.2.7\n"
        )
        self.assertEqual(_scan_max_cert_seq(sample_csv, 2026), 2)
        n1 = allocate_certificate_no(year=2099, sync_github=False)
        n2 = allocate_certificate_no(year=2099, sync_github=False)
        self.assertEqual(n1, "2099-01")
        self.assertEqual(n2, "2099-02")

        setup = self.client.get("/office/download/setup?org=사랑돌봄센터&users=12")
        self.assertEqual(setup.status_code, 302)
        self.assertIn("WelfaregoOFFICE_26.8.3_Setup_x64.exe", setup.location)
        with patch.dict(welfare_app.app.config, {"TESTING": False}):
            with patch("daycare.record_office_download") as record:
                probe = self.client.head("/office/download/setup?org=검증센터&users=1")
                self.assertEqual(probe.location, setup.location)
                record.assert_not_called()

        asset = self.client.get("/office/assets/writer_app.png")
        self.assertEqual(asset.status_code, 200)
        asset.close()
        self.assertEqual(self.client.get("/office/assets/../../welfare_app.py").status_code, 404)
        self.assertEqual(self.client.get("/office/assets/secret.png").status_code, 404)

        src = self.client.get("/office/download/mpl2-source.zip")
        self.assertEqual(src.status_code, 302)
        self.assertTrue(src.location.endswith("/v26.8.3/WelfaregoOFFICE_26.8.3_Source.zip"))
        for ver in ("26.2.7", "26.2.8", "26.2.9"):
            legacy_src = self.client.get(f"/office/download/mpl2-source.zip?version={ver}")
            self.assertEqual(legacy_src.status_code, 302)
            self.assertIn(f"v{ver}", legacy_src.location)


        oxt = self.client.get("/office/download/welfarego-links.oxt")
        self.assertEqual(oxt.status_code, 200)
        self.assertEqual(oxt.headers.get("X-Robots-Tag"), "noindex, nofollow")
        with zipfile.ZipFile(io.BytesIO(oxt.data)) as zf:
            oxt_names = set(zf.namelist())
            for req in ("META-INF/manifest.xml", "Addons.xcu", "ProtocolHandler.xcu", "welfarego_links.py", "LICENSE.txt"):
                self.assertIn(req, oxt_names)
            self.assertIn("Jobs.xcu", oxt_names)
            self.assertIn("pythonpath/welfarego_writer_compat/docx_compat.py", oxt_names)
            addons_xml = zf.read("Addons.xcu").decode("utf-8")
            self.assertIn("OfficeNotebookBar", addons_xml)
            self.assertIn("kr.co.welfarego.links:fees", addons_xml)
            self.assertIn("icons/fees_26.png", oxt_names)
            desc_xml = zf.read("description.xml").decode("utf-8")
            self.assertIn("https://welfarego.co.kr/office/update.xml", desc_xml)
            self.assertIn('value="26.8.3"', desc_xml)

        upd = self.client.get("/office/update.xml")
        self.assertEqual(upd.status_code, 200)
        upd_root = ET.fromstring(upd.data)
        self.assertIn("kr.co.welfarego.office.links", upd.get_data(as_text=True))
        self.assertIn('value="26.8.3"', upd.get_data(as_text=True))
        self.assertIn("/office/download/welfarego-links.oxt", upd.get_data(as_text=True))
        self.assertIsNotNone(upd_root)

        from pathlib import Path
        cfg_dir = Path(__file__).resolve().parent.parent / "office" / "config"
        xcd_text = (cfg_dir / "welfarego-defaults.xcd").read_text(encoding="utf-8")
        ET.fromstring(xcd_text)
        self.assertIn("<value>notebookbar.ui</value>", xcd_text)
        self.assertIn("<value>sukapura_svg</value>", xcd_text)
        self.assertIn("<value>Welfarego Office</value>", xcd_text)
        self.assertIn("<value>Presentation</value>", xcd_text)
        self.assertIn("<value>Spreadsheet</value>", xcd_text)
        self.assertIn('oor:name="WhatsNew"', xcd_text)
        self.assertIn('oor:name="HasMenubar"', xcd_text)
        self.assertIn("<value>WelfaregoModern</value>", xcd_text)

        ko_xcd_text = (cfg_dir / "welfarego-ko-labels.xcd").read_text(encoding="utf-8")
        ET.fromstring(ko_xcd_text)
        self.assertIn("개체(OLE) 삽입", ko_xcd_text)
        self.assertIn("PDF 바로 저장", ko_xcd_text)

        expected_go = {
            "forms": "/forms",
            "tools": "/tools",
            "worktime": "/tools#worktime",
            "record": "/tools#record",
            "calendar": "/tools#calendar",
            "shuttle": "/tools#shuttle",
            "staffing": "/operations#staffing",
            "fees": "/operations#fees",
            "checklist": "/evaluation#checklist",
            "eval": "/evaluation#simulator",
        }
        for key, target_path in expected_go.items():
            with self.subTest(go_key=key):
                go_resp = self.client.get(f"/go/{key}")
                self.assertEqual(go_resp.status_code, 302)
                self.assertEqual(go_resp.location, target_path)
                self.assertEqual(go_resp.headers.get("X-Robots-Tag"), "noindex, nofollow")
        self.assertEqual(self.client.get("/go/nonexistent").status_code, 404)

    def test_rate_limiting_and_bandwidth_guards(self):
        from rate_limit import reset_rate_limits

        css = self.client.get("/static/css/portal.css")
        self.assertEqual(css.status_code, 200)
        self.assertIn("max-age=86400", css.headers.get("Cache-Control", ""))
        css.close()

        robots = self.client.get("/robots.txt")
        robots_txt = robots.get_data(as_text=True)
        robots.close()
        self.assertIn("Disallow: /forms/bundle.zip", robots_txt)

        reset_rate_limits()
        welfare_app.app.config["RATELIMIT_IN_TESTS"] = True
        try:
            headers_a = {"CF-Connecting-IP": "203.0.113.10"}
            headers_b = {"CF-Connecting-IP": "203.0.113.11"}

            for _ in range(6):
                r = self.client.get("/forms/bundle.zip", headers=headers_a)
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.headers.get("X-Robots-Tag"), "noindex, nofollow")

            blocked_zip = self.client.get("/forms/bundle.zip", headers=headers_a)
            self.assertEqual(blocked_zip.status_code, 429)
            self.assertTrue(int(blocked_zip.headers.get("Retry-After", "0")) >= 1)
            self.assertIn("잠시 후 다시 시도해 주세요", blocked_zip.get_data(as_text=True))

            # 다른 IP는 영향받지 않음
            other_ip = self.client.get("/forms/bundle.zip", headers=headers_b)
            self.assertEqual(other_ip.status_code, 200)

            # 개별 서식 다운로드는 분당 45회까지 허용 후 46회째에 차단
            for _ in range(45):
                d = self.client.get("/forms/contract-notice-form11.docx", headers=headers_a)
                self.assertEqual(d.status_code, 200)
            blocked_dl = self.client.get("/forms/contract-notice-form11.docx", headers=headers_a)
            self.assertEqual(blocked_dl.status_code, 429)

            # 헬스체크는 속도 제한에서 항상 제외
            for _ in range(20):
                self.assertEqual(self.client.get("/healthz", headers=headers_a).status_code, 200)
        finally:
            welfare_app.app.config.pop("RATELIMIT_IN_TESTS", None)
            reset_rate_limits()

    def test_practical_tools_hub_and_2026_work_hours(self):
        from daycare_data import HOLIDAYS_2026_MAP, MONTHLY_WORK_HOURS_2026

        self.assertEqual(len(MONTHLY_WORK_HOURS_2026), 12)
        expected_hours = {
            1: 168,
            2: 136,
            3: 168,
            4: 176,
            5: 144,
            6: 168,
            7: 176,
            8: 160,
            9: 160,
            10: 160,
            11: 168,
            12: 176,
        }
        for row in MONTHLY_WORK_HOURS_2026:
            m = row["month"]
            self.assertEqual(row["std_hours"], expected_hours[m])
            self.assertEqual(row["std_hours"], row["work_days"] * 8)
            self.assertEqual(row["helper_half_hours"], row["std_hours"] // 2)

        # 2026 제헌절 공휴일 복원(+30% 수가 가산 대상) vs 5.1 노동절(기준시간 제외·공휴일 수가 가산 미적용)
        self.assertTrue(HOLIDAYS_2026_MAP["2026-07-17"]["fee_addon_30"])
        self.assertFalse(HOLIDAYS_2026_MAP["2026-05-01"]["fee_addon_30"])
        self.assertTrue(HOLIDAYS_2026_MAP["2026-06-03"]["fee_addon_30"])

        tools = self.client.get("/tools")
        self.assertEqual(tools.status_code, 200)
        html = tools.get_data(as_text=True)
        for panel_id in ("tooltab-worktime", "tooltab-record", "tooltab-calendar", "tooltab-shuttle"):
            self.assertIn(f'id="{panel_id}"', html)
        self.assertIn("현재 기기 브라우저에만 저장", html)
        self.assertIn("제헌절 공휴일 복원", html)
        self.assertIn("dc-tools-data", html)

    def test_welfarego_zip_and_player_pages_downloads_seo_and_certificates(self):
        import json

        home = self.client.get("/").get_data(as_text=True)
        for path in ("/zip", "/player", "/office"):
            self.assertIn(f'href="{path}"', home)
        self.assertIn("Welfarego ZIP", home)
        self.assertIn("Welfarego PLAYER", home)

        renewal_notice = "설치일로부터 6개월이 지나면 앱 실행이 종료됩니다."

        # 1) /zip page + rich SEO SoftwareApplication & FAQPage JSON-LD
        zip_resp = self.client.get("/zip")
        self.assertEqual(zip_resp.status_code, 200)
        zip_html = zip_resp.get_data(as_text=True)
        for needle in (
            "Welfarego ZIP",
            "알아서 풀기",
            "한글 파일명 깨짐",
            "AES-256",
            "/static/software/zip-preview-1.0.0.png",
            "/zip/download/setup",
            "/zip/download/source.zip",
            "상업적 무료",
            renewal_notice,
        ):
            self.assertIn(needle, zip_html)
        self.assertNotIn("평생 무료", zip_html)
        self.assertNotIn("영구 무료", zip_html)
        zip_ld = json.loads(re.search(r'<script type="application/ld\+json" id="ld">(.*?)</script>', zip_html, re.S).group(1))
        zip_types = [node.get("@type") for node in zip_ld["@graph"]]
        self.assertEqual(zip_types, ["WebSite", "SoftwareApplication", "FAQPage", "BreadcrumbList"])

        # 2) /player page + rich SEO SoftwareApplication & FAQPage JSON-LD (v2.0.0 pure MIT)
        pl_resp = self.client.get("/player")
        self.assertEqual(pl_resp.status_code, 200)
        pl_html = pl_resp.get_data(as_text=True)
        for needle in (
            "Welfarego PLAYER",
            "MIT 오픈소스",
            "Windows Media Foundation",
            "/static/software/player-preview-2.0.0.png",
            "/player/download/setup",
            "/player/download/source.zip",
            "/player/download/legacy-1.0.0-source.zip",
            "상업적 무료",
            renewal_notice,
        ):
            self.assertIn(needle, pl_html)
        self.assertNotIn("외부 코덱 0개", pl_html)
        self.assertNotIn("특허 부담 없음", pl_html)
        self.assertNotIn("평생 무료", pl_html)
        self.assertNotIn("영구 무료", pl_html)
        pl_ld = json.loads(re.search(r'<script type="application/ld\+json" id="ld">(.*?)</script>', pl_html, re.S).group(1))
        pl_types = [node.get("@type") for node in pl_ld["@graph"]]
        self.assertEqual(pl_types, ["WebSite", "SoftwareApplication", "FAQPage", "BreadcrumbList"])
        self.assertEqual(pl_ld["@graph"][1]["license"], "https://spdx.org/licenses/MIT.html")

        # 3) /office and / also reflect 6-month renewal policy and omit 평생 무료
        off_html = self.client.get("/office").get_data(as_text=True)
        self.assertIn("개인 · 일반 기업 · 소상공인 · 기관 누구나 무료", off_html)
        self.assertIn(renewal_notice, off_html)
        self.assertNotIn("평생 무료", off_html)
        self.assertNotIn("영구 무료", off_html)
        self.assertNotIn("평생 무료", home)
        self.assertNotIn("영구 무료", home)
        for page_html in (home, off_html, zip_html, pl_html):
            for banned_brand in ("알집", "반디집", "곰플레이어", "팟플레이어"):
                self.assertNotIn(banned_brand, page_html)
        off_ld = json.loads(re.search(r'<script type="application/ld\+json" id="ld">(.*?)</script>', off_html, re.S).group(1))
        off_types = [node.get("@type") for node in off_ld["@graph"]]
        self.assertEqual(off_types, ["WebSite", "SoftwareApplication", "FAQPage", "BreadcrumbList"])

        zip_dl = self.client.get("/zip/download/setup")
        self.assertEqual(zip_dl.status_code, 302)
        self.assertTrue(zip_dl.location.endswith("/zip-v1.0.0/WelfaregoZIP_1.0.0_Setup_x64.exe"))
        zip_src = self.client.get("/zip/download/source.zip")
        self.assertEqual(zip_src.status_code, 302)
        self.assertTrue(zip_src.location.endswith("/zip-v1.0.0/WelfaregoZIP_1.0.0_Source.zip"))

        for method in ("GET", "HEAD"):
            pl_dl = self.client.open("/player/download/setup", method=method)
            self.assertEqual(pl_dl.status_code, 302)
            self.assertTrue(pl_dl.location.endswith("/player-v2.0.0/WelfaregoPLAYER_2.0.0_Setup_x64.exe"))
        pl_src = self.client.get("/player/download/source.zip")
        self.assertEqual(pl_src.status_code, 302)
        self.assertTrue(pl_src.location.endswith("/player-v2.0.0/WelfaregoPLAYER_2.0.0_Source.zip"))

        # Legacy 1.0.0 app source archive remains preserved for compliance continuity
        with self.client.get("/player/download/legacy-1.0.0-source.zip") as legacy_src:
            self.assertEqual(legacy_src.status_code, 200)
            with zipfile.ZipFile(io.BytesIO(legacy_src.data)) as zf:
                self.assertTrue(any(n.endswith("/src/MpvInterop.cs") for n in zf.namelist()))

        # 5b) Welfarego OFFICE OXT extension bundles expiry_guard_job.py
        from pathlib import Path

        oxt_path = Path(__file__).resolve().parent.parent / "office" / "extensions" / "welfarego-links.oxt"
        with zipfile.ZipFile(oxt_path) as oxt_zf:
            oxt_names = oxt_zf.namelist()
            self.assertIn("expiry_guard_job.py", oxt_names)
            self.assertIn("Jobs.xcu", oxt_names)

        # 6) License statements validate org name & render stamped A4 statement
        self.assertEqual(self.client.get("/zip/license-certificate?org=ㅁㄴㅇㄹ&users=5").status_code, 302)
        self.assertEqual(self.client.get("/player/license-certificate?org=ㅁㄴㅇㄹ&users=5").status_code, 302)

        zip_cert = self.client.get("/zip/license-certificate?org=주식회사한빛테크&rep=김대표&users=25")
        self.assertEqual(zip_cert.status_code, 200)
        zc_html = zip_cert.get_data(as_text=True)
        self.assertIn("주식회사한빛테크", zc_html)
        self.assertIn("Welfarego ZIP 1.0.0", zc_html)
        self.assertIn("福祉高印", zc_html)
        self.assertIn("LGPL", zc_html)

        pl_cert = self.client.get("/player/license-certificate?org=주식회사한빛테크&rep=김대표&users=15")
        self.assertEqual(pl_cert.status_code, 200)
        pc_html = pl_cert.get_data(as_text=True)
        self.assertIn("주식회사한빛테크", pc_html)
        self.assertIn("Welfarego PLAYER 2.0.0", pc_html)
        self.assertIn("MIT License", pc_html)
        self.assertIn("외부 코덱 미포함", pc_html)
        self.assertIn("福祉高印", pc_html)
        self.assertIn("/player/download/source.zip", pc_html)

        # 7) Static preview and icon assets served cleanly
        for asset in (
            "/static/workspace/software.css",
            "/static/software/zip-icon.png",
            "/static/software/player-icon.png",
            "/static/software/zip-preview-1.0.0.png",
            "/static/software/player-preview-2.0.0.png",
        ):
            with self.client.get(asset) as r:
                self.assertEqual(r.status_code, 200, asset)

    def test_welfarego_recorder_page_downloads_seo_and_certificate(self):
        import json

        resp = self.client.get("/recorder")
        self.assertEqual(resp.status_code, 200)
        html = resp.get_data(as_text=True)
        for needle in (
            "화면녹화기",
            "0BSD 오픈소스",
            "/recorder/download/setup",
            "/recorder/download/source.zip",
            "/static/software/recorder-preview-1.2.0.png",
            "상업적 무료",
            "설치일로부터 6개월이 지나면 앱 실행이 종료됩니다.",
        ):
            self.assertIn(needle, html, needle)
        for banned in ("평생 무료", "영구 무료", "외부 코덱 0개", "특허 부담 없음", "알집", "반디집", "곰플레이어", "팟플레이어"):
            self.assertNotIn(banned, html)
        blocks = re.findall(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S)
        self.assertTrue(blocks)
        graph = json.loads(blocks[0])["@graph"]
        self.assertEqual(
            [g["@type"] for g in graph],
            ["WebSite", "SoftwareApplication", "FAQPage", "BreadcrumbList"],
        )
        self.assertEqual(graph[1]["license"], "https://spdx.org/licenses/0BSD.html")

        home = self.client.get("/").get_data(as_text=True)
        self.assertIn("화면녹화기", home)
        self.assertIn("/recorder", home)

        for method in ("GET", "HEAD"):
            dl = self.client.open("/recorder/download/setup", method=method)
            self.assertEqual(dl.status_code, 302)
            self.assertTrue(dl.location.endswith("/recorder-v1.2.0/WelfaregoRECORDER_1.2.0_Setup_x64.exe"))
        src = self.client.get("/recorder/download/source.zip")
        self.assertEqual(src.status_code, 302)
        self.assertTrue(src.location.endswith("/recorder-v1.2.0/WelfaregoRECORDER_1.2.0_Source.zip"))

        self.assertEqual(self.client.get("/recorder/license-certificate?org=ㅁㄴㅇㄹ&users=5").status_code, 302)
        cert = self.client.get("/recorder/license-certificate?org=주식회사한빛테크&rep=김대표&users=15")
        self.assertEqual(cert.status_code, 200)
        ch = cert.get_data(as_text=True)
        for needle in ("주식회사한빛테크", "화면녹화기", "0BSD", "福祉高印", "/recorder/download/source.zip"):
            self.assertIn(needle, ch, needle)

        for asset in ("/static/software/recorder-icon.png", "/static/software/recorder-preview-1.2.0.png"):
            with self.client.get(asset) as r:
                self.assertEqual(r.status_code, 200, asset)

    def test_pdf_editor_page_and_assets(self):
        resp = self.client.get("/pdf")
        self.assertEqual(resp.status_code, 200)
        html = resp.get_data(as_text=True)
        for needle in (
            "브라우저 무료 PDF 편집기",
            "PDF 열기",
            "화이트아웃",
            "개인정보 가리기",
            "형광펜",
            "서명 · 도장",
            "워터마크 일괄 추가",
            "쪽 번호 일괄 추가",
            "샘플 PDF",
            "/static/workspace/pdf/pdf.css",
            "/static/workspace/pdf/pdf-app.js",
            "/static/workspace-vendor/pdfjs-dist/LICENSE",
            "/static/workspace-vendor/pdf-lib/LICENSE.md",
            "/static/workspace-vendor/fflate/LICENSE",
        ):
            self.assertIn(needle, html, needle)
        for asset in (
            "/static/workspace/pdf/pdf.css",
            "/static/workspace/pdf/pdf-app.js",
            "/static/workspace-vendor/pdfjs-dist/legacy/build/pdf.min.mjs",
            "/static/workspace-vendor/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
            "/static/workspace-vendor/pdf-lib/dist/pdf-lib.min.js",
            "/static/workspace-vendor/fflate/esm/browser.js",
        ):
            with self.client.get(asset) as r:
                self.assertEqual(r.status_code, 200, asset)


if __name__ == "__main__":
    unittest.main()


