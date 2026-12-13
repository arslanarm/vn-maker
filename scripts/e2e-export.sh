#!/usr/bin/env bash
# End-to-end export check: demo project -> one-call export for Linux, Windows and
# web -> run the exported Linux player headless for every branch, smoke the
# Windows build under Wine when available, and check the web zip layout.
#
# Needs the export templates (scripts/build-player.sh); builds them if missing.
set -euo pipefail

cd "$(dirname "$0")/.."
OUT="dist/e2e-export"
FONT="vn-player/assets/font/NotoSansCJKsc-subset.otf"
LICENSE="vn-player/assets/font/OFL.txt"

need_build=0
for target in linux web windows; do
    [ -f "dist/templates/$target/THIRD_PARTY.txt" ] || need_build=1
done
[ -x dist/templates/linux/vn-player ] || need_build=1
[ -f dist/templates/web/vn-player.wasm ] || need_build=1
[ -f dist/templates/windows/vn-player.exe ] || need_build=1
if [ "$need_build" = 1 ]; then
    scripts/build-player.sh all
fi

echo "==> building vn-export-cli"
cargo build -q -p vn-export --bin vn-export-cli
CLI="target/debug/vn-export-cli"

rm -rf "$OUT"
mkdir -p "$OUT"

export_one() {
    "$CLI" examples/demo \
        --target "$1" \
        --templates dist/templates \
        --out "$OUT" \
        --font "$FONT" \
        --license "$LICENSE"
}

for target in linux windows web; do
    echo "==> export: $target"
    export_one "$target"
done

TARBALL=$(find "$OUT" -maxdepth 1 -name '*-linux.tar.gz' | head -n 1)
[ -n "$TARBALL" ] || { echo "no linux tarball found" >&2; exit 1; }
BASE=$(basename "$TARBALL" .tar.gz)
BASE=${BASE%-linux}
echo "game name: $BASE"

LINUX_UNPACK="$OUT/linux-unpacked"
rm -rf "$LINUX_UNPACK"
mkdir -p "$LINUX_UNPACK"
PYTHONWARNINGS=ignore::DeprecationWarning python3 -m tarfile -e "$TARBALL" "$LINUX_UNPACK"
GAME_DIR="$LINUX_UNPACK/$BASE-linux"
[ -d "$GAME_DIR" ] || { echo "tar.gz did not contain $BASE-linux/" >&2; exit 1; }

game_vnb="$GAME_DIR/game.vnb"
licenses="$GAME_DIR/licenses"
[ -f "$game_vnb" ] || { echo "missing game.vnb in $GAME_DIR" >&2; exit 1; }
[ -f "$licenses/OFL-player-font.txt" ] || { echo "missing licenses/OFL-player-font.txt" >&2; exit 1; }
[ -f "$licenses/OFL-game-font.txt" ] || { echo "missing licenses/OFL-game-font.txt" >&2; exit 1; }
[ -f "$licenses/THIRD_PARTY.txt" ] || { echo "missing licenses/THIRD_PARTY.txt" >&2; exit 1; }

for choice in 0 1; do
    echo "==> run linux --headless --choices $choice"
    "$GAME_DIR/$BASE" --headless --choices "$choice" | tail -n 1 | grep -q "ok: reached the end"
done

WIN_DIR="$OUT/win-unpacked"
rm -rf "$WIN_DIR"
mkdir -p "$WIN_DIR"
python3 -m zipfile -e "$OUT/$BASE-windows.zip" "$WIN_DIR"
[ -f "$WIN_DIR/$BASE.exe" ] || { echo "missing $BASE.exe in windows zip" >&2; exit 1; }
[ -f "$WIN_DIR/game.vnb" ] || { echo "missing game.vnb in windows zip" >&2; exit 1; }
if command -v wine >/dev/null 2>&1; then
    echo "==> run windows under wine --headless --choices 0"
    WINEDEBUG=-all wine "$WIN_DIR/$BASE.exe" --headless --choices 0 \
        | tail -n 1 | grep -q "ok: reached the end"
else
    echo "wine not installed: skipping the windows run (structure checked)"
fi

echo "==> check web zip"
python3 - "$OUT/$BASE-web.zip" examples/demo/project.json <<'PY'
import json, sys, zipfile
archive, project_json = sys.argv[1], sys.argv[2]
title = json.load(open(project_json, encoding="utf-8"))["title"]
with zipfile.ZipFile(archive) as z:
    names = set(z.namelist())
    for required in ["index.html", "mq_js_bundle.js", "vn_localstorage.js",
                     "vn-player.wasm", "game.vnb", "licenses/OFL-player-font.txt",
                     "licenses/OFL-game-font.txt",
                     "licenses/THIRD_PARTY.txt"]:
        assert required in names, f"web zip missing {required}"
    html = z.read("index.html").decode("utf-8")
    assert f"<title>{title}</title>" in html, "web page title is not the game title"
print("web zip structure and title: ok")
PY

echo "==> e2e export passed"
