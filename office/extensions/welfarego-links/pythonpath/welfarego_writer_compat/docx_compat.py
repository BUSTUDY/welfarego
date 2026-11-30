# SPDX-License-Identifier: MPL-2.0
"""Compatibility adjustments after Writer opens a local DOCX."""

from collections import defaultdict
from dataclasses import dataclass
import re
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

import uno
from com.sun.star.uno import Exception as UnoException, RuntimeException


WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
ODF_FIELD = "vnd.oasis.opendocument.field."
TABLE_FORMULA = "com.sun.star.text.TextField.TableFormula"
FALSE_VALUES = ("0", "false", "off")
REFERENCE = r"<(?:[A-Z]+[1-9][0-9]*|\?)>"
REFERENCE_ROW = re.compile(r"<[A-Z]+([1-9][0-9]*)>")
ARITHMETIC = re.compile(rf"{REFERENCE}[+*/-](?:{REFERENCE}|[0-9]+(?:\.[0-9]+)?)")
SUM = re.compile(rf"SUM\({REFERENCE}(?:\|{REFERENCE})*\)")


@dataclass(frozen=True)
class SavedField:
    code: str
    result: str
    dirty: bool


def read_part(package, name, limit):
    try:
        if package.getinfo(name).file_size > limit:
            raise ValueError("Unexpected DOCX XML part size")
        with package.open(name) as part:
            data = part.read(limit + 1)
    except KeyError:
        return None
    if len(data) > limit or b"\0" in data or b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        raise ValueError("Unsupported DOCX XML part")
    return ElementTree.fromstring(data)


def paragraph_fields(paragraph):
    # Only match complete fields contained in this paragraph. Nested or
    # multi-paragraph fields have their own rendering and are excluded.
    depth = 0
    for child in paragraph:
        if child.tag == WORD + "fldSimple":
            if not depth and child.find(".//" + WORD + "fldChar") is None:
                code = child.get(WORD + "instr", "").strip()
                result = "".join(node.text or "" for node in child.iter(WORD + "t"))
                yield SavedField(code, result, child.get(WORD + "dirty", "0") not in FALSE_VALUES)
            continue
        if child.tag != WORD + "r":
            continue
        for node in child:
            if node.tag == WORD + "fldChar":
                boundary = node.get(WORD + "fldCharType")
                if boundary == "begin":
                    if depth == 0:
                        command, result = [], []
                        separated = False
                        dirty = node.get(WORD + "dirty", "0") not in FALSE_VALUES
                        nested = False
                    else:
                        nested = True
                    depth += 1
                elif boundary == "separate" and depth == 1:
                    separated = True
                elif boundary == "end" and depth:
                    depth -= 1
                    if depth == 0 and separated and not nested:
                        yield SavedField("".join(command).strip(), "".join(result), dirty)
            elif depth == 1:
                if node.tag == WORD + "instrText" and not separated:
                    command.append(node.text or "")
                elif node.tag == WORD + "t" and separated:
                    result.append(node.text or "")
                elif node.tag != WORD + "rPr":
                    nested = True


def saved_fields(xml):
    fields = defaultdict(set)
    for table in xml.iter(WORD + "tbl"):
        for row_number, row in enumerate(table.findall(WORD + "tr"), 1):
            for number, cell in enumerate(row.findall(WORD + "tc"), 1):
                # Writer's cell names count the cells in each row.
                letters = ""
                while number:
                    number, index = divmod(number - 1, 26)
                    letters = chr(65 + index) + letters
                for paragraph in cell.findall(WORD + "p"):
                    for field in paragraph_fields(paragraph):
                        if field.code.startswith("="):
                            fields[f"{letters}{row_number}"].add(field)
    return fields


def invalid_table_formulas(document):
    fields = document.getTextFields().createEnumeration()
    while fields.hasMoreElements():
        field = fields.nextElement()
        if not field.supportsService(TABLE_FORMULA) or not field.Anchor.Cell:
            continue
        cell = field.Anchor.Cell.CellName
        formula = re.sub(r"\s+", "", field.Content.upper())
        arithmetic = ARITHMETIC.fullmatch(formula)
        if not (arithmetic or SUM.fullmatch(formula)):
            continue
        rows = field.Anchor.TextTable.getRows().getCount()
        has_invalid_reference = "<?>" in formula or any(
            int(row) > rows for row in REFERENCE_ROW.findall(formula)
        )
        has_self_reference = arithmetic and f"<{cell.upper()}>" in formula
        if has_invalid_reference or has_self_reference:
            yield field, cell, formula


def matching_saved_field(records, formula):
    parts = formula.replace("<", "").replace(">", "").split("?")
    pattern = r"[A-Z]+[1-9][0-9]*".join(map(re.escape, parts))
    matches = []
    for record in records:
        expression = record.code[1:].split("\\", 1)[0].upper().replace(",", "|")
        if re.fullmatch(pattern, re.sub(r"\s+", "", expression)):
            matches.append(record)
    if len(matches) == 1 and matches[0].result.strip() and not matches[0].dirty:
        return matches[0]
    return None


def preserve_field(document, field, saved):
    anchor = field.Anchor
    text = anchor.getText()
    cursor = text.createTextCursorByRange(anchor.Start)
    cursor.gotoRange(anchor.End, True)
    cursor.String = ""
    cursor.collapseToStart()

    # Writer's unhandled field type preserves the original instruction and
    # its saved result when exporting DOCX, with no attempted recalculation.
    mark = document.createInstance("com.sun.star.text.Fieldmark")
    text.insertTextContent(cursor, mark, True)
    mark.setFieldType(ODF_FIELD + "UNHANDLED")
    mark.getParameters().insertByName(ODF_FIELD + "code", saved.code)
    mark.getParameters().insertByName(ODF_FIELD + "id", "34")  # Word formula field
    cursor.gotoRange(mark.Anchor.End, False)
    cursor.goLeft(1, False)
    text.insertString(cursor, saved.result, False)


def apply_docx_compat(document):
    if document.isModified() or document.RecordChanges:
        return
    candidates = list(invalid_table_formulas(document))
    if not candidates:
        return

    try:
        with ZipFile(uno.fileUrlToSystemPath(document.getURL())) as package:
            xml = read_part(package, "word/document.xml", 16 * 1024 * 1024)
            if xml is None:
                return
            source_settings = read_part(package, "word/settings.xml", 256 * 1024)
    except (OSError, BadZipFile, ValueError, ElementTree.ParseError):
        return

    update = None if source_settings is None else source_settings.find(WORD + "updateFields")
    if update is not None and update.get(WORD + "val", "1") not in FALSE_VALUES:
        return
    changes = []
    by_cell = saved_fields(xml)
    for field, cell, formula in candidates:
        saved = matching_saved_field(by_cell.get(cell, ()), formula)
        if saved is not None:
            changes.append((field, saved))
    if not changes:
        return

    undo = document.getUndoManager()
    title = "Word 수식 호환성"
    undo.enterUndoContext(title)
    try:
        try:
            for field, saved in changes:
                preserve_field(document, field, saved)
        finally:
            undo.leaveUndoContext()
    except UnoException:
        if undo.isUndoPossible() and undo.getCurrentUndoActionTitle() == title:
            undo.undo()
        raise
    document.setModified(False)

    controller = document.getCurrentController()
    if controller and hasattr(controller, "appendInfobar"):
        try:
            controller.appendInfobar(
                "welfarego-word-saved-formulas",
                "일부 Word 수식의 저장된 값을 표시합니다.",
                "이 수식은 자동 계산되지 않습니다. 표를 수정한 뒤 합계를 확인하세요.",
                uno.getConstantByName("com.sun.star.frame.InfobarType.WARNING"),
                (),
                True,
            )
        except RuntimeException:
            # A headless controller has no place to display an infobar.
            pass
