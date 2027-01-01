# Water pressure, and water that keeps moving out of sight: design

Status: built, both parts, off by default. Date: 2026-12-31.
Numbers: `RESULTS.md`, "Water pressure". Where it differs from the text below:

- The search is in C (`native/strata_water.h`). March took 315 ms for the
  8 searches of the budget.
- One search serves every cell it visits, so "mark the outlets awake" is not
  a rule of its own: waking any full cell, or a cell on top of one, is enough.
- A source goes on to the next outlet when the first is full, and an outlet to
  the next source when the first is used up. One pair a step was too slow.
- The sea gives through a tunnel and takes nothing in. A lake above sea level,
  joined to the sea only under water, does not drain.
- Catching up ends when the steps missed are made up (1200 at most) or all
  water is at rest, not when the returned cells rest. `Fluid.owe` tells it of
  steps missed by a saved game; nothing calls it for a game yet.
- `Fluid.wants` lists all 26 chunks about an active one, not only those a cell
  touches, because a way down is sought up to 16 cells away.
Follows: `2026-11-10-fluid-design.md`, which left both out.

## Intent

Water here falls and spreads. It never rises. Fill one side of a U-shaped
tunnel and the other side stays dry. Open the foot of a dam onto a shaft and
the shaft fills only as high as the opening.

Water also stops at the edge of the loaded world. Walk away from a flood and
it waits for you.

## Goals

- Water in connected spaces finds one level.
- Water pushes up through an opening under a higher surface.
- Nothing is created or lost, and the result does not depend on the order
  cells are visited in. Both hold today.
- A flood goes on after the player walks away, within a set cost.

## Non-goals

- Currents that push things, or water that breaks walls.
- Air trapped in a closed space. Water fills it.
- A real rate of flow.

## Part one: pressure

### 1. When it is needed

The present rules settle everything except one case: a full cell whose own
column cannot supply the water, beside or under a cell with room, where a
surface somewhere else in the same body stands higher.

So pressure runs after the present rules, only for cells that they left at
rest. It looks for:

- an **outlet**: a cell with room, whose neighbour below or beside it is a full
  cell of the same fluid
- a **source**: the highest surface cell of the body that the full cell belongs
  to

An outlet beside a full cell with fluid on top is already served by the
present pour rule. The new case is mostly *up*.

### 2. The search

From the outlet's full neighbour, visit full cells of the same fluid through
all six faces, highest first. A cell is a surface if the cell above it is not
the same fluid.

- Stop when the search has emptied, or after 2,048 cells.
- The source is the highest surface found. Among equals, the lowest by (y, z,
  x) in that order.

If the search stops at its limit, it uses the best surface found so far. That
may be too low, never wrong: water still moves from higher to lower.

### 3. The move

Let the head be the source's surface less the outlet's, in eighths. A cell at
height y with level l has its surface at 8y + l.

- Head of 2 or more: move `min(8, head / 2)` eighths, no more than the source
  holds and no more than the outlet has room for.
- Head below 2: rest. This is the present rule for level ground, so the two
  agree and nothing swings back and forth.

One source gives to one outlet in a step. Outlets are served lowest first, ties
by position. A source used once in a step is not used again in it.

The move joins the step's other offers in the same `Strata.Edit` outcome.

**A sea** as part of the body is a source that never empties, with its surface
at the sea's top. So a tunnel dug below sea level fills to sea level. That is
the present rule for a hole beside the sea, now also through a tunnel.

### 4. Staying awake

A cell at rest must wake when the head changes somewhere else in its body, and
the body may be large. So:

- When a pressure move happens, its outlet, its source and the source's side
  neighbours stay active.
- When a surface changes by any other rule, the search from that cell marks the
  outlets it passes as active.
- An outlet that found no head goes to rest. It costs nothing until then.

### 5. The cost

A search is dear: 2,048 cells at a few microseconds each. So:

- At most 8 searches a step. The rest wait, longest wait first.
- Outlets of one body share a search. A search records which cells it visited,
  and an outlet beside a visited cell uses its result.

`Fluid.with_pressure(f, searches, cells)` sets both. The default for an
existing game is 0 searches, so its water does not change.

## Part two: out of sight

### 6. Now

A cell beside a chunk that is not loaded treats it as a wall. When its own
chunk unloads, it is set aside and wakes when the chunk returns.

### 7. Hold the chunks that water needs

The first choice is to keep the chunks loaded.

    Strata.Fluid.wants(f)             -- chunks with active cells, and those they touch
    Strata.Stream.hold(s, name, keys)   -- keep these loaded as well, for the reader `name`

- A held chunk is generated and stepped. It is not meshed, not drawn and not
  in the light volume.
- At most 256 chunks are held, those with the most active cells first.
- Chunks beyond that are set aside, as now.

`Stream` loads by a box round each focus point. `hold` adds a set of keys to
the ones the box asks for, at the lowest priority.

### 8. Catching up

Water in a chunk that was set aside, or in a saved game, has missed steps.
When its chunk returns it does not skip ahead: running an hour of steps in a
frame is not possible, and a guess at the final state would have to know the
whole body.

Instead the fluid may run up to 4 steps a call, instead of 1, while cells that
came back are active. A flood that was left is seen moving fast for a moment,
then normally. `Fluid.with_catch_up(f, 4)` turns it on.

## Budget

Targets. The fluid step already misses its own (2 ms at the full cap; about
5 microseconds a cell were measured).

| | target |
|---|---|
| a step with no outlets | no change |
| 8 searches of 2,048 cells | 8 ms on the worker |
| a U-tunnel of 200 voxels, one side filled, level within | 10 s |
| 256 held chunks | 10 MB, and no main-thread work beyond the fluid's edits |

The search belongs in C if March misses it. It reads a copy of the chunks'
levels, as the entity kernel does.

## Testing

- A U-tunnel ends level to within an eighth. So does a tank with three shafts.
- 200 random caves: the total never changes, the step order never matters, and
  all come to rest.
- A tunnel from the sea fills to sea level and no higher.
- Pressure off gives the same world hash as today, for the present test
  scripts.
- Walk away from a flood and come back: the same world as one that stayed, once
  both are at rest and the hold was not exceeded.

## Order of work

1. Pressure in March, off by default, with the random caves.
2. Waking rules, and the sea as a source.
3. `Stream.hold` and `Fluid.wants`.
4. Catching up.
5. The search in C, if the budget says so.

## Risks

- **Large lakes.** A lake of 20,000 cells is larger than one search. Its outlet
  may see only part of it. The part near the outlet is what it needs, but the
  source it picks is a local one, and a dip may form there and then close.
- **Never resting.** Two outlets that feed each other could trade eighths for
  ever. A move needs a head of 2 and halves it, so the sum of height times
  water falls with each move. A test must confirm it.
