#!/usr/bin/env bash
# Fetch the pinned full Noto Sans CJK SC (OFL 1.1) used as the subsetting source
# for exported games. Cached under assets-cache/ (gitignored); never committed.
#
# Portable across the CI runners: uses `sha256sum` (Linux/Windows Git Bash) or
# macOS `shasum -a 256`, and `unzip` or Python's zipfile as a fallback.
set -euo pipefail

cd "$(dirname "$0")/.."

RELEASE_URL="https://github.com/notofonts/noto-cjk/releases/download/Sans2.004/08_NotoSansCJKsc.zip"
ZIP_SHA256="a927e56f53bd6c3b920bc139c0b94aa36c7d9ad0cf009b159437a1a003581140"
FONT_SHA256="2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b"
LICENSE_SHA256="6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2"

CACHE="${VN_FONT_CACHE:-assets-cache/fonts}"
FONT="$CACHE/NotoSansCJKsc-Regular.otf"
LICENSE="$CACHE/LICENSE"

sha256_matches() { # <file> <expected-hex>
    if command -v sha256sum >/dev/null 2>&1; then
        printf '%s  %s\n' "$2" "$1" | sha256sum -c - >/dev/null 2>&1
    elif command -v shasum >/dev/null 2>&1; then
        printf '%s  %s\n' "$2" "$1" | shasum -a 256 -c - >/dev/null 2>&1
    else
        echo "error: need sha256sum or shasum to verify the font" >&2
        return 1
    fi
}

verify_or_die() { # <file> <expected-hex>
    if ! sha256_matches "$1" "$2"; then
        echo "error: checksum mismatch for $1" >&2
        exit 1
    fi
}

check_hash() { [ -f "$1" ] && sha256_matches "$1" "$2"; }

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
verify_or_die "$tmp/noto.zip" "$ZIP_SHA256"

if command -v unzip >/dev/null 2>&1; then
    unzip -q "$tmp/noto.zip" -d "$tmp" NotoSansCJKsc-Regular.otf LICENSE
else
    PY=python3
    command -v python3 >/dev/null 2>&1 || PY=python
    "$PY" - "$tmp/noto.zip" "$tmp" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    for name in ("NotoSansCJKsc-Regular.otf", "LICENSE"):
        archive.extract(name, sys.argv[2])
PY
fi

verify_or_die "$tmp/NotoSansCJKsc-Regular.otf" "$FONT_SHA256"
verify_or_die "$tmp/LICENSE" "$LICENSE_SHA256"

cp "$tmp/NotoSansCJKsc-Regular.otf" "$FONT"
cp "$tmp/LICENSE" "$LICENSE"
echo "installed: $FONT"
echo "licence:   $LICENSE (SIL OFL 1.1)"
