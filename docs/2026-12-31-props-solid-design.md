# Solid props, and fallen parts that are saved: design

Status: built on branch `wip/props` (not merged). Date: 2026-12-31.

What was built differs from the sections below in these points. The reasons
are in `shapes-ledger.md`.

- Section 1. A tree needs more than 64 boxes at 0.25 m, so its cells are
  0.5 m. A walker may stop up to 0.25 m from a trunk, not 0.12 m. A turned
  shape may have 256 boxes: a slanting trunk has gaps in cells of 0.5 m.
- Section 2. A box that the swept one overlaps where it starts does not
  stop it.
- Section 4. A cell is blocked from an eighth of its volume, not a quarter.
- Section 5. Props near awake bodies are not added to physics as pinned
  bodies. Each step is given them as walls of that step only
  (`Strata.Shapes.promote`). Nothing is taken back, so the 30 steps are not
  needed, and no edit can hit one prop twice.
- Section 6. `settle` takes the world as well, and leaves a body where it is
  when neither the ground nor a shape holds it.

Follows: `2026-11-19-shapes-design.md` sections 7 to 9 (its plan's Task 9).
That design says what should happen. This one settles how.

## Intent

A prop is a fine shape that stands in the world without being world blocks.
Today only rays and carving can touch one. A walker goes through a tree
trunk, a falling trunk goes through its neighbours, and a tree that was cut
down is gone after a reload.

## Goals

- Walkers, entities and bullets are stopped by props.
- Falling bodies hit standing props and rest on them.
- A fallen part comes to rest, leaves physics, and is saved.
- A path from `Strata.Nav` goes round a trunk.

## Non-goals

- Props that a walker can push.
- Exact per-voxel collision for walkers. Boxes are enough.
- Site layers as props (the ruins' loose parts). That is a separate change
  to `Strata.Population`.

## The design

### 1. Boxes

Each prototype gets a list of boxes, worked out once when it is registered.

1. Take the voxels that collide and are drawn opaque. Leaves are cutout, so
   a walker can push through a crown.
2. Group them into cells of 0.25 m, or of one voxel where voxels are larger.
   A cell is full if at least half of it is.
3. Merge full cells greedily into boxes along x, then z, then y.

A prototype has at most 64 boxes. If the merge gives more, double the cell
size and try again.

A carved prop gets its boxes from its own grid, on the worker that remeshes
it. Until they arrive it keeps the old ones, so a hole opens a few frames
after it is seen.

A settled shape lies at an angle, but a walker's sweep only knows boxes that
line up with the world. So its grid is first resampled into world-aligned
cells at its pose. After that all boxes are the same kind.

### 2. Who asks

    Strata.Shapes.boxes_near(s, x0, y0, z0, x1, y1, z1)   -- list of boxes, metres
    Strata.Shapes.sweep(s, w, x, y, z, hx, hy, hz, dx, dy, dz)       -- world and shapes
    Strata.Shapes.sweep_all(s, p, w, x, y, z, hx, hy, hz, dx, dy, dz)  -- and bodies

They answer `Strata.Query.Swept`, as `Query.sweep` and `Physics.sweep` do.
The two existing sweeps do not change, so a game without props pays nothing.

The rule for one axis stays the one in `Query.move_axis`: move, find the
nearest face the box overlaps, back off by 0.0001 voxel. Shape boxes join the
search for that nearest face. Running the world's sweep and then the shapes'
would be wrong: the second could push the box back into a wall.

### 3. Entities

The entity kernel holds its own copy of the world's solid voxels
(`native/strata_ent.h`). It gets a box list per chunk beside that copy:

    int en_boxes(EnWorld *w, int cx, int cy, int cz, const float *boxes, int n);

- A box is listed in every chunk it touches.
- `en_obstacle` tests the boxes of the chunks its range covers.
- The voxel ray that bullets use also tests them.
- `Strata.Entities.shapes(e, s)` sends the chunks whose props changed. It uses
  a list of its own, like a named reader of the stream, so it does not
  compete with the renderer's `take_drawn`.

A chunk with no props costs one test for an empty list.

### 4. Paths

`Nav` reads voxels. A prop adds a set of blocked cells: every world cell that
a box covers by more than a quarter of its volume. `Nav.find`, `nearest` and
`straight` get versions that take a `blocked(x, y, z)` function. The cells are
kept per chunk, so the question is one lookup.

### 5. Bodies: promotion

Physics already knows pinned bodies. A prop near an awake body becomes one.

1. After each physics step, take the bounds of every awake dynamic body, grown
   by one world voxel and by how far it can move in a step.
2. Each prop that meets those bounds is added with `Physics.add_shape(p,
   shape, pinned())`. `Shapes` remembers which body stands for which prop.
3. A promoted prop with nothing awake near it for 30 steps is removed from
   physics.

At most 64 props are promoted at once, nearest first. Physics keeps its
bodies in a list, and each step reads all of it.

The prop stays the owner while it is promoted. The renderer draws the prop,
not the pinned body. `Shapes` applies carving to the prop and replaces the
body's grid.

One case needs care. `Physics` frees a pinned body that an edit leaves without
ground, and `Shapes.unrooted` finds the same prop. Both must not produce a
falling trunk. The rule: before an edit reaches physics, the game calls
`Shapes.unrooted`, which also takes back any promoted body of a prop it hands
out.

### 6. Settling

    Strata.Shapes.settle(s, p, ids)   -- the shapes and physics, with those bodies moved over

For each sleeping fine body in `ids`:

1. `Physics.shape_of` gives its grid and pose. `Physics.remove` takes it out.
2. It stands as a shape at that pose, in the chunk that holds its centre.
3. The chunk's memory gains `ShSettled(id, grid, voxel size, pose)`.

The id is new for each settled shape and unique in its region: one more than
the largest already in that region's memory. It is not a placement hash.

`Physics.remove` wakes sleeping bodies that touch the removed one. That is
wrong here, because nothing really left. `settle` needs a `Physics.retire`
that removes without waking.

A settled shape can be carved and can lose its ground like any other. When it
does, its record leaves the memory and it becomes a body again.

### 7. Saving

The section `shapes` has a version byte, now 1. Version 2 adds record kind 2:

| bytes | what |
|---|---|
| 1 | 2, settled |
| 8 | id |
| 4 | voxel size, micrometres |
| 12 | low corner relative to the chunk, micrometres, 4 bytes each |
| 16 | rotation, four 32-bit floats |
| | the grid (`Strata.Shape.encode`) |

The reader takes versions 1 and 2. An old build refuses a version 2 section
and counts it, as it does any section it cannot read.

A body still falling when the game saves is settled where it is. It wakes on
load if nothing holds it.

## Budget

Targets, not measurements.

| | target |
|---|---|
| boxes for one oak of 43 x 40 x 43 voxels | 5 ms, once, on a worker |
| `Shapes.sweep` beside ten props, over the world's sweep | 5 microseconds more |
| 5,000 walking entities in a forest, over the same without props | 10% more |
| a falling oak among standing ones, physics step | under 4 ms |

## Testing

- The boxes cover every full cell and no empty one.
- A walker sent at a trunk from 64 directions never overlaps a box.
- The March sweep and the kernel's give the same answer on random scenes.
- A trunk dropped on a standing post rests on it. When all sleeps, physics
  holds no pinned body.
- Settle, save, load: same grid, same pose, same picture.
- A version 1 section still loads. Hostile bytes are refused, never a panic.
- Digging under a promoted prop gives one falling body, not two.

## Order of work

1. Settling, `retire`, and version 2 of the section. It fixes lost trunks and
   frees physics' caps, and needs nothing else here.
2. Boxes and `Shapes.sweep`; the viewer's walker uses it.
3. The entity kernel's boxes.
4. Promotion.
5. Paths.

## Risks

- **Boxes are larger than the shape looks.** A walker may stop up to 0.12 m
  from a thin branch. The half-full rule keeps that small.
- **Promotion near a crowd of props.** A trunk that falls through a dense
  forest may reach the cap of 64. Past it, the far ones are passed through.
