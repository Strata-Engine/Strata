# The island: world generation

## The island

The world is an island 2 km across, read from `Strata.Atlas`: rivers run
to the sea in their channels and lakes stand at their spill level. Under
its surface the land is a 3D density (`Strata.Lattice`) with overhangs and
caves that open here and there, its steepest slopes relaxed to scree
(`Strata.Thermal`), grass over dirt over stone laid by `Strata.Surface`.
Trees, grown at start-up by a procedural branching generator (oak, birch,
pine, willow), stand across chunk borders; ruins stand on the atlas's sites
with the ground pulled up to them; posts and tall grass stand on the grass.
All four are declared in `viewer/assets/island.pop` and placed by the
population (see [Population](population.md)).

**The atlas cache.** The atlas is one pass over the whole island (height,
erosion, drainage, rivers, lakes, regions, sites); at 512 x 512 samples it
takes seconds to build, so `Strata.Atlas.load_or_build(dir, def, seed)` keeps
it in `dir` (the viewer's `.march/atlas`) under a name made from the
definition and the seed, and reads it back in tens of milliseconds. Change a
setting of the definition and a new atlas is built beside the old.

**The generator calls a game makes.** A generator is a pure function of a
chunk key and a seed, and may carry a second one, its stamps:

```march
-- the chunk function, and the replay of its template pass alone
let g = Strata.Terrain.with_stamps(Strata.Terrain.gen(fn (k, seed) -> chunk(k, seed)),
                                   Strata.Terrain.Stamps(fn (k, seed) -> stamps(k, seed)))
let w = Strata.World.new(reg, g, seed, 0.25)          -- metres a voxel

-- which voxels of a chunk a placed structure wrote: its index + 1, 0 for none
let st = Strata.Terrain.stamps(g, k, seed)            -- all zeros without stamps

-- a crater: a sphere whose radius varies by direction, up to 1.3 times
let o = Strata.Edit.blast(Strata.Stream.world(s), x, y, z, 6, crater_seed, 0)

-- tuning: drop every unedited chunk and remake it from a new generator
let s2 = Strata.Stream.regenerate(s, g2)
```

Stamps are not stored: a game asks for them when it needs them (a blast on
a ruin), and a stamped voxel that is now air was removed by an edit.

**The scale rule.** Everything the generator knows is in metres: lengths,
heights, noise periods. The world's scale (metres a voxel, given to
`Strata.World.new`) only decides how finely that shape is cut into voxels,
so the same seed makes the same island at any scale that divides a metre
(1 m, 0.5 m, 0.25 m a voxel): the ground, the water, the trees (the same
tree in the same cell, its slope measured over a metre each side), the
ruins (authored at 1 m a voxel and fitted with `Strata.Template.fit`, so a
ruin is as many metres across) and the lantern posts (rolled per square
metre) stand where they stand, in metres, to within a voxel of the coarser
scale; `viewer/test/island_test.march` checks it at 1 m and 0.5 m. Two
parts are still tuned at 1 m: the thermal scree (its reach is counted in
voxels, so a steep slope relaxes less at a finer scale) and the cave and
density sampling lattice (its spacing is in voxels). Voxel counts (a blast's
radius, a chunk's 32) stay voxels. The stream's focus and `Strata.Query.raycast` take metres;
the renderer, the camera, edits and `Strata.Fluid` work in voxels. The
viewer's fixed scenes are posed at 1 m; `STRATA_SCALE=0.25` runs it finer.

**The parameter file.** The viewer's generator settings (the atlas
definition, the detail and density noise, the cave thresholds, the surface
lines, the tree kind, each region's tree density, species mix and cave
factor) are lines of `viewer/assets/island.gen`, `name = value`, read at
start and again on `R` (or `STRATA_REGEN=1` in a scripted run). Some
numbers stay in the code: a site's radius (12 m) and the island mask's
relief (up to 60 m over the sea before erosion) in `Strata.Atlas`; and in the
viewer the reach of a lake's rim clamp (4 m), the room left over the ground
for trees and ruins (`feature_top`, 18 m), how far a tree may reach
(`max_reach`, 10 m), how far past an area rivers are looked for
(`reach_m`, 64 m), a river channel's depth (up to 1.5 m) and the tree
species' shapes (`StrataViewer.Trees`). A name the
file leaves out takes the code's default and is said once a load; a name it
does not know, or a line it cannot read, is said and ignored. Regenerating
first finishes the fluid's step in flight and starts the fluid afresh, then
drops every chunk nobody edited and makes it again.

Environment switches for scripted runs are listed at the top of
`viewer/lib/strata_viewer.march`: a fixed scene (`STRATA_SCENE`), a frame
count and screenshot (`STRATA_FRAMES`, `STRATA_SHOT`), offscreen timing
(`STRATA_OFFSCREEN=1`), view radius, window size, quad capacity.

    scripts/golden.sh            # render the fixed scenes and compare with test/golden/
    scripts/golden.sh --update   # re-store them; look at each before committing

`viewer/` is the renderer's test bed. `demo/` runs the core headless and
prints what it cost; see `RESULTS.md`.
