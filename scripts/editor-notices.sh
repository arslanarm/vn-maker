#!/usr/bin/env bash
# Regenerate the editor's THIRD_PARTY.txt (includes Tauri's MPL-2.0 crates).
set -euo pipefail
cd "$(dirname "$0")/.."
target="$(rustc -vV | sed -n 's/^host: //p')"
cargo run -q -p vn-export --bin vn-export-cli -- notices-editor \
    --target "$target" --out vn-editor/THIRD_PARTY.txt
echo "wrote vn-editor/THIRD_PARTY.txt for $target"
