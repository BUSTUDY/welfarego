# SPDX-License-Identifier: MPL-2.0
"""Check the installed Writer's DOCX import, print, and save paths."""

import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from xml.sax.saxutils import escape
from zipfile import ZipFile

from pypdf import PdfReader


WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
PKG = "http://schemas.openxmlformats.org/package/2006"
NATIVE_FILTER = "Office Open XML Text"


def field(code, result, dirty=False):
    attr = ' w:dirty="1"' if dirty else ""
    return (
        f'<w:r><w:fldChar w:fldCharType="begin"{attr}/></w:r>'
        f'<w:r><w:instrText xml:space="preserve">{escape(code)}</w:instrText></w:r>'
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
        f'<w:r><w:t>{result}</w:t></w:r>'
        '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    )


def create_formula_sample(path):
    valid = field("=A1+B1", "901")
    missing_ref = field('=SUM(A2,A17) \\# "#,##0"', "882")
    self_ref = field("=A3*C3", "783")
    dirty_ref = field("=A4*C4", "684", dirty=True)
    rows = (
        ("7", "5", valid),
        ("3", "0", missing_ref),
        ("4", "0", self_ref),
        ("6", "0", dirty_ref),
    )
    table = '<w:tbl><w:tblPr/><w:tblGrid>' + '<w:gridCol w:w="2400"/>' * 3 + '</w:tblGrid>'
    for row in rows:
        table += "<w:tr>"
        for value in row:
            run = f"<w:r><w:t>{value}</w:t></w:r>" if value.isdigit() else value
            table += f'<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr><w:p>{run}</w:p></w:tc>'
        table += "</w:tr>"
    table += "</w:tbl>"
    package_docx(path, table + '<w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>')


def package_docx(path, body, additional_parts=None, content_types=""):
    with ZipFile(path, "w") as archive:
        archive.writestr(
            "[Content_Types].xml",
            f'<Types xmlns="{PKG}/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            f'{content_types}</Types>',
        )
        archive.writestr(
            "_rels/.rels",
            f'<Relationships xmlns="{PKG}/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/></Relationships>',
        )
        archive.writestr("word/document.xml", f'<w:document xmlns:w="{WORD}"><w:body>{body}</w:body></w:document>')
        for name, xml in (additional_parts or {}).items():
            archive.writestr(name, xml)


def convert(office, profile, source, format_name, destination):
    destination.mkdir(exist_ok=True)
    subprocess.run(
        [str(office), f"-env:UserInstallation={profile.as_uri()}", "--headless",
         "--convert-to", format_name, "--outdir", str(destination), str(source)],
        check=True,
        timeout=90,
    )
    return destination / f"{source.stem}.{format_name.split(':')[0]}"


def verify(office, work):
    source = work / "formulas.docx"
    profile = work / "profile"
    create_formula_sample(source)
    original = source.read_bytes()
    output = convert(office, profile, source, "pdf:writer_pdf_Export", work / "prints")
    pdf = PdfReader(output)
    values = pdf.pages[0].extract_text().split()
    if len(pdf.pages) != 1 or not {"12", "882", "783"}.issubset(values) or {"901", "684"}.intersection(values):
        raise AssertionError(f"Unexpected application-calculated and saved formula values: {values}")

    round_trip = convert(office, profile, source, f"docx:{NATIVE_FILTER}", work / "roundtrip")
    with ZipFile(round_trip) as reopened:
        xml = ElementTree.fromstring(reopened.read("word/document.xml"))
    codes = "".join(node.text or "" for node in xml.iter(f"{{{WORD}}}instrText"))
    if '=SUM(A2,A17) \\# "#,##0"' not in codes or "=A3*C3" not in codes:
        raise AssertionError(f"The DOCX export discarded a Word formula: {codes}")
    if source.read_bytes() != original:
        raise AssertionError("Opening or converting the DOCX modified the source file.")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("soffice", type=Path)
    with TemporaryDirectory(prefix="welfarego-compat-") as folder:
        verify(args.parse_args().soffice.resolve(strict=True), Path(folder))
    print("Writer DOCX compatibility verified.")
