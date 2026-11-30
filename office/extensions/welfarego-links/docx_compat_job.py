# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Apply local DOCX compatibility adjustments after Writer loads a document."""

from urllib.parse import urlsplit

import unohelper
from com.sun.star.task import XJob

from welfarego_writer_compat.docx_compat import apply_docx_compat


IMPLEMENTATION = "kr.co.welfarego.office.DocxCompatibilityJob"
DOCX_FILTERS = {"Office Open XML Text", "MS Word 2007 XML"}


class DocxCompatibilityJob(unohelper.Base, XJob):
    def __init__(self, _context):
        pass

    def execute(self, arguments):
        environment = next((arg.Value for arg in arguments if arg.Name == "Environment"), ())
        document = next((entry.Value for entry in environment if entry.Name == "Model"), None)
        if document is None or not document.supportsService("com.sun.star.text.TextDocument"):
            return

        location = urlsplit(document.getURL())
        if location.scheme != "file" or not location.path.lower().endswith(".docx"):
            return
        filter_name = next((arg.Value for arg in document.getArgs() if arg.Name == "FilterName"), "")
        if filter_name in DOCX_FILTERS:
            apply_docx_compat(document)


g_ImplementationHelper = unohelper.ImplementationHelper()
g_ImplementationHelper.addImplementation(
    DocxCompatibilityJob, IMPLEMENTATION, ("com.sun.star.task.Job",)
)
