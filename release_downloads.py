"""Keep an installer and its corresponding source on the same release."""
import os
from urllib.parse import urlsplit

RELEASES = "https://github.com/BUSTUDY/welfarego/releases/download"


def _https_url(value):
    try:
        parsed = urlsplit(value)
        return parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username
    except ValueError:
        return False


def release_downloads(product, version, tag, format="exe", *, allow_override=True):
    """Resolve the installer and source together, including paired overrides."""
    installer = os.getenv(f"WELFAREGO_{product}_{format.upper()}_URL", "").strip()
    source_key = "SOURCE_URL" if format == "exe" else f"{format.upper()}_SOURCE_URL"
    source = os.getenv(f"WELFAREGO_{product}_{source_key}", "").strip()
    if allow_override and _https_url(installer) and _https_url(source):
        return installer, source

    base = f"{RELEASES}/{tag}/Welfarego{product}_{version}"
    return f"{base}_Setup_x64.exe", f"{base}_Source.zip"
