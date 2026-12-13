#!/usr/bin/env bash
# Smoke-test the built player templates on a demo bundle, headless.
#
# Packs examples/demo, then runs each built player with --headless --choices 0
# and requires the trace to reach the end. Windows is run under Wine when
# available (debug build, so it keeps a console for the trace); it is skipped
# with a notice otherwise.
set -euo pipefail

cd "$(dirname "$0")/.."
OUT="dist/templates"
WORK="dist/smoke"
BUNDLE="$WORK/game.vnb"
mkdir -p "$WORK"

echo "==> packing examples/demo -> $BUNDLE"
cargo run --quiet -p vn-export --example pack -- examples/demo "$BUNDLE"

run_headless() {
    local name="$1" trace="$2"
    shift 2
    echo "==> smoke: $name"
    "$@" "$BUNDLE" --headless --choices 0 >"$trace" 2>&1 || {
        cat "$trace" >&2
        echo "FAILED: $name exited non-zero" >&2
        return 1
    }
    if ! grep -q "ok: reached the end" "$trace"; then
        cat "$trace" >&2
        echo "FAILED: $name did not reach the end" >&2
        return 1
    fi
    echo "    ok: reached the end ($(wc -l <"$trace") trace lines)"
}

status=0

if [ -x "$OUT/linux/vn-player" ]; then
    run_headless "linux" "$WORK/linux.trace" "$OUT/linux/vn-player" || status=1
else
    echo "skip linux: $OUT/linux/vn-player not built (run scripts/build-player.sh linux)" >&2
    status=1
fi

if [ -f "$OUT/windows/vn-player.exe" ]; then
    if command -v wine >/dev/null 2>&1; then
        # Release is a GUI app (no console); build a debug exe for the trace too.
        echo "==> building windows debug (console) for the trace"
        RUSTFLAGS="-C target-feature=+crt-static" \
            cargo build -q -p vn-player --features runtime --target x86_64-pc-windows-gnu
        DEBUG_EXE="target/x86_64-pc-windows-gnu/debug/vn-player.exe"
        run_headless "windows (wine, release exit code)" "$WORK/windows-release.trace" \
            wine "$OUT/windows/vn-player.exe" || status=1
        run_headless "windows (wine, debug trace)" "$WORK/windows.trace" wine "$DEBUG_EXE" || status=1
    else
        echo "skip windows: wine not installed" >&2
    fi
else
    echo "skip windows: $OUT/windows/vn-player.exe not built" >&2
    status=1
fi

if [ -f "$OUT/web/vn-player.wasm" ]; then
    echo "==> web template: $(du -h "$OUT/web/vn-player.wasm" | cut -f1) wasm + $(ls "$OUT/web" | wc -l) files (manual browser check: how-to-run)"
else
    echo "skip web: $OUT/web/vn-player.wasm not built" >&2
    status=1
fi

exit "$status"
