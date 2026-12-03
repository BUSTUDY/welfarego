import io
import json
import re
import unittest
import zipfile
from pathlib import Path

import welfare_app
from childcenter_data import load_cc_eval_bundle
from childcenter_forms import CHILDCENTER_FORMS


class ChildCenterPortalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        welfare_app.app.config.update(TESTING=True, SITE_BASE="https://welfarego.co.kr", ADSENSE_PUB_ID="")
        cls.client = welfare_app.app.test_client()

    def test_eval_bundle_has_17_indicators_summing_to_100(self):
        bundle = load_cc_eval_bundle()
        inds = bundle["indicators"]
        self.assertEqual(len(inds), 17)
        self.assertEqual(sum(ind["maxScore"] for ind in inds), 100)

        domain_totals = {}
        for ind in inds:
            domain_totals[ind["domain"]] = domain_totals.get(ind["domain"], 0) + ind["maxScore"]
            crit_sum = round(sum(c["maxScore"] for c in ind["criteria"]), 2)
            self.assertAlmostEqual(crit_sum, ind["maxScore"], places=2, msg=f"Indicator {ind['code']}")
            self.assertTrue(ind["docs"], msg=f"Missing docs on {ind['code']}")
            self.assertTrue(ind["formSlugs"], msg=f"Missing linked form on {ind['code']}")

        self.assertEqual(
            domain_totals,
            {"아동권리": 15, "프로그램": 30, "개별아동지원": 30, "운영 기반": 25},
        )
        self.assertEqual(len(bundle["calendar_tasks"]), 26)
        self.assertEqual(len(bundle["interview_cards"]), 12)

    def test_childcenter_pages_render_2026_content_and_faq_schema(self):
        hub_html = self.client.get("/").get_data(as_text=True)
        self.assertIn('href="/childcenter"', hub_html)
        self.assertIn("<h3>지역아동센터</h3>", hub_html)
        for path in ("/childcenter/evaluation", "/childcenter/operations", "/childcenter/forms"):
            self.assertIn(f'href="{path}"', hub_html)

        home_html = self.client.get("/childcenter").get_data(as_text=True)
        self.assertIn('id="ccHomeSearchForm"', home_html)
        self.assertIn("제5기", home_html)
        self.assertIn("석면조사", home_html)

        eval_resp = self.client.get("/childcenter/evaluation")
        self.assertEqual(eval_resp.status_code, 200)
        eval_html = eval_resp.get_data(as_text=True)
        self.assertIn('id="ccEvalApp"', eval_html)
        self.assertIn("아동의 권리보장", eval_html)
        self.assertIn("이용자 만족도", eval_html)
        self.assertIn("안전 관리(준비)", eval_html)
        ld_match = re.search(r'<script type="application/ld\+json" id="ld">(.*?)</script>', eval_html, re.S)
        self.assertIsNotNone(ld_match)
        ld = json.loads(ld_match.group(1))
        self.assertTrue(any(node.get("@type") == "FAQPage" for node in ld["@graph"]))

        ops_html = self.client.get("/childcenter/operations").get_data(as_text=True)
        self.assertIn('id="ccOpsApp"', ops_html)
        self.assertIn("3,222,000원", ops_html)
        self.assertIn("8,874,000원", ops_html)
        self.assertIn("11,700,000원", ops_html)
        self.assertIn("10,000원", ops_html)
        self.assertIn("비품관리대장", ops_html)

        tools_html = self.client.get("/childcenter/tools").get_data(as_text=True)
        self.assertIn('id="ccToolsApp"', tools_html)
        self.assertIn('id="tooltab-ratio"', tools_html)
        self.assertIn('id="tooltab-record"', tools_html)
        self.assertIn('id="tooltab-meals"', tools_html)
        self.assertIn('id="tooltab-shuttle"', tools_html)

        forms_html = self.client.get("/childcenter/forms").get_data(as_text=True)
        self.assertIn('id="ccFormsApp"', forms_html)
        self.assertIn("표시 중 20종", forms_html)

    def test_all_20_forms_download_in_hwpx_docx_xlsx_and_print(self):
        self.assertEqual(len(CHILDCENTER_FORMS), 20)
        org = "희망지역아동센터"
        code = "제2026-0012호"

        for f in CHILDCENTER_FORMS:
            slug = f["slug"]
            with self.subTest(slug=slug):
                # Print preview
                pr = self.client.get(f"/childcenter/forms/{slug}/print?org={org}&code={code}")
                self.assertEqual(pr.status_code, 200)
                pr_text = pr.get_data(as_text=True)
                self.assertIn(f["title"], pr_text)
                self.assertIn(org, pr_text)
                self.assertIn(code, pr_text)

                # HWPX (KS X 6101 OWPML ZIP)
                hwpx = self.client.get(f"/childcenter/forms/{slug}.hwpx?org={org}&code={code}")
                self.assertEqual(hwpx.status_code, 200)
                self.assertEqual(hwpx.mimetype, "application/hwp+zip")
                with zipfile.ZipFile(io.BytesIO(hwpx.data)) as zf:
                    self.assertIn("Contents/section0.xml", zf.namelist())
                    sec0 = zf.read("Contents/section0.xml").decode("utf-8")
                    self.assertIn(org, sec0)

                # DOCX
                docx = self.client.get(f"/childcenter/forms/{slug}.docx?org={org}&code={code}")
                self.assertEqual(docx.status_code, 200)
                with zipfile.ZipFile(io.BytesIO(docx.data)) as zf:
                    doc_xml = zf.read("word/document.xml").decode("utf-8")
                    self.assertIn(org, doc_xml)

                # XLSX
                xlsx = self.client.get(f"/childcenter/forms/{slug}.xlsx?org={org}&code={code}")
                self.assertEqual(xlsx.status_code, 200)
                with zipfile.ZipFile(io.BytesIO(xlsx.data)) as zf:
                    sheet_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
                    self.assertIn(org, sheet_xml)

        # Missing slug -> 404
        self.assertEqual(self.client.get("/childcenter/forms/not-a-real-form.hwpx").status_code, 404)

    def test_bundle_zip_contains_all_60_files_plus_readme(self):
        resp = self.client.get("/childcenter/forms/bundle.zip?org=테스트지역아동센터&code=제2026-99호")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.mimetype, "application/zip")
        with zipfile.ZipFile(io.BytesIO(resp.data)) as zf:
            names = zf.namelist()
            self.assertEqual(len(names), 61)
            self.assertIn("00_서식목록_및_사용안내.txt", names)
            hwpx_files = [n for n in names if n.endswith(".hwpx")]
            docx_files = [n for n in names if n.endswith(".docx")]
            xlsx_files = [n for n in names if n.endswith(".xlsx")]
            self.assertEqual(len(hwpx_files), 20)
            self.assertEqual(len(docx_files), 20)
            self.assertEqual(len(xlsx_files), 20)

    def test_backup_js_includes_childcenter_storage_keys(self):
        backup_js = (Path(__file__).resolve().parent.parent / "static" / "js" / "backup.js").read_text(encoding="utf-8")
        for key in (
            "childcenter_eval_2026_state_v1",
            "welfarego.childcenter.org.v1",
            "welfarego.childcenter.ratio.v1",
            "welfarego.childcenter.records.v1",
            "welfarego.childcenter.meals.v1",
            "welfarego.childcenter.shuttle.v1",
        ):
            self.assertIn(key, backup_js)


if __name__ == "__main__":
    unittest.main()
