#!/usr/bin/env bash
# The switch that breaks a screen on purpose (vn-editor/ui/src/broken/breakHere.ts)
# is only in Playwright's build (VN_E2E=1), never in the one artists get.
# Needs the UI's node_modules and src/wasm.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../vn-editor/ui"

out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
build() {
    npx vite build --logLevel error --outDir "$out/$1" --emptyOutDir
}
env -u VN_E2E bash -c "$(declare -f build); out='$out'; build usual" &
usual=$!
VN_E2E=1 build test
wait "$usual"

if grep -rqE "__VN_BREAK__|vn-break|broken on purpose" "$out/usual/assets"; then
    echo "the usual editor build contains Playwright's switch (__VN_BREAK__)" >&2
    exit 1
fi
if ! grep -rq "__VN_BREAK__" "$out/test/assets"; then
    echo "Playwright's build has lost its switch (__VN_BREAK__): this check proves nothing" >&2
    exit 1
fi
echo "the switch is only in Playwright's build"
