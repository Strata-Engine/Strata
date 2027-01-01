# Lighting

Light is ray traced against the voxels themselves, on the GPU, so it follows
an edit on the frame the edit is drawn. Design:
`docs/2026-11-10-lighting-design.md`.

- The sun casts shadows. Leaves cast dappled shade from the holes in their
  texture.
- Smooth blocks mirror: water and ice reflect the land and the sky, and carry
  the sun's glint. Anything not fully rough carries a softer highlight.
- Open sky lights what it can see, so it is darker under a canopy or down a
  tunnel.
- Blocks that emit light the ground around them, in their colour.

A block's part in this is two registry fields a game already sets:
`Strata.Blocks.with_material(def, roughness, 0)` (0 a mirror, 255 fully
rough, the default) and `Strata.Blocks.with_emission(def, r, g, b, strength)`.

| Call | Does |
|---|---|
| `Strata.Render.set_light_box(radius_h, radius_v)` | sizes the lighting to the stream's radii; once, before the first `sync` |
| `Strata.Render.set_sun(dx, dy, dz, r, g, b)` | the direction to the sun and its colour; the sky and fog follow |
| `Strata.Render.set_time(seconds)` | drives the water's ripples |
| `Strata.Render.set_quality(sky_rays, reflections)` | sky rays per pixel per sample (0 to 8, default 2); mirror rays on or off |
| `Strata.Render.set_far_light(radius, top)` | lights the far field by the shape of its ground; once, before the first `sync`. Off until called |
| `Strata.Render.far_light_on(on)` | turns that off and on again |
| `Strata.Render.far_map_view(on)` | draws the map it works from, for finding faults |
| `Strata.Ffi.Vk.set_lighting(mode)` | 4 everything (the viewer's default), 3 without sky light, 2 shadows only, 1 no rays, 0 the old flat shading |

## The far field

Without more, chunks past the near field are lit by the sun's angle and a flat
sky. `set_far_light(10, 4)`, for a stream of radius 10 with levels up to 4,
keeps a map of the highest solid voxel and its class in every column of every
level, about 2 MB a level. With it, in light modes 2 to 8:

- Hills shade the far ground, and the near ground too: a sun ray that leaves
  the near chunks goes on over the map.
- Far valleys and ravines are darker than ridges (modes 4 and up, but 8, and
  not with `set_quality(0, _)`).
- Water and wet ground reflect far hills (modes 3 to 8).

The map is a height map. Everything under a far arch or a floating island is
in shade, and a far tree is a solid block down to the ground. Far surfaces
take no light from lamps. A reflected far hill is in its blocks' mean colours,
without shadows. Design: `docs/2026-12-31-far-field-light-design.md`. In the
viewer, `STRATA_FAR_LIGHT=1`.

Costs and what misses its target are in `RESULTS.md`.

![A lake at a low sun](../light-lake.png)
![Snow and ice on high ground](../light-snow.png)
![Lanterns at dusk](../light-lantern.png)
