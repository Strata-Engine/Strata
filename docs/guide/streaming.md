# The core: blocks, chunks and a streamed world

## A first world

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

-- each frame: tick, upload finished meshes, free unloaded chunks
let (s2, meshes) = Strata.Stream.take_meshes(s1)
let (s3, gone) = Strata.Stream.take_unloads(s2)

-- edit: the outcome carries the dirty chunks and a change record
let s4 = Strata.Stream.apply(s3, Strata.Edit.fill_sphere(Strata.Stream.world(s3), 0, 0, 0, 6, 0))
```

Levels of detail (the far field, Part F of
`docs/2026-11-10-renderer-design.md`): a generator made with
`Strata.Terrain.gen_levels(f, max_level)` makes a chunk for a key of any
level up to `max_level` (`Strata.Coord.key_at(cx, cy, cz, level)`): 32
voxels a side, each `scale * 2^level` metres, so it should be solid where
any fine voxel under it would be. `Strata.Stream.config_levels(6, 3, 8, 4,
10, 1, 4)` also keeps, for each level 1..4, a box 10 of that level's
chunks out and 1 up and down about the focus; `take_meshes` returns meshes
of every level (`Strata.Mesh.level`). Edits stay at level 0: a coarse
chunk has the edited level-0 chunks under it coarsened over it
(`Strata.World.coarsen`; the stream does it on the worker that generates
the chunk), and an edit makes its ancestors stale (`Strata.World.stale`),
which the stream puts through its generation queue again without waiting.

## Holding chunks

`Strata.Stream.hold(s, name, keys)` keeps level-0 chunks loaded wherever the
focus is, at most 256 (`hold_max`) a name. Each call replaces what that name
held, and an empty list lets go. They are generated after everything the
focus wants. A chunk loaded only because it is held is in the world, so it
can be read, edited and simulated. It is not meshed or drawn, so it is not
in the light volume, and the readers of `take_changed_for` are not told of
it. When the focus comes near it becomes a chunk like any other. Moving
water uses this: see `fluids.md`.

## The far field

Past the near chunks the world goes on in rings of coarser chunks (Part F
of `docs/2026-11-10-renderer-design.md`): level L is 32 voxels a side,
each `scale * 2^L` metres, and each level reaches twice as far as the one
before. A game asks for it with `config_levels` and a generator made with
`gen_levels`, and draws it with the same two calls as before:

```march
-- level 0 out 10 chunks (3 up and down), levels 1..4 each 10 of their own chunks out and 1 up and down
let s0 = Strata.Stream.start(world, Strata.Stream.config_levels(10, 3, 8, 4, 10, 1, 4))
-- each frame, as always: the renderer takes meshes of every level
let (r2, s2) = Strata.Render.sync(r, Strata.Stream.tick(s1))
```

- **One level draws each region.** `Strata.Render.sync` applies the rule
  in `Strata.Slots`: a coarse chunk is kept undrawn, its mesh held, while
  its eight children all have meshes; a fine chunk is drawn only when its
  seven siblings have theirs. While fine chunks arrive the coarse one
  stands in for them, and when they leave their meshes stay on screen
  until the coarse one's mesh is uploaded (`Strata.Render.retained`).
- **Each level loads its whole box**, under the finer levels too, but a
  coarse chunk over chunks that will be drawn is not meshed. Each level's
  meshed inside is snapped out to whole chunks of the level above, so the
  levels meet on whole coarse chunks.
- **Lit without rays.** A coarse chunk is lit by the sun and the sky alone,
  as light mode 1 lights everything; it is not in the light volume, casts
  no shadow and is reflected only as sky. `Strata.Render.set_far_light`
  gives it shadows, sky light and reflections from a height map
  ([lighting](lighting.md)).
- **Seams.** Where two levels meet the ground can step by one coarse voxel,
  and a ring passing over terrain changes its shape once. The fog closes
  at the outer ring.

In the viewer the far field is on: four levels, to 5.1 km at 1 m a voxel
(1.3 km at 0.25 m). `STRATA_LEVELS=n` sets the number of levels, 0 the near
field alone. Scene 135 is the island from its highest hill, 136 a ring
boundary over the ground; their numbers are in `RESULTS.md`.
