#!/usr/bin/env bash
# Build the self-hosted rHWP editor. Requires Linux, Git, Node 22.12+ and Python 3.
# The destination must be new to keep build failures from disturbing a live copy.
set -euo pipefail
dest=$(realpath -m "${1:-static/rhwp}")
[[ ! -e "$dest" ]] || { echo "Choose a new output directory: $dest" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
commit=981ce66b4183b13c1a3b5907e04a8969c8c42034
git clone --quiet --branch v0.9.1 --depth=1 --filter=blob:none --sparse https://github.com/edwardkim/rhwp.git source
test "$(git -C source rev-parse HEAD)" = "$commit"
git -C source sparse-checkout set rhwp-studio rhwp-shared npm assets/fonts vendor/npm/ajv
mkdir -p source/src/renderer
git -C source show HEAD:src/renderer/square_gradient.sksl > source/src/renderer/square_gradient.sksl

fetch_package() {
  local name=$1 expected=$2 folder=$3 archive digest
  archive=$(npm pack --silent --ignore-scripts "$name")
  digest=$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)
  test "$expected" = "$digest"
  mkdir -p "$folder"
  tar -xzf "$archive" --strip-components=1 -C "$folder"
}
fetch_package '@rhwp/core@0.9.1' 'jMLOubFHp5MocnbyYNoPwcUDAIqzF47hBv420i0prnN4+hk0iX/f4RPv0NotDOtQcANaFjJe8/mo64aQsZ73XA==' source/pkg
fetch_package 'lucide-static@0.468.0' 'JvpWui2umxRyEVMoETfMzb+qKqibV/sdoqJbKmW1JLdkuhXluJKoO6NqCbvCK/vAbUuH5bTEFD4T6uECsrNcnA==' lucide
cd source/rhwp-studio
npm ci --no-audit --no-fund
python3 - <<'PY'
import hashlib
import json
import re
import shutil
from pathlib import Path

def replace_once(path, before, after):
    body = path.read_text()
    assert body.count(before) == 1, str(path)
    path.write_text(body.replace(before, after))

# Do not distribute third-party sample documents, the duplicate JS/WASM API, or upstream sprites.
public = Path('public')
shutil.rmtree(public / 'samples')
shutil.rmtree(public / 'images')
for file in public.glob('rhwp*'):
    file.unlink()

# Preserve the stylesheet's placement contract using independent Lucide artwork.
lucide = Path('../../lucide/icons')
slots = {
    (0, 0): 'file-plus', (1, 0): 'save', (3, 0): 'file-down', (4, 0): 'printer', (5, 0): 'file-cog',
    (0, 1): 'undo-2', (1, 1): 'redo-2', (2, 1): 'scissors', (3, 1): 'copy',
    (4, 1): 'clipboard-paste', (5, 1): 'square-dashed-mouse-pointer', (9, 1): 'trash-2',
    (15, 1): 'search', (16, 1): 'replace-all', (17, 1): 'sliders-horizontal',
    (13, 2): 'grid-2x2', (0, 3): 'shapes', (1, 3): 'image', (2, 3): 'table',
    (3, 3): 'text-cursor-input', (4, 3): 'omega', (5, 3): 'link-2', (1, 4): 'panel-top',
    (2, 4): 'panel-bottom', (3, 4): 'message-square', (4, 4): 'list-start', (5, 4): 'list-end',
    (26, 6): 'circle-help', (12, 8): 'type', (13, 8): 'align-left', (0, 10): 'paintbrush',
    (0, 24): 'zoom-out', (1, 24): 'zoom-in', (2, 24): 'move-horizontal', (3, 24): 'maximize'
}
(public / 'images').mkdir()
for theme, ink in [('light', '#324d60'), ('dark', '#d6e5ee')]:
    pieces = ['<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="980" fill="none" '
              f'stroke="{ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">']
    for (col, row), symbol in slots.items():
        raw = (lucide / f'{symbol}.svg').read_text()
        shapes = re.search(r'<svg\b[^>]*>(.+)</svg>', raw, re.S).group(1)
        pieces.append(f'<g transform="translate({40 * col} {40 * row}) scale(.666667)">{shapes}</g>')
    pieces.append('</svg>')
    (public / 'images' / f'editor-{theme}.svg').write_text('\n'.join(pieces))
css = Path('src/styles/base.css')
replace_once(css, 'url(/images/icon_small_ko.svg)', 'url(/images/editor-light.svg)')
replace_once(css, 'url(/images/icon_small_ko_dark.svg)', 'url(/images/editor-dark.svg)')

# No portal-wide PWA, optional AI, or noncommercial remote web fonts.
replace_once(Path('vite.config.ts'), '    VitePWA({', '    VitePWA({\n      disable: true,')
replace_once(Path('index.html'), '<head>', '''<head>
  <meta http-equiv="Content-Security-Policy" content="font-src 'self' data: blob:; connect-src 'self' data: blob:">''')

# Verify every publicly distributed font and corresponding notice against upstream's manifest.
fonts = Path('../assets/fonts')
manifest = json.loads((fonts / 'licenses/font-notices.json').read_text())
font_files = {f.name for f in fonts.iterdir() if f.suffix in {'.ttf', '.otf', '.woff2', '.woff'}}
# This derived math subset is documented by a separate GUST manifest.
math_subset = 'LatinModernMath-VariableOutline-subset.otf'
math_hash = hashlib.sha256((fonts / math_subset).read_bytes()).hexdigest()
assert math_hash == 'c3b70b3a6ad5d7b03fb9c86067b6fc212b3a084870a9acff13238190137bf260'
assert math_hash in (fonts / 'MANIFEST-RHWP-LMM-VariableOutline.txt').read_text()
assert (fonts / 'LatinModernMath-GUST-FONT-LICENSE.txt').is_file()
assert font_files == {record['file'] for record in manifest['fonts']} | {math_subset}
for record in manifest['fonts']:
    assert hashlib.sha256((fonts / record['file']).read_bytes()).hexdigest() == record['sha256']
    assert record['licenseFiles'] and all((fonts / 'licenses' / n).is_file() for n in record['licenseFiles'])
PY

RHWP_DISABLE_EXTERNAL_WEBFONTS=1 RHWP_WITHOUT_AI=1 RHWP_WITHOUT_HWPCTRL=1 ./node_modules/.bin/vite build --base=/static/rhwp/
notices=dist/notices
cp -R ../pkg/notices "$notices"
cp ../LICENSE "$notices/rhwp-LICENSE.txt"
cp ../../lucide/LICENSE "$notices/lucide-LICENSE.txt"
cp node_modules/canvaskit-wasm/LICENSE "$notices/CanvasKit-LICENSE.txt"
cp node_modules/@noble/hashes/LICENSE "$notices/noble-hashes-LICENSE.txt"
# License notices for modules distributed with the bundled runtime.
for name in pixelmatch pngjs vite workbox-window; do
  notice=$(find "node_modules/$name" -maxdepth 1 -iname 'LICENSE*' -print -quit)
  if [[ -n "$notice" ]]; then cp "$notice" "$notices/${name}-LICENSE.txt"; fi
done
sed -n '/^## Notice$/,/^## License$/{/^## License$/!p;}' ../README.md > "$notices/format-notice.txt"
cat > "$notices/build.txt" <<'TXT'
rHWP Studio v0.9.1 / https://github.com/edwardkim/rhwp
Source revision 981ce66b4183b13c1a3b5907e04a8969c8c42034, @rhwp/core 0.9.1, MIT
Welfarego adaptation: local fonts only, Lucide 0.468.0 icons, no upstream sample documents, AI, OCX or service worker. Font license files are in ../fonts/licenses.
TXT
test -s dist/index.html
test -s dist/assets/rhwp_bg-*.wasm
test -s dist/assets/canvaskit-*.wasm
test ! -e dist/samples && test ! -e dist/images/icon_small_ko.svg
mkdir -p "$(dirname "$dest")"
mv dist "$dest"
