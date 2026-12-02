#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
bash scripts/web-assets/build-hangul.sh "$work/rhwp"
python3 scripts/web-assets/converter.py
python3 scripts/web-assets/media_ai.py
mkdir -p static/rhwp
rsync -a --delete "$work/rhwp/" static/rhwp/
