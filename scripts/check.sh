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

echo "==> web bundle has no blocking alert()"
scripts/check-web-alerts.sh

echo "==> cargo test (workspace)"
cargo test --workspace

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

echo "==> editor wasm validator is current"
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
if command -v wasm-bindgen >/dev/null 2>&1 && rustup target list --installed | grep -qx wasm32-unknown-unknown; then
    wasm_tmp="target/wasm-check"
    rm -rf "$wasm_tmp"
    scripts/build-wasm.sh "$wasm_tmp" >/dev/null
    python3 scripts/compare-wasm.py vn-editor/ui/src/wasm/vn_core_wasm_bg.wasm "$wasm_tmp/vn_core_wasm_bg.wasm"
    cmp vn-editor/ui/src/wasm/vn_core_wasm.js "$wasm_tmp/vn_core_wasm.js"
    rm -rf "$wasm_tmp"
else
    echo "    skipped (install wasm-bindgen-cli 0.2.130 + wasm32 target)"
fi

echo "==> cargo test (vn-core editor DTOs with the ts feature)"
cargo test -p vn-core --features ts
echo "==> generated TS bindings are committed and current"
git diff --exit-code -- vn-editor/ui/src/gen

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

    echo "==> editor UI (npm ci + tsc + vitest)"
    (
        cd vn-editor/ui
        npm ci
        npx tsc --noEmit
        npx vitest run
    )
fi

echo "==> all checks passed"
