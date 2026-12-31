#!/usr/bin/env bash
# Full CI-shaped check for VN-Maker. This must pass before a task goes to review
# and is exactly what CI runs.
set -euo pipefail

cd "$(dirname "$0")/.."

# Use sccache for faster rebuilds when it is installed; never require it.
if command -v sccache >/dev/null 2>&1; then
    export RUSTC_WRAPPER=sccache
fi

echo "==> cargo fmt --check"
cargo fmt --all --check

echo "==> cargo clippy (workspace, all targets, warnings as errors)"
cargo clippy --workspace --all-targets -- -D warnings

# The workspace run never builds the player's `runtime` feature (macroquad
# game loop, menus, audio), so lint it on its own, native and web.
echo "==> cargo clippy (vn-player runtime, all targets, warnings as errors)"
cargo clippy -p vn-player --all-targets --features runtime -- -D warnings
echo "==> cargo clippy (vn-player runtime, wasm32, warnings as errors)"
cargo clippy -p vn-player --features runtime --target wasm32-unknown-unknown -- -D warnings

echo "==> web bundle has no blocking alert()"
scripts/check-web-alerts.sh

echo "==> web loading overlay formatting tests"
node --test vn-player/web/vn_loader.test.mjs vn-player/web/vn_preview.test.mjs

echo "==> cargo test (workspace)"
cargo test --workspace

echo "==> a click never overtakes the keys before it (a real WebKitGTK window)"
VN_WINDOW_TESTS=1 xvfb-run -a cargo test -p vn-editor --test input_order_window

echo "==> cargo test (player runtime layout/audio)"
cargo test -p vn-player --features runtime

echo "==> dependency licences (SPDX; vn-player: no GPL/LGPL/MPL; vn-export/editor: MPL ok)"
python3 scripts/check-licenses.py vn-player --features runtime
python3 scripts/check-licenses.py vn-export --allow-mpl
python3 scripts/check-licenses.py vn-editor --allow-mpl

echo "==> editor THIRD_PARTY.txt is current"
notices_tmp="$(mktemp)"
trap 'rm -f "$notices_tmp"' EXIT
scripts/editor-notices.sh "$notices_tmp" >/dev/null
diff -u vn-editor/THIRD_PARTY.txt "$notices_tmp"

echo "==> cargo test (vn-core editor DTOs with the ts feature)"
cargo test -p vn-core --features ts
echo "==> generated TS bindings are committed and current"
git diff --exit-code -- vn-editor/ui/src/gen

echo "==> build editor vn_core wasm (gitignored)"
scripts/build-core-wasm.sh

echo "==> tracked e2e/scripts files have no absolute home paths"
scripts/check-absolute-paths.sh

# Editor UI joins in wave 5; run its checks only once it exists.
if [ -f vn-editor/ui/package.json ]; then
    echo "==> editor package-lock keeps non-Linux optional binaries"
    python3 - <<'PY'
import json
import sys

lock = json.load(open("vn-editor/ui/package-lock.json"))
packages = lock.get("packages", {})
required = [
    "node_modules/@esbuild/win32-x64",
    "node_modules/@esbuild/darwin-arm64",
    "node_modules/@rollup/rollup-win32-x64-msvc",
]
missing = [name for name in required if name not in packages]
if missing:
    print(
        "package-lock.json lost platform optional dependencies: "
        + ", ".join(missing),
        file=sys.stderr,
    )
    print(
        "Start from main's lock: git checkout origin/main -- "
        "vn-editor/ui/package-lock.json, then add only the new dependency.",
        file=sys.stderr,
    )
    sys.exit(1)
PY

    echo "==> Playwright specs take \`test\` from e2e/test.ts"
    # Only that one fails a test when a part of the editor could not be shown.
    if grep -nE "from ['\"]@playwright/test" vn-editor/ui/e2e/*.spec.ts; then
        echo 'import from "./test" instead of "@playwright/test"' >&2
        exit 1
    fi

    echo "==> editor UI (npm ci + tsc + vitest)"
    (
        cd vn-editor/ui
        npm ci
        npx tsc --noEmit
        npx vitest run
    )
    echo "==> Playwright's switch is not in the editor"
    scripts/check-e2e-switch.sh
fi

echo "==> all checks passed"
