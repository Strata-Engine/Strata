# Strata

A voxel engine library for [March](https://github.com/march-language/march). Strata
streams a world of 32-cubed chunks around the player, meshes them greedily into
8-byte quads and draws them with a Vulkan renderer whose light is ray traced
against the voxels themselves. Around that core it carries what a voxel game
needs: generation, water that flows, saving as you play, physics and breakable
props, animated figures, entities, path finding, sound that the blocks muffle,
a UI layer and toolkit, input, and particles.

Games supply the blocks and the terrain. Strata names no game concept: there
is no player, no inventory, no loop of its own. The game keeps every value and
calls Strata.

**Version 0.2.0.** See [CHANGELOG.md](CHANGELOG.md). Strata is young and its
API changes as games are built on it.

![A lake at a low sun](docs/light-lake.png)

## Built with Strata: Ur

[Ur](https://github.com/Ch4s3/ur) is a city builder on Strata: found a
harbour on a generated archipelago, lay roads and zones, and run a city
through its weather, traffic and emergencies. It runs natively, and in the
browser through Strata's WebAssembly build:
[play it there](https://ch4s3.github.io/ur/).

![A town in Ur](docs/ur-city.png)

## Contents

- [Getting started](#getting-started): toolchain, system libraries, the gate
- [What is in the repository](#what-is-in-the-repository)
- [Running things](#running-things): the viewer, the match, the examples
- [Using Strata from a game](#using-strata-from-a-game)
- [Features](#features): one paragraph each, with a link to its guide
- [Modules](#modules)
- [Known limits](#known-limits)
- [Further reading](#further-reading)

## Getting started

**March.** Strata builds with March `main` at `3b727461b` (0.10.0 development).
Build March from a git worktree at `~/code/march-main` with `dune build`, or
point `STRATA_MARCH_HOME` at another built checkout. Then, in each shell:

```bash
. scripts/env.sh
```

It puts that build's `march` and `forge` first on the path and sets
`MARCH_HOME` to an empty folder, because forge otherwise prefers the
toolchain `~/.march/current` names. The numbers in `RESULTS.md` up to the
island's were measured with March 0.5.0; those from path finding on, with
`main`.

**System libraries.** The renderer needs Vulkan and GLFW, and the text layer
FreeType and HarfBuzz. On macOS:

```bash
brew install molten-vk vulkan-loader vulkan-headers glfw freetype harfbuzz
```

`glslang` is needed only to rebuild `native/strata_shaders.h` after editing a
shader (`native/build_shaders.sh`).

**The gate.** Before a change lands:

```bash
scripts/verify.sh
```

It runs `forge check`, `forge build --release`, `forge lint --strict` and
`forge test` in the library and in every app and plugin, the C tests, the
headless animation, entity and save checks, the audio goldens, and, with a
GPU, the viewer's save, props, match and devtools checks and the golden
images. It prints PASS or the first failure. `STRATA_NO_GPU=1` skips the
parts that open a window.

## What is in the repository

| Path | What it is |
|---|---|
| `lib/strata/` | the library: every `Strata.*` module |
| `native/` | the C side: the Vulkan renderer and window (`strata_vk.c`), text (`strata_text.c`), audio (`strata_audio.c`), the animation and entity kernels, noise, `.vox` import; shaders |
| `viewer/` | the renderer's test bed: walk a generated island, carve it, flood it, play a match |
| `demo/` | the core run headless, printing what it cost |
| `plugins/strata_tactics` | a tactical grid: turns on a clock, reach and paths, cover and sight, a camera |
| `plugins/strata_kit` | modular voxel machines (mechs) assembled from parts, and their damage |
| `plugins/strata_maps` | bounded procedural battle maps: terrain, water, buildings, ruins, hazards |
| `plugins/strata_tech` | tech trees: a tree from text, study that runs, queues and spreads; needs nothing else |
| `plugins/strata_land` | strategy maps: an island's heights, start places, resources |
| `plugins/strata_tiles` | block textures painted from a pattern, two colours and a seed |
| `plugins/strata_command` | RTS hands: selection, control groups, fronts drawn with the mouse, army formations, a camera |
| `plugins/strata_army` | regiments in the field: formations, nerve, flanks, charges, shots, sieges |
| `plugins/strata_creature` | giant animals with needs, habits that praise and blame shape, skills they learn by doing and by watching, roles, and a leash |
| `plugins/strata_faith` | gods' influence, and villages' faith and belief |
| `plugins/strata_hand` | an animated voxel hand of a god over the land: press and hold to lift, swing to throw, and how thrown things fly, skip and roll |
| `plugins/strata_seats` | holy places: finds a land's peaks, river banks, capes, woods and hollows, and keeps the strength of a seat that lives by the land it stands on |
| `plugins/strata_accord` | what sides think of each other: feelings, offers, alliances, leagues, trade routes and travellers, and characters with aims that are not told |
| `plugins/strata_gesture` | shapes drawn with a mouse, pen or finger, told apart |
| `plugins/strata_weather` | sky, soil and fire: rain, drought and storms from a seed, how wet the ground is, fire that spreads |
| `plugins/strata_works` | walls, ditches and other long works, piece by piece |
| `plugins/strata_plans` | street plans for towns: a grid, a warren of lanes, rings, plazas on an axis, with plots along them |
| `plugins/strata_flora` | bushes, logs, boulders, cactus, palms, bamboo, flowers and ruins as voxel shapes, and where to scatter them |
| `plugins/strata_supply` | food and water for armies on the march: what each regiment carries, where it fills up, and what it is like without |
| `plugins/strata_fauna` | small animals: birds that flock and take fright, fish and dolphins, herds of sheep and cows, and their voxel figures |
| `plugins/strata_towns` | villages that feed, house and build for themselves |
| `browser/` | the WebAssembly build: native/WASM parity tests, a WebGPU terrain sandbox, and a game packager; [Ur](https://github.com/Ch4s3/ur)'s browser build lives in the Ur repo and uses this runtime |
| `animcheck/`, `entcheck/`, `savecheck/`, `soundcheck/` | headless check apps the gate runs |
| `bench/` | micro-benchmarks of single stages |
| `tools/strata-mcp/` | the MCP server an agent uses to drive a running viewer or game |
| `scripts/` | the gate and the check, golden and benchmark scripts |
| `test/` | the library's tests and the golden images and audio |
| `docs/` | designs, plans, ledgers of rulings, and the [feature guides](docs/guide/) |
| `RESULTS.md`, `GAPS.md` | measured costs against their budgets; the March and forge gaps met on the way |

## Running things

```bash
viewer/run.sh                                           # walk a generated island
(cd demo && forge build --release && ./.march/build/release/strata_demo)
plugins/strata_tactics/example/run.sh                   # each plugin's own example
plugins/strata_kit/example/run.sh
STRATA_ARCH=1 plugins/strata_maps/example/run.sh        # a River Town map
```

Every app that opens a window runs with `MARCH_PIN_MAIN=1` (GLFW needs the
main thread on macOS); the `run.sh` scripts set it.

**In the viewer.** W A S D move, the mouse looks, space jumps, F switches
between walking and flying (space and left shift then rise and sink). Left
click blasts a crater, right click builds a sphere; blast the rim of a lake in
the hills and it drains. `L` steps through the light modes, `[` and `]` lower
and raise the sun, `R` rereads the island's settings and regenerates, F1 opens
the settings screen, escape quits. A gamepad works beside them. The viewer's
switches for scripted runs (`STRATA_SCENE`, `STRATA_FRAMES`, `STRATA_SHOT`,
`STRATA_OFFSCREEN`, `STRATA_SCALE`, `STRATA_STORE`, `STRATA_AUDIO` and the
rest) are listed at the top of `viewer/lib/strata_viewer.march`.

**The match.** A small complete game inside the viewer: you against eleven
computer fighters, first to 30 kills, with a bow, fire and blocks to dig and
place. See [the match](docs/guide/match.md).

```bash
MARCH_PIN_MAIN=1 STRATA_SHORE=1 STRATA_COMBAT=1 STRATA_LIGHT=4 ./viewer/.march/build/release/strata_viewer
```

**Golden images.** `scripts/golden.sh` renders the viewer's fixed scenes and
compares them with `test/golden/`; `--update` stores them again (look at each
before committing).

## Using Strata from a game

Add Strata (and any plugin) to the game's `forge.toml`:

```toml
[deps]
strata = { path = "../strata" }
strata_tactics = { path = "../strata/plugins/strata_tactics" }   # optional
```

forge does not build a dependency's C sources (GAPS S11), so a game that
draws lists Strata's native files itself and links their libraries. This is
what the viewer and the plugin examples use, with the paths made relative to
the game:

```toml
[ffi]
sources = ["../strata/native/strata_vk.c", "../strata/native/strata_text.c",
           "../strata/native/strata_audio.c", "../strata/native/strata_noise.c",
           "../strata/native/strata_anim.c", "../strata/native/strata_ent.c",
           "../strata/native/strata_vox.cpp"]
link = ["-I../strata/native", "-Wno-override-module", "-ffp-contract=off", "-fno-exceptions",
        "-I/opt/homebrew/include", "-I../strata/native/sheenbidi/Headers",
        "-I/opt/homebrew/include/freetype2", "-I/opt/homebrew/include/harfbuzz",
        "-L/opt/homebrew/lib", "-lglfw", "-lvulkan", "-lfreetype", "-lharfbuzz",
        "-Wl,-rpath,/opt/homebrew/lib"]
```

A game that uses less lists less. `strata_noise.c` (noise, and the water
search) and `strata_vox.cpp` (`.vox` import) serve the core; a game whose
code reaches `Strata.Fluid`, as `Strata.Sound` does, needs the first.
`strata_audio.c`, `strata_anim.c` and `strata_ent.c` need no library beyond
the system's; only `strata_vk.c` (Vulkan, GLFW) and `strata_text.c`
(FreeType, HarfBuzz) need Homebrew's.

A first world, in a few calls:

```march
-- register blocks
let stone = Strata.Blocks.with_faces(Strata.Blocks.def(), 1, 1, 1)
let (reg, stone_id) = match Strata.Blocks.register(Strata.Blocks.empty(), stone) do
  Ok(p) -> p
  Err(_) -> (Strata.Blocks.empty(), 0)
end

-- a pure terrain function: (chunk key, seed) -> chunk
let gen = Strata.Terrain.gen(fn (k, seed) ->
  if Strata.Coord.ky(k) < 0 do Strata.Chunk.uniform(stone_id) else Strata.Chunk.uniform(0) end)

-- a world at one metre per voxel, streamed around the player
let world = Strata.World.new(reg, gen, 7, 1.0)
let s0 = Strata.Stream.start(world, Strata.Stream.config(6, 3, 8, 4))
let s1 = Strata.Stream.tick(Strata.Stream.set_focus(s0, Cons((0.0, 2.0, 0.0), Nil)))

-- each frame: tick, take finished meshes and unloads (or let Strata.Render.sync do both)
let (s2, meshes) = Strata.Stream.take_meshes(s1)
let (s3, gone) = Strata.Stream.take_unloads(s2)

-- edit: the outcome carries the dirty chunks and a change record
let s4 = Strata.Stream.apply(s3, Strata.Edit.fill_sphere(Strata.Stream.world(s3), 0, 0, 0, 6, 0))
```

Levels of detail and the far field are in [the core guide](docs/guide/streaming.md).
Packaging game elements for other games to share is in
[docs/plugins.md](docs/plugins.md).

## Features

Each feature has a guide with its calls, its frame loop, how the viewer shows
it, and its limits. Its design document, and the ledger of rulings made while
building it, are named at the head of the guide.

**[The core](docs/guide/streaming.md).** A block registry with state
families and models; chunks in uniform, paletted and direct forms; a greedy
mesher; a world of loaded and edited chunks; a stream that builds chunks and
meshes on workers around focus points; edits (boxes, spheres, blasts) whose
outcome names every dirty chunk; raycasts and swept-box collision. Past the
near chunks the world goes on in rings of coarser chunks, to 5 km.

**[World generation](docs/guide/generation.md).** The viewer's island, 2 km
across, built from Strata's parts: a cached atlas of height, erosion,
drainage, rivers, lakes, regions and sites; a 3D density with overhangs and
caves; scree on steep slopes; procedural trees; ruins. Everything is in
metres, so the same seed makes the same island at 1, 0.5 or 0.25 m a voxel.

**[Population](docs/guide/population.md).** What a world holds (plants,
rocks, ruins, props), declared by the game as fields, zones, shapes and
layers, in code or a text file, and placed by the engine as each chunk is
made, the same however the world is cut into chunks.

**[Lighting](docs/guide/lighting.md).** Shadows, dappled shade under
leaves, sky light that darkens under a canopy, mirrored water and ice, and
blocks that glow, all traced on the GPU against the voxels so they follow an
edit on the frame it is drawn. Weather and an ocean whose swell bends round
the land (`Strata.Weather`, `Strata.Waves`) feed the same renderer.

**[Fluids](docs/guide/fluids.md).** Water is a finite amount that moves:
breach a lake and it runs downhill, pools, and carries on to the sea, while
the lake drops as one level sheet. The sea floods any hole dug in it. Bodies
float and swim; the view underwater fades into the water's colour.

**[Saving](docs/guide/saving.md).** A world kept in a folder and saved as it
is played, with no pause: changed regions are written by workers seconds
after they settle, each file whole or not at all. The store also keeps the
game's own bytes for the world, each region and each player.

**[Shapes](docs/guide/shapes.md).** Voxel objects that are not terrain: a
prop standing on the ground and a loose physics body are one thing in two
modes. Carve a tree and what the ground no longer holds falls as a rigid body,
which can break again (`Strata.Physics`, `Strata.Fracture`).

**[Animation](docs/guide/animation.md).** Jointed voxel figures described in
code (parts, sockets, legs), animated by clips with layers, masks, foot
placement, aiming and springs, posed by a C kernel, and drawn and traced by
the renderer.

**[Entities](docs/guide/entities.md).** Tens of thousands of players,
creatures and bullets kept as rows in C columns, with kinds described as
data, movers, lifetimes, routes, touches, and cheap rules for those out of
sight.

**[Finding the way](docs/guide/navigation.md).** Where a walker can stand
and how it gets from one place to another, read from the world as it is, so
an edit is seen by the next search; steering for movers.

**[Sound](docs/guide/sound.md).** A mixer on its own thread, patches built
from fixed pieces, placed sound panned on speakers or rendered binaurally on
headphones. The blocks muffle and dull sound, the space around the listener
sets the echo, and falling water is heard with no work from the game.

**[Interface, text and input](docs/guide/interface.md).** A 2D layer drawn
over the frame; shaped, bidirectional text from TrueType fonts; a toolkit of
layouts and widgets driven by pointer, keys and pad; input as a game's named
actions bound to keys, mouse and gamepad.

**[Particles](docs/guide/particles.md).** Effects described as data and
flown entirely on the GPU, so a particle costs the CPU nothing after it is
born; they can bounce, rest or die on the solid voxels.

**City and map tools.** Roads fitted to the ground and bridged over gaps,
lots cut between them, a building grammar from a lot and a style to voxels,
ground levelling (`Strata.Roads`, `Strata.Lots`, `Strata.Building`,
`Strata.Heights`). `strata_maps` builds bounded battle maps on them.

**[Plugins](docs/plugins.md).** A shape for packaging a game element (a
tactical grid, a mech builder, a map generator) as a forge package other games
use: setup, update, overlay, gui. The game keeps each plugin's state and
applies the requests it makes.

**[Devtools](docs/guide/devtools.md).** An MCP server (`tools/strata-mcp`)
through which an agent launches the viewer or a game hidden, and looks,
moves, edits, measures and holds time while it runs. The repository's
`.mcp.json` registers it as `strata`.

**[The browser](browser/README.md).** The core compiles to WebAssembly and
meshes bit for bit as it does natively; a WebGPU sandbox draws it, and a
packager builds a static site for a game.

## Modules

| Module | Holds |
|---|---|
| `Strata.Coord` | chunk, local and world coordinates; chunk keys; voxel scale |
| `Strata.Blocks` | the block registry: definitions, state families, models |
| `Strata.Chunk` | 32-cubed chunks in uniform, paletted and direct forms |
| `Strata.Store` | the persistent chunk map |
| `Strata.Quad` | the packed 8-byte quad and instance formats |
| `Strata.Occupancy` | one-bit-per-voxel solid masks |
| `Strata.Mesh` | the greedy mesher |
| `Strata.Model` | a model block's drawing geometry |
| `Strata.Terrain` | the generator contract; a generator's stamps (its structure layer) and its props |
| `Strata.World` | loaded chunks, the edited-chunk cache, queued edits |
| `Strata.Edit` | single, list, box and sphere edits; blasts; `unsupported`: what an edit left hanging (plants over dug ground) |
| `Strata.Stream` | loading around focus points; task-built chunks and meshes |
| `Strata.Query` | raycast and swept box collision |
| `Strata.Slots`, `Strata.Render` | renderer slot bookkeeping; keeping the renderer in step with a stream |
| `Strata.Atlas` | the per-seed coarse map: height, erosion, drainage, rivers, lakes, regions, sites; cached on disk |
| `Strata.Erosion`, `Strata.Flood`, `Strata.Thermal` | stream-power erosion; priority flood; scree on slopes too steep to stand |
| `Strata.Lattice`, `Strata.Surface` | a chunk's density sampled coarsely and filled in; depth under the open surface |
| `Strata.Seed` | derived seeds and per-cell streams from one world seed |
| `Strata.Feature` | scattering features by hashed cells: the same placements however an area is cut |
| `Strata.Trees`, `Strata.Corals` | procedural trees and corals baked into templates |
| `Strata.Template`, `Strata.Ffi.Vox` | voxel templates (holes, probabilities, turns) blitted into chunks; MagicaVoxel `.vox` import (`native/strata_vox.cpp`, link with `-fno-exceptions`) |
| `Strata.Vox`, `Strata.Character` | reading MagicaVoxel files; a rig and a size from a `.vox` character file |
| `Strata.Population` | a population's declarations (fields, zones, shapes, layers), `freeze`, `fit_all`, read accessors |
| `Strata.Populate` | a frozen population run over a Ground: fields, `adapt`, `place_with`, instances |
| `Strata.PopulationFile` | a population read from a text file |
| `Strata.Heights`, `Strata.Roads`, `Strata.Lots`, `Strata.Building` | column heights and ground levelling; roads; lots between roads; the building grammar |
| `Strata.Seabed`, `Strata.Waves`, `Strata.Weather` | a sea floor to reshape; swell refraction round land; the sky a frame is drawn in |
| `Strata.Fluid` | finite fluids: fall, run to a drop, stay level, sink, rest |
| `Strata.Falls` | spray where still water (a generated river) steps down: found on a worker, thrown each frame |
| `Strata.Save` | a world kept in a folder as it is played: dirty regions written by workers, the header, player records, the game's sections; loading, flush and close |
| `Strata.Savefile` | the encoding of every save file: framed, checksummed, decoded without a panic |
| `Strata.Pack` | a game's own state (a tree of numbers, words, lists and arrays) as one checked file |
| `Strata.Regions` | a store's region files as the stream's generation workers read them |
| `Strata.Shape` | one voxel object that is not terrain: grid, voxel size, pose, mode; a ray through it, a carve, what the ground still holds, its bytes, its meshes |
| `Strata.Shapes` | the standing shapes of a world: prototypes, each chunk's props stood, rays, carving, the memory of what was carved and its bytes |
| `Strata.Body`, `Strata.Physics`, `Strata.Fracture`, `Strata.Support`, `Strata.Sim` | a grid of blocks and its mass; rigid bodies (a dynamic shape); breaking; what an edit leaves unsupported; stream, fluid and physics stepped together |
| `Strata.Contact` | the per-voxel and per-contact work of a physics step |
| `Strata.Rig`, `Strata.Clip` | a jointed figure's description and part meshes; its animations |
| `Strata.Anim`, `Strata.Ffi.Anim` | figures posed by the C kernel in `native/strata_anim.h` |
| `Strata.Entities`, `Strata.Ffi.Ent` | entity kinds, and entities kept as rows by the C kernel in `native/strata_ent.h` |
| `Strata.Nav` | where a walker stands; A* paths over the voxels, nearest-by-test, straight lines, corners |
| `Strata.Steer` | directions over the ground for a mover: seek, flee, arrive, keep apart, blend, turn |
| `Strata.Ballistics` | thrown and shot things: aim within a spread, lead a moving target, drag in air and water, where a step enters something, a bounce off a face |
| `Strata.Sound`, `Strata.Acoustics`, `Strata.Emitters` | what a game hears; what the blocks do to sound; fluids heard as steady sources |
| `Strata.Ui`, `Strata.Text` | the 2D layer; fonts and laid-out text |
| `Strata.Gui`, `Strata.GuiDraw` | the interface toolkit: rows, columns, sizes, anchors; widgets; hover, capture, focus by key and pad, scrolling, typing; theme as data; painting into `Strata.Ui` |
| `Strata.Controls` | immediate-mode controls: a slider, a text field, and typed input applied to a string |
| `Strata.Input` | a game's named actions bound as data to keys, mouse buttons and a gamepad: held, pressed, released, value; dead zones |
| `Strata.Particles` | particle effects as data, emitters, the bursts a frame hands the renderer |
| `Strata.Overlay` | what a game draws over the world and cuts away this frame |
| `Strata.Plugin` | the shared types of a plugin |
| `Strata.Devtools` | the request folder an agent drives a running app through |
| `Strata.Ffi.Vk` | window, raw input (keys, mouse, gamepads, typed characters) and the Vulkan renderer |
| `Strata.Ffi.Text`, `Strata.Ffi.Audio`, `Strata.Ffi.Noise` | the bindings of `native/strata_text.c`, `strata_audio.c` and `strata_noise.c` |
| `Strata.Ffi.Footprints` | frozen vehicle footprints a worker can query while the main thread draws |
| `Strata.Math.*`, `Strata.Noise`, `Strata.Tree` | vectors, matrices, noise, a persistent tree |
| `Strata.Size` | a count known not to be negative, for native array lengths |

## Known limits

The full list, with numbers, is in [docs/guide/limits.md](docs/guide/limits.md)
and each guide's own limits. The ones a game meets first:

- Strata needs March `main`; forge does not build a dependency's C sources,
  so a game lists them (above).
- The lighting reaches only as far as the loaded chunks, with one bounce; the
  far field is lit without rays unless a game asks for
  `Strata.Render.set_far_light`.
- Water has no pressure unless a game turns it on, and moves only in loaded
  chunks; a game can hold up to 256 more for it.
- A store survives the game crashing, not the machine losing power (GAPS S49).
- Generating an island chunk costs about 3.7 ms of CPU against a 1 ms target,
  and entering a new chunk spends 5 to 7 ms in `Strata.Stream.set_focus`.
- Development is on macOS with MoltenVK; there is no separate upload path for
  discrete GPUs.

## Further reading

- [docs/guide/](docs/guide/): the feature guides linked above.
- `docs/2026-11-10-strata-design.md`: the engine's design; each feature's
  design and plan are the other dated files in `docs/`.
- `docs/*-ledger.md`: every ruling made while building a feature.
- [RESULTS.md](RESULTS.md): what each part costs, against its budget.
- [GAPS.md](GAPS.md): March and forge gaps met on the way, and how each is
  worked round.
- [docs/plugins.md](docs/plugins.md): writing and using a plugin.
