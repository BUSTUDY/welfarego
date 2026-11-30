"""Copy pinned npm distributions with their notices; no runtime network downloads."""
import hashlib
import io
from pathlib import Path
import tarfile
from urllib.request import urlopen

OUT = Path(__file__).resolve().parents[2] / "static/workspace-vendor"
PACKAGES = {
    "pdfjs-dist": ("5.4.624", "5c387457cd03cc2e7b9c9b1ed642e8148d1ba44c3b8e5b5b771526feb24b61b9",
                   ("legacy/build/pdf.min.mjs", "legacy/build/pdf.worker.min.mjs", "cmaps/", "iccs/", "standard_fonts/", "wasm/", "LICENSE")),
    "pdf-lib": ("1.17.1", "a7cc1eaf12e41e612a7be581162a63b18118aefc01e90f6a1f35347b1f324a1c",
                ("dist/pdf-lib.min.js", "LICENSE.md")),
    "fflate": ("0.8.3", "38c2cd824402407b43153c782274aec2ea83ea688e4aa0b743c5f2c305857d92",
               ("esm/browser.js", "LICENSE")),
}


def main():
    for name, (version, expected, paths) in PACKAGES.items():
        url = f"https://registry.npmjs.org/{name}/-/{name}-{version}.tgz"
        with urlopen(url, timeout=120) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f"Unexpected archive for {name}")
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            for entry in archive:
                path = entry.name.removeprefix("package/")
                if not entry.isfile() or ".." in Path(path).parts or Path(path).is_absolute():
                    continue
                if not any(path == p or (p.endswith("/") and path.startswith(p)) for p in paths):
                    continue
                dest = OUT / name / path
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(archive.extractfile(entry).read())
        for path in paths:
            if not (OUT / name / path).exists():
                raise FileNotFoundError(path)


if __name__ == "__main__":
    main()
