# Results

Measured on an Apple M3 Max, macOS 26.6.1, March main `1a4251bc8` (0.7.0),
release builds. Times use the millisecond wall clock, so a per-chunk figure
is a total divided by a count; "worst" is the slowest single chunk in whole
milliseconds.

## The headless demo (`demo/`, seed 7)

| | Run A: 1 m voxels, radius 6 x 3 | Run B: 10 cm voxels, radius 3 x 2 |
|---|---|---|
| chunks loaded | 1274 | 245 |
| uniform / paletted / direct | 1038 / 236 / 0 | 178 / 67 / 0 |
| voxel storage | 8040 KB, 6462 bytes a chunk | 2280 KB, 9532 bytes a chunk |
| terrain, a chunk | 0.29 ms (worst 5) | 0.35 ms (worst 1) |
| mesh, a chunk, all meshable chunks | 1.42 ms over 660 (worst 14) | 2.23 ms over 75 (worst 6) |
| mesh, a chunk, chunks that draw something | 4.1 ms over 156 | 3.89 ms over 35 |
| quads / instances | 89 222 / 8 950 | 15 529 / 1 317 |
| mesh bytes | 766 KB, 8 bytes each | 131 KB, 8 bytes each |
| single block edit, until its meshes are back | 7 ms, 4 chunks | - |
| sphere edit, until its meshes are back | 8 ms, radius 12, 4 chunks | 14 ms, radius 20, 8 chunks |
| edited chunks in the cache | 0 (all still loaded) | 0 |
| world hash | 84790968213238 | 15643685159536 |

Run A streams a 256 m walk in 64 steps (about 1.2 s in all). Both world
hashes are identical across two executions. `docs/demo-surface.png` is the
top-down picture run A writes: terrain, ponds, plants, lamps, and the
crater the sphere edit leaves.

A flat byte array would be 32 768 bytes a chunk; uniform chunks bring the
average to a fifth of that at metre scale.

## The viewer (`viewer/`, radius 10 x 3, streamed)

| | |
|---|---|
| chunks streamed at startup | 3087 (101 million voxels) in 1.27 s, generation and meshing on tasks |
| quads on the GPU | 361 819 in 2.8 MB |
| drawn after culling, opening view | 117 chunks, 94 392 quads |
| frame rate | 118-120 fps, the display's vsync cap |

`docs/streamed-world.png` is that opening view, with one sphere carved by
a scripted click. The frame rate is capped by presentation, so it says
only that the frame fits in 8.3 ms with room to spare; an uncapped figure
needs a present mode the first slice does not offer.

## Against cube_forge

The design asks for a comparison on equal voxel volume against the most
recent cube_forge entry whose mesher shades corners. That entry is
"Light is sampled per fragment from a 3D texture now" in cube_forge's
`RESULTS.md`: 377 ms to mesh all 144 chunks of 16 x 256 x 16, giving
334 878 vertices. One such chunk is 65 536 voxels, two Strata chunks.

| per 65 536 voxels of world | cube_forge | Strata |
|---|---|---|
| mesh time | 2.6 ms | 2.8 ms (two chunks at 1.42 ms) |
| mesh memory, per quad | 240 bytes (6 vertices of 10 floats) | 8 bytes |
| voxel memory | 65 536 bytes | 12 924 bytes (run A average) |

Two things make the time row inexact, and they pull in opposite
directions. cube_forge's figure is wall time for a parallel pass over
several scheduler threads; Strata's is one thread. And cube_forge's mesher
in that entry no longer carries corner shading in its merge key (light
moved to the fragment shader), while Strata's does. On this evidence
Strata is not faster at meshing per voxel; it is at rough parity on one
thread. The gains are in memory: thirty times less per quad, five times
less per stored voxel.

Single-edit latency is 7 ms, under the 16.7 ms frame the design names as
the point where sub-chunk dirty regions would be needed. They are not
built.

## Where the mesher's time goes

A chunk that draws something costs about 4 ms; a non-uniform chunk that
ends up with nothing to draw about 0.5 ms, which is the fixed cost of the
padded 34-cubed grid. Two changes got there from 5.25 ms and 1.5 ms: the
centre of the padded grid is copied straight from the chunk instead of
through the neighbourhood lookup, and per-layer tallies skip any slice
that has no cube block or looks into a fully solid layer. What remains is
the mask build for live slices and two whole-chunk passes (occupancy and
instances) that could read the padded grid instead.

# Renderer plan

## Baseline before the renderer work (Task 1)

Scene 1 (overview), radius 10 x 3, 2560 x 1600, immediate present mode
requested, CPU frustum culling and one draw per chunk layer:

| | |
|---|---|
| frame rate | 120 fps: still capped by the display |
| draw calls | 242 |
| chunks / quads drawn | 117 / 94 389 |
| GPU time, by timestamp query | 0.5 to 1.1 ms |
| time inside `frame` | 6 to 7 ms, almost all of it blocked in submit |

MoltenVK accepts the immediate present mode and the swapchain reports it,
but the frame still paces to the display: the block moves from the fence
wait into `vkQueueSubmit`, where the driver takes the next drawable. Three
MoltenVK settings were tried and none lifts it. Timestamp queries do work,
so GPU time is real. An uncapped CPU figure needs a frame that never
touches the swapchain; Task 2 adds an offscreen mode for that.

## Two frames in flight and an offscreen timing mode (Task 2)

Uploads and frees no longer wait for the GPU: a released range is held two
frames and then reused. With `STRATA_OFFSCREEN=1` a frame renders to an
image the size of the window and is never presented, so nothing paces it.

Scene 1, radius 10 x 3, 2560 x 1600, offscreen, still CPU culling and one
draw per chunk layer:

| | |
|---|---|
| frame rate | about 3000 fps |
| CPU time in the shim | 0.08 to 0.09 ms |
| GPU time, by timestamp query | 0.2 to 0.3 ms |
| draw calls | 242 |

So at this scene size the old path is nowhere near a limit; the GPU-driven
path that follows is about scaling to many more chunks, not about this
number. With the quad buffer cut to 20 000 quads the same scene refuses
232 uploads and carries on without a crash.

## The chunk table, compute culling, indirect draws (Task 3)

Compute shaders and multi-draw indirect both work on MoltenVK. The open
question was what a command that draws nothing costs. Measured offscreen
on scene 1 with a FIXED command list (one command per slot per range,
zero count when culled) and extra empty commands appended to each of the
three indirect calls:

| extra empty commands per call | frame rate | CPU in the shim | GPU |
|---|---|---|---|
| 0 (9 261 commands in all) | 1 480 fps | 0.46 ms | 0.49 ms |
| 10 000 | 345 fps | 2.87 ms | 1.7 ms |
| 50 000 | 78 fps | 12.9 ms | 6.9 ms |

That is about 84 ns of CPU and 43 ns of GPU per command, drawn or not:
MoltenVK replays a multi-draw as one Metal draw per command. The design's
rule was to compact if 50 000 empty commands cost more than 0.5 ms; they
cost 12.5 ms. So the list is COMPACTED: the compute pass packs visible
commands to the front through an atomic counter and records which slot
each belongs to, the CPU zero-fills the length it is about to submit, and
it reads the counters back to choose the next length (what was seen, plus
a quarter, plus 256). With two frames in flight the count it reads is two
frames old, not one as the design sketched; if a pass overflows its
allowance the next submit covers every slot, so nothing stays missing
beyond two frames.

Scene 1 offscreen with the compacted list: 1 950 fps, 0.28 to 0.31 ms of
CPU in the shim, 3 draw calls. Most of that CPU is the translucent range,
which is still one command per slot (3 087 of them) until Task 6 gives it
its own short sorted list.

## Translucent order (Task 6)

Two see-through walls in different chunks, red glass and water, looked at
from each side: before, the wall drawn last was whichever had the higher
slot, so from one side the far wall tinted the near one. Now the shim keeps
a list of the slots that hold translucent quads, tests and sorts just that
list far to near each frame, and writes its commands itself, into a region
of the command buffer each frame in flight owns.

| | |
|---|---|
| chunks with translucent quads in view, scene 1 | 18 |
| time to test, sort and write them | 4 microseconds |
| CPU in the shim, scene 1 offscreen | 0.10 ms (was 0.28 with one translucent command per slot) |
| frame rate, scene 1 offscreen | about 2 240 fps |

Translucent quads also draw from both sides now, so a water surface is
visible from underneath. Quads inside one chunk are still unsorted.

## The renderer plan, measured (Task 10)

Scene 1 (overview), radius 10 x 3, 2560 x 1600, release build, M3 Max.

| | |
|---|---|
| chunks streamed at startup | 3087 in 0.89 s |
| quads on the GPU | 397 265 in 3.1 MB (plus cross instances and loose quads) |
| draw calls a frame | 5: opaque, cutout, crosses, models, translucent |
| drawn after culling | 117 chunks, 112 291 quads |
| frame rate, offscreen | about 2 000 fps |
| CPU in the shim | 0.17 ms |
| CPU in March (tick and sync, nothing arriving) | 0.01 ms |
| GPU time, by timestamp query | 0.43 ms |
| translucent chunks ordered | 18 in 5 microseconds |

The driver gives timestamp queries, so GPU time is measured, not inferred.
"Vsync off" could not be measured as planned: MoltenVK paces presentation
to the display even in the immediate mode, so uncapped figures are taken
offscreen, where a frame is rendered and never presented.

### The soak run

`scripts/soak.sh`: 3000 frames round a 150 m circuit at 36 m/s with vsync
on, a sphere carved every 100 frames.

    soak: frames=3000 worst_ms=14.41 mean_ms=8.34 refused=0 waiting=0 slots=2200 live_quads=496835 loaded=3381

No frame over 16.7 ms across four runs (worst 14.4 to 16.3 ms). It did not
start there. The first run's worst frame was 25.8 ms, 21 ms of it in March,
and three changes to `Strata.Stream` followed:

- the wanted-and-missing queue is built in one pass over the box instead
  of one pass per distance ring, and the mesh to-do list is looked at once
  per chunk instead of once per mention (an arriving chunk mentions 27);
- a generated chunk's hash is computed by the worker that generated it,
  not on the caller's thread when it is inserted;
- tasks are collected two ticks after they start, not one. A hard chunk
  takes 14 ms or more to mesh, and waiting for it after one frame was the
  dropped frame.

What remains: the frame in which the camera crosses into a new chunk
spends 5 to 7 ms in March rebuilding the queue and unloading the far slab.
It fits in a frame at 120 Hz with little to spare, it is work proportional
to the loaded chunks, and it will grow with the far field. The far-field
plan has to make it incremental.

With a quad buffer smaller than the scene (`scripts/soak.sh 200000`) the
run finishes cleanly with 359 meshes still waiting, as it must; each
waiting mesh is retried every frame, which is wasteful and is noted for
later.

### Against the design's targets

| target | result |
|---|---|
| draw calls per frame constant | met: 5 |
| flying at 40 m/s, vsync on, no frame over 16.7 ms | met at radius 10: worst 14.4 to 16.3 ms |
| CPU in the shim under 0.5 ms | met at 3087 chunks: 0.17 ms. The 8400-chunk scene is the far-field plan's |
| 240 fps standing still at the 5 km view | not yet measurable: no 5 km view. About 2 000 fps offscreen at radius 10 |
| GPU memory for quads under 64 MB at the 5 km view | not yet measurable. 4 MB at radius 10 |

### After the review

The review's fixes (a copy of the uniform block and chunk table per frame
in flight, whole-chunk uploads, the model lighting fix) left the numbers
where they were: scene 1 offscreen about 1 970 fps with 0.17 ms in the
shim, and the soak at

    soak: frames=3000 worst_ms=14.47 mean_ms=8.33 refused=0 waiting=0 slots=2200 live_quads=496835 leaked=0 loaded=3381

# Lighting plan

## The deferred passes, shading unchanged (Task 1)

The renderer now draws in three passes: geometry into screen-sized buffers,
a full-screen light pass, and a final pass that puts the lit image on
screen and draws translucent surfaces over it. In light mode 0 the light
pass computes exactly the old shading, and all 13 golden scenes match the
stored images to within one level in 255.

Scene 1 offscreen: about 1 500 fps, 0.60 ms of GPU (was 0.44 forward) and
0.21 ms of CPU in the shim.

## Task 2: the light volume

One byte per voxel for every chunk the stream holds, a coarse copy at one
eighth the resolution, and a per-chunk owner table. Sized from the stream's
radii: (2 rh + 3) x (2 rv + 3) x (2 rh + 3) chunks.

| stream radius | volume | memory |
|---|---|---|
| 6 x 3 | 15 x 9 x 15 chunks | 66 MB |
| 8 x 3 | 19 x 9 x 19 chunks | 106 MB |
| 10 x 3 (viewer default) | 23 x 9 x 23 chunks | 156 MB |

The design's 128 MB target is missed at the viewer's default radius; it is
met at radius 8. A frame copies at most 128 chunks into the volume; the rest
wait for the next frame. The soak with the volume in place: worst frame
16.6 ms, mean 8.3 ms, nothing refused or leaked. Golden scenes `volume` and
`volume-walk` draw the volume's classes over the overview and after a walk
(wrap addressing): the terrain's shape, no holes, no wrapped copies.

## Task 4: sun shadows (light mode 2)

2560 x 1600, offscreen, the overview at stream radius 10.

| | GPU time |
|---|---|
| mode 1, no rays | 0.66 ms |
| mode 2, sun at 55 degrees | 1.74 ms |
| mode 2, sun at 15 degrees | 2.60 ms |

The 2 ms target is met with a high sun and missed by 0.6 ms with a low one,
where rays skim the ground for longer. What got it there, from 10.4 ms:
empty chunks are crossed whole (the owner table marks them), the walk no
longer wraps coordinates at every step, and a pixel whose memory has settled
takes a new sample one frame in four, in 8-pixel blocks (a finer pattern
saved nothing: the GPU shades neighbouring pixels together).

An edit: the slab's shadow is at full darkness on the first frame the slab is
drawn, and gone on the first frame it is not (goldens `shadow-placed`,
`shadow-removed`, shot four frames after the edit). Stillness: frames 118 and
119 of the forest differ by more than 4 in 0.0017% of pixels (limit 0.05%).

## Task 5: sun highlight and reflections (light mode 3)

2560 x 1600, offscreen, stream radius 10.

| scene | GPU time |
|---|---|
| overview, sun 30 | 2.61 ms |
| high ground (snow and ice), sun 30 | 1.72 ms |
| lake filling half the screen, sun 12 | 7.0 ms |

Water is the expensive case: every water pixel traces a sun ray and a mirror
ray every frame, with no memory between frames. Two changes to the ray walk
made along the way also brought mode 2 down to 1.43 ms (sun 55) and 1.96 ms
(sun 15), inside its 2 ms target: a coarse cell and a chunk now record how
high their contents reach, and a rising ray above that crosses them whole.

## Task 6: sky light, emission and one bounce (light mode 4, the default)

2560 x 1600, offscreen, stream radius 10, two sky rays a pixel a sample.

| scene | GPU time | frame rate |
|---|---|---|
| overview, sun 35 | 4.3 ms | about 230 fps |
| forest floor | 4.0 ms | |
| high ground, snow and ice | 3.4 ms | |
| lantern at dusk | 4.2 ms | |
| lake filling half the screen, sun 12 | 9.7 ms | about 100 fps |

The 6 ms target is met everywhere except with a lake filling the view, where
the 120 fps target is missed too. The cost there is the water itself: each
water pixel traces a sun ray and a mirror ray every frame, in the final pass,
which a half-resolution light pass would not touch. So the light pass stays
at full resolution, and `Strata.Render.set_quality(sky_rays, reflections)`
is the lever: without mirror rays the lake costs about 7 ms.

Stillness (frames 118 and 119, share of pixels differing by more than 4,
limit 0.05%): shadows only 0.0017%; everything on, daylight forest 0.0325%;
lantern light at dusk 0.68% after two seconds and 0.07% after ten. Light from
a small lamp is found by few rays, so it takes longer to settle than the
one-second target.

## Task 7: lighting, measured against its targets

The overview offscreen at 2560 x 1600, stream radius 10, by light mode:

| mode | what it adds | GPU | shim CPU | frame rate |
|---|---|---|---|---|
| 0 | the old flat shading | 0.65 ms | 0.25 ms | 1333 fps |
| 1 | sky and sun, no rays | 0.68 ms | 0.23 ms | 1338 fps |
| 2 | sun shadows | 1.64 ms | 0.49 ms | 614 fps |
| 3 | highlight and reflections | 1.77 ms | 0.42 ms | 533 fps |
| 4 | sky light, emission, one bounce | 4.13 ms | 0.50 ms | 232 fps |

| target | result | |
|---|---|---|
| GPU, sun shadows only: 2 ms | 1.4 to 2.0 ms | met |
| GPU, everything on: 6 ms | 3.4 to 4.6 ms; 9.7 ms with a lake filling the view | met, except the lake |
| frame rate, everything on: 120 fps | 232 fps; about 100 fps with a lake filling the view | met, except the lake |
| lighting follows an edit: 2 frames | the frame the edit is drawn | met |
| light volume memory: 128 MB | 156 MB at radius 10 x 3, 106 MB at 8 x 3 | missed at the default radius |
| settles within 1 second | daylight yes; lantern light at dusk takes about ten | missed for small lamps |

Causes of the misses: the lake is each water pixel tracing two rays every
frame with no memory between frames; the volume covers the whole stream box
at a byte a voxel; a small lamp is found by few of a pixel's rays.

The soak (`scripts/soak.sh`, light mode 4): nothing refused, nothing waiting,
nothing leaked. Its 20 ms worst-frame limit could not be judged in this run:
the machine was under a load average of 35 from other work, and the run with
lighting off (26 ms) was as slow as the run with it on (25 to 33 ms). The
last quiet run, with the light volume in place, was 16.6 ms.

Screenshots: `docs/light-lake.png`, `docs/light-shore.png`,
`docs/light-snow.png`, `docs/light-forest.png`, `docs/light-lantern.png`.

# Fluid plan

## Tasks 4 and 5: a lake drains in the viewer

The test lake (seed 7): radius 22, 7 deep, 10 280 voxels, its bed 12 voxels
above the ground outside its rim. Breached at frame 30 by a channel of carve
spheres through the rim down to its bed. Ten fluid steps a second, each
worked out on a worker and applied six frames later.

| | target | result | |
|---|---|---|---|
| CPU per fluid step at the cap | 2 ms | about 5 microseconds a cell on a worker: 4 ms at 800 active cells, about 20 ms at the cap | missed |
| what a step costs the frame | (none set) | 0.2 to 0.5 ms | |
| lake empty | 2 minutes | 5.5 minutes | missed |
| what is left | under 2%, no cell over an eighth | 3.1%, a film of a few eighths on the bed | missed |
| at rest after the last change | 5 seconds | no active cells from the step after the last move | met |
| water conserved | exactly | exactly (property tests) | met |

Why the drain is slow: water leaves only over the lip of the outlet, a few
cells wide, at up to eight eighths a cell a step. The rest of the lake stays
level and feeds the lip by evening out. An earlier rule let every surface
cell within reach send its water straight to the outlet; it drained no
faster (the lip was still the limit) and tore holes in the surface.

Why a film is left: a cell evens out only with cells two or more eighths
lower, so a wet bed keeps up to an eighth or two a cell, and a single eighth
never moves on flat ground.

The lake used is 10 000 voxels, not the planned 20 000: of the lakes near the
origin for seed 7 it is the largest whose bed is above the ground outside,
so that a breach can drain it at all.

## Task 6: spray

A ring of 65 536 particles, ten floats each, flown by the clock in the
vertex shader; one draw (two where the ring wraps), only when any are live.

| | GPU time | frame rate |
|---|---|---|
| overview, everything lit, no particles | 5.87 ms | 165 fps |
| the same with the ring full (65 536 live) | 6.17 ms | 156 fps |

Measured with the machine under a load average of 29, so both rows are slow;
the difference, 0.3 ms for a full ring, is what the particles cost. The
target (50 000 live at 120 fps or better) is met.

## Task 7: fluids, measured against their targets

| target | result | |
|---|---|---|
| CPU per fluid step at the cap: 2 ms | about 5 microseconds a cell on a worker, so about 20 ms at the cap of 4096 (extrapolated: the test lake never passed 1500 cells) | missed |
| what a step costs the frame | 0.2 to 0.7 ms presenting; up to 3.5 ms offscreen, where six frames are shorter than the worker's step and the frame waits for it | no target was set for this |
| active cells a step (cap): 4096 | never reached by the test lake (about 1500 at most) | not exercised |
| worst frame while a lake drains: 16.7 ms | 15.9 ms (soak, offscreen, 3000 frames, everything lit) | met |
| lake empty: 2 minutes | 5.5 minutes for 10 280 voxels | missed |
| what is left: under 2%, no cell over an eighth | 3.1%, a film on the bed | missed |
| at rest: within 5 seconds of the last change | on the next step | met |
| water conserved | exactly, in every property test; the soak's lake only ever falls | met |
| 50 000 live particles at 120 fps | a full ring of 65 536 costs 0.3 ms of GPU time | met |

What moving water costs the lighting, offscreen at 2560 x 1378 (the display
this was run on is smaller than the 2560 x 1600 used before):

| view | GPU, water at rest | GPU, lake draining |
|---|---|---|
| over the lake | 6.7 ms | 9.2 ms |
| the valley below, waterfall in view | 3.3 ms | 8.2 ms |

Each fluid step is an edit, and an edit makes nearby pixels sample every
frame instead of one in four until they settle; with water moving ten times
a second they never do. This is the largest cost fluids add.

The soak now circles the test lake, breaches it at frame 300, and runs
offscreen by default: presenting to a display that is asleep or hidden,
MoltenVK holds a frame for a whole second.

Found on the way (GAPS S15): passing the shared block registry into the
mesher's per-face function made meshing seven times slower. The soak caught
it; chunk streaming is back to 0.27 s for 1183 chunks.

## After the review

The step target was first reported as met against the wrong measure. The
design's target is the CPU a step takes; moving the step to a worker made it
cheap for the frame, not cheap. Near the cap the frame would wait for the
worker, which is the hitch the design names. The fix is a cheaper step, and
that is a rewrite of how the step keeps its cells; it is not done.

The review found two faults in the rules, both fixed: a cell whose landing
place was taken by another fell out of the active set with its water still
in the air, and an edit made while a worker step ran was forgotten when it
touched a cell that was already active.

# Audio plan

Measured on the same M3 Max, release builds. Every run was made while other
sessions kept the machine busy (load averages 24 to 39); the plan trusts a
timing only under 8, so the figures that depend on load are marked not
judged. Nothing here played sound aloud: renders are in game time to WAV
files, and timed runs use miniaudio's null device, which is paced like a
real one.

| target | result | |
|---|---|---|
| `update` to a played sound's first sample in the device's buffer: 20 ms | 11.9 to 19.7 ms on the null device (two 256-frame buffers queued); with three it was 24 to 26 ms, so two are used | met, on the null device; a real device adds its own output latency |
| voices mixed / tracked: 64 / 1024 | 64 / 1024, the quietest at the listener (times priority) virtual; past 1024 the quietest goes and is counted | met |
| mixing thread, 64 rich voices, third-order bus, binaural: 10% of a core | 6.6% (C bench, before the reverb); 8.9% with the reverb, against 8.0% without it in the same busy minute | met, not judged |
| main thread a frame, all of `Strata.Sound`: 0.2 ms | 0.05 to 0.06 ms in 60- and 120-frame soaks; 6.8 ms worst in a 3000-frame soak at load 33 | met when quiet, not judged under load |
| acoustics update, 64 voices x 5 walks plus 64 listener rays: 2 ms on a worker | 0.4 ms in soundcheck's walled world; 1.1 to 1.6 ms on the viewer's terrain | met |
| occlusion follows a move or an edit: 250 ms | within 15 frames of 1/60 s (test "a wall built between listener and sound muffles it within 250 ms") | met |
| C mixer memory, without recordings: 16 MB | 1.8 MB (1024 voices of 968 bytes, 2047 patches, the bus, the reverb's lines) | met |
| decoded recordings: 64 MB, refused past it and counted | as designed; soundcheck's budget scene refuses a 2.3 MB file at 1 MB and counts it | met |
| underruns over a soak with a 100 ms main-thread stall every 600 frames: 0 | 0 in the stalled run; 8 in the 3000-frame run at load 33, whose frames without sound already took 54 ms | met for stalls; not judged under load |
| output peak: never over -1 dBFS | the limiter test: 20 voices of full noise peak at -1.0 dBFS | met |
| added to the soak's worst frame: under 0.5 ms | 54.1 ms without sound, 46.3 ms with it, at load 36 | not judged |

What the soundcheck scenes show, by fingerprint (no listening needed):

| scene | what is measured | |
|---|---|---|
| recording | the tone rendered to a file, loaded back and played, matches the tone within 1.5 dB a band | as designed |
| wall | pink noise passing behind 2 m of stone falls from about -70 to -115 dB and comes back | |
| cave / field | the same strikes: the cave's tail is 25 dB above the field's (-56.7 against -82.2 dB) | the gate asks 10 |
| falls-4 / 12 / 24 | louder (-21.9, -16.3, -10.9 dB) and brighter (4 kHz over 500 Hz: -23.5, -22.1, -19.4 dB) the further the water falls | |
| reverb | an impulse into spaces asked to ring 0.5, 2.0 and 4.0 s decays in 0.51, 2.02 and 4.01 s | C test |

Not listened to yet by the owner: every stored fingerprint was stored from a
render nobody had heard. `scripts/audio_golden.sh --update` writes the WAVs
to listen to.

Headphones use the MIT KEMAR measurements (Gardner and Martin, 1994: 368
directions, compact set), each of 512 virtual speakers taking the nearest,
resampled to 48 kHz and diffuse-field equalised: a diffuse field keeps its
power within 0.65 dB. A source behind sounds duller than one in front by
10.4 dB in the 4 to 8 kHz octave, against 1 to 4 dB from the spherical-head
model used before.

Headphones use filters from a computed spherical head (Woodworth's delay,
Brown and Duda's shadow, a pinna notch that rises with elevation, a lift in
front and a dulling behind), diffuse-field equalised. Measured ears (MIT's
KEMAR set) would place sound more convincingly; fetching them waits for the
owner's yes.

# Light and water together

A pass over how the two behave side by side, after both were built. Scenes
were made to show each question, looked at, and the faults fixed.

| question | found | done |
|---|---|---|
| Does partly full water reflect? | No. Its mirror ray began inside its own voxel, which the light volume holds as full, and stopped there: flat blue instead of a reflection. | Fixed: a mirror ray leaving water passes see-through voxels in the water's own layer and the one above. Golden `water-reflects`. |
| Does a draining surface stay even under light? | No. Cells dropped by up to six eighths in a step and showed as pits with walls. Two causes: a cell evening out could give to four far cells at once, and water under water poured all it had into a shallower neighbour. | Fixed: a cell gives away two eighths a step at most while evening out; water under water pours half the difference into a neighbour that holds some. Tests first. |
| Does moving water unsettle the light around it? | Yes: each fluid step was treated as an edit, so nearby pixels never settled and sampled four times as often. | Fixed: only a change in what blocks or emits light is an edit. Water does neither. |
| Is spray lit sensibly in shade? | No: it took the sun's full light anywhere. | Fixed: a particle takes the sun only where one ray reaches it, and less sky under a roof. Golden `splash-shaded`. |
| Is a tilted water surface lit as tilted? | No, it is lit as level. | Left: per-cell tilts of an eighth would show as facets. |
| Do light rays see partly full water as full blocks? | Yes. | Left: water does not block the sun or sky rays; only reflections OF water in other mirrors are affected. |
| The light and dark patches on a lake at a low sun | The rim's and the trees' shadows on the lake bed, seen through the water. | Correct as it is. Golden `lake-low-sun`. |

What moving water costs the lighting now, offscreen at 2560 x 1600:

| view | GPU, water at rest | GPU, lake draining | before this pass, the difference |
|---|---|---|---|
| over the lake | 7.8 ms | 8.5 ms | 2.5 ms |
| the valley below | 6.8 ms | 7.1 ms | 4.9 ms |

Beside a running stream, two consecutive frames differ by more than 4 in
0.16% of pixels, and those are the water itself.

The even surface has a price: the test lake now takes about 8 minutes to
drain, up from 5.5, with 2.9% left. The 2 minute target was already missed.

Not judged: the soak's frame-time limit. The machine's load average was 54
during this pass (other work), and the soak was as slow with spray off as
with it on. Its other checks pass. The last quiet soak, before this pass,
had a worst frame of 18.8 ms.

Not checked: stillness of lit water at rest, because water ripples by
design; whether many overlapping spray particles, each tracing two rays,
cost too much in a large waterfall.

# In the water

Swimming and an underwater look, on branch `swim`.

- `Strata.Fluid.depth_in`, `flow` and `surface` answer what a game needs to
  move a body in water. The viewer's body floats, swims up, climbs out at a
  bank, is slower in water and is carried by a current.
- `Strata.Render.set_underwater` shows the world through the liquid: fog in
  its colour, less light with depth, sun ripples, the surface from below,
  a swaying view.
- Three new golden scenes: `under-sea`, `under-sea-up`, `under-lake`.

Measured at 2560 x 1600 on a loaded machine (load average 46), so the
numbers are rough.

| view | GPU ms |
|---|---|
| under the sea, looking across | 3.1 |
| under the sea, looking up | 0.4 |
| the shore from above, for comparison | 7.0 |

Not done: bubbles, drifting specks, sound, a water line across the screen
when the eye sits exactly at the surface. The current was tested on a body
in a test world, not judged by playing.

![Under the sea](docs/underwater-sea.png)
![Looking up](docs/underwater-up.png)
![On the lake bed](docs/underwater-lake.png)

# Interface and text

Branch `interface`. Plan `docs/2026-11-11-ui-text-plan.md`, rulings in
`docs/ui-ledger.md`. Measured on an M3 Max while another session was also
building and testing, so times are rough.

| | target | measured | |
|---|---|---|---|
| GPU time for the viewer's display, 2560 x 1600 | 0.2 ms | 0.03 ms | met |
| CPU time, 200 rectangles and ten lines (about 520 glyph quads), unchanged text | 0.2 ms | 0.09 ms | met |
| the same with every line changing each frame | none set | 0.11 ms | measured before HarfBuzz; not repeated after |
| draw calls added | 1 | 1 | met |
| rasterising in a frame | 1 ms | 1.0 to 1.08 ms | met within a glyph's overshoot |
| a glyph's first use | | about 45 microseconds | |
| text edge | sharp from 8 to 200 px, still | sharp on the sheet; frames 58 and 59 identical | met; 8 and 10 px are unhinted and soft |
| glyph atlas memory | 16 MB | 4 MB after the soak; 16 MB is the ceiling | met |

- The six-script sheet (121 glyphs) is complete after 6 frames.
- Soak, 3000 frames with the display on: nothing dropped, no glyph waiting,
  worst frame 9.5, 30.1 and 12.4 ms in three runs (limit 20) on a loaded
  machine.
- FreeType's own distance-field renderer took 2 to 4 ms a glyph; the field
  is worked out in `strata_text.c` from FreeType's coverage instead.
- Text over 80 pixels uses a second, finer picture of each glyph: nine
  times the atlas room, for corners that stay sharp.

After the review (one independent reviewer, whole branch), fixed with a test
each:

- A frame makes no more new glyph pixels than the renderer uploads in a
  frame, so a glyph is never drawn before its pixels are on the GPU.
- The glyph table forgets evicted glyphs when it fills, so new glyphs are
  still drawn after tens of thousands have come and gone.
- Text written into a display no longer shows through in another display
  built from the same starting one.
- Loading a font again, or setting the same fallback list, no longer
  forgets every remembered layout.
- The soak's "no glyph waiting" check reads the frame that just ended; it
  could not fail before.
- A glyph that finds no room is tried about once a second, not every frame.

Not done: the comparison against macOS's own text rendering; a test of the
upload path on the GPU; wrapping right-to-left text is checked by a probe,
not by the suite.

After the review fixes the soak's worst frame was 54.2 and 49.0 ms in two
runs, with a load average of 40 from another session building on the same
machine (mean 8 to 11 ms). The frame-time limit is not judged: rerun
`scripts/soak.sh` on a quiet machine. Every other soak check passed.

# Animation plan

## Task 5: cost control and two poses, measured headless

`scripts/anim_check.sh` runs the scenes. `arena` runs 512 figures of a
15-part humanoid with 3 layers, an aim on the spine and head, and both legs
reaching for moving targets, at 1/60 s updates for 10 s. About half the
crowd is outside the view. `ground128` runs `Strata.Anim.ground` for 128
figures over hills. `hits` adds 10 000 rays in the arena after 60 updates.
Update and ray times come from the monotonic clock in the C shim (C only).
The ground time is March's millisecond clock over 120 frames, less the
updates' C time.

Load averages were 75-79 during the three runs below (31-48 in earlier runs),
from other sessions building on the same machine. That is well over 8, so **no
timing here is judged**. Each number is the range over three runs at 20:55.
Rerun `ANIMCHECK_SCENE=arena|ground128|hits
animcheck/.march/build/release/animcheck` on a quiet machine to judge them.

| | target | measured | |
|---|---|---|---|
| `Strata.Anim.update`, arena, half out of view (C) | 1.0 ms | mean 0.86-0.95 ms; worst 24.8-38.5 ms (load) | not judged; mean under the target |
| `Strata.Anim.ground`, 128 figures, 2 legs (March) | 0.5 ms | 0.94-1.28 ms a frame | not judged; above the target |
| hit ray, arena, mean of 10 000 (C) | 10 µs | 0.5-0.6 µs (0.6-0.7 µs through `Strata.Anim`) | not judged; far under the target |

- **Update.** With no view the same arena takes a mean of 1.07-1.50 ms.
  About 182 of the 512 figures skip each update: the half out of view, three
  updates in four. The worst update is load: the no-view worst was 1.19 ms in
  the quietest run, and 21-38 ms in the others.
- **The first query after an update** poses every figure that update skipped
  (185 here), in 0.40-0.41 ms (0.81-0.88 ms at load 30). That keeps answers
  independent of the camera. The cost is that a game asking one ray each
  update gets the posing back in that query; only frames that ask nothing
  save it.
- **Ground.** `ground_targets` alone (the feet's animated origins and 256 rays
  through `Strata.Query.raycast`) takes 0.60-0.68 ms a frame, more than the
  whole target. The rest of `ground` (the knees' origins, the facing, the rig
  lookup, the reach and drop calls) adds about 0.35-0.6 ms. The cause is
  March's per-ray and per-call cost, measured, not chased. The design's
  fallbacks are, in order, one ray per leg every other frame, then fewer
  figures. 121 of the 128 figures stand with both soles within 0.03 m of the
  hills.
- **Rays.** These rays run from 0.2-2.6 m up in front of the crowd toward a
  figure 0-2 m up, and 9 562 of 10 000 hit. Most stop at the first figure in
  their way, which is why they are cheap.
- **Memory** at 4 096 figures (sizeof, decimal MB), rig sockets and part grids excluded: 46.34 MB,
  leaving 1.66 MB under 48 MB.
  - Figures 7.90 (AnFig 1 928 B), matrices 12.58, previous matrices 12.58.
  - Keys 5.51, clips 2.21, rigs 0.87, masks 0.07, marks 0.26, events 1.31.
  - Ids 0.05, procedural pool 1.70, hit grid 0.38, draw list 0.92 (16 384
    parts).
  - Counting the rig data too (sockets 0.26, part grids 2.51) gives 49.11 MB.
- **Drawing.** A figure posed every few updates is drawn with its blend
  stretched over that period, one period behind its pose (review fix I1).

## Task 9: the arena drawn, measured against every target

Scene 40: 512 humanoids on a levelled floor 120 x 80 m, each running its
own 1.5 m circle at 4 m/s, a looping sword stroke over the right arm,
spine and head aiming at the eye, foot placement for the 128 nearest, 32
traced. 2560 x 1600 pixels, offscreen, vsync off, light mode 4, sun 40,
view radius 10. Each configuration runs 600 frames; the figures are means
over frames 120-599 from `STRATA_ARENA_LOG=1`. GPU times come from the
renderer's timestamps (stat 3 for the frame, 14 for the figure shadow
pass). The update and hit-ray times come from the C shim's clock.

**Nothing here is judged.** The plan trusts a timing only at a load
average under 8. The load was checked every 10 minutes for an hour
(10:22 to 11:22). It read 33, 15, 10, 14, 76, 30 and 23, and never fell
under 8. Both sets below were taken anyway: set 1 at load 20-32 (10:21),
set 2 at load 25-42 (11:23). The design's order of what gives way (the
stale-pose rate, fewer foot-placement figures, a cap of 32 then 16,
reflections skipping figures) was **not applied**: it is to act on
trusted numbers only.

| | target | set 1 | set 2 | verdict |
|---|---|---|---|---|
| `Strata.Anim.update`, arena (C) | 1.0 ms | 0.88-0.94 ms | 0.92-1.04 ms | not judged; at the target |
| `Strata.Anim.ground`, 128 figures (March) | 0.5 ms | 0.98-1.06 ms | 1.02-1.16 ms | not judged; a likely miss |
| figure pass, arena, GPU (B - A) | 1.5 ms | 2.16 ms | 2.61 ms | not judged; above the target |
| figure shadow map, arena, GPU (stat 14) | 1.0 ms | 0.05-0.08 ms | 0.04-0.07 ms | not judged; far under |
| traced, 64 in view, GPU (D - C) | 1.5 ms | 4.51 ms | 5.14 ms | not judged; a likely miss |
| traced, none opted in, GPU (A - A0) | under 0.1 ms | -2.0 ms (noise) | +0.01 ms | not judged |
| hit ray, arena, mean of 100 a frame (C) | 10 µs | 2.6-2.7 µs | 2.8 µs | not judged; far under |
| frame rate, arena, everything on | 120 fps | 92-95 fps | 87-89 fps | not judged; a likely miss (GPU) |
| figures / layers / parts | 4096 / 8 / 64 | `AN_FIGURES`, `AN_LAYERS`, `AN_PARTS` in `strata_anim.h` | | met (the kernel's limits) |
| C memory, 4096 figures, two poses | 48 MB | 46.34 MB (Task 5, sizeof) | | met |
| GPU memory for figure quads | 64 MB | 708 quads, 5.7 KB, for all six rigs; 2 MB of instance buffers | | met |
| added to the soak's worst frame, no figures | under 0.1 ms | CPU: the figure path's worst 0.021 ms (stat 20); GPU: no figure shadow pass ran (stat 21, 0 ms); 0 updates; load 37-54 | | not judged; both parts under the target even at this load, but the light pass's share with no figures is unmeasured (see "traced, none opted in") |

The configurations: A0 is the arena with no figure world (`STRATA_ARENA=-1`).
A is the world open with no figures. B is 512 runners, none traced, no
figure shadows. C is B with shadows. E is C with 32 traced (the arena as
specified). D is C with 64 traced. R is E with 100 hit rays a frame. GPU
frame means:

| | A0 | A | B | C | E | D | R |
|---|---|---|---|---|---|---|---|
| set 1 | 7.40 | 5.39 | 7.56 | 7.42 | 10.51 | 11.93 | 10.09 |
| set 2 | 5.30 | 5.31 | 7.91 | 8.12 | 11.32 | 13.26 | 11.45 |

- **Noise.** A0 and A should be nearly equal; in set 1 they differ by
  2 ms. Differences under about 2 ms are not readable at this load. That
  covers the figure pass, the "none traced" row, and the shadow map
  checked as C - B (-0.13 and +0.21 ms).
- **Update.** About 95 of the 512 skip each update (out of view, posed
  one in four).
- **Ground.** Its mean is about 1.0-1.1 ms for 256 rays through
  `Strata.Query.raycast` and the calls round them. This is the same cause
  measured headless in Task 5: March's per-ray and per-call cost. The
  design's fallbacks (one ray per leg every other frame, then fewer
  figures) are the second rung of the ladder and were not applied.
- **Traced.** 32 traced add about 3.1 ms, and 64 add 4.5-5.1 ms. That is
  more than Task 8's 2.1 ms for 64 because the pixels are four times as
  many (2560 x 1600 against 1280 x 800): the rays are paid per pixel.
- **Frame rate.** These runs were scripted with the display off
  (`STRATA_UI` is 0 by default), so the HUD and the crosshair's hit ray
  are not in their frames. The frame is GPU-bound: the CPU spends 1.1-1.4 ms in
  the shim and March (the update and ground included), then waits 6-8 ms
  for the GPU. At about 10.5-11.3 ms of GPU it runs at 87-95 fps. Where
  the time goes: the world alone (A) about 5.3 ms, the figure pass about
  2.2-2.6 ms, the 32 traced about 3.1 ms.
- **Hit rays.** The 100 rays a frame run across the middle of the view,
  after the update. The first of each frame poses the figures the update
  skipped; that cost is in the mean.
- **GPU memory.** The rigs' meshes are held once: 708 quads of 8 bytes
  across the humanoid, torch, sword, bird, fish and cart. The per-frame
  instance buffers hold 16 384 parts x 2 (camera and shadow) x 32 bytes x
  2 frames in flight, which is 2 MB.

- **The soak with no figures** (`scripts/soak.sh`, 11:24, load 37-54).
  The animation was never updated. The renderer's figure path took at
  most 21 µs of CPU in any of 3000 frames (the draw-list call that finds
  nothing) and ran no shadow pass. The soak now checks these (stats 20 and
  21). That is CPU time and the figure shadow pass only: the light pass's
  figure code with none traced (the traced-figure list check, the movers
  buffer of 144 boxes) and the G-buffer's empty figure path are not timed
  by them, so the row is not judged. The worst frame itself cannot show a
  0.1 ms difference at this load: it was 94 ms. The same load failed the soak's own frame-time,
  fluid-step and mixer checks, which have nothing to do with figures (see
  the soak notes above).

- **A hit ray every frame forfeits culling's CPU saving** (final review). The
  first query after an update poses every figure the update skipped, and
  the frame loop in docs/guide/animation.md casts a hit ray every frame, so a game written from it
  poses every figure every frame until the kernel poses only the figures
  along the ray; the update row above assumes no per-frame query.
- **The far tier is unmeasured on the drawn arena** (final review): neither
  the viewer nor the arena passes a far distance, so the stale-pose rate for
  distant figures, the cost ladder's first rung, is exercised only by the C
  tests. Say so when the arena is re-measured on a quiet machine.

Rerun on a quiet machine to judge:
`STRATA_SCENE=40 STRATA_SIZE=2560x1600 STRATA_PIXELS=1 STRATA_OFFSCREEN=1 STRATA_VSYNC=0 STRATA_LIGHT=4 STRATA_ARENA_LOG=1`,
with `STRATA_ARENA`, `STRATA_ARENA_TRACED`, `STRATA_FIG_SHADOWS` and
`STRATA_ARENA_RAYS` as above.

# Entities

Measured on the same M3 Max, release builds, headless (`entcheck`). The
plan trusts a timing only under load 8; every figure here was taken while
other sessions kept the load far above it, so none is judged. The design's
budget, row by row: the latest run (Task 9, 2026-11-12 09:38, load 24 to 25)
first, earlier runs in brackets.

| design row | target for one tick | measured | verdict |
|---|---|---|---|
| storm: 20,000 flying entities, all seen, one touch pair against 200 targets; `step` over ticks 200 to 600 | 2 ms | median 2.16 ms (2.39 the second run; Task 4: 2.47, 2.57); worst 20.7 ms (24.7; 40.2, 97.1) | not judged (load 24; Task 4 load 20 to 35) |
| arena: 2,000 walkers, all seen, each with a 6-part figure walking; `Strata.Entities.tick` over 600 ticks, `Strata.Anim.update` apart | 4 ms | median 0.32 ms (0.33; Task 7: 0.34, 0.35); worst 28.8 ms (25.1; 6.62, 7.74) | not judged (load 24; Task 7 load 40) |
| city: 10,000 walkers on 200 looping routes, all unseen, divisor 4; `step` over 600 ticks | 0.5 ms | median 0.23 ms (0.23 the second run); worst 1.23 ms (0.50) | not judged (load 25) |
| 5,000 removed and 5,000 added between two ticks, then the step | 1 ms | 2.13 ms for the 10,000 calls from March, 1.99 ms the step after (Task 4: 1.11 and 2.76) | not judged (load 24; Task 4 load 20 to 35) |
| camera jump: 500 walkers become seen at once | no tick over 8 ms; all on the ground within 30 ticks of their chunks loading | worst step 0.94 ms over 137 frames, mean 0.1 ms (Task 6: worst 3.0 to 22.9 ms); all 500 set down grounded on solid as they came into view, within the 30 frames after the stream settled | not judged (load 24; Task 6 load 54 to 64) |

Under the load these ran at, the city's and the arena's medians sit well
under their targets and the storm's just over its own; the spawn-and-remove
figure is twice its target. A quiet machine is needed to judge any of them.

Voiced entities: not measured; each voice move is O(placed voices), so a tick is O(V^2) in voiced seen entities, until Strata.Sound gains a batched move.

The storm fires its bullets from four emitters 50 m from the centre in rings
of 64 at 40 m/s; each falls to the floor or meets a target within about a
second, and the game replaces every bullet named in a touch or a block hit
(about 350 a tick; 228,518 fired in 601 ticks, 28,973 touches). Its touch
events equal a brute-force count on ticks 150 (59) and 300 (60), and two runs
end on one hash.

The arena's `tick` is the step, the releases, the figures and voices wanted,
and one `Strata.Anim.place_many` for the 2,000 figures. `Strata.Anim.update`
is timed apart, in the animation shim: mean 1.29 ms, worst 21.73 ms (1.51 ms
mean in the second run), posing all 2,000 six-part figures every update with
no view set. Two runs end on one hash of the entities and the figures.

Where the step goes, from a C bench of a like scene (best of 20 ticks, cc -O2,
same machine, load about 50): 1.12 ms a tick, of which 0.87 ms is the 20,000
bullets' rays through the voxel copy (0.25 ms with all unseen, so no rays),
0.18 ms building the grid and 0.01 ms the touch pairs.

The city (`ENTCHECK_SCENE=city`) streams the viewer's island: its atlas
(512 x 512 samples 4 m apart, seed 7), built in 4.8 to 5.4 s the first time
and read from `.march/atlas` in 38 ms after, as plain stone below the atlas
height at 1 m voxels. Ten districts are found on flat land at least 250 m
from the start and 160 m apart; the first takes 56 routes, the others 16 each,
4 to 7 points 8 to 38 m from the centre at the ground's height, and 50
walkers a route at 1 to 1.5 m/s. A drawing with a point or a leg over the sea
(sampled every 2 m) is dropped and the next drawn; none was. The stream settles
in 106 frames, then 600 frames are timed with the focus 250 m or more from
every walker. One run takes about 0.6 s, so `scripts/ent_check.sh` runs the
whole scene. The focus then jumps to the densest district (2,800 walkers):
the stream settles on frame 106, every one of the 2,800 comes into view set
down grounded on solid with its box clear, and 30 frames later all are seen
with clear boxes, 2,623 grounded on solid and 177 stepping down a ledge
(walked off it this tick, or falling to solid within 3 m). The worst step
of those frames, which ground 2,800 walkers, is 2.72 ms. Two runs end on one
hash.

# The fluid step in flat arrays

On branch `cost`. The fluid step's bookkeeping moved from persistent maps
and lists to native arrays, in March. The rules a cell follows (`decide`,
`scan`, `share` and the rest) are unchanged.

- The cells a step touches sit in one native array, 12 ints a cell, found
  by a hash of their position (`Strata.Fluid.Tab`). Offers are chained per
  target in a second array and settled target by target.
- The chunks round a step's cells are fetched from the world once a step
  (`Strata.Fluid.Reader`); every block read went through the world's chunk
  map before.
- The cells left active travel between steps as a flat array
  (`Strata.Fluid.Cells`), not a map.
- A version in C was written first and measured, then dropped: the user
  chose to keep the engine in March.

Time per active cell per step, `forge bench fluid`, old and new run in
turn on a machine with a load average near 30:

| version | 48 x 48 water | 64 x 64 water |
|---|---|---|
| maps and lists (before) | 5.6 to 5.9 µs | 6.0 to 6.2 µs |
| flat arrays (now) | 2.4 to 2.7 µs | 2.5 to 2.7 µs |
| flat arrays, scans with SIMD | about 3.5 µs | about 3.5 µs |
| C, measured earlier | 0.8 to 1.0 µs | 0.8 to 1.0 µs |

SIMD was tried on the four sideways scans, one lane a direction. March has
no gather, so the blocks are still read one at a time; packing the lanes
cost more than the shared comparisons saved, and it was taken out.

What is left of a step's time is spread: block type lookups, reference
counting, the planning views. The compiler costs found on the way (array
reads that are calls, `||` that does not short-circuit) are GAPS S26 to S28;
a fix to the March compiler is under way apart from this branch.

The viewer steps fluids 30 times a second (`STRATA_FLUID_HZ`), up from
10, so a dug-out lake drains three times sooner.

# Generation plan

## Task 10: the island measured against the design's targets

Release builds, one task for the chunk timings, on the shared development
machine (14 cores). Every row gives the load average it was measured at.
The load never fell under 28 during the task and the timings below were all
taken between 37 and 58; the chunk numbers move by half again between runs
at the same load, so they are ranges, not points. Wall-clock time missed at
a load over 8 is not judged; the chunk targets were also judged in CPU
time (user seconds against a baseline run that generates nothing, which
the load does not inflate), and on that measure they are missed by about
twelve times. A wall-clock number at a load over 8 is not judged: on this machine at that load a number says more about
the other sessions than about the code. Nothing was cut to meet a number.

| target | result | load | |
|---|---|---|---|
| atlas build, 512 x 512: under 60 s | 13.5 s (built fresh into an empty cache) | 46 | met |
| atlas build, 256 x 256: under 15 s | 2.0 s (the demo, fresh cache) | 53 | met |
| atlas read from the cache | 41 to 47 ms | 40 to 55 | |
| surface chunk at 1 m, median: 1 ms | about 12 ms of CPU a chunk (25.70 s user against a 0.77 s baseline for 2000 generations); wall clock 25.9 to 41.7 ms, not judged (load 37 to 56) | 37 to 56 | missed |
| surface chunk at 1 m, worst: 3 ms | the mean alone is about 12 ms of CPU; wall clock 57.8 to 72.3 ms, not judged (load 37 to 56) | 37 to 56 | missed |
| surface chunk at 0.5 m, median / worst | CPU time measured at 1 m only; a chunk is the same 32-cubed chain at every scale, so about 12 ms by inference; wall clock 27.3 to 41.7 ms / 59.1 to 92.6 ms, not judged (load 43 to 56) | 43 to 56 | missed (inferred from 1 m) |
| surface chunk at 0.25 m, median / worst: 1 ms / 3 ms | CPU time measured at 1 m only; about 12 ms by inference, as at 0.5 m; wall clock 37.3 to 43.3 ms / 84.9 to 107.2 ms, not judged (load 43 to 56) | 43 to 56 | missed (inferred from 1 m) |
| air chunk: under 20 us | 54 to 114 us at 1 m, 39 to 57 us at 0.5 m, 34 us at 0.25 m | 37 to 56 | not judged (load 37 to 56) |
| solid chunk: under 20 us | 59 to 112 us at 1 m, 41 to 56 us at 0.5 m, 23 us at 0.25 m | 37 to 56 | not judged (load 37 to 56) |
| soak worst frame: 16.7 ms (the soak allows 20) | 294 to 399 ms at 0.25 m (mean 30.5 to 38.9 ms); 146 ms at 1 m (mean 7.7 ms) | 55 to 67 | not judged (load 55 to 67) |
| soak fluid step on the main thread: under 6 ms | 3.4 to 33.9 ms at 0.25 m; 0.2 ms at 1 m | 55 to 67 | not judged (load 55 to 67) |
| lakes at rest: no lake loses over 1% in 1000 fluid steps | 0 eighths lost: the one lake loaded at both ends at 0.25 m kept 194 720 of 194 720; at 1 m two lakes kept 3392 and 2776 | 55 to 67 | met |

A surface chunk is the one holding the ground at the middle of each of 200
columns about the origin; an air (solid) chunk is the one 224 m over
(under) it: 7 chunks at 1 m, 14 at 0.5 m, 28 at 0.25 m, every one uniform.
(Seven chunks at 0.25 m, 56 m, is inside the early-out's margin over the
hills and was generated in full; the first 0.25 m run measured that, 6.6 ms,
by mistake.)

Against the code before this task: the Task 9 viewer, built from its commit
and run alternately with this one in the same minutes, timed 31.5 and
29.3 ms median at 1 m where this one timed 33.7 and 35.7 ms (load 37 to
46): a tenth to a fifth slower, about as much as one run differs from the
next. The likeliest share is the eight settings the density now takes as
arguments a voxel where it had constants; reading them from an array each
voxel instead had timed 27.6 ms against 25.9 ms for the arguments, in runs
a few minutes apart. Not chased further.

The soak flies 40 m round the test lake 12 m over its water at 0.25 m for
6010 frames (1000 fluid steps), blasting a crater where it looks every 100
frames. Nothing was refused or left waiting, no buffer space was lost, the
GPU held 1.64 million quads (1.45 million at 1 m). Its slow frames are not
the frame's own work: the slowest (294 ms) spent 0.94 ms in March and 0.59
ms in the renderer's shim, the rest out of the process's hands on a machine
at load 55. At 0.25 m the stream keeps eight workers generating chunks four
times as small as at 1 m, so the main thread competes for cores more often
(2857 frames over 25 ms at 0.25 m, 367 at 1 m, in runs a minute apart).

## Task 12: the far field drawn

Release builds on the shared development machine (14 cores), the island at
seed 7, four levels (`config_levels(r, 3, 8, 4, 10, 1, 4)`). Timings taken
above a load average of 8 are not judged.

| | result | load | |
|---|---|---|---|
| far-field chunk count, the reference scene (scene 135, radius 10, 1 m) | 11 971: level 0 3872, level 1 2904, levels 2 and 3 1936 each, level 4 1323 (Part F's reference: about 8400) | 37 to 41 | over; see below |
| time to settle, scene 135, radius 10 | 2997 ticks, 12.0 and 13.8 s (two runs), generation and meshing on 4 workers | 37 to 41 | not judged (load 37 to 41) |
| time to settle, scene 135 at the goldens' radius 6 | 9667 chunks, 2421 ticks, 10.1 to 12.7 s | 12 to 16 | not judged (load 12 to 16) |
| GPU quads, scene 135, radius 10 | 1.88 million (14.7 MB) | | under Part F's 64 MB |
| level-1 surface chunk at 1 m: under 1 ms | about 10.9 ms of CPU a coarse chunk (119.6 s user against a 22.9 s baseline for the 8,884 coarse chunks of scene 135); wall clock median 8.5 ms, worst 12.4 ms (level 0 in the same minute: 10.4 / 25.5 ms), not judged (load 33) | 33 | missed |
| far shore visible from the highest hill (scene 135) | yes at 1 m a voxel: the land runs to the shore and the sea to the horizon; the design's target is at 0.25 m, not measured there | | met at 1 m; not measured at 0.25 m |
| ring boundary (scene 136): no holes, no double drawing | none seen: past the level-0 edge, about 100 m out at radius 4, the trees go on coarsened (2 m voxels, then 4 m) on their trunks, the hills keep their green and their terraces coarsen | | met |
| the soak at 0.25 m with four levels: chunks at the start | 12 939 (3872 / 2904 / 2904 / 1936 / 1323), settled after 3239 ticks in 34.7 s | 21 | not judged (load 21) |
| the soak: worst frame against 16.7 ms (the soak allows 20) | 165.6 ms, mean 21.3 ms over 6010 frames; the near field alone in the next minutes: 205.1 ms, mean 18.7 ms | 21 to 41 | not judged (load 21 to 41) |
| the soak: refused, waiting, leaked, retained at the end | 0, 0, 0, 0; 6287 slots in use, 12 413 chunks loaded | | met |
| the soak: quads held | 3.37 million (27 MB) with the far field, 1.62 million without | | under 64 MB |
| the soak: the lake at rest | 194 720 of 194 720 eighths kept | | met |

The chunk count is over Part F's 8400 because each level's meshed inside
is snapped out to whole chunks of the level above, and holds the parents of
the inside below it: level 0's 19 x 19 x 5 inside becomes 20 x 20 x 6 and
its box, with the unmeshed ring, 22 x 22 x 8; each coarse level's one
chunk up and down becomes two to four. Without the snapping no coarse
chunk could be hidden over a finer level's edge (the first try drew the
top level over the near field); without the nesting a departed chunk
could have no parent to wait for. The radii are settings; 8400 is the
benchmark, not a ceiling, and the slot table (16 384) holds the meshed
ones with room.

Lighting: a coarse chunk is lit as light mode 1 lights everything (sun
times n.l and the flat sky term). From the hill (scene 135) the near land
and the far land are of a brightness; no shadow falls past the near
chunks. A first version showed a line of sand across the sea and brown
far hills. The line was water: each level filled the sea to the voxel
holding 40 m, so its top stood at 41, 42, 44, 48 and 48 m at levels 0 to
4, and where an outer level's water stood over an inner one's, its side
toward the camera was open (the face against the finer level's hidden
chunk, which holds water, is culled) and showed the outer level's sand
floor through it. Above level 0 water now stands no higher than level
0's (40, 40, 40 and 32 m at levels 1 to 4) and the line is gone. The
brown was the grass side's dirt on risers many metres tall; a far
chunk's sides now take the top texture. Levels 1 and 2 carry the trees,
coarsened; levels 3 and 4 none.

The soak's other misses (sound underruns: 2 with the far field, 4
without; an acoustics update over 2 ms; the fluid step over 6 ms without
the far field) came in both runs, minutes apart at loads of 21 to 41, and
are the machine's, not judged. The soak's ceiling on quads held is 64 MB
with the far field (3 million quads for the near field alone, as before).

The design's budget asks that the soak pass. No PASS of the soak is
recorded on this work: its frame-time assertions fail under the machine's
load (the worst frames above), so the soak has been read for its other
checks (refused, waiting, leaked, retained, the lake at rest), which held.

# The match

On branch `combat`: a free-for-all in the viewer behind `STRATA_COMBAT=1`
(`docs/2026-11-12-combat-design.md`, plan and ledger beside it).

What is checked, hidden, each scene run twice for equal output
(`scripts/combat_check.sh`):

| scene | what it shows |
|---|---|
| field | twelve fighters on dry ground about a middle, 53 of 64 sample columns dry; they walk; none leaves the field |
| duel | two shooters: a kill, flinches, a fall, 15 loose pieces that are gone 8 s on, 12 shirts |
| trap | a pit dug under one fighter, a block set in another's place: no one ends inside a block; the idle rule puts both back |
| fire | a fireball at a trunk: 3 wood and 13 grass burned; a shooter a metre off loses 40 of 60 |
| channel | a rusher swims 6 m of water no deeper than 54 cm under the surface, climbs out, strikes |
| archer | a scripted player fells a still rusher 20 m off with three arrows |
| victim | a player who stands is killed, lies 180 frames, and is stood at a spawn point |
| far | 200 m from the field, the match does not change |
| ten matches | ten matches to 3 in a row: 10 entities and 17 figures live after the tenth |
| match | no player: a winner at 30 after 56,993 frames (15.8 minutes of play) |

Cost, hidden, 1280 x 800, light mode 4, the shore start, the viewer's own
once-a-second lines over 30 s, two runs each (load average about 20):

| | March and shim, median | GPU, median |
|---|---|---|
| a match, twelve fighting | 0.70 to 0.76 ms | 1.9 to 2.0 ms |
| twelve walkers (`STRATA_FIGURES=12`), no match | 0.51 to 0.56 ms | 2.1 ms |

Misses and what is not known:

- No flash on a hit. It needs a per-figure tint in the animation work's
  files; that work is unmerged and asked that the tint wait for it.
- With support on (it is, in a match), a tree whose trunk burns through is
  gone from the terrain six frames later and nothing is seen falling or
  lying there in the scripted pictures. Not resolved.
- The fireball's light with four in the air was not measured.
- No path finding: a blocked fighter sidesteps for longer each time, left
  then right. In the bots-only match the idle rule still fired a few times.
- A player under water cannot be shot, and swimmers cannot attack.
- The bots-only match takes 15.8 minutes; the design gave no length.
- Nothing here was played by hand yet.


# Particles

Design `docs/2026-11-12-particles-design.md`, plan and ledger beside it.
Release builds with March main, hidden and offscreen, 1280 x 800, light
mode 4, the island's shore start, two runs each, the viewer's own lines
every 240 frames. The machine was at a load average of 22 to 44: the
numbers are reported, not judged.

What is checked: the closed form, the ring and its overwrites, bursts from
a point, a sphere and a box, the cube's winding (`native/tests/particles_test.c`);
`Strata.Particles` (12 tests: rates and carried fractions, dt 0, stopping,
trails, the 4 m jump, the 4096 a frame cap, seeds, the 63 effects, the table
floats); the viewer's effects and embers blocks (4 tests); the burn schedule
(7 tests); the match's fire and ten-matches scenes (`scripts/combat_check.sh`:
3 wood and 13 grass burned, 15 cells burning at frame 120, none at 600;
every rematch begins with no fire and no emitters); goldens `fx-showcase`,
`combat-fire`, `combat-burning`, and spray as cubes in the splash scenes.

| | live particles | GPU, median of the run's lines | CPU: step and hand-over |
|---|---|---|---|
| shore, no particles | 0 | 1.36 to 1.44 ms | |
| spray fountain, 150 a frame | 27 000 | 1.53 to 1.59 ms | 0 to 1 us |
| spray fountain, 350 a frame | 63 000 | 1.80 to 2.60 ms | 0 to 2 us |
| the fire scene, a trunk burning (frame 239) | 1 116, 6 emitters | 2.99 to 3.03 ms (2.57 to 3.03 later) | 10 to 11 us |

Spray is the dearest particle: lit per pixel, two rays a fragment. At
27 000 live cubes the particles cost about 0.15 ms of GPU; at 63 000
(the ring nearly full) 0.4 to 1.2 ms. The match's own particles are a
thousand or so at a time, and the March side of them (`Strata.Particles.step`
and `Strata.Render.particles`) about 10 us a frame.

The bots-only match (58 161 frames, a winner at 30) wrote no particle over
a live one: the ring never filled.

Misses and what is not known:

- Particles met nothing when this was written: sparks fell through the
  ground. Since 19 November an effect may ask to meet the world (below).
- Shaded particles are drawn in birth order, not by depth: two smoke cubes
  may blend in the wrong order (soft and grey, it does not show).
- The effect table is written in place while frames may be in flight; the
  viewer defines its effects once, at start, so no frame reads one half
  written. A game redefining effects mid-run could see one frame of it.
- Glowing particles light nothing; the light about a fire comes from the
  embers blocks.
- Nothing here was played by hand yet.

## Particles that meet the world (19 November)

The design's addendum of 19 November. An effect asks with
`Strata.Particles.dies_on_solid`, `rests_on_solid` or `bounces`; a compute
pass (`native/shaders/collide.comp`) walks each new particle's flight once,
in the frame it is born, through the light volume, and the vertex shader
flies it by what the pass wrote. A frame that bore no such particle runs no
pass.

Measured with the viewer's `STRATA_FX=2` scene (drips that die at the
ground, a fountain and a jet of cinders that rest, a fountain of grit that
bounces: 470 particles a second, lives of 3 to 3.5 s) against `STRATA_FX=3`,
the same emitters with the setting off, and `STRATA_FX_TIMES=20` for twenty
times the rate. Release build, March main, hidden and offscreen, 1280 x 800,
light mode 4, the island's shore start, an Apple M3 Max; the mean of frames
310 to 600 of the viewer's `STRATA_BENCH=1` lines, two runs each (the two
agree to 0.01 ms). The load average was 12 to 18 from other work: the
differences between rows are the finding, not the totals.

| | born a frame | GPU, whole frame | before the geometry (uploads, cull, the collision pass) | after the light (water, composite, particles, interface) |
|---|---|---|---|---|
| no particles | 0 | 0.72 ms | 0.023 to 0.025 ms | 0.147 ms |
| flying free | 8 | 0.75 to 0.76 ms | 0.021 ms | 0.157 ms |
| meeting the world | 8 | 0.82 ms | 0.067 to 0.069 ms | 0.168 to 0.169 ms |
| flying free, x 20 | 157 | 1.65 ms | 0.024 to 0.026 ms | 0.93 ms |
| meeting the world, x 20 | 157 | 2.59 to 2.60 ms | 0.079 ms | 1.81 ms |

- **The pass itself costs about 0.05 ms of GPU in a frame that runs it**,
  and nearly the same for 8 new particles as for 157: it is the cost of a
  dispatch more than of the rays. Each particle's flight is 32 chords,
  traced once in its life.
- **An effect that does not ask pays nothing for the pass**: the rows
  "flying free" show the time before the geometry at what it is with no
  particles at all. In the vertex shader it pays one comparison on a table
  row it already read; the 93 golden scenes stored before this change
  render as they did before it. (Three of them, `tilted-slab-lit`,
  `body-by-lake` and `combat-burning`, already differed from their stored
  images at the commit this work started from, 13de642; this branch's
  renders of the three are pixel for pixel that commit's.)
- **The larger difference is drawing, not colliding.** With the setting on,
  particles lie on the ground for the rest of their lives where before
  they fell out of sight under it, so more of them cover pixels: 0.01 ms
  more at 470 a second, 0.9 ms more at 9 400 a second (some 30 000 lying
  in view, the shaded ones lit once each). A shorter life or `dies_on_solid`
  is the remedy.
- The March side is unchanged: the setting is one float of an effect's 44.

What is checked: the setting's table floats, its clamps, that it changes
nothing else an effect holds nor what a burst queues (`test/particles_test.march`,
5 tests more); the pieces of the flight the vertex shader draws from what
the pass wrote (die, rest, the bounce's second leg, velocity as the
flight's slope: `native/tests/particles_test.c`); the golden `fx-meeting`
(frame 147 of the scene: piles on the sand, cinders stopped at the foot of
the bank's face), which must also say `fx: particles meet the world`.

Limits that remain:

- The world is looked at once, as it is when the particle is born. A block
  placed in a flight's way afterwards is flown through; one dug out still
  stops the particle, and a particle lying on it hangs there until its
  life ends.
- Only loaded chunks are seen: a flight that leaves them meets nothing
  from there on, and chunks that arrive later are not looked at.
- Water, glass and thin blocks (tall grass) stop nothing; nor do physics
  bodies or figures. Cutout blocks (leaves) stop a particle where their
  texture is opaque.
- A particle meets the world as a point at its middle, so a large one
  (smoke at 0.7 m) sinks half its size into a wall before it stops; a
  resting one is lifted half its size off the face it met.
- One bounce, then rest. No rolling or sliding; a particle that comes to
  rest on a slope of steps stays on the step.
- The flight is walked as 32 chords: a corner thinner than a chord's sag
  (about a centimetre for a one-second life, more for longer ones) can be
  stepped over.
- Spray (`Strata.Render.spray`, effect 0) and the match's seven effects are
  as they were and meet nothing; only the `STRATA_FX=2` scene's three ask.
- A game that bore more than 65 536 colliding particles between two frames
  would have the oldest of them overwritten before they were looked at
  (the ring's own limit).

## Path finding (Strata.Nav), measured in the match

March main (`f6481bbe6`), release build, hidden scripted runs
(`scripts/combat_check.sh`). The machine was heavily loaded by other work
while these ran (load average near 90), so the times are upper bounds.

| | going straight (`STRATA_COMBAT_NAV=0`) | with path finding |
|---|---|---|
| fence scene, 900 frames: strikes on the target behind the wall | 0 | 3 |
| bots-only match: frame the winner reaches 30 | 51,697 | 42,475 |
| bots-only match: kills in all | 168 | 213 |
| bots-only match: fighters put back by the idle rule | 3 | 2 |

The match of twelve is 18% shorter and has a quarter more kills in it:
fighters reach each other sooner. The idle rule already fired rarely once
fighters could swim; path finding does not change that much.

Cost of a plan (a `straight` test that failed, then `find` with a budget of
1200 cells and `smooth`), on the frame that makes it:

| | plans | arrived | cells expanded | mean | worst |
|---|---|---|---|---|---|
| fence scene | 8 | 8 | 2,571 | 1.8 ms | 3.2 ms |
| bots-only match, 42,475 frames | 1,993 | 1,991 | 1,064,318 | 3.0 ms | 9.2 ms |

That is about one plan every 21 frames among eleven fighters, 534 cells
expanded a plan, and near 5.5 microseconds a cell. A worst plan of 9 ms is
more than half a 16.7 ms frame: planning belongs on a worker, or the cost a
cell must come down, before a game with many walkers leans on it. What the
cost is made of (the store lookup behind `Strata.World.get_block`, or the
search's own arrays) has not been profiled.

All twelve combat checks pass, each run twice with the same result. The
library's Nav and Steer tests (27) and the viewer's tests (92) pass.

# Population core

## Task 9: the island's content placed by the population

CPU by `bench/chunk_stages` (REPS=10 minus REPS=0 under `/usr/bin/time -l`,
over the 200 surface chunks `STRATA_CHUNK_TIMES` uses, March 0.7.0 at
6c88ab912). The pre-port harness was rebuilt from a044934 and run in the same
minutes as the port. Instructions are the stable figure. The viewer's own
`STRATA_CHUNK_TIMES` run could not be differenced from the session that made
these figures (its window aborts off the main thread).

| what | before (a044934) | after | load | |
|---|---|---|---|---|
| island surface chunk, one at a time (stage 1, the unbatched path STRATA_CHUNK_TIMES times) | 3475 to 3525 us, 60.39 to 60.42 M instructions | 4015 to 4135 us, 70.54 to 70.57 M | 6.4 to 7.2 | 0.3 ms over the Step 1 figure allowed: missed by about 0.25 ms (10.2 M instructions); met after fix round 1, below |
| a chunk column's full chunks in one call (stage 34; 981 full chunks over the 200 columns, 4.9 a column) | 7275 to 7365 us, 133.8 M a column | 7750 to 7870 us, 141.5 to 141.6 M | 6.4 to 7.2 | about 0.1 ms (1.6 M) more a surface chunk |
| Step 1, measured before any change | 3860 to 3880 us, 60.56 to 60.84 M | | 42.6 to 47.9 | |

Where the extra goes: `pop_ground`, the population's Ground and Table for a
chunk column, is 10.7 M instructions over its 50 x 50 columns at 1 m. Of
that, `fields_with` is 5.3 M (every field, zone and layer density over 2500
columns, about 2.1 k a column across the population's passes), and the
density top under each of the about 70 cell candidates is about 2 M (29 k
each). The remainder is the region, entrance, slope and water fields (about
2.3 M) and the candidates' cell walk. `place_with` with the chunk's floors is
1.9 M, against the old tree and ruin blits' 1.2 M and the old grass roll in
`finish_go`. `sample` shows no single March gap: the cost is spread across
the population's per-column passes, whose per-turn overhead is the one
`bench/march/voxel_loop` already reduces. A density top at every Ground
column was measured first, at 4.3 ms and 73 M instructions a chunk column,
and refused.

### Fix round 1: fields only where read

After the review of edddff6. Stage 35 is new: a column's full chunks two keys a call (`run_column` over pairs), the stream's path at `STRATA_BATCH` 2. The a044934 harness and the fix's harness were run alternately in the same minutes, at load 11 to 21.

| what | before (a044934) | after | a surface chunk |
|---|---|---|---|
| stage 35, two keys a call (the real path) | 200.65 to 200.67 M instructions a column, 11.3 to 11.4 ms | 210.26 to 210.37 M, 12.0 to 12.3 ms | about +2.0 M, about 0.12 ms: met, well under 0.3 ms |
| stage 1, one chunk at a time | 60.41 to 60.44 M, 3.5 to 3.6 ms | 64.50 M, 3.7 to 3.8 ms | +4.1 M, about 0.24 ms: met |
| stage 34, a column in one call | 133.87 to 133.97 M | 135.77 to 135.80 M | about +0.4 M |

The population's Ground and Table for a chunk column now cost 4.3 M instructions, down from 10.7 M. Four changes did it:
- `Strata.Populate.fields_for` evaluates each field only where a layer reads it.
- `region_at` is called once per atlas sample.
- The ground fields are supplied only at the columns that are read.
- A density top is worked out only under candidates that stand.

### Fix round 2: each ground slot supplied wherever a layer reads it

After the re-review of 7b9e233. The library now says where each slot is read
(`slots_read`), and the viewer supplies each slot exactly there; the stand
pass is gone. The a044934 harness and the fix's were run alternately, at
load 11 to 14. The chunks are the same as round 1's.

| what | before (a044934) | after | a surface chunk |
|---|---|---|---|
| stage 35, two keys a call (the real path) | 200.49 to 200.50 M instructions a column | 209.21 to 209.27 M | about +1.8 M, about 0.1 ms: met |
| stage 1, one chunk at a time | 60.40 to 60.42 M | 64.11 to 64.12 M | +3.7 M, about 0.2 ms: met |

`pop_ground` is 3.9 M a chunk column (round 1: 4.3 M). The milliseconds are
the instructions at round 1's 17.2 M a ms; CPU time at this load was not
recorded apart.

## Task 10: the stage-1 targets

The design's targets (`docs/2026-11-12-population-design.md`, Budget and
targets) against what the plan measured. CPU time is from `/usr/bin/time -l`
as a `REPS=n` run minus a `REPS=0` run; instructions are the stable figure,
because the load average moved between 4 and 223 over the plan. Every row
was measured under March 0.7.0 (main at `07b58d065` or later). The sources
are `docs/population-ledger.md` and the plan's task reports; only the last
row was measured for this record.

| target | measured | load | verdict |
|---|---|---|---|
| fields and rules for a surface chunk: 0.1 ms | `bench/populate_fields` mode 1, 32 x 32 columns, 4 fields, 3 layers: 78 to 80 us, 1.64 M instructions | 214 to 223 | met |
| the same with one cover field | mode 16, the chunk and its pad (44 x 44 columns), a 6 m cover field of 122 trees: 110 to 115 us, 1.91 M; the cover field alone about 100 to 105 us, 1.66 M | 4.3 to 8.0 | missed: one 6 m cover field is about the whole budget |
| all cover layers together: 0.1 ms | one layer at 0.3 a square metre on a flat floor: 52 to 55 us, 0.73 to 0.74 M | 24 to 45 | met for one layer |
| | two layers (weights in a zone, three surfaces a column): 185 to 195 us, 2.55 to 2.57 M | 24 to 45 | missed |
| scatter and stamp layers: what trees cost before the port | before (a044934): tree candidates and tests 65 us and 0.65 M, tree blits 45 us and 1.18 M, the ruin blit 40 us and 0.02 M a surface chunk. After: `place_with` with the chunk's floors 1.9 M; the whole port +1.8 M a surface chunk on the real path (about 0.1 ms), +3.7 M one chunk at a time (about 0.2 ms), against 0.3 ms allowed | 42.6 to 47.9 before; 11 to 14 after | met |
| | `bench/populate_fields` mode 8, 27 stamps of a 9 x 12 x 9 template: 23.94 M and 1.5 ms before Task 7, 7.57 M and 0.37 ms after (the draw skipped at probability 255, sizes read once) | 4.2 to 6.5 | |
| building a population at start-up, 12 shape sets of 6 variants at 0.25 m: under 2 s | the island's population (4 shape sets: 12 tree templates, 3 ruins, 2 of blocks) read from island.pop, frozen, fitted and planned: 0.29 to 0.30 ms and 4.73 M at 1 m and at 0.25 m. With its templates made (12 trees grown, 3 ruins read and fitted): 4.0 to 4.25 ms and 62.6 M at 1 m, 55 to 57.5 ms and 738 M at 0.25 m | 8.2 to 8.9 | met for the island's population; the 12 x 6 case was not built, since stage 1 has no shape generators |

The start-up row is `bench/chunk_stages` stages 36 to 39 (new), run
directly, two runs each. Stage 36 is the population alone (`pop_of`), stage
37 the whole Decor the viewer builds (`decor_of`), stage 38 the 12 tree
templates alone (3.25 to 3.75 ms and 56.4 M at 1 m; 42.5 to 45 ms and
562 M at 0.25 m), stage 39 island.pop's `{name}`s worked out and substituted
(0.05 ms and 0.84 M). So reading, freezing, fitting and planning the
population is about 3.9 M instructions, and the start-up cost is the
viewer's trees.

Not targets, recorded with them:

- **Coarse levels.** A scatter layer placed at level L costs about 4^L
  times a level-0 chunk, since a level-L chunk holds 4^L times the
  instances and each is walked at its fine size: mode 8's layer at level 1
  27.2 M and 1.4 ms, at level 2 79.1 M and 3.7 ms (load 5.0 to 5.6).
  Caching coarse templates by variant, turn and phase where every
  probability is 255 is deferred.
- **Ground slots above level 0.** Above level 0 a candidate is judged at
  its fine column, bit for bit level 0's, except for ground slots and
  regions zones, which are read at the coarse column holding it. On the
  island 19 of 20 trees in the level-1 forest chunk are level 0's. Open.
- **The March share.** Every per-column cost above is plain March code. Its
  gaps have reduced cases: GAPS S43 to S47.

## Save and load (Strata.Save), measured against the design's budget

`scripts/save_times.sh` builds `savecheck` and prints these rows; release
build, a flat world of two blocks at 1 m, a stream of radius 2 x 1 (75
chunks over 8 regions). Judged on 2026-11-19 at a load average of 7.5 (the
rule: only under 8); two runs before it, at loads 8.4 and 8.6, gave the
same figures within a tenth.

| What | Target | Measured | |
|---|---|---|---|
| `Strata.Save.tick` on the frame, nothing to write | under 0.05 ms | 0.001 ms (mean of 2000 ticks) | met |
| `Strata.Save.tick` on the frame, starting a region write | under 0.5 ms | 0.012 ms mean, 0.016 ms worst (7 ticks, each starting a region of about 9 edited chunks) | met |
| A region of 512 edited paletted chunks, encoded and written on a worker | under 50 ms | 183 ms: 169 ms encoding 16.4 MB, 14 ms writing (the write was 2.3 to 2.6 ms in the other runs) | missed |
| First frame of a loaded world, compared with a new one | no slower than one extra region read per wanted region | 8.3 ms slower (12.5 ms against 4.3 ms to settle the 75 chunks); 8 region files read, one read and decode 4.0 ms, so the allowance was 32 ms | met |
| `flush` with 100 dirty regions | under 2 s | 164 ms (100 regions of one edited chunk each) | met |

- **The miss.** Encoding is one March loop over each chunk's 32768 voxels
  (the palette rebuilt from content, Task 1's ruling) and CRC-32 over the
  file, about 10 ns a voxel in all; Task 1 measured the same encode at 266
  ms under load 71. This is GAPS S45 (a loop pays per turn for array calls,
  a scheduler poll and a stack save), not something the store can order
  differently: the Strata code is left plain. It runs on a worker, so the
  frame does not see it; what it bounds is how soon a heavily edited region
  is on disk. The design's lever if it matters first is the region's size.
- **Starting a write** was 2.2 ms mean and 3.1 ms worst when the frame
  compacted each loaded chunk and hashed it to see whether it still
  differed from its generation. The worker does both now
  (`Strata.World.region_raw` hands chunks over as they are).
- **Not measured here:** `release_written` costs a hash and a coarse copy
  (five passes over a chunk) on the frame for each written chunk the world
  gives up; `tick` gives up at most 2 a frame.
- `set_section` with a 4 MB value costs what it costs with 10 bytes: 20000
  calls in 5.5 ms either way (printed by the library's test, not judged).


# Translucent order inside a chunk

The addendum of 2026-11-19 to `docs/2026-11-10-renderer-design.md`: a chunk
whose translucent quads can cover one another carries eight sorted lists of
them, one for each way a ray can run, and each list is drawn only where the
eye's rays run its way. Measured 2026-11-19 on the development machine with
other sessions building beside it (load average 9 to 16), so instructions
are the figure to trust for the mesher and the medians for the frames.
"Before" is 13de642 with only the new viewer scenes added.

## Frames

`scripts/bench.sh` (offscreen, 1280 x 800 at the display's scale, light
mode 4), the match as it stands and then three fixed scenes with
`STRATA_COMBAT=0 STRATA_SHORE=0 STRATA_SCENE=n STRATA_FRAMES=1500`. Times
in ms, median / 99th percentile; "after" is the pass that holds the
translucent quads (water, composite, translucent, particles, interface).

| run | frame before | frame after | GPU before | GPU after | last pass before | last pass after |
|---|---|---|---|---|---|---|
| the match, run 1 | 4.06 / 5.43 | 4.04 / 5.54 | 4.06 / 4.65 | 4.04 / 4.56 | 1.31 / 1.67 | 1.32 / 1.43 |
| the match, run 2 | 4.07 / 5.42 | 4.03 / 5.21 | 4.07 / 4.53 | 4.04 / 4.51 | 1.32 / 1.47 | 1.32 / 1.45 |
| scene 23, the island's lake | 3.42 / 3.90 | 3.44 / 3.83 | 3.48 / 3.76 | 3.49 / 3.78 | 0.99 / 1.19 | 0.99 / 1.19 |
| scene 142, the panes from above | 6.09 / 6.72 | 5.68 / 6.23 | 6.08 / 6.67 | 5.67 / 6.21 | 3.19 / 3.67 | 2.78 / 3.24 |
| scene 145, between two panes | 17.60 / 18.94 | 15.71 / 17.10 | 17.61 / 18.86 | 15.70 / 16.98 | 15.24 / 16.56 | 13.35 / 14.74 |

The match and the lake are unchanged: nearly all their translucent chunks
are a water surface in one plane, which carries no lists and is drawn as
before. The pane scenes are cheaper, not dearer, although a chunk with
lists is drawn with up to eight commands: a pane's far faces are no longer
shaded, and every water pixel traces rays. Scene 145 fills the screen with
see-through surfaces several deep and was over 8.33 ms before and after.
Ordering the translucent commands on the CPU stays in the microseconds
(`sv_stat(5)`); the number of indirect draw calls is unchanged.

## Meshing

`bench/mesh_translucent/run.sh`: one `Strata.Mesh.build` of a chunk alone
in air, a 200-build run minus a 0-build run, instructions retired a build.
Bytes are the chunk's mesh.

| chunk | translucent quads | before | after | bytes before | bytes after |
|---|---|---|---|---|---|
| a pond in stone (tops in one plane: no lists) | 1 | 48.10 M | 48.05 M | 344 | 344 |
| the pane scene (pool, three panes, wall, shelf) | 76 | 43.86 M | 45.31 M | 608 | 4 704 |
| glass scattered through a 10-voxel cube | 334 | 38.42 M | 45.68 M | 2 672 | 13 360 |
| the same through a 12-voxel cube (over 512: listed, not sorted) | 703 | 40.05 M | 41.94 M | 5 624 | 28 120 |
| the same through a 16-voxel cube | 1 704 | 43.63 M | 48.47 M | 13 632 | 68 160 |
| stone only, the pane scene's shapes | 0 | 43.69 M | 43.77 M | 1 824 | 1 824 |

A build is about 2 ms of CPU here either way; the timer's 50 us steps do
not resolve the differences, the instruction counts do. The order costs
3% on the pane scene and 19% at 334 scattered quads; the sort compares
every pair of an octant's quads, so the bound of 512 keeps the worst chunk
to roughly a build and a half. A chunk with lists holds each quad once
more for every list it is in: five times the bytes for glass (four lists
and the quads themselves, which the renderer does not keep), nine for a
block seen from both sides. The pool in the pane scene is such a block,
hence its factor of 7.7.

Not measured: a world with many glass-heavy chunks (the viewer has one
see-through block that collides), and flowing water in a chunk that also
needs lists, which is re-meshed as it moves.

## Interface toolkit (Strata.Gui): a typical screen's cost per frame

The viewer's settings screen (`STRATA_SETTINGS=1 STRATA_GUI_TIMES=1`, scene 1,
1280 x 800, M3 Max, load average about 10 after a stretch near 370): a panel,
a scroll region of eleven rows (five sliders, a field, a choice list, a
toggle, three labels), two buttons, and the choice list open — 225 quads.
Each line is one frame in sixty, two runs of 300 frames.

| | microseconds a frame |
|---|---|
| `tick`: read the actions, lay out, interact, build the draw list (`Strata.Gui.run`, text measured through `Strata.Text`) | 55 to 79 |
| `paint`: the draw list into `Strata.Ui` and `Strata.Text` | 17 to 30 |
| together | 72 to 109 |

Under the design's goal of well under 0.2 ms. The layout measures text
through C several times a control (fit, track, draw); if a larger screen
needs it, the measures are the first thing to cache.

## Props as shapes (population stage 4), against the design's budget

Design: `docs/2026-11-19-shapes-design.md`, section 10. The viewer with
`STRATA_PROPS=1`: the forest's twelve tree variants stand as shapes of
0.25 m voxels on the 1 m island, drawn and traced by the body path from
shared meshes. March main, release build, 1280 x 800 offscreen, light mode
4, seed 7. Load average 8 to 10 (1 min) while these ran, after hours above
200: at the edge of what is judged, so they are a first reading and not a
verdict. Frame figures are one frame each, the last of a 300-frame run
(`STRATA_SLOW=1`), not medians.

| what | budget | measured |
|---|---|---|
| a standing prop, March a frame | none | none: 0.06 ms of March a frame stamped, 0.07 as props (sync 0.01) |
| the default view (radius 10, four levels), scene 3 | holds the frame budget | 1,382 props standing in 9,369 renderer slots; GPU 6.5 ms a frame (geometry 3.3, light 1.5) against 2.7 (1.1, 0.6) stamped; the shim 0.83 ms against 0.46 |
| 5,000 props in view | holds the frame budget | not reached: the island's near field holds 1,382, and 5,000 would need about 34,000 slots and rows against the 16,384 the rays' table holds |
| listing a chunk's props (worker) | within the scatter layer's cost | over: 2.37 ms a surface chunk (441 chunks, 1,054 props, 1,046 ms on one thread), because the listing works out its chunk column's ground again |
| a cut through a trunk (0.9 m sphere) | under 5 ms of March | 1.42 ms: 53 voxels taken, the tree split into a standing stump, 3 loose parts and 46 crumbs |
| the cut drawn | within two frames | the frame after: the carved shape is meshed and uploaded in `Strata.Render.shapes` on the main thread |
| start-up | none set | the twelve trees at 0.25 m built in about 40 ms more; their 48 prototypes (four turns each) in 47 ms |
| streaming the near and far field from cold | none set | 7.9 s for 11,971 chunks as props, 8.2 s stamped: no slower |

What the numbers say:

- Standing costs nothing in March, as designed. The cost is in the GPU:
  a tree at 0.25 m has many times the quads of its 1 m stamp, and each is
  a row the rays step through. 6.5 ms leaves room at 60 frames a second
  on this machine.
- The slots are the limit that will be met first. An instance takes a
  slot for each 32-cubed part of its prototype that draws, 4.4 on
  average here (a tree 43 voxels wide is 2 x 2 x 2 parts). Drawing every
  instance of a prototype part in one batch, as the shared-mesh batch
  does for chunks, would take the slots back.
- The listing is the one budget missed. It should come out of the column
  stage, which already holds the ground it needs.

Not measured: the frame while many chunks load (each new prototype is
meshed on the main thread once, 48 in all); a blast of the ground under
several trees; frame time over a run rather than at its end; anything at a
load under 8.

**Goldens.** `props-tree` (scene 130, one oak as a prop), `props-forest`
(scene 3), `props-tree-cut` (the oak 20 frames after a scripted cut: the
stump standing, the crown a falling body) and `props-tree-fallen` (the
same run at 5 s). Each rendered twice differs by at most 0.05% of pixels.
`props-tree-fallen` rests on physics' stepping, which another session is
repairing; if it moves, look at the picture and store it again.

**Through a save.** `scripts/props_check.sh`: the viewer cuts scene 130's
tree with a store open and quits; a second run of the store, which cuts
nothing, stands the same number of shapes with one prop remembered, read
from the region's `shapes` section.

## Water pressure, and water out of sight, against the design's budget

Design: `docs/2026-12-31-water-pressure-design.md`. `bench/pressure.march`
and `bench/fluid_step.march`, release builds, Linux container of 4 cores
shared with other builds (load average 7 to 10): a first reading.

| what | target | measured |
|---|---|---|
| a step with pressure off | no change | 14.6 us a cell-step against 14.4 before, one run each; the same world hash in the viewer after a lake breach and after a drain, 300 frames each |
| 8 searches of 2,048 cells | 8 ms on the worker | 1.8 ms in C; 315 ms in March, which is why it is in C |
| a U-tunnel of 200 voxels, one side filled, level within | 10 s | 204 steps, 6.8 s at 30 steps a second; both sides 192 eighths high; the dearest step 20 ms on the worker |
| 256 held chunks, memory | 10 MB | not measured; 8.4 MB by size when every chunk is mixed (32 KB of cells each), less for chunks of one block |
| 256 held chunks, main thread | nothing beyond the fluid's edits | over: `Fluid.wants` 2.6 ms with 4,096 active cells, `Stream.hold` 1.0 ms with 256 chunks; `Sim` runs both four times a second |

What the numbers say:

- The first version moved water between one source and one outlet at a time
  and took 353 steps for the U-tunnel. A source now goes on to the next
  outlet, and an outlet to the next source, in one step.
- The dearest step of the U-tunnel is not the search's doing: one body costs
  about 0.2 ms to search.
- `wants` could be worked out on the fluid's worker with the step. It is on
  the main thread for now.

## The timing targets that were missed (1 January 2027)

Release builds on a 4-core Linux container with no GPU, old code and new on
the same machine. For a surface chunk it is about two and a half times slower
than the machine most of this file was measured on, so compare the two columns
with each other and not with older tables.

| what | target | before | now | |
|---|---|---|---|---|
| `Shapes.sweep` beside ten props, over the world's sweep | 5 us | 6.9 us | 2.1 us | met |
| far map, tops of one chunk | 0.02 ms | 0.0245 ms | 0.009 ms | met |
| `Fluid.wants`, 4,096 active cells | | 2.2 ms | 0.54 ms | |
| `Stream.hold`, the same 256 chunks again | | 0.75 ms | under 0.01 ms | |
| `set_focus` into a new chunk, 3,087 chunks loaded, mean / worst | | 4.5 / 5.8 ms | 2.0 / 2.6 ms | |
| the same, four far levels, 14,348 chunks | | 26 / 42 ms | 8 / 14 to 19 ms | |
| surface chunk at 1 m, median / worst | 1 / 3 ms | 9.5 / 17.5 ms | 5.0 / 6.5 ms | missed |
| the same with the ivy example (`STRATA_GROWTH=1`) | | 22.8 / 36.4 ms | 11 / 14 ms | |

`set_focus` and its bench: `forge bench focus` (`FOCUS_LEVELS`, `FOCUS_WALK`).
Chunk times: the viewer with `STRATA_CHUNK_TIMES=1`, which now also prints a
fingerprint of every voxel it made.

Nothing that is made has changed. The fingerprints of the 200 surface chunks
are the same with and without growth. Tests hold the order chunks arrive in,
with one focus and with two, and the chunks `wants` names, to the numbers the
old code gives.

A surface chunk's time is now spread thin: no single function takes a tenth of
it. Reaching 1 ms would take a different method (fewer density samples, or the
column pass in C), not more of this.
