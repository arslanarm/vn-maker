#!/usr/bin/env bash
# Validate examples/demo natively and through the nodejs wasm build; the issue
# arrays must match. Run after changing the wrapper or vn-core validation.
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"

target="wasm32-unknown-unknown"
out="dist/wasm-smoke"

rustup target list --installed | grep -qx "$target" || {
    echo "missing $target; run: rustup target add $target" >&2
    exit 1
}
command -v wasm-bindgen >/dev/null 2>&1 || {
    echo "missing wasm-bindgen; run: cargo install wasm-bindgen-cli --version 0.2.130" >&2
    exit 1
}

cargo build -q -p vn-core-wasm --release --target "$target"
mkdir -p "$out"
wasm-bindgen "target/$target/release/vn_core_wasm.wasm" \
    --target nodejs --out-dir "$out" --out-name vn_core_wasm

smoke() {
    local root="$1" expect_issues="$2" tag
    tag="$(basename "$root")"
    cargo run -q -p vn-core-wasm --example validate_demo -- "$root" > "$out/native-$tag.jsonl"
    VN_SMOKE_EXPECT_ISSUES="$expect_issues" \
        node vn-core-wasm/smoke.mjs "$out/vn_core_wasm.js" "$out/native-$tag.jsonl" "$root"
}

smoke examples/demo 0
smoke examples/tutorial/en 0
smoke examples/tutorial/ru 0
smoke vn-core-wasm/fixtures/broken-project 1
smoke vn-core-wasm/fixtures/broken-theme-enum 1
