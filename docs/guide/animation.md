# Animation

Jointed voxel figures (people, creatures, vehicles) built and animated in
code. Design: `docs/2026-11-11-animation-design.md`; rulings:
`docs/animation-ledger.md`.

`Strata.Rig` describes a figure once: a voxel size in metres, a palette of
255 entries (colour, roughness, emission; 0 is empty), up to 64 parts in a
hierarchy, each with a grid of up to 128 voxels a side, a pivot in its
parent's voxels, an anchor (the point of its own grid it turns about) and
a rest rotation; sockets, masks (subtrees) and legs. `Strata.Rig.meshes`
meshes each part greedily in pieces of 32 voxels a side, in
`Strata.Quad`'s layout with the palette index in the texture field.
`Strata.Clip` describes an animation against a rig: turn and move keys
(step, straight or smooth), marks, a stride, and `swing` and `spin`, which
write ordinary keys. `Strata.Anim` uploads them and runs the figures: the
pose arithmetic is C (`native/strata_anim.h`, bound by
`native/strata_anim.c`), one world per process, posed by `update(dt)`.

```march
let r0 = Strata.Rig.colour(Strata.Rig.new(0.1), 1, 0.8, 0.2, 0.2, 0.5, 0.0)
let (r1, body) = Strata.Rig.part(r0, -1, 0.0, 0.0, 0.0, 2, 10, 2)
let (r2, arm) = Strata.Rig.part(Strata.Rig.box(r1, body, 0, 0, 0, 1, 9, 1, 1), body, 1.0, 10.0, 1.0, 2, 10, 2)
let rig = Strata.Rig.box(Strata.Rig.anchor(r2, arm, 1.0, 0.0, 1.0), arm, 0, 0, 0, 1, 9, 1, 1)
let wave = Strata.Clip.mark(Strata.Clip.swing(Strata.Clip.new(rig, 1.0, true), arm, 0.0, 0.0, 1.0, 30.0, 1.0, 0.0), 0.25, 7)

let (a1, rig_id) = Strata.Anim.finish_rig(Strata.Anim.open(256), rig)
let (a2, wave_id) = Strata.Anim.finish_clip(a1, wave)
let (a3, fig) = Strata.Anim.spawn_at(a2, rig_id, 0.0, 0.0, 0.0, Strata.Math.Quat.identity())
let a4 = Strata.Anim.play(a3, fig, 0, wave_id, 0.2, 1.0, 1.0, -1, false)   -- layer 0, every part

-- every frame
let a5 = Strata.Anim.update(a4, dt)
let poses = Strata.Anim.matrices(a5, fig)     -- 12 floats a part: a 3x4 in world space
let steps = Strata.Anim.marks(a5)             -- (figure, layer, tag, weight), in time order
```

The frame loop. A game moves its figures, asks for feet, gives the camera,
updates once, asks its questions, then draws; the renderer was handed the
rigs once and reads every listed figure's pose itself:

```march
-- once, after the rigs are finished: meshes, ray shapes and palettes, shared by every figure of a rig
let sl1 = Strata.Render.figures(sl0, a4, [rig])

-- every frame, in this order
let b1 = Strata.Anim.place(a4, fig, x, y, z, facing)          -- where the game puts it (no physics)
let b2 = Strata.Anim.ground(b1, fig, world, 1.0)              -- foot placement for a rig with legs: before update
let b3 = Strata.Anim.view(b2, planes, ex, ey, ez, 0.0)        -- the camera's six planes: out of view poses 1 update in 4; give it every drawn frame
let b4 = Strata.Anim.update(b3, dt)
let hit = Strata.Anim.hit_ray(b4, ex, ey, ez, dx, dy, dz, 100.0, -1)   -- figure, part, voxel, distance
let shown = Strata.Render.draw(1.0)                           -- each figure 1.0 of the way to its last pose
```

Answers (marks, sockets, hits) never depend on the camera: a query poses
a stale figure first. Give `view` every frame you draw, even one with no
`update` (a 60 Hz update under a 120 Hz display): the renderer lists figures
against the last view given. A hit ray poses only the skipped figures it
could reach, so one every frame, as above, is cheap. `Strata.Anim.open` again
voids every rig and clip id (they start at 0 again; hand the new rigs to
`Strata.Render.figures`, which re-uploads them), and figure ids start at 0
again too, so drop every id held from the old world. `Strata.Anim.traced(a, fig, true)` puts up to 64
figures among what the light pass's rays hit (their shadows, reflections,
sky darkening and glow); the rest are drawn plain and cast their sun
shadow from a shadow map. `attach` hangs one figure from another's socket
(a torch, a sword). `override`, `aim`, `reach` and `spring` work after the
layers, in that order.

Every figure of a rig shares its palette; colour for one figure alone lies
over it:

```march
let c1 = Strata.Anim.tint(a, fig, 0.1, 0.2, 0.9, 0.4)              -- linear colour, how much of it 0..1; stays until set again
let c2 = Strata.Anim.flash(c1, fig, 1.0, 1.0, 1.0, 0.8, 0.12)      -- a hit: over the tint, fading to it in 0.12 s of updates
let c3 = Strata.Anim.clear_tint(c2, fig)                           -- neither
```

A tinted figure is lit like any other. Above half strength it also glows a
little, so a flash reads at night: keep a lasting tint at 0.5 or under. The
glow shows on the figure and in mirrors but lights nothing round it. What
hangs from a figure is a figure of its own and keeps its colours. Colour
changes no mark, socket, hit or `hash`.

A game links the kernel beside the renderer (forge does not build a
dependency's C sources). A game that draws lists both:

    [ffi]
    sources = ["../strata/native/strata_vk.c", "../strata/native/strata_anim.c"]
    link = ["-I../strata/native", "-I/opt/homebrew/include", "-L/opt/homebrew/lib",
            "-lglfw", "-lvulkan", "-Wl,-rpath,/opt/homebrew/lib"]

`strata_anim.c` includes nothing from Vulkan or GLFW and needs no library;
one that animates without drawing lists it alone:

    [ffi]
    sources = ["../strata/native/strata_anim.c"]
    link = ["-I../strata/native"]

In the viewer (`viewer/lib/figures.march` holds its example rigs and clips:
the humanoid with seven clips, a torch, a sword, a bird, a fish and a cart):
`G` spawns 64 wandering humanoids (opening a figure world if none is),
`K` switches foot placement and springs, `T` switches the 8 nearest
humanoids between plain and traced, `V` hands the nearest a lit torch, and
the crosshair's hit ray outlines the part it meets. `STRATA_ANIM_METER=1`
prints once a second
`anim: figures f posed p stale s parts d traced t update u ms`. Scenes 31
to 41 show the figures (`STRATA_SCENE=n`): 37 the stairs, 38 the sword
mid-swing, 39 the creatures by the lake, 40 the arena (512 runners; for
timing, `STRATA_ARENA_LOG=1`, `STRATA_ARENA_RAYS=n`), 41 figure shadows
under leaves; 150 shows tints and flashes and 151 a flash beside a mirror
(`STRATA_TINT=0` for the same figures without). Measurements are in `RESULTS.md`.

`scripts/anim_check.sh` builds `animcheck/` and runs its scenes; to see the
chain's matrices at t = 0, 0.25 and 0.5:

    (cd animcheck && forge build --release) && ANIMCHECK_SCENE=table animcheck/.march/build/release/animcheck
