# Strata WASM parity fixture

From the repository root:

```sh
browser/build.sh
node browser/test/core.mjs browser/.build/core.wasm browser/.build/native
```

Use the March-main checkout described in [Getting started](../README.md#getting-started).
The build uses browser C FFI linking and `--wasm-tracing-heap`, with the
compiler's Wasm runtime providing the Int and Float array operations.
The sandbox needs Node, LLVM Clang with a Wasm backend, and `wasm-ld`.
Use March on PATH or set `STRATA_MARCH_HOME` to a built March checkout.
Use `MARCH_WASM_CLANG` to select the LLVM Clang executable.

Build the static sandbox with `browser/build-web.sh`. Serve `dist/terrain`
with a local HTTP server or publish that directory to a static host. The
same directory works at a host's root or below a project path.

The same March entry uses Strata's existing FastNoiseLite binding to sample
terrain at negative and positive coordinates, builds a 32³ chunk, and calls
the shared greedy mesher. The fixture seed has both words set. FastNoiseLite
uses its low 32 bits by design. Both builds disable floating-point contraction
and enable wrapping signed arithmetic for the C noise implementation.

The test checks the module has no imports, compares three noise results
exactly, and compares all 30,816 packed mesh bytes in order. It reads the same
mesh again after growing WASM memory to verify that callers can acquire a
fresh view. Expected output:

```text
Native/WASM parity: 3 noise samples, 3852 ordered quads, memory growth
```

JavaScript calls `init(seedLo, seedHi)` once, then reads `mesh_ptr()` and
`mesh_bytes()` from the instance's exported memory. `noise_sample(index)`
exposes the three fixture samples. The bridge copies the borrowed March
array into a stable buffer before returning to the host.

The native and WebAssembly builds use the same March fixture and C bridge.
The WebAssembly build uses March's tracing heap and collects at the end of
each mesh job. The bridge copies the published mesh into static memory
before collecting, so the collector can run with no retained March roots.

## Packaging a game

A game can use the shared WebAssembly loader and WebGPU setup from
`host.mjs`, and use `storage.mjs` for saves. Its entry point owns the
game loop, controls and scene. The terrain sandbox uses the optional
pointer-lock and audio helpers.

Ur's browser game lives in the Ur repo, at
[`web/ur`](https://github.com/Ch4s3/ur/tree/main/web/ur). It builds against
a pinned Strata revision and reads these Strata files by path, so renaming
or moving any of them breaks Ur at its next pin bump:

- `browser/host.mjs`, `browser/storage.mjs`, `browser/web.mjs`,
  `browser/package.mjs`
- `browser/native/`, including `arrays.c` and `freestanding/`
- `native/strata_noise.c`, `native/FastNoiseLite.h`,
  `native/strata_font.OFL.txt`
- `test/fonts/NotoSans-Latin.ttf`
- `scripts/env.sh`
- `lib/strata`

A web manifest maps output paths to static files relative to the manifest
and generated files relative to the build directory. See
`terrain.web.json`. Set `entry` when the game HTML is
nested. Build and package once, then test and deploy the same directory.

```sh
node browser/web.mjs GAME.web.json BUILD_DIR dist/GAME
```

The packager installs a directory named for the release's SHA-256 digest
and writes the root launcher after the matching files exist. Keep older
release directories for cached launchers. For a site that is already
staged, use `node browser/package.mjs SITE_DIR OUTPUT_DIR [ENTRY_HTML]`.

## Terrain verification

The test runs 10,000 frame steps with 100 alternating edits, compares the
restored mesh with native, and checks both consumed scratch bytes and
linear memory after warm-up. It then clears the fixture one voxel at a
time and checks that the last edit publishes zero mesh bytes and a new
revision.

To see the same fixture drawn by WebGPU, run:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist/terrain
```

Open `http://127.0.0.1:8765/` in a WebGPU-capable browser.
The preview opens in an isometric view. Select **Fly through terrain** to
capture the mouse. Fly with WASD and Space or Left Shift, look with the
mouse, and remove or place a block with the left or right button. Escape
releases the mouse. The browser steps the core at 60 Hz and uploads mesh
data when its revision changes.

The play gesture also enables Web Audio. Each successful block edit plays
one short cue. If the browser suspends audio, a later click can resume it.
The preview remains playable when Web Audio is unavailable. If the
embedded browser rejects Pointer Lock, open the preview in a standalone
browser.

## Streaming

While flying, the preview keeps a 3×3×3 window around the camera. Use
Space and Left Shift to cross vertical chunk boundaries. Away from the
starting area, elevated shelves cross the boundary at world y=32.
The renderer reuses 27 GPU mesh buffers sized for the maximum number of
generated and edited voxels per chunk. Each frame can generate or remesh
one chunk, with at most two GPU submissions in flight. Meshing reads a one-voxel
shell from resident neighbors, including diagonals for corner shading.
Loading or evicting a chunk queues affected neighbors for refresh. Border
edits queue only the neighbors that read that cell. Unloaded space is air.
Refreshes share the one-job-per-frame budget, so a border can take a few
frames to settle. Refreshes caused by an edit take priority over loading
new terrain while the affected chunk stays in the streaming window.

The browser saves up to 4,096 distinct edited cells in IndexedDB for the
current origin and terrain seed. Committed edits survive a reload and
are restored before the first mesh. Existing saves load in layer zero. Each edit queues an asynchronous
save. If browser storage is unavailable, play and in-memory edits still
work. Once the journal is full, edits to new cells are rejected.

The core test flies across ten chunks in both directions on each
horizontal axis, returns to the edited origin, and repeats the route
four times. It checks that the origin reloads with its edit intact and
that both WASM memory and peak scratch use stay flat after the first route.

For a browser timing check, run the following against a dedicated local
Chrome test profile with remote debugging enabled on port 9229 and a
test tab open. Keep the preview server running on port 8765.

```sh
node browser/test/streaming-chrome.mjs
```

The browser test warms up on a horizontal flight and a climb, then repeats
the route. It reports frame intervals, CPU callback times, and WASM memory.
The core test also checks that an upper chunk hides the lower block’s top
face until a vertical seam edit exposes it.
