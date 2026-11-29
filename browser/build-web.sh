#!/usr/bin/env bash
set -euo pipefail

if [[ $# -gt 1 ]]; then
    echo 'Usage: browser/build-web.sh [output directory]' >&2
    exit 2
fi

strata="$(cd "$(dirname "$0")/.." && pwd)"
output="${1:-$strata/dist/terrain}"
if [[ "$output" != /* ]]; then
    output="$PWD/$output"
fi
cd "$strata"
build="${STRATA_BROWSER_OUT:-$strata/browser/.build}"
"$strata/browser/build.sh"
node "$strata/browser/web.mjs" "$strata/browser/terrain.web.json" "$build" "$output"
