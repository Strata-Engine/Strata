# Known limits

- A saved world is the world at rest: the fluid's active cells, bodies in
  flight and what an entity was seeing are not kept. On loading, a game
  wakes the fluid in the chunks that were edited (`wake_outcome`), and
  `flush` writes loose bodies into the world as blocks.
- A store survives the game crashing, not the machine losing power: March
  has no way to force a file's data to disk (GAPS S49), so after a power
  cut a region can fail its checksum; it is then set aside and its edits
  regenerate away.
- A freshly loaded store shows a saved edit on the horizon only once its
  chunks have loaded: the coarse copies the far field uses are made as
  chunks leave memory and are not saved.
- Water has no pressure unless a game turns it on
  (`Strata.Fluid.with_pressure`). Without it, it does not rise in a pipe or
  push uphill behind a dam, and leaves a lake only over the lip of its
  outlet, so a big lake takes minutes to drain. A wet bed keeps a film of an
  eighth or two.
- With pressure, a body larger than the search's cell limit is levelled a
  part at a time and its far sides can stay apart. The sea pushes water up
  through a tunnel but takes none in, so a lake joined to the sea only under
  water does not drain.
- Water moves only in loaded chunks; at the edge of the loaded world it
  waits. A game can hold up to 256 more chunks for it
  (`Strata.Sim.with_fluid_hold`), at about 0.5 ms of main thread four times
  a second with 4,096 cells moving, and more when the chunks held change.
- Spray is a picture: it meets nothing and carries no water.
- A crossing sea (`Strata.Waves.solve_crossing`) holds at most two wave
  trains at a place. Behind a group of islands the water belongs to the last
  island it passed, so some crossings are missed. Land that touches the edge
  of the depth grid casts no crossing lee, nor does an island narrower than
  half a wavelength. On a shelf wider than the island, or wider than three
  wavelengths, part of the lee can be missed. The browser host does not draw
  the refracted swell.
- A figure has one tint and one flash at a time, over all its parts; a new
  flash replaces the old, and lasts an hour at most. What hangs from the
  figure keeps its own colours. A tint above half strength glows (light mode
  4 and up), and that glow lights nothing round the figure.
- Growth (hang, attach, climb) is placed at level 0 only; coarser levels do
  not show it. It reads the generator, not edits: nothing grows on blocks a
  player placed.
- climb starts only at the foot of a wall beside a column's top, so cave
  walls, trunks and ruins are not climbed. A walk is at most 32 long, and
  lays at most four times its length with branches. A climb layer widens the
  Ground every chunk needs by its length, so a density made of noise should
  be sampled beforehand.
- attach takes at most 64 guests a host and picks variants evenly. Guests
  cannot have guests, and a prop's guest that is cut comes off its host. The
  viewer's example moss stands on stamped trees only: it is left out with
  `STRATA_PROPS=1`.
- A prop stops walkers and entities with boxes, not with its voxels. A walker
  may stop up to 0.25 m from a tree's trunk, and thinner branches may not
  stop it. Leaves stop no one. A falling body meets a prop's own voxels.
- At most 64 props are in the way of moving bodies in one physics step, the
  nearest first.
- A fallen part that rests on another body, such as a crate, is not taken
  over as a shape. A part still falling at a save falls on from rest after
  the load.
- A tree hung in another's crown can swing for more than ten seconds before
  it comes to rest.
- Particles meet the world only if their effect asks, and then as it was
  when they were born: a block placed or dug mid-flight is not seen, nor a
  chunk not yet loaded. They bounce once at most, and water, glass, thin
  blocks, bodies and figures stop nothing (`RESULTS.md`, Particles that
  meet the world).
- Lighting reaches as far as the stream does and no further: nothing outside
  the loaded chunks casts a shadow or is reflected.
- One bounce of light. No light shafts, no refraction, no coloured shadows
  through glass.
- The lighting keeps a byte per voxel on the GPU for every loaded chunk:
  156 MB at the viewer's default radius.
- A lake that fills the view costs about 10 ms of GPU time at 2560 x 1600,
  because each water pixel traces its own rays every frame.
- Light from a small lamp takes several seconds to stop shimmering.
- A reflection shows surfaces lit by the sun and a flat sky term, without
  their own highlights or sky light, and misses thin things far away.
- Without `Strata.Render.set_far_light` the far field is lit without rays.
  With it, far light comes from a height map: everything under a far arch,
  tree or floating island is in shade, far surfaces take no light from lamps,
  and a reflected far hill has its blocks' mean colours and no shadows. The
  map takes about 2 MB a level at radius 10. Where two levels meet the ground can step by one
  coarse voxel; the levels meet on whole coarse chunks.
- Translucent quads are in the right order inside a chunk and between
  chunks, and a pane blends once. A see-through body in a chunk that also
  holds see-through quads is drawn wholly before or after them
  (`docs/2026-12-31-translucent-levels-design.md`). A chunk with more than
  512 translucent quads is drawn in mesh order. Particles are not sorted
  against translucent quads, and the browser preview does not sort at all.
- Model faces light as the nearest of the six axis directions.
- On MoltenVK presentation paces to the display even with vsync off;
  uncapped timing uses `STRATA_OFFSCREEN=1`.
- There is no separate upload path for devices without unified memory:
  the mapped buffer is correct everywhere and slower on a discrete GPU.
- The frame in which the camera enters a new chunk spends about 2 ms in
  `Strata.Stream.set_focus` with a near field of 3,000 chunks, and about 8 ms
  with four far levels and 14,000 chunks, on a 4-core Linux container. See
  "The timing targets that were missed" in `RESULTS.md`.
- Generating an island surface chunk at level 0 costs about 5 ms on that
  container, about half of what it did, against a 1 ms target. The last
  figure from the development machine, 3.7 to 3.8 ms, is from before that. A
  coarse chunk cost about 11 ms and the far field about 30 s to fill from
  cold when last measured, before the March fix of S44 (load 34). See
  `RESULTS.md`.
- The population's limits are listed in [Population](population.md), and the
  shapes' in [Shapes](shapes.md).
- The island's thermal scree and its cave and density sampling are tuned
  at 1 m a voxel: their reach and spacing are counted in voxels, so at a
  finer scale steep slopes relax less and the lattice is finer. The rest of
  the island is the same in metres at any scale that divides a metre.
- March and forge gaps met on the way are in `GAPS.md`.
