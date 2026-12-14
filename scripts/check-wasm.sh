#!/usr/bin/env bash
# Fail when the committed editor wasm validator is stale.
#
# Rebuild the wrapper into a temporary directory with the same wasm-bindgen
# version as the other scripts and compare the generated files byte-for-byte
# with vn-editor/ui/src/wasm/. If anything differs, run scripts/build-wasm.sh
# and commit the result.
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"

committed="vn-editor/ui/src/wasm"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/vn-wasm-check.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

scripts/build-wasm.sh "$tmp" >/dev/null

status=0
while IFS= read -r relative; do
    if ! cmp -s "$tmp/$relative" "$committed/$relative"; then
        echo "stale: $committed/$relative differs from a fresh build" >&2
        status=1
    fi
done <<'FILES'
vn_core_wasm.js
vn_core_wasm_bg.wasm
vn_core_wasm.d.ts
vn_core_wasm_bg.wasm.d.ts
package.json
FILES

if [ "$status" -ne 0 ]; then
    echo "The committed wasm validator is stale; run scripts/build-wasm.sh and commit vn-editor/ui/src/wasm/." >&2
    exit 1
fi

echo "wasm validator is current"
