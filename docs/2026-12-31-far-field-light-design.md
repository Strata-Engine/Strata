# Light in the far field: design

Status: built: the map and its debug view, far sun, near sun rays that go on,
sky light, reflections. Not built: nothing of the order of work is left out.
Not measured: every GPU figure of the budget, which needs the machine of
`RESULTS.md`. Where the build differs from the first draft, the text below
says so. Date: 2026-12-31.
Follows: `2026-11-10-renderer-design.md` Part F and
`2026-11-10-lighting-design.md`.

## Intent

Past the near chunks, the ground is lit by the angle of the sun and a flat sky
colour. A mountain casts no shadow on the valley behind it. There is also a
visible line where the near chunks end: shade on one side and none on the
other. A lake reflects sky where a far hill should be.

## Goals

- Mountains shade far ground, and shade near ground too.
- Far valleys and ravines are darker than ridges.
- Water and wet ground reflect far hills.
- No visible line where the near chunks end.

## Non-goals

- Shadows of overhangs, arches or far trees one by one.
- Lamps and glowing blocks in the far field.
- Colour bounced between far surfaces.

## What was weighed

- **Put coarse chunks in the light volume.** The volume costs a byte a voxel,
  156 MB at the viewer's radius. Each level would add its own, and the tracer
  would have to change scale during a ray. Exact and too dear.
- **A shadow map of the far chunks.** The far field and the near one together
  hold 3.4 million quads. Drawing them again from the sun each frame costs
  about as much as the geometry pass, and gives no sky light and no
  reflections.
- **A height map, one per level.** Chosen. Far ground is seen from above or
  from the side at a distance. There it is very nearly a height map. One small
  texture serves all three uses.

## The design

### 1. The far map

For each level, a layer of two textures of columns:

- **top**: the height of the highest solid voxel, 16 bits, in that level's
  voxels
- **class**: the light class of that voxel, 8 bits, for its colour

At 10 chunks out a level is 23 chunks or 736 columns a side (the first draft
said 21: the stream keeps a ring one chunk wider than its radius). Five levels
take 736 x 736 x 3 bytes x 5, about 8.1 MB. The heights also get a chain of
half-size copies that hold the *highest* value of each four, a third more for
the height layer: 9.9 MB in all.

The texture wraps, as the light volume does: a column's place is its
coordinate modulo the size. A third texture, `owner`, says for each chunk column
which one is there, and the lowest and highest chunk held in it. A ray never mistakes an old column for a new one.

**Filling it.** Coarse chunks already hand the renderer their light bytes, so
the map is filled there and the game's code does nothing. The worker that
prepares a chunk's light also finds its 32 x 32 tops and classes. The stream's box is a few chunks tall, so the CPU keeps each
chunk's tops and takes the highest across the stack. It uploads 32 x 32
columns when that changes. An edit does the same for its chunk.

Level 0 is in the map so that near mountains can shade far ground.

### 2. The far ray

    bool far_ray(vec3 from, vec3 dir, float max, out float t, out uint cls)

It walks the height map, starting at the level that draws the ground at its
start:

1. In the largest cell of the max chain whose top is below the ray, cross the
   whole cell.
2. Otherwise go to a finer copy. At the finest, the ray has hit.
3. On leaving a level's square, go on in the next level up.

At most 80 steps. (The draft said 48. In the test that lost 1.8% of mirror
hits; 80 loses 0.14%, for the same mean of about 22.) A ray that runs out of steps has hit nothing: a missing
shadow is a smaller fault than a wrong one.

The start is lifted by one voxel of its level along the normal. Without this
the steps of the coarse ground shade themselves.

### 3. Sun

- **Far pixels** cast one far ray toward the sun. Noise in its direction, half
  a degree, softens the edge.
- **Near pixels** already trace the light volume. A ray that leaves the volume
  today sees the sun. Now it goes on as a far ray, whose first heights are
  allowed one voxel of slack, or the ground it just left would stop it. This is what removes the
  line, and gives the valley its mountain shadow.

### 4. Sky light

A far pixel looks at the max chain in eight directions, at three distances (4,
16 and 64 voxels of its level). In each direction the steepest slope up to a
top gives the horizon. The mean of `1 - sin(horizon)` scales `sky_flat`. That
is 24 texture reads and no ray.

It changes only when the map does, so it could be stored per column. Read it
each frame first, and store it only if that is too slow.

### 5. Reflections

`reflected` (`reflect.glsl`) answers the sky when its ray leaves the volume. It now asks
the far ray first. A hit takes its class's mean colour, lit by the sun's angle
and `sky_flat` with no shadow, then the fog at that distance.

Far water does the same with its first ray. It has no ripples at that range, so
a hill's image is a clean mirror. The wave normal breaks it up as now.

### 6. The switch

The draft made it light mode 9. That number already draws the light volume in
the viewer, so it is a switch of its own, and works with modes 2 to 8:
`Strata.Render.set_far_light(radius, top)` asks for the map, and
`far_light_on` turns its use off and on. Nothing is kept or changed without
it, so the present modes keep their pictures. In the viewer
`STRATA_FAR_LIGHT=1` turns it on and 2 draws the map; the default is 0.

Far pixels go through the same memory of past frames as near ones, which is
what softens the shadow's edge. It is cut to 16 frames for them: no edit tells
a far pixel that the ground near it has changed.

## Budget

At 2560 x 1600, on the machine used for `RESULTS.md`. Targets only.

| | target |
|---|---|
| far sun and sky light, a view half far ground | 0.6 ms GPU |
| near sun rays that go on, scene 3 | 0.2 ms GPU |
| reflections, a lake filling the view | 0.5 ms GPU |
| tops of one chunk, on its worker | 0.02 ms |
| memory | 8 MB |

Measured: memory 9.9 MB at radius 10 with five levels, over the target. Tops of
one chunk 0.022 to 0.024 ms on a shared Linux machine, just over; 0.009 ms
since the search skips rows of air and columns already found. The GPU
figures wait for the target machine.

The lake view already misses the 6 ms frame target at about 10 ms. If its part
does not fit, far reflections are left out of that view first.

## Testing

- The far ray against a plain step-by-step walk of the same heights, 10,000
  rays, on the CPU: same hit within one voxel.
- Moving the camera 200 chunks and back gives the same map.
- A new golden: a mountain with a low sun, its shadow across both the near and
  the far ground. Another: a lake with a far hill in it.
- All goldens in the present modes are unchanged.

## Order of work

1. The far map, its upload, and a debug view that draws it.
2. The far ray and the far sun. Near rays that go on.
3. Sky light.
4. Reflections.

## Risks

- **Overhangs.** The map says the ground under an arch is solid to the arch's
  top. A far cave mouth will be dark, which is right by luck. A far floating
  island will shade everything under it as a pillar would.
- **The change of level.** A column's top differs between levels by up to a
  coarse voxel. Shadows may jump when a ring passes. The soft edge hides some
  of that.
- **Bindings.** Checked before step 1, from the compiled shaders. Without
  argument buffers Metal gives one shader 16 samplers, 31 buffers and 128
  textures (31 on the oldest). The light shader is the fullest: 13 sampled
  textures and 9 buffers. The far map's three textures (47 to 49) are bound
  without samplers and read by texel, so the sampler count does not change.
  The layout all shaders share names 17 sampled textures for the fragment
  stage, one over 16; that was so before this work.
