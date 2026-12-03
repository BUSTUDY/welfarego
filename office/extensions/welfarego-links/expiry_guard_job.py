# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Enforce Welfarego OFFICE 6-month install renewal cycle with 5-day pre-expiry popup."""

from __future__ import annotations

import calendar
import ctypes
from datetime import date, datetime
import os
from pathlib import Path
import sys
import webbrowser

import unohelper
from com.sun.star.task import XJob

IMPLEMENTATION = "kr.co.welfarego.office.ExpiryGuardJob"
HOMEPAGE_URL = "https://welfarego.co.kr/office"
MAX_MONTHS = 6
WARNING_DAYS = 5

_WARNED_THIS_SESSION = False


def _add_months(src: date, months: int) -> date:
    m0 = src.month - 1 + months
    yr = src.year + m0 // 12
    mo = m0 % 12 + 1
    day = min(src.day, calendar.monthrange(yr, mo)[1])
    return date(yr, mo, day)


def _parse_iso_date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return datetime.strptime(raw.strip(), "%Y-%m-%d").date()
    except ValueError:
        return None


def _read_install_date() -> date:
    if sys.platform == "win32":
        try:
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"Software\Welfarego\OFFICE",
                0,
                winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0),
            ) as key:
                val, _ = winreg.QueryValueEx(key, "InstallDate")
                parsed = _parse_iso_date(str(val))
                if parsed is not None:
                    return parsed
        except OSError:
            pass

    base = os.environ.get("LOCALAPPDATA") or str(Path.home())
    fallback = Path(base) / "Welfarego" / "OFFICE" / "install_date.txt"
    try:
        if fallback.is_file():
            parsed = _parse_iso_date(fallback.read_text(encoding="utf-8"))
            if parsed is not None:
                return parsed
        fallback.parent.mkdir(parents=True, exist_ok=True)
        today = date.today()
        fallback.write_text(today.isoformat(), encoding="utf-8")
        return today
    except OSError:
        return date.today()


def _show_win_popup(title: str, body: str, expired: bool) -> bool:
    """Display native Windows top-most Yes/No popup. Returns True if user clicked Yes."""
    if sys.platform != "win32":
        return False
    MB_YESNO = 0x00000004
    MB_ICONSTOP = 0x00000010
    MB_ICONWARNING = 0x00000030
    MB_TOPMOST = 0x00040000
    IDYES = 6
    flags = MB_YESNO | (MB_ICONSTOP if expired else MB_ICONWARNING) | MB_TOPMOST
    res = ctypes.windll.user32.MessageBoxW(0, body, title, flags)
    return res == IDYES


class ExpiryGuardJob(unohelper.Base, XJob):
    def __init__(self, context):
        self._ctx = context

    def execute(self, _arguments):
        global _WARNED_THIS_SESSION
        if sys.platform != "win32":
            return

        install_date = _read_install_date()
        expiry_date = _add_months(install_date, MAX_MONTHS)
        days_left = (expiry_date - date.today()).days

        if days_left > WARNING_DAYS:
            return

        if days_left <= 0:
            body = (
                f"설치일({install_date.isoformat()})로부터 최대 6개월 사용 기간({expiry_date.isoformat()})이 만료되어 프로그램이 종료됩니다.\n\n"
                "요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.\n\n"
                f"지금 홈페이지({HOMEPAGE_URL})를 열어 최신 무료 버전을 받으시겠습니까?"
            )
            if _show_win_popup("사용 기간 만료 — Welfarego OFFICE", body, expired=True):
                try:
                    webbrowser.open(HOMEPAGE_URL)
                except Exception:
                    pass
            try:
                desktop = self._ctx.ServiceManager.createInstanceWithContext(
                    "com.sun.star.frame.Desktop", self._ctx
                )
                desktop.terminate()
            except Exception:
                pass
            os._exit(0)
            return

        if _WARNED_THIS_SESSION or os.environ.get("WELFAREGO_OFFICE_EXPIRY_WARNED") == "1":
            return
        _WARNED_THIS_SESSION = True

        body = (
            f"현재 설치된 Welfarego OFFICE는 설치일({install_date.isoformat()})로부터 6개월간 사용할 수 있으며, "
            f"{days_left}일 뒤({expiry_date.isoformat()}) 사용이 종료됩니다.\n\n"
            "요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.\n\n"
            f"지금 홈페이지({HOMEPAGE_URL})에서 새 버전을 받으시겠습니까? ('아니오'를 누르면 계속 사용합니다.)"
        )
        if _show_win_popup("업데이트 안내 — Welfarego OFFICE", body, expired=False):
            try:
                webbrowser.open(HOMEPAGE_URL)
            except Exception:
                pass


g_ImplementationHelper = unohelper.ImplementationHelper()
g_ImplementationHelper.addImplementation(
    ExpiryGuardJob, IMPLEMENTATION, ("com.sun.star.task.Job",)
)
