#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

STRATA_MARCH_HOME="${STRATA_UR_MARCH_HOME:-${STRATA_MARCH_HOME:-$HOME/code/march-browser}}"
march_runtime="$STRATA_MARCH_HOME/runtime"
if [[ ! -x "$STRATA_MARCH_HOME/_build/default/bin/main.exe" ||
      ! -f "$march_runtime/march_wasm_heap.c" ||
      ! -f "$march_runtime/march_wasm_heap.h" ]] ||
      ! grep -Fq 'march_wasm_heap_alloc_atomic(' "$march_runtime/march_wasm_heap.h"; then
    echo 'Ur needs a built March browser checkout with pointer-free tracing heap allocations. Set STRATA_UR_MARCH_HOME to its path.' >&2
    exit 1
fi
source scripts/env.sh
ur_root="${STRATA_UR_HOME:-$HOME/code/ur}"
clang="${STRATA_WASM_CLANG:-}"
out="${STRATA_UR_BROWSER_OUT:-$PWD/browser/.build/ur}"

if [[ -z "$clang" ]]; then
    clang=clang
    if command -v brew >/dev/null && llvm_prefix=$(brew --prefix llvm 2>/dev/null) &&
        [[ -x "$llvm_prefix/bin/clang" ]]; then
        clang="$llvm_prefix/bin/clang"
    fi
fi
if ! command -v "$clang" >/dev/null ||
    ! "$clang" -print-targets | grep -E '^[[:space:]]+wasm32[[:space:]]' >/dev/null; then
    echo 'Ur needs LLVM Clang with the wasm32 target. Set STRATA_WASM_CLANG to its executable.' >&2
    exit 1
fi
wasm_ld=$("$clang" --target=wasm32-unknown-unknown -print-prog-name=wasm-ld)
if ! command -v "$wasm_ld" >/dev/null; then
    echo 'Ur needs wasm-ld alongside Clang or on PATH.' >&2
    exit 1
fi

march_revision=$(git -C "$STRATA_MARCH_HOME" rev-parse HEAD)
if [[ "${1:-}" == --relink ]]; then
    if [[ ! -s "$out/core.ll" || ! -f "$out/march-revision" ||
          $(cat "$out/march-revision") != "$march_revision" ]]; then
        echo 'Build Ur with this March revision before relinking.' >&2
        exit 1
    fi
else
    # Exclude the desktop entry and its platform libraries.
    generated="$out/generated/ur"
    mkdir -p "$generated" "$out/game-lib"
    ln -sfn "$ur_root/lib/ur" "$out/game-lib/ur"
    ln -sfn "$PWD/lib/strata" "$out/game-lib/strata"
    export MARCH_LIB_PATH="$out/generated:$out/game-lib"
    node browser/ur/extract-scene.mjs "$ur_root/lib/ur/scene.march" "$generated/browser_scene.march"
    node browser/ur/extract-details.mjs "$ur_root/lib/ur" "$generated"
    mkdir -p "$out/generated/strata"
    ln -sfn "$PWD/browser/ur/browser_details_text.march" "$out/generated/strata/browser_details_text.march"
    ln -sfn "$PWD/browser/ur/fixture.march" "$generated/browser_fixture.march"
    ln -sfn "$PWD/browser/ur/browser_build.march" "$generated/browser_build.march"
    ln -sfn "$PWD/browser/ur/browser_save.march" "$generated/browser_save.march"
    ln -sfn "$PWD/browser/ur/browser_inspector.march" "$generated/browser_inspector.march"
    ln -sfn "$PWD/browser/ur/browser_details_actions.march" "$generated/browser_details.march"
    cp browser/ur/ur_browser.march "$out/core.march"
    march --emit-llvm --target wasm32-unknown-unknown "$out/core.march"
    printf '%s\n' "$march_revision" > "$out/march-revision"
fi

# Supply the native-array, arithmetic, and math host support used by Strata.
git -C "$STRATA_MARCH_HOME" show "$march_revision:runtime/march_runtime_wasm.c" > "$out/march_runtime_base.c"
patch -s -o "$out/march_runtime_wasm.c" "$out/march_runtime_base.c" < browser/native/march-runtime.patch
"$clang" --target=wasm32-unknown-unknown -ffreestanding -nostdlib \
    -Ibrowser/native/freestanding -I"$march_runtime" -DMARCH_WASM_TRACING_HEAP -DMARCH_WASM_ARRAY_RC \
    -O2 -ffp-contract=off -fwrapv -Wl,--no-entry -Wl,--export-memory \
    -Dmarch_string_to_float=ur_unused_string_to_float -Dmarch_float_to_string=ur_unused_float_to_string \
    -Wl,--fatal-warnings -Wl,--max-memory=268435456 \
    "$out/core.ll" browser/ur/bridge.c browser/ur/browser_details_ui.c "$march_runtime/march_wasm_heap.c" browser/ur/browser_save_runtime.c \
    browser/native/arrays.c native/strata_noise.c "$out/march_runtime_wasm.c" -o "$out/core.wasm"
node browser/ur/export-tool-icons.mjs "$ur_root/lib/ur/tool_icons.march" "$out/tool-icons.json"
