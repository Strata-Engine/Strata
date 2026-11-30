# Changelog

Strata's versions. The API is not yet stable: a minor version may change any
call, and the entry says which parts moved.

## Unreleased

**Weather.** `Strata.Weather.holding_shadows` keeps the sun and its shadows
until the cloud cover passes a given share; `veil` is how closed the sky is to
the sun, handed to the renderer by `apply` (`sv_set_cloud_veil`). Games that
do not call it light as before. `Weather` gains a `hold` field.

## 0.2.0 — 2026-11-29

The first tagged release. Everything built since the scaffold (0.1.0, which
was never tagged) is in it. Built and gated with March `main` (0.7.0).

**Core.** Block registry with state families and models; uniform, paletted
and direct chunks; the greedy mesher and its 8-byte quads; the world, edits
and blasts; streaming on workers around focus points; raycasts and swept-box
collision; levels of detail and a far field of coarser chunk rings.

**Generation.** The island: a cached per-seed atlas (erosion, drainage,
rivers, lakes, regions, sites), 3D density with caves, thermal scree,
surface layers, procedural trees and corals, ruins from templates and `.vox`
files, and the scale rule (the same island at 1, 0.5 and 0.25 m a voxel).
The population system: fields, zones, shapes and layers in code or a text
file, with cover, scatter and site placers and props. City and map tools:
roads, lots, the building grammar, ground levelling, the seabed and wave
refraction.

**Rendering.** A Vulkan renderer with ray-traced voxel lighting (sun
shadows, sky light, reflections, emissive blocks), underwater views,
weather and rain, an ocean shader fed by `Strata.Waves`, overlays, GPU
particles that can meet the world, and translucent sorting inside a chunk.

**Simulation.** Finite fluids with lakes, sinks and seas; rigid bodies,
fracture and support; standing shapes that carve and fall; jointed figures
posed by a C kernel; entities kept as rows in C; path finding and steering;
ballistics.

**Saving.** A store saved as the world is played: region files written by
workers, the game's own sections, player records, crash-safe writes.

**Sound.** A mixer on its own thread, patches, placed sound with binaural
headphone rendering, block occlusion and room echo, fluids heard
automatically, and level groups.

**Interface and input.** A 2D layer, shaped bidirectional text, the
`Strata.Gui` toolkit, and named input actions over keyboard, mouse and
gamepad.

**Plugins.** The plugin shape (`Strata.Plugin`) and three plugins:
`strata_tactics` (a tactical grid), `strata_kit` (modular mechs) and
`strata_maps` (bounded battle maps).

**Tools.** The devtools MCP server, through which an agent drives a running
viewer or game and measures it; the gate (`scripts/verify.sh`) with golden
images and audio; benchmarks.

**Browser.** The core compiled to WebAssembly with native/WASM mesh parity,
a WebGPU terrain sandbox, a static-site game packager, and the browser
build of Ur with save slots and previews.

**Documentation.** The README rewritten as an overview; each feature's
reference moved to `docs/guide/`.
