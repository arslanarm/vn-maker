#!/usr/bin/env bash
# Download the full Noto Sans CJK SC font used as the export source for font
# subsetting. Pinned URL + SHA-256; cached in dist/fonts/ (gitignored).
#
# Usage: scripts/fetch-font.sh [output-path]
# Prints the font path on stdout.
set -euo pipefail

cd "$(dirname "$0")/.."

URL="https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf"
SHA256="2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b"
OUT="${1:-dist/fonts/NotoSansCJKsc-Regular.otf}"

verify() {
    echo "$SHA256  $1" | sha256sum -c - >/dev/null 2>&1
}

if [ -f "$OUT" ] && verify "$OUT"; then
    echo "font: $OUT (cached)" >&2
    echo "$OUT"
    exit 0
fi

mkdir -p "$(dirname "$OUT")"
TMP="$OUT.part"
echo "downloading Noto Sans CJK SC (this is ~16 MB)..." >&2
if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 --max-time 300 -o "$TMP" "$URL"
elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$TMP" "$URL"
else
    echo "error: need curl or wget to download the font" >&2
    exit 1
fi

if ! verify "$TMP"; then
    rm -f "$TMP"
    echo "error: font checksum mismatch (expected $SHA256)" >&2
    exit 1
fi
mv "$TMP" "$OUT"
echo "font: $OUT" >&2
echo "$OUT"
