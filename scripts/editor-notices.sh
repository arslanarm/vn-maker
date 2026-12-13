#!/usr/bin/env bash
# Regenerate the editor's THIRD_PARTY.txt (includes Tauri's MPL-2.0 crates).
set -euo pipefail
cd "$(dirname "$0")/.."
target="$(rustc -vV | sed -n 's/^host: //p')"
out="${1:-vn-editor/THIRD_PARTY.txt}"
cargo run -q -p vn-export --bin vn-export-cli -- notices-editor \
    --target "$target" --out "$out"
echo "wrote $out for $target"
