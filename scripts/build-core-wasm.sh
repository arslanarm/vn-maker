#!/usr/bin/env bash
# Build the editor's generated vn_core wasm + JS/d.ts glue into
# vn-editor/ui/src/wasm/ (or $1). Generated files are gitignored; this one
# script is called by check.sh, npm predev/prebuild/prepreview, Playwright,
# CI and Tauri beforeBuildCommand.
# Prerequisites: rustup target add wasm32-unknown-unknown
#                cargo install wasm-bindgen-cli --version 0.2.130
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"

# Keep the wasm byte-reproducible across machines: normalise the workspace,
# cargo registry and rustup paths embedded in panic/format strings.
root="$(pwd)"
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
rustup_home="${RUSTUP_HOME:-$HOME/.rustup}"
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$root=/vn-maker --remap-path-prefix=$cargo_home=/cargo --remap-path-prefix=$rustup_home=/rustup"

target="wasm32-unknown-unknown"
out="${1:-vn-editor/ui/src/wasm}"

rustup target list --installed | grep -qx "$target" || {
    echo "missing $target; run: rustup target add $target" >&2
    exit 1
}
command -v wasm-bindgen >/dev/null 2>&1 || {
    echo "missing wasm-bindgen; run: cargo install wasm-bindgen-cli --version 0.2.130" >&2
    exit 1
}

cargo build -p vn-core-wasm --release --target "$target"
mkdir -p "$out"
wasm-bindgen "target/$target/release/vn_core_wasm.wasm" \
    --target web --out-dir "$out" --out-name vn_core_wasm
cat > "$out/package.json" <<'JSON'
{
  "name": "vn-core-wasm",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "vn_core_wasm.js",
  "types": "vn_core_wasm.d.ts",
  "exports": {
    ".": {
      "types": "./vn_core_wasm.d.ts",
      "import": "./vn_core_wasm.js"
    }
  },
  "files": ["vn_core_wasm.js", "vn_core_wasm_bg.wasm", "vn_core_wasm.d.ts", "vn_core_wasm_bg.wasm.d.ts"]
}
JSON
echo "wasm validator written to $out"
