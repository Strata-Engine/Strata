# Ur browser preview

From the Ur root, run:

```sh
./scripts/browser-preview.sh
```

Open [Ur](http://127.0.0.1:8765/) and choose **New game** or **Load city**.
New regions use the desktop seed and setup options. Click a
highlighted shoreline parcel to found a harbour. The desktop toolbar provides
Roads, Zoning, Transit, Utilities, Civic, Terrain, and Layers. Use the tool
preview to see costs and placement rules. Drag for quick building or use pins
and **Build** for planned routes and crossings. Choose **Pause**, **1x**,
**2x**, or **3x** in the top bar. At 1x, a day takes 24 seconds. Days and
months settle automatically as the clock advances. With the map focused,
Space toggles pause.
The city overview uses Ur's shared startup guide and shows residents, jobs
filled, and development demand. Use the × on the starter guide to hide tips
for the current play session.

Choose **Show details** to open the ten desktop Details tabs. The date opens
Weather, and the demand meters open Market. On phones, the tab controls stay
visible while the content scrolls. Where a tab uses a parcel or ward on the map,
choose **Pick on map**, then tap the map to return to Details.

The launcher builds the current Ur checkout and packages the browser game
into `dist/`. It fetches the pinned Strata source automatically. Set
`STRATA_WEB_ROOT` to test with a local Strata checkout.

To build directly from Strata, run `browser/ur/build.sh` with
`STRATA_UR_HOME` pointing at Ur. Use a March compiler with browser C FFI
linking and `--wasm-tracing-heap` on PATH, or set `STRATA_UR_MARCH_HOME`
to a built March checkout. The compiler needs LLVM Clang with the wasm32
target and `wasm-ld`. Set `MARCH_WASM_CLANG` to select Clang explicitly.

Ur uses the 3D region on desktop and phones. It uses WebGPU for the desktop
lighting and falls back to a simpler 3D renderer on browsers with WebGL 2.
Layer overlays appear over the terrain. Focus the region and use the arrow keys
to pan, Q/E to orbit, and Home to reset. Scroll or use +/− to zoom.
On phones, drag the map to pan, tap a parcel to inspect it, and pinch to zoom.
With a building tool selected, tap or drag to build and use two fingers to
move the camera. Tap the selected tool again to put it away. **Undo** is on the
planning toolbar. Streets open in **Straight** mode. Tap two endpoints and
then **Build**, or choose **Quick bend** to draw a road by dragging.
Use **Remove pin** to back up one step while editing a route.
Choose **Tunnel cutaway** in Layers or press **T** to expose road tunnels in 3D.
On desktop, choose **Inspect** and click a parcel to see its simulation
details. Eligible facilities show controls for their operations or staffing.
The selection stays highlighted until you close the inspector or choose a
planning tool.
**Undo** or **Z** restores the city and street clock from before the most
recent building or facility edit. The preview keeps up to 16 edits in the
current session.
**Save city** writes a snapshot in Ur's desktop save format to one of three
slots in this browser. New saves show the city name, camera view, region seed, treasury,
city date, and local save time. Choose an occupied slot twice to overwrite it.
Older saves appear in Slot 1. **Load city** also offers a separate autosave
that updates after each in-game day. The **⋯** button
in the game opens **Export city** and **Load file** for portable saves.
**New game** keeps all three save slots available.
Active evacuations and eruptions use the game speed. Select a speed when
loading a paused save. Orange parcels show the active eruption footprint in
both views. Browser saves retain evacuation trips and active lava routes.
The calendar and emergency clocks hold while a day's settlement finishes.
Preset pages open their own fixtures.

March's tracing heap reclaims unreachable blocks between commands and reuses them.
WASM retains its high-water page
count, and the preview caps linear memory at 256 MiB. Monthly settlement
runs the phases defined by the shared `Ur.Session` lifecycle. The bridge keeps
one pending day and reclaims temporary allocations between phases, between
energy samples, and between batches of monthly investment checks. The browser
yields between groups of phases and publishes the map when a day is settled.
Settlement surveys the coast for reefs and bars that limit ferry draft, and
runs the shared daily fish simulation. Local waves use the day's forecast,
coastal exposure, and refracted swell. They affect ferries, fishing, and
coastal surge. Inspect open water to see its wave height and fish stocks, or
use the fish layer to see stocks across the coast. When a sustained storm
passes, the new seabed affects shoals, fishing grounds, and future waves.

## Water

The browser meshes the desktop's water: the sea and its seabed and reefs,
canals, floods, and the arched decks over canals. `Ur.Scene` supplies the
meshes. The sea is meshed a block of parcels at a time, and again only where an
edit or a storm moves the coast. Seabed and coral faces go straight to the
browser's buffers, so a reef's thousands of faces need no March mesh.

This build copies a March array that is set while it is read out of a record,
so `extract-scene.mjs` gives `Ur.SceneMesh.face` a browser version that writes
into the mesh in place. Cars and walkers are meshed every frame, and
`test-scene.mjs` bounds the bytes a frame copies.

WebGPU ports the desktop water shader: depth colour, wind waves, foam,
breakers and exposure to the wind. It does not refract the swell round the
coast. The WebGL 2 renderer draws depth colour and shore foam without waves.

Check the water meshes from the Ur root.

```sh
node ../strata/browser/ur/test-water.mjs .march/browser-preview/build/core.wasm
```

## Weather

The sky eases toward each day's weather as it does on the desktop, and edits
keep it. Ur holds its shadows until the cloud is heavy (`Strata.Weather.veil`). `Ur.Scene` supplies the 32 cloud bodies, their placement and shadows,
and the rain cells. WebGPU ports the desktop storm sky, soft overcast light,
wet streets with puddles, cloud shadows, clouds and rain streaks. WebGL 2
darkens wet ground without puddles. An eruption's lava flows, caldera lake, steam, ash plume and glow are drawn as
on the desktop; WebGPU draws steam, ash and spray as sorted, blended sprites.

Check the weather data from the Ur root.

```sh
node ../strata/browser/ur/test-weather.mjs .march/browser-preview/build/core.wasm
```

After building with the launcher, run the long-session check from the Ur root.
It settles 300 months with natural storms and checks both peak linear memory
and the memory retained after collection.

```sh
node ../strata/browser/ur/test-memory.mjs .march/browser-preview/build/core.wasm
```

Use `browser/ur/build.sh --relink` to reuse the generated March adapters
while rebuilding the bridge. March manages its compiler and link cache.


Open the [starter town](http://127.0.0.1:8765/?showcase) to see houses
and a workplace immediately. The 3D renderer draws quarter-metre pieces
from Ur’s March architecture generator using the simulation’s building
levels. Clicking a roof or facade targets its parcel.

Open the [traffic preview](http://127.0.0.1:8765/?traffic) for a
compact city with an overpass and active commuters. This preset starts at
09:00 and cycles through 24 street hours in 24 real seconds.

The build uses Ur’s desktop terrain, architecture, packed quads, textures,
deck meshes, vehicle poses, and pedestrian gait. Wind turbines turn, and ferries,
canal boats and water buses run their routes; ferries heave and pitch on the
swell the water shader draws, and canal freight quays work their cranes. Police, fire and ambulance vehicles answer the
month's calls with flashing beacons that light the street, and the trash truck
runs its round. Close to the coast, birds, turtles, fish, sharks, rays, crabs
and iguanas appear as on the desktop, whales with their spray; the bridge keeps the
bodies they upload through `Strata.Ffi.Vk` and draws the shown ones each frame.
Overpasses and canal arches are
smooth meshes; an overpass carries its street's own cross-section. The view draws
a pixel for every screen pixel, up to a 4K budget, and steps down to as little
as half that resolution while the GPU takes over 14 ms a frame (back up under
7.5 ms). While the game is paused and nothing the solid pass draws has changed
for 72 frames, WebGPU keeps that pass's colour and depth and copies them back
each frame instead of drawing it (6.1 to 2.6 ms of GPU time a paused frame on
an M3 Max at 3456x2000); water, clouds, sprites and rain still draw over it. WebGPU uses the desktop
texture filtering, junction geometry and signal phases. Sunlight traces the
terrain and posed deck voxel volumes on the GPU, then reuses and refines the visibility samples across frames. Powered streetlights,
windows, and vehicle headlights use the desktop lighting formulas. The WebGPU
renderer uses the Lighting menu settings for voxel sky visibility, indirect
lighting, reflections, and local light shadows. Sky light is traced at half
resolution in a compute pass after the surfaces are drawn, and the next frame
smooths it onto surfaces facing the same way at the same depth; vehicles, decks
and the seabed take the flat sky. Lighting and signal changes remesh only the
batches that contain affected parcels.

Run the scene regression check from the Ur root.

```sh
node ../strata/browser/ur/test-scene.mjs .march/browser-preview/build/core.wasm
```

The build regression exercises the shared toolbar catalog and planner.

```sh
node ../strata/browser/ur/test-build.mjs .march/browser-preview/build/core.wasm
node ../strata/browser/ur/test-details.mjs .march/browser-preview/build/core.wasm
node ../strata/browser/ur/test-session.mjs .march/browser-preview/build/core.wasm
node ../strata/browser/ur/test-inspector.mjs .march/browser-preview/build/core.wasm
node ../strata/browser/ur/test-command-abi.mjs .march/browser-preview/build/core.wasm
```

The browser sends start, founding, settlement, planner, facility, and undo
commands through ABI version 1. A request uses the fixed
`ur_command_buffer()` and fits in `ur_command_capacity()` signed 32-bit
little-endian words. A host writes the version, opcode, and arguments
before calling `ur_apply_command(word_count)` synchronously.

| Opcode | Arguments |
| --- | --- |
| 1 | Start preset (0 unclaimed, 1 starter, 2 traffic) |
| 2 | Harbour parcel |
| 3 | Advance one month |
| 4 | Tool, anchor, target, mode, spacing, rise, spot, flags, commit mode, pin count, then parcel/flip pairs |
| 5 | Facility parcel and action (1 toggle, 2 decrease staffing, 3 increase staffing) |
| 6 | Undo |
| 7 | Begin a month of settlement |
| 8 | Run the next settlement phase |

The result is zero for an invalid request or an unavailable edit. A valid
planner request returns one and publishes its quote and commit status through
`ur_plan_result()`. Hosts can check `ur_abi_version()` before sending a command.
For phased settlement, send opcode 7 once and then send opcode 8 until it
returns two. A result of one indicates more phases. The map snapshot remains on
the previous month until settlement finishes. Editing and saving are unavailable
while a month is settling.

`ur_snapshot_ptr()` points to eight unsigned 32-bit words. They give the map
width, map depth, count of information words, words per parcel, and byte
offsets for the information, parcel, building, and landing buffers in that
order. The information buffer holds harbour parcel (−1 before founding),
month, and cash. Each parcel holds height in quarter-metres, road type,
and zone. Buildings store storey counts and the landing mask stores one
eligibility byte per parcel. The other snapshot values are signed words.
`ur_snapshot_revision()` increases when a full city snapshot is published.
Hosts should create fresh views after calls that can grow WASM memory.

The ABI also exposes native-format saves through a separate byte buffer.
Start a city before loading a save. Saving requires a founded city.

| Export | Behavior |
| --- | --- |
| `ur_save_city(cx, cz, zoom, yaw)` | Encodes the city and camera. Returns the number of bytes, or zero on failure. |
| `ur_save_bytes()` | Returns the address of the encoded UTF-8 JSON. Copy the bytes before the next save or load. |
| `ur_load_buffer(length)` | Reserves input space and returns its address, or zero if the size is invalid. Write exactly `length` bytes there. |
| `ur_load_city()` | Reads the reserved input. Returns one on success, republishes the snapshot, and clears undo history. A failed load leaves the city open. |
| `ur_saved_camera()` | Returns the address of four 64-bit floats in `cx, cz, zoom, yaw` order. |
| `ur_save_error()` | Returns the address of the latest save or load error as a NUL-terminated UTF-8 string. |

`bindSaves()` checks the ABI version and handles the byte transfer and
camera for JavaScript hosts.

To compare construction and facility edits against the native simulation from
the Ur root, capture the native test log and pass it to the inspector test.

```sh
source ../strata/scripts/env.sh
forge test --release test/command_test.march > .march/command-native.log
node ../strata/browser/ur/test-inspector.mjs .march/browser-preview/build/core.wasm .march/command-native.log
```

## Inspect WebGPU lighting

[Day](http://127.0.0.1:8765/?compare=day) and
[night](http://127.0.0.1:8765/?compare=night) freeze the traffic fixture
at 09:00 and 20:00, respectively. Both use the desktop orthographic camera
and a 900 × 660 viewport. The browser traces sunlight through the lowest
four voxel layers. It draws terrain and structures through six layers.

With the preview server running and a WebGPU-enabled Chrome debugging port at
9229, capture both views from the Strata root.

```sh
node browser/ur/compare/capture.mjs day
node browser/ur/compare/capture.mjs night
```

The captures are in `browser/.build/ur-comparison/`. The optional native
comparison runner still uses the earlier Ur scene API.

Use `?sun=raster` to select the previous sunlight renderer. On a Chrome
adapter with timestamp queries, run the live scene benchmark in both modes.
It reports GPU submission duration and browser animation-frame cadence.

```sh
node browser/ur/compare/capture.mjs day http://127.0.0.1:9229 'http://127.0.0.1:8765/?gpuTiming=live&sun=raster'
node browser/ur/compare/capture.mjs day http://127.0.0.1:9229 'http://127.0.0.1:8765/?gpuTiming=live'
```
