# Entities

Players, creatures and bullets: tens of thousands of entities kept as rows
in C columns and reached by id. Design:
`docs/2026-11-11-entities-design.md`; rulings: `docs/entities-ledger.md`.

A game describes **kinds** as data, in the style of `Strata.Blocks`:
`Strata.Entities.kind()` and the `with_` functions (mover, unseen rule,
lifetime, slots, seen distance), checked with `valid`. `open` takes the
kinds (numbered 0, 1, ... in order), a capacity (65,536 by default), a body
budget and the stream's radius and chunk and voxel sizes; a kind's seen
distance is at most `(radius_h - 2)` chunks. The rows live in C
(`native/strata_ent.h`, bound by `native/strata_ent.c`), one world per
process. A dead or unknown id reads as defaults and a write to it is
ignored and counted in `stats`; every call on a closed world does nothing.

```march
let bullet = Strata.Entities.with_slots(Strata.Entities.with_lifetime(
  Strata.Entities.with_mover(Strata.Entities.kind(), Strata.Entities.flying(), 0.05, 0.05, 0.05, 0.0, 0.0), 2.0), 1, 0)
let e0 = Strata.Entities.open([bullet], 0, 0, 12, 3.2, 0.1)    -- capacity and bodies 0: the defaults
let (e1, id) = Strata.Entities.add(e0, 0, 1.0, 2.0, 3.0, 0.0)  -- `spawn` is not a legal name (GAPS S22)
let e2 = Strata.Entities.set_velocity(e1, id, 40.0, 0.0, 0.0)
let (x, y, z) = Strata.Entities.position(e2, id)

-- a whole kind at once, in dense order
let ids = Strata.Entities.each(e2, 0)                                          -- NativeIntArr
let vel = Strata.Entities.column(e2, 0, Strata.Entities.col_velocity())        -- 3 floats a row
let e3 = Strata.Entities.set_column(e2, 0, Strata.Entities.col_velocity(), vel)
```

| Call | Does |
|---|---|
| `Strata.Entities.blocks(e, stream)` | hands the kernel the chunks loaded, edited and unloaded since the last call; once a frame after `Strata.Stream.tick` |
| `Strata.Entities.shapes(e, shapes)` | hands the kernel the boxes of the [standing shapes](shapes.md) whose chunks changed since the last call, if the game has any; after `blocks` |
| `Strata.Entities.tick(e, w, p, a, s, focus, dt)` | the frame's step (ages, lifetimes, movement, seen and unseen, the grid, touches), then figures, bodies and voices given, placed and freed |
| `Strata.Entities.tick_past(e, shapes, w, p, a, s, focus, dt)` | `tick`, the driven bodies of bodied kinds stopped by standing shapes too |
| `Strata.Entities.step(e, focus, dt)` | the step alone, without parts |
| `Strata.Entities.events(e, w)` | what the last step reported: touches, block hits, entered and left view, routes finished, removals, bodies lost, blocked walkers |
| `Strata.Entities.route(e, points)`, `follow(e, id, route, speed, loops)` | a shared route of up to 256 points, and a walker following it |
| `Strata.Entities.touching(e, a, b)`, `near(...)`, `raycast(...)` | touch events between two kinds; entities within a radius; the first entity on a ray |
| `Strata.Entities.snapshot(e)`, `restore(e, s)` | the whole entity world as three native arrays, and a world rebuilt from them, every entity unseen |
| `Strata.Entities.restore_with(e, s, p, a, snd)`, `close_with(e, p, a, s)` | restore or close after freeing every figure, body and voice the entities hold |

An entity is **seen** within its kind's seen distance of a focus, measured
across the ground, and stays seen until it is a chunk's side beyond it.
Only seen entities touch blocks, get figures, bodies and voices, and are
swept as walkers; becoming seen sets a walker on the ground first, once the
chunks around it are loaded. An **unseen** entity is cheap: by its kind's
rule it lives on (a walker follows its route through everything, a flyer
flies on, every nth tick for a tick divisor of n), freezes until seen
again, or is removed. A snapshot keeps no seen state; a restored world
gives the near entities their parts back at the next tick.

`scripts/ent_check.sh` builds `entcheck/` and runs its scenes:

    (cd entcheck && forge build --release) && ENTCHECK_SCENE=basics entcheck/.march/build/release/entcheck
