#!/usr/bin/env bash
# Build release player templates for Linux, web (wasm32) and Windows.
#
# Usage: scripts/build-player.sh [linux] [web] [windows] [all]
# Output: dist/templates/<target>/ (gitignored). These become the export
# templates in wave 4. Check the results with scripts/smoke-player.sh.
set -euo pipefail

cd "$(dirname "$0")/.."
OUT="dist/templates"
TARGETS=("$@")
if [ ${#TARGETS[@]} -eq 0 ]; then
    TARGETS=(all)
fi

size() { du -h "$1" | cut -f1; }

# Metadata the exporter uses to refuse players that cannot open the project.
template_meta() {
    local target="$1"
    cargo run -q -p vn-export --bin vn-export-cli -- template-meta \
        --out "$OUT/$target/template.json"
    echo "    $OUT/$target/template.json"
}

# Third-party notices for every crate compiled into the player for this target.
notices() {
    local triple="$1" target="$2"
    mkdir -p "$OUT/$target"
    cargo run -q -p vn-export --bin vn-export-cli -- notices \
        --target "$triple" --out "$OUT/$target/THIRD_PARTY.txt"
    echo "    $OUT/$target/THIRD_PARTY.txt: $(size "$OUT/$target/THIRD_PARTY.txt")"
    # The player template embeds the placeholder font, so every export must
    # ship that font's OFL licence.
    cp vn-player/assets/font/OFL.txt "$OUT/$target/OFL.txt"
}

build_linux() {
    echo "==> linux (x86_64-unknown-linux-gnu)"
    cargo build -p vn-player --features runtime --release --target x86_64-unknown-linux-gnu
    mkdir -p "$OUT/linux"
    cp target/x86_64-unknown-linux-gnu/release/vn-player "$OUT/linux/vn-player"
    echo "    $OUT/linux/vn-player: $(size "$OUT/linux/vn-player") (links the build machine's glibc; see how-to-run)"
    notices x86_64-unknown-linux-gnu linux
    template_meta linux
}

build_web() {
    echo "==> web (wasm32-unknown-unknown)"
    cargo build -p vn-player --features runtime --release --target wasm32-unknown-unknown
    mkdir -p "$OUT/web"
    cp target/wasm32-unknown-unknown/release/vn-player.wasm "$OUT/web/vn-player.wasm"
    cp vn-player/web/index.html vn-player/web/mq_js_bundle.js vn-player/web/vn_localstorage.js vn-player/web/vn_screenshot.js vn-player/web/vn_preview.js vn-player/web/vn_loader.js vn-player/web/vn_bundle.js "$OUT/web/"
    if command -v wasm-opt >/dev/null 2>&1; then
        echo "    wasm-opt -Oz"
        wasm-opt -Oz -o "$OUT/web/vn-player.wasm" "$OUT/web/vn-player.wasm"
    else
        echo "    wasm-opt not installed — skipped (build is still valid)"
    fi
    echo "    $OUT/web/vn-player.wasm: $(size "$OUT/web/vn-player.wasm")"
    notices wasm32-unknown-unknown web
    template_meta web
}

build_windows() {
    echo "==> windows (x86_64-pc-windows-gnu, static CRT)"
    RUSTFLAGS="-C target-feature=+crt-static" \
        cargo build -p vn-player --features runtime --release --target x86_64-pc-windows-gnu
    mkdir -p "$OUT/windows"
    cp target/x86_64-pc-windows-gnu/release/vn-player.exe "$OUT/windows/vn-player.exe"
    echo "    $OUT/windows/vn-player.exe: $(size "$OUT/windows/vn-player.exe")"
    notices x86_64-pc-windows-gnu windows
    template_meta windows
    if command -v x86_64-w64-mingw32-objdump >/dev/null 2>&1; then
        echo "    DLL imports:"
        x86_64-w64-mingw32-objdump -p "$OUT/windows/vn-player.exe" \
            | awk '/DLL Name:/ {print "      " $3}' | sort -u || true
    fi
}

BUILT=()
for what in "${TARGETS[@]}"; do
    case "$what" in
        linux) build_linux; BUILT+=("linux") ;;
        web) build_web; BUILT+=("web") ;;
        windows) build_windows; BUILT+=("windows") ;;
        all) build_linux; build_web; build_windows; BUILT+=("linux" "web" "windows") ;;
        *)
            echo "usage: $0 [linux] [web] [windows] [all]" >&2
            exit 2
            ;;
    esac
done
if [ -d target/debug/templates ]; then
    for what in "${BUILT[@]}"; do
        rm -rf "target/debug/templates/$what"
        cp -r "$OUT/$what" "target/debug/templates/$what"
    done
    echo "refreshed target/debug/templates: ${BUILT[*]}"
fi
printf 'done: %s/%s\n' "$OUT" "${BUILT[*]}"
