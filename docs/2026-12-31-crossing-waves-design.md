# Waves that cross behind an island: design

Status: built, in the spec's order; see "As built" at the end for where it
differs. Not built: the browser host, which has no refracted swell to add to.
Date: 2026-12-31.
Follows: `2026-11-23-waves-design.md`, which left this as its follow-up.

## Intent

A swell that meets an island wraps round both of its flanks. Behind the island
the two halves meet and pass through each other. The sea there is a
criss-cross.

`Strata.Waves` keeps only the first wave to arrive at each cell. So behind an
island there is a line down the middle: waves from the left on one side of it,
from the right on the other. Neither crosses.

## Goals

- Behind an island, both wave trains, added together.
- No line down the middle.
- `Strata.Waves.height` still agrees with the shader, so that a boat rides the
  sea that is drawn.
- No cost to a sea with no island in it.

## Non-goals

- More than two trains at one place.
- Waves thrown back by a cliff.
- A gap in a breakwater as its own source of waves.

## The design

### 1. Which side a wave came by

The fast march visits cells in order of arrival. Each cell takes its phase
from a neighbour that was settled before it. It now also takes a **label** from
that neighbour.

- Open water starts with label 0.
- Each connected piece of land wider than half a wavelength across the swell is
  an obstacle with a number. Smaller ones cast no lee worth crossing.
- A cell beside an obstacle's land, past its widest point along the swell, gets
  the label (obstacle, left) or (obstacle, right). The side is which of the two
  widest points it is nearer to.
- Every other cell copies its neighbour's label.

Behind an island there are now two areas, left and right. Where they touch is
the line where the two halves meet.

### 2. The second march

For each obstacle whose two areas touch:

1. Fix the left area's cells as they are. March on from them into the right
   area, with the same speeds, as if the right had never arrived.
2. Do the same from the right into the left.

March only within the two areas. Stop a train after it has gone as far past the
line as the obstacle is wide, since by then it has faded out.

The cost is one more visit to each cell in a lee, and nothing elsewhere.

### 3. How the result is stored

Two fields, by side, not by order of arrival:

- field A: the left train's phase and height in a lee, and the only train
  everywhere else
- field B: the right train's, and height 0 outside a lee

This matters. If field A held the *first* arrival, its phase would jump along
the line, and the shader blends between cells, so it would draw false waves
there. Stored by side, each field is smooth across the line.

Outside the lee, along the right flank, the right train is the only one and
must be in field A. So there is still a seam at the edge between the lee and
the open sea on the right. There the right train moves from B to A over eight
cells: A takes the left train's height down to 0, and B carries the right
train's until A holds it. Where a cell holds both trains' phases, the switch is
made at a cell where A's height is 0, so no phase is ever blended with another
wave's.

### 4. Height

Both trains bend round an end, and lose height as they go. The present model
has a lee factor for the sum. Split it:

- At the line, both trains have the same height. Each gets the present height
  divided by the square root of 2, because energy adds, not height.
- Past the line a train fades by `exp(-d / L)`, where d is the distance past it
  and L is one wavelength.
- The other train rises to make up the energy, so the sum of squares equals the
  present height squared.

So the average sea in a lee is as high as today. Only its pattern changes.

The limit from depth (0.78 of the depth) applies to the two heights added.

### 5. Types and drawing

`Swell` gains `phase2` and `amp2`. Both are arrays of length 0 when there is no
lee, so most seas carry nothing extra. Code that builds a `Swell` record by
hand must add them.

    Strata.Waves.solve_crossing(...)         -- the arguments of solve_sea
    Strata.Waves.begin_solve_crossing(...)   -- then step_solve, as for begin_solve_sea

`solve_sea` keeps giving one train. Any budget for `step_solve` must still give
the same result.

`sv_set_sea_field` takes the second pair, null when absent. The buffer is two
floats a cell. With a second field it is four, and `sea_fgrid` needs a flag:
the sign of its width.

`sea_swell` in `water.frag` adds the second train:

    h = A.amp * shaped(cos(A.phase - w t)) + B.amp * shaped(cos(B.phase - w t))

`Waves.surface`, `height`, `slope` and `normal_at` do the same sum.

### 6. A scene to look at it

The viewer has no scene for refracted waves at all. Add one: a round island 200
m across in a flat sea 30 m deep, with a shelf, a swell of 60 m, seen from
above. Keys turn the swell and switch crossing on and off. It is a golden
scene at a fixed time.

## Budget

| | target |
|---|---|
| solve with one island, over the present solve | 40% more |
| a sea with no lee | under 5% more |
| GPU, sea filling the view | under 0.1 ms more |
| memory, a 512 x 512 grid | 4 MB in place of 2 |

## Testing

- A flat sea with one round island is the same left and right, mirrored.
- Behind it, the heights over one wave period match two plane waves crossing
  at the angle the phases give.
- No cell's phase differs from its neighbour's by more than the wave number
  allows, in either field, wherever that field's height is above 0.
- The mean square height in the lee is that of today, within 2%.
- `Waves.height` and the shader agree at 1,000 points, as `waves_test`
  checks for the plain waves.
- `solve_sea` gives the same result as today, to the bit.

## Order of work

1. The viewer scene, with today's waves. It shows the fault.
2. Labels, and a debug picture of them.
3. The second march and the two fields, with the March-side sum.
4. The shader and the upload; the browser host the same way.

## Risks

- **Groups of islands.** A wave that wraps two islands gets the label of the
  last one it touched. Behind a chain, some crossings will be missed. None will
  be invented.
- **The seam in section 3** is the hardest part. If it shows, the fallback is
  to store three trains (open, left, right) at six floats a cell, with no
  switch at all.

## As built

`Strata.Waves.solve_crossing`, `begin_solve_crossing` and `crossing_labels`
(the labels, to look at); `Vk.set_sea_fields`; viewer scenes 163 (from above)
and 164 (low over the lee). Where it differs from the text above:

- **Labels start on the shelf too.** A shelf turns the swell in long before
  it nears the shore, so with labels at the shore alone the scene's own island
  had no lee. They also start straight out from each of the island's ends, for
  as far as the shelf shortens the swell by over 2%.
- **Labels are shares.** A cell takes its two neighbours' labels weighed as
  its phase was, so the line follows the swell and not the grid. Copying one
  neighbour's label bent the line toward the grid's axes.
- **The side** is the half of the island, across the swell, that a shore cell
  is on. On a shore that faces along the swell the nearer widest point can be
  the wrong one.
- **Land that touches the grid's border** is no island: the end it has may be
  past the border.
- **The lee** is the water within the island's width of the line, kept to one
  to three wavelengths, and past the island's end on its side.
- **The seam** is at the lee's outer edge on the right. There both fields hold
  the right train's phase, and its height passes from A to B over four cells:
  the sum does not change. A's height is then 0 for four cells, its phase
  becomes the left train's in the middle of those, and the left train rises
  from nothing. The fallback of three trains was not needed.
- **Each side is marched again from six cells behind the line**, as the first
  march let the other half in there a little.
- **The scene is a tank**, drawn at a tenth of its size. The ocean shader
  flattens the swell in a view from so high up.

| | target | measured |
|---|---|---|
| solve with one island, 512 x 512 | 40% more | 20% more |
| a sea with no lee | under 5% more | no difference |
| GPU, sea filling the view | under 0.1 ms more | not measured on a real GPU |
| memory, 512 x 512 | 4 MB in place of 2 | 4 MB a frame's copy, once a crossing sea is set |

`native/tests/sea_swell_test.cpp` compiles the shader's `sea_swell.glsl` and
reads it at 1,000 points; `waves_test` holds `Strata.Waves.surface` to the same
sums.
