#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
march=march
if [[ -n "${STRATA_MARCH_HOME:-}" ]]; then
    march="$STRATA_MARCH_HOME/_build/default/bin/main.exe"
    export MARCH_RUNTIME_DIR="${MARCH_RUNTIME_DIR:-$STRATA_MARCH_HOME/runtime}"
fi
if ! command -v "$march" >/dev/null; then
    echo 'Terrain needs March on PATH or a built checkout selected by STRATA_MARCH_HOME.' >&2
    exit 1
fi
if [[ -n "${STRATA_WASM_CLANG:-}" ]]; then
    export MARCH_WASM_CLANG="$STRATA_WASM_CLANG"
fi
out="${STRATA_BROWSER_OUT:-$PWD/browser/.build}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
browser_native="$PWD/browser/native"
bridge="$browser_native/bridge.c"
noise="$PWD/native/strata_noise.c"

# Limit compilation to the shared modules the sandbox uses.
export MARCH_LIB_PATH="$out/lib"
mkdir -p "$MARCH_LIB_PATH/strata/ffi"
for module in blocks chunk coord ffi/noise mesh model occupancy quad size store tree; do
    ln -sfn "$PWD/lib/strata/$module.march" "$MARCH_LIB_PATH/strata/$module.march"
done
cp browser/core/strata_browser.march "$out/core.march"

common_ffi=(
    --ffi-c "$bridge" --ffi-c "$noise" --ffi-input "$PWD/native/FastNoiseLite.h"
    --ffi-link -ffp-contract=off --ffi-link -fwrapv
)
"$march" --compile -o "$out/native" "${common_ffi[@]}" "$out/core.march"

# Fit the fixed chunk cache and the tracing heap within 32 MiB of linear memory.
memory_limit=$((32 * 1024 * 1024))
"$march" --compile --target wasm32-unknown-unknown --wasm-tracing-heap --opt 2 \
    -o "$out/core.wasm" "${common_ffi[@]}" \
    --ffi-c "$browser_native/arrays.c" --ffi-c "$browser_native/flight.c" \
    --ffi-input "$browser_native/stream.h" --ffi-input "$browser_native/freestanding/math.h" \
    --ffi-link "-I$browser_native/freestanding" \
    --ffi-link "-DMARCH_WASM_HEAP_MAX_BYTES=$memory_limit" \
    --ffi-link "-Wl,--max-memory=$memory_limit" \
    "$out/core.march"
