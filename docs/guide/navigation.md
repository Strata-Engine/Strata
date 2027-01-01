# Finding the way

`Strata.Nav` answers where a walker can stand and how it gets from one
place to another; `Strata.Steer` which way a mover should head
(`docs/2026-11-12-nav-design.md`). Neither knows what a walker is in a game.

```march
-- a walker from its box in metres: 0.6 m wide, 1.8 m tall, climbs 1.05 m, drops 4 m
let k = Strata.Nav.with_swim(Strata.Nav.walker_of(Strata.World.scale(w), 0.3, 1.8, 1.05, 4.0), true)

-- the cell under a place, then the way from one to another: at most 1200 cells expanded
match Strata.Nav.foot(w, k, x, y, z, 2) do
  Some((ax, ay, az)) ->
    let p = Strata.Nav.find(w, k, ax, ay, az, gx, gy, gz, 1200)
    -- its corners, in metres; drop those reached as the mover goes
    let corners = Strata.Nav.points(Strata.Nav.smooth(w, k, Strata.Nav.cells(p), 10), Strata.World.scale(w))
    Strata.Nav.advance(corners, px, pz, 0.5)
  None -> Nil
end

-- no path needed when the walker can go straight
Strata.Nav.straight(w, k, ax, ay, az, gx, gy, gz)

-- the cheapest way to any cell a game's own test accepts: here, one out of a threat's sight
Strata.Nav.nearest(w, k, ax, ay, az, fn (x, y, z) -> hidden_from(threat, x, y, z), 600)
```

In a world with [standing shapes](shapes.md), which are no blocks, the same
questions have versions that count other cells as solid: `standing_past`,
`foot_past`, `find_past`, `nearest_past`, `straight_past` and `smooth_past`
take a function of (x, y, z) after the world. `Strata.Shapes.blocked` is
such a function:

```march
let p = Strata.Nav.find_past(w, Strata.Shapes.blocked(shapes), k, ax, ay, az, gx, gy, gz, 1200)
```

A path that is not `arrived` ends at the cell nearest the goal that the
search reached: walk it and ask again. A search reads the world as it is, so
an edit is seen by the next one; there is nothing to rebuild. It works in a
window of at most 96 cells across (and 40 and twice the walker's height up
and down) and on loaded chunks only.
