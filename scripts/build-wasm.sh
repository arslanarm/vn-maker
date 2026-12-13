#!/usr/bin/env bash
# Build the editor mock's wasm validator into vn-editor/ui/src/wasm/.
# Requires: rustup target add wasm32-unknown-unknown; cargo install wasm-bindgen-cli --version 0.2.130
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"

target="wasm32-unknown-unknown"
out="vn-editor/ui/src/wasm"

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
echo "wasm validator written to $out"
