# Shapes

Design: `docs/2026-11-19-shapes-design.md`. Plan:
`docs/2026-11-19-shapes-plan.md`. What is solid, and how fallen parts are
kept: `docs/2026-12-31-props-solid-design.md`. Rulings:
`docs/shapes-ledger.md`.

A shape is one voxel object that is not terrain: a grid of the registry's
blocks (`Strata.Body.Grid`, up to 128 a side), the size of its voxels in
metres, a pose and a mode (fixed, kinematic, dynamic). A prop standing on
the ground and a loose physics body are the same thing in two modes, and a
prop knocked loose is handed to physics as the grid it already was.

```march
-- start-up: the prototypes (four a variant, one a quarter turn), and the generator's props
let (sh0, base) = Strata.Shapes.add_set(Strata.Shapes.new(reg, scale), fine_templates)
let gen = Strata.Terrain.with_props(g, Strata.Terrain.TnProps(fn (k, seed) ->
    List.map(Pq.props_with(plan, seed, k, ground, table), fn pr ->
      Strata.Shapes.stand(sh0, Strata.Shapes.proto_index(base, Pq.pr_variant(pr), Pq.pr_rot(pr)),
                          Pq.pr_hash(pr), Pq.pr_xm(pr), Pq.pr_zm(pr), Pq.pr_top(pr)))))

-- each frame: props of chunks that loaded are listed on workers and stood; then drawn
let (sh1, s1) = Strata.Shapes.sync(sh, stream)
let (r1, sh2) = Strata.Render.shapes(r, sh1)

-- a ray: the world, the bodies and the standing shapes; kind 0 world, 1 body, 2 shape
let (hit, kind, id) = Strata.Shapes.raycast_all(sh, physics, world, ox, oy, oz, dx, dy, dz, 250.0, stop)

-- a blast or a blade: voxels within r metres go; what the ground no longer holds is loose
let (sh3, loose, taken, crumbs) = Strata.Shapes.carve_sphere(sh, world, x, y, z, r)
let p2 = List.fold_left(loose, p, fn (q, sp) -> match Strata.Physics.add_shape(q, sp, Strata.Physics.dynamic()) do (q2, _) -> q2 end)
-- after an edit of the world: shapes whose ground went
let (sh4, fallen) = Strata.Shapes.unrooted(sh3, Strata.Edit.world(o), o)

-- a walker's move, stopped by the shapes too
let (p3, swept) = Strata.Shapes.drive(sh4, p2, world, me, vx, vy, vz, dt)
-- entities: walkers, arrows and bodied kinds meet the shapes
let (e1, sh5) = Strata.Entities.shapes(e, sh4)
-- physics: the shapes near what moves are in its way, before each step
let (sh6, p4) = Strata.Shapes.promote(sh5, p3)
-- now and then: fallen parts at rest stand where they lie, and are saved
let (sh7, p5) = Strata.Shapes.settle(sh6, p4, world, Strata.Physics.resting(p4))
-- a path round them
let sh8 = Strata.Shapes.mapped(sh7)
let path = Strata.Nav.find_past(world, Strata.Shapes.blocked(sh8), man, sx, sy, sz, gx, gy, gz, 1200)
```

- **Standing costs nothing.** An unedited prop holds its prototype's grid
  and no other. Nothing steps it; the renderer draws it from the
  prototype's mesh (one mesh for every instance) and gives the rays the
  prototype's light classes, so it is shadowed, shades the ground and is
  reflected as a body is. In light mode 1 (no rays) it casts no shadow.
- **Carved and remembered.** A carved prop gets a grid of its own: the
  parts still held by the ground (`Strata.Shape.held`, physics' rule for a
  pinned body). What happened to a prop is kept by its hash and its chunk,
  so it survives the chunk unloading. `Strata.Shapes.take_dirty` gives the
  bytes of each save region whose memory changed and `adopt` takes them
  back; a game moves them through `Strata.Save.set_region_section` and
  `region_section` under a name of its choice (the viewer's is `shapes`).
- **Falling.** A loose part is a `Strata.Physics` body at its own voxel
  size (the world's divided by 1, 2, 4 or 8), made by `add_shape` of the
  very grid; `Strata.Fracture` and `Strata.Physics.cut` then apply to it
  as to any body.

- **Guests.** What an attach layer grows on props
  ([Population](population.md)) stands with them once `with_guests` is told
  how to list it, after the prototypes are registered and before any chunk
  stands:

  ```march
  let (sh1, moss) = Strata.Shapes.add_set(sh0, moss_fine)
  let sh2 = Strata.Shapes.with_guests(sh1, fn (pr, hash) ->
      List.map(Pq.prop_guests(plan, forest, (pr - base) / 4, (pr - base) % 4, hash), fn g ->
        Strata.Shapes.guest(Strata.Shapes.proto_index(moss, Strata.Growth.gu_variant(g), Strata.Growth.gu_rot(g)),
                            Strata.Growth.gu_hash(g), Strata.Growth.gu_support(g), Strata.Growth.gu_corner(g))))
  ```

  A guest is a shape of its own that shares its prototype. It stands while the
  voxel it sits on does. When that voxel is cut away it falls; when the voxel
  leaves with a part of the host, the guest's voxels join that part's grid; a
  guest that is cut itself comes off. Only that last case is remembered, by the
  guest's own hash: the rest follows from what the host is remembered as.
- **What stops a walker.** Each shape has boxes (`Strata.ShapeBoxes`): its
  voxels that collide and are drawn opaque, taken together in cells of
  0.25 m (a cell half full is full) and merged to at most 64. A shape that
  needs more, as a tree does, has cells of 0.5 m; one that lies turned may
  have 256. Leaves do not stop anyone.
  `boxes_near` gives those about a place, `sweep` moves a box against the
  world and them, `sweep_all` against the bodies too, and
  `drive` is `Strata.Physics.drive` with them. A box that starts inside
  one may leave it. A prototype's boxes are worked out once, on a worker;
  a carved shape keeps its old ones until a worker has the new.
- **Entities.** `Strata.Entities.shapes` sends the kernel the boxes of
  each chunk whose shapes changed. From then on a walking entity is stopped
  by them and stands on them, and a flying one hits them as it hits a block
  (event 2). `tick_past` is `tick` for a game with bodied kinds.
- **Bodies.** `promote`, called before each physics step, puts the shapes
  that a moving body can reach in the way of that step (at most 64, the
  nearest). A falling trunk strikes the trees beside it and may come to
  rest on one. The shape is no body: nothing counts, draws, cuts or saves
  it twice, and there is nothing to take back. `Strata.Sim.step_among` is
  `step` with this in it.
- **Coming to rest.** `settle` takes bodies of fine voxels that sleep
  (`Strata.Physics.resting`) out of physics. Each stands as a shape where
  it lies, turned as it lies, and is saved with the rest of the memory. Cut
  what it lay on, or dig under it, and it is a body again. `settle_moving`
  does it to bodies still falling, for the last save before a game ends;
  `woken` hands those back once their chunks have loaded.
- **Paths.** `mapped` and `blocked` say which world cells shapes fill (an
  eighth of the cell or more). `Strata.Nav.find_past`, `nearest_past`,
  `straight_past` and the rest named so take the answer and go round.

Order matters in one place: after an edit, call `unrooted` and add what it
hands out to physics before `promote` and the step, so that a shape that
lost its ground falls as one body and is not in its own way.

**Limits.**

- Boxes are coarser than what is drawn: a walker may stop half a cell
  from one (0.25 m for a tree), and a part thinner than that does not stop
  it.
- A falling body meets the shapes' own voxels, leaves included, not the
  boxes.
- A part that is still falling when the game is saved falls on from rest.
- A fallen part that rests on something other than the ground or a shape,
  such as a crate, stays a body and is not saved.
- A loose part under 8 colliding voxels is dropped, and voxels that do not
  collide are dropped when a shape is split.
- Each instance takes a renderer slot for each 32-cubed part of its
  prototype that draws, and one row of the rays' table, which holds
  16,384; a slot numbered above that is drawn but not traced.
- A prototype is meshed on the main thread the first time one of its
  instances appears.
- The viewer places props only with `STRATA_PROPS=1` (the stored goldens
  show stamped trees), and rereading the settings (`R`) puts the forest
  back to stamps until the next run.
