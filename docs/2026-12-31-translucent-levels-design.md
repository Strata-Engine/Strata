# The order of see-through surfaces between chunks: design

Status: sections 1 and 2 built (`native/strata_order.h`), 2026-12-31. Section 3
(dense chunks) is left until a game needs it. No golden scene was added: with
the viewer's radii the wrong pairs lie at the edges of chunks 300 m away, a few
pixels wide. `native/tests/order_test.c` checks the order along rays instead.
Follows: the addendum on translucent order in `2026-11-10-renderer-design.md`.

## Intent

See-through quads must be drawn far to near. Inside a chunk they are, through
eight sorted lists. Chunks are drawn by the distance of their centres.
`guide/limits.md` said that this goes wrong at any chunk border. It does not.
This says where it does, and how to fix it.

## Where it is wrong

A model of random chunks and rays gave this. Each pair is two chunks that one
ray crosses, one straight after the other.

| levels in view | pairs | wrong by centre distance | wrong by the order below |
|---|---|---|---|
| 0 only | 2,804 | 0 | 0 |
| 0 to 1 | 4,663 | 232 | 0 |
| 0 to 2 | 5,883 | 532 | 0 |
| 0 to 3 | 6,700 | 453 | 0 |

**Chunks of one size are always right.** The boundary between two neighbouring
cubes is halfway between their centres. If the eye is on one cube's side of
that boundary, that cube's centre is the nearer one, and every ray from the eye
meets that cube first.

**Chunks of different sizes are not.** The boundary between a large cube and a
small one is not halfway. A large chunk's centre can be nearer than a small
one's that lies in front of it.

**Bodies and props** are drawn from boxes at any angle, among the chunks. No
order of whole boxes is right for a glass body half in water.

**A chunk with over 512 see-through quads** is not sorted inside.

**Crosses and models** are cutout. They write depth in the geometry pass and
are correct behind glass and in front of it. Particles are the exception.

So the visible fault is where a lake or a sea crosses from one level of detail
to the next.

## The design

### 1. Chunks of different sizes

Compare two chunks by the largest cells that hold them, not by themselves:

1. At the coarsest level in use, find the cell each chunk is in. If the cells
   differ, the one whose centre is farther is drawn first.
2. If they are the same cell, do the same one level finer.

At each level, cells are of one size, so centre distance is right. Two chunks
that are both drawn never overlap, so the comparison always ends in a
difference.

In `order_translucent`, the key of a chunk is a short list of distances, one
per level from the coarsest down to its own. `far_first` compares the lists in
order. With one level in use the list has one entry and nothing changes.

    struct TransKey { float dist[SV_LEVELS]; uint32_t slot; };

There is no change to the shaders, the lists or the draw calls.

### 2. Bodies

A body takes the key of the level 0 cell its centre is in, then its own
distance after that. So it is drawn in the right place among other chunks. In
its own chunk, the order is:

- the chunk's quads first, then the body, if the body's centre is nearer the
  eye than the chunk's centre
- the other way round otherwise

This is wrong for some eyes and right for most. A full answer needs the body's
quads cut at the chunk's, which is not worth it.

### 3. Dense chunks

The sort compares every pair of quads. Past 512 that is too slow. The cost can
be lowered: only quads in the same or a nearer 8-voxel cell can hide each
other, so the cells are ordered first and the pairs are compared inside a cell
only.

A greedy quad can span cells. It is cut at cell borders, in chunks past 512
quads only. That gives a few more quads in a few chunks.

This raises the limit from 512 to the 4,095 that a list's length can hold.

### 4. Particles

Not changed. Spray and smoke are drawn after all see-through surfaces. Smoke
behind a window is drawn over it.

## Budget

| | target |
|---|---|
| ordering 1,000 see-through chunks of four levels | 0.2 ms CPU, main thread |
| meshing a chunk with 2,000 see-through quads | under 5 ms on its worker |

## Testing

- The model above becomes a test: the C comparison against the true order along
  random rays, for one to five levels.
- A golden scene: a coloured glass wall on each side of a level border.
- All present goldens are unchanged. They hold one level near the eye.
- A random chunk of 3,000 panes blends like a slow, exact sort of its quads.

## Order of work

1. Nested keys. About 40 lines, and it fixes the fault that can be seen.
2. Bodies.
3. Dense chunks, only if a game needs them.

## Risks

- While levels swap, a large chunk stands in for small ones that are still
  arriving. If both were drawn at once the comparison could tie. `Slots` draws
  one level per region, so this should not happen. The sort breaks a tie by
  slot number, so the picture would at least not flicker.
