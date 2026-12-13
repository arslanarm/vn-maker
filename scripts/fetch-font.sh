#!/usr/bin/env bash
# Fetch the pinned full Noto Sans CJK SC (OFL 1.1) used as the subsetting source
# for exported games. Cached under assets-cache/ (gitignored); never committed.
set -euo pipefail

cd "$(dirname "$0")/.."

RELEASE_URL="https://github.com/notofonts/noto-cjk/releases/download/Sans2.004/08_NotoSansCJKsc.zip"
ZIP_SHA256="a927e56f53bd6c3b920bc139c0b94aa36c7d9ad0cf009b159437a1a003581140"
FONT_SHA256="2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b"
LICENSE_SHA256="6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2"

CACHE="${VN_FONT_CACHE:-assets-cache/fonts}"
FONT="$CACHE/NotoSansCJKsc-Regular.otf"
LICENSE="$CACHE/LICENSE"

check_hash() { # <file> <sha256>
    [ -f "$1" ] && printf '%s  %s\n' "$2" "$1" | sha256sum -c - >/dev/null 2>&1
}

if check_hash "$FONT" "$FONT_SHA256" && check_hash "$LICENSE" "$LICENSE_SHA256"; then
    echo "font cache is up to date: $FONT"
    echo "licence: $LICENSE (SIL OFL 1.1)"
    exit 0
fi

mkdir -p "$CACHE"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "downloading pinned Noto Sans CJK SC (notofonts/noto-cjk Sans2.004)..."
curl -fL --retry 3 --retry-delay 2 -o "$tmp/noto.zip" "$RELEASE_URL"
printf '%s  %s\n' "$ZIP_SHA256" "$tmp/noto.zip" | sha256sum -c -

unzip -q "$tmp/noto.zip" -d "$tmp" NotoSansCJKsc-Regular.otf LICENSE
printf '%s  %s\n' "$FONT_SHA256" "$tmp/NotoSansCJKsc-Regular.otf" | sha256sum -c -
printf '%s  %s\n' "$LICENSE_SHA256" "$tmp/LICENSE" | sha256sum -c -

install -m 644 "$tmp/NotoSansCJKsc-Regular.otf" "$FONT"
install -m 644 "$tmp/LICENSE" "$LICENSE"
echo "installed: $FONT"
echo "licence:   $LICENSE (SIL OFL 1.1)"
