#!/usr/bin/env bash
# End-to-end export check: demo project -> one-call export -> run the result.
#
#   scripts/e2e-export.sh                 # linux windows web (builds missing templates)
#   scripts/e2e-export.sh linux web       # only the given targets
#
# Linux: unpacks `<Game>-linux.tar.gz`, checks the 0755 mode, runs the player
# `--headless` for both demo branches (on a non-Linux host the binary is only
# inspected). Windows: unpacks the zip and runs it natively or under Wine when
# available. macOS: needs a CI-built `dist/templates/macos/vn-player.app`; runs
# its binary on macOS, otherwise checks the .app layout. web: checks the zip
# layout and that `<title>` is the game title.
#
# Uses the full Noto font from scripts/fetch-font.sh when present, else the
# repo's placeholder subset.
set -euo pipefail

cd "$(dirname "$0")/.."

OUT="dist/e2e-export"
PLACEHOLDER="vn-player/assets/font/NotoSansCJKsc-subset.otf"
FULL_FONT="dist/fonts/NotoSansCJKsc-Regular.otf"
LICENSE="vn-player/assets/font/OFL.txt"
if [ -f "$FULL_FONT" ]; then FONT="$FULL_FONT"; else FONT="$PLACEHOLDER"; fi

TARGETS=("$@")
if [ ${#TARGETS[@]} -eq 0 ]; then
    TARGETS=(linux windows web)
fi

wants() { local t; for t in "${TARGETS[@]}"; do [ "$t" = "$1" ] && return 0; done; return 1; }

PY=python3
command -v python3 >/dev/null 2>&1 || PY=python

is_darwin=0; [ "$(uname -s)" = "Darwin" ] && is_darwin=1
is_windows=0; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) is_windows=1 ;; esac

template_for() {
    case "$1" in
        linux) echo "dist/templates/linux/vn-player" ;;
        web) echo "dist/templates/web/vn-player.wasm" ;;
        windows) echo "dist/templates/windows/vn-player.exe" ;;
        macos) echo "dist/templates/macos/vn-player.app/Contents/MacOS/vn-player" ;;
    esac
}

# Build templates that this machine can build. macOS templates come from CI.
for target in "${TARGETS[@]}"; do
    template=$(template_for "$target")
    [ -n "$template" ] || { echo "unknown target: $target" >&2; exit 2; }
    if [ ! -f "$template" ]; then
        case "$target" in
            linux|web|windows)
                scripts/build-player.sh "$target" ;;
            macos)
                echo "error: macOS template missing ($template); build it in CI" >&2
                exit 1
                ;;
        esac
    fi
done

echo "==> building vn-export-cli"
cargo build -q -p vn-export --bin vn-export-cli
CLI="target/debug/vn-export-cli"

rm -rf "$OUT"
mkdir -p "$OUT"

for target in "${TARGETS[@]}"; do
    echo "==> export: $target"
    "$CLI" examples/demo --target "$target" --templates dist/templates --out "$OUT" \
        --font "$FONT" --license "$LICENSE"
done

GAME=$(find "$OUT" -maxdepth 1 \( -name '*-linux.tar.gz' -o -name '*-windows.zip' \
    -o -name '*-web.zip' -o -name '*-macos' \) | head -n 1)
[ -n "$GAME" ] || { echo "no export outputs found" >&2; exit 1; }
BASE=$(basename "$GAME")
BASE=${BASE%-linux.tar.gz}; BASE=${BASE%-windows.zip}; BASE=${BASE%-web.zip}; BASE=${BASE%-macos}
echo "game name: $BASE"

check_licenses() {
    local dir="$1"
    [ -f "$dir/OFL-player-font.txt" ] || { echo "missing $dir/OFL-player-font.txt" >&2; exit 1; }
    [ -f "$dir/OFL-game-font.txt" ] || { echo "missing $dir/OFL-game-font.txt" >&2; exit 1; }
    [ -f "$dir/THIRD_PARTY.txt" ] || { echo "missing $dir/THIRD_PARTY.txt" >&2; exit 1; }
}

run_headless() {
    local exe="$1"
    for choice in 0 1; do
        echo "==> run $(basename "$exe") --headless --choices $choice"
        "$exe" --headless --choices "$choice" | tail -n 1 | grep -q "ok: reached the end"
    done
}

if wants linux; then
    TARBALL="$OUT/$BASE-linux.tar.gz"
    [ -f "$TARBALL" ] || { echo "missing $TARBALL" >&2; exit 1; }
    LINUX_UNPACK="$OUT/linux-unpacked"
    rm -rf "$LINUX_UNPACK"; mkdir -p "$LINUX_UNPACK"
    PYTHONWARNINGS=ignore::DeprecationWarning "$PY" -m tarfile -e "$TARBALL" "$LINUX_UNPACK"
    GAME_DIR="$LINUX_UNPACK/$BASE-linux"
    game_vnb="$GAME_DIR/game.vnb"
    check_licenses "$GAME_DIR/licenses"
    [ -f "$game_vnb" ] || { echo "missing game.vnb in $GAME_DIR" >&2; exit 1; }
    mode=$(stat -c '%a' "$GAME_DIR/$BASE" 2>/dev/null || stat -f '%Lp' "$GAME_DIR/$BASE")
    echo "==> linux player mode: $mode"
    [ "$mode" = "755" ] || { echo "player is not 0755" >&2; exit 1; }
    if [ "$(uname -s)" = "Linux" ]; then
        run_headless "$GAME_DIR/$BASE"
    else
        echo "not on Linux: skipping the Linux binary run (mode/structure checked)"
    fi
fi

if wants windows; then
    WIN_DIR="$OUT/win-unpacked"
    rm -rf "$WIN_DIR"; mkdir -p "$WIN_DIR"
    "$PY" -m zipfile -e "$OUT/$BASE-windows.zip" "$WIN_DIR"
    [ -f "$WIN_DIR/$BASE.exe" ] || { echo "missing $BASE.exe in windows zip" >&2; exit 1; }
    [ -f "$WIN_DIR/game.vnb" ] || { echo "missing game.vnb in windows zip" >&2; exit 1; }
    check_licenses "$WIN_DIR/licenses"
    if [ "$is_windows" = 1 ]; then
        run_headless "$WIN_DIR/$BASE.exe"
    elif command -v wine >/dev/null 2>&1; then
        echo "==> run windows under wine --headless --choices 0/1"
        for choice in 0 1; do
            WINEDEBUG=-all wine "$WIN_DIR/$BASE.exe" --headless --choices "$choice" \
                | tail -n 1 | grep -q "ok: reached the end"
        done
    else
        echo "wine not installed: skipping the windows run (structure checked)"
    fi
fi

if wants macos; then
    APP="$OUT/$BASE-macos/$BASE.app"
    [ -x "$APP/Contents/MacOS/$BASE" ] || { echo "missing app executable in $APP" >&2; exit 1; }
    [ -f "$APP/Contents/Resources/game.vnb" ] || { echo "missing Resources/game.vnb" >&2; exit 1; }
    check_licenses "$APP/Contents/Resources/licenses"
    if [ "$is_darwin" = 1 ]; then
        run_headless "$APP/Contents/MacOS/$BASE"
    else
        echo "not on macOS: skipping the .app run (structure checked)"
    fi
fi

if wants web; then
    echo "==> check web zip"
    "$PY" - "$OUT/$BASE-web.zip" examples/demo/project.json <<'PYEOF'
import json, sys, zipfile
archive, project_json = sys.argv[1], sys.argv[2]
title = json.load(open(project_json, encoding="utf-8"))["title"]
with zipfile.ZipFile(archive) as z:
    names = set(z.namelist())
    for required in ["index.html", "mq_js_bundle.js", "vn_localstorage.js",
                     "vn-player.wasm", "game.vnb", "licenses/OFL-player-font.txt",
                     "licenses/OFL-game-font.txt", "licenses/THIRD_PARTY.txt"]:
        assert required in names, f"web zip missing {required}"
    html = z.read("index.html").decode("utf-8")
    assert f"<title>{title}</title>" in html, "web page title is not the game title"
print("web zip structure and title: ok")
PYEOF
fi

echo "==> e2e export passed: ${TARGETS[*]}"
