#!/usr/bin/env bash
# The vendored macroquad web bundle must never use blocking alert() dialogs: a
# missing WebGL extension (WebKitGTK/Tauri previews) would freeze the player
# behind a modal. Warnings/errors go to the console instead.
set -euo pipefail
cd "$(dirname "$0")/.."

if grep -nH -- "alert(" vn-player/web/*.js; then
    echo "error: blocking alert() found in vn-player/web/*.js; use console.warn/error" >&2
    exit 1
fi
echo "web js: no blocking alert()"
