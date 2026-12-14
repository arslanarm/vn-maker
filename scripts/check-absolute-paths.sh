#!/usr/bin/env bash
# Fail when tracked test/automation files contain a developer home path, which
# works locally but breaks or leaks machine-specific paths in CI/artifacts.
set -euo pipefail
cd "$(dirname "$0")/.."

if matches=$(git grep -n -E '(/home/|/Users/)' -- vn-editor/ui/e2e scripts ':(exclude)scripts/check-absolute-paths.sh'); then
    echo "absolute home paths found in tracked e2e/scripts files:" >&2
    echo "$matches" >&2
    exit 1
fi
echo "no absolute home paths in e2e/scripts"
