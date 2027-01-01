# Fluids

Water is a finite amount that moves. Dig out the bank of a lake and it runs
downhill, pools in any hollow, and otherwise carries on to the sea, while
the lake's surface drops as one level sheet. Design:
`docs/2026-11-10-fluid-design.md`.

A fluid is a family of eight block states, one per eighth of a voxel it
fills, so it is ordinary blocks changed by ordinary edits: meshing, lighting
and collision follow with no path of their own.

```march
-- eight states of water; a sea block that swallows what reaches it
let (reg1, lake) = match Strata.Blocks.register_fluid(reg0, water_def) do Ok(p) -> p  Err(_) -> (reg0, 0) end
let fluid0 = Strata.Fluid.new(reg1, Cons((lake, Strata.Fluid.flowing()), Cons((sea, Strata.Fluid.sink()), Nil)))

-- every edit the game makes: tell the fluid
let o = Strata.Edit.fill_sphere(Strata.Stream.world(s), x, y, z, 4, 0)
let s1 = Strata.Stream.apply(s, o)
let f1 = Strata.Fluid.wake(f, Strata.Edit.world(o), o)

-- ten times a second: end the step begun last time, begin the next
let (f2, s2) = Strata.Fluid.finish(job, f1, s1)
let (f3, job2) = Strata.Fluid.begin(f2, Strata.Stream.world(s2), focus)
-- Strata.Fluid.events(f2) says where water fell, how much, and how far: spray and sound
```

A step is worked out on a worker and costs the frame about half a
millisecond. `Strata.Fluid.step` does one at once instead, for tools and
tests. `Strata.Render.spray` draws particles that fly on the clock; the
viewer feeds it from the fluid's events.

A family is one of three kinds. `flowing` water moves and is finite. A
`sink` swallows what reaches it and never changes. A `sea` is a body that is
never used up: it swallows water that runs out over it, and it floods any
hole dug in it or beside it, up to its own level and no higher. Over a drop
it pours flowing water, so a cave under the seabed floods from above. An
edit that touches a sea must be passed to `Strata.Fluid.wake`, as for any
water. A cave flooded through its roof keeps some air under the roof.

## Pressure

Without pressure water only falls and spreads. With it, connected water
finds one level: fill one side of a U-shaped tunnel and the other side
rises, and a shaft joined by a tunnel to the sea fills to the sea's level.

```march
-- at most 8 bodies of water looked at a step, 2048 full cells of each
let fluid1 = Strata.Fluid.with_pressure(fluid0, 8, 2048)
```

It is off until a game asks for it, and the simulation is then exactly what
it was. A search goes through the full cells of a body, highest first, and
moves water from its highest surfaces to its lowest openings, at most half
the difference at a time, so a body always comes to rest. What to know:

- A body larger than the cell limit is levelled a part at a time. A search
  may stop before it reaches a far opening, and the two sides then stay
  apart by more than an eighth.
- Bodies over the step's number wait their turn, the longest waiting first.
- A sea gives through a tunnel but takes nothing back: a lake above sea
  level, joined to the sea only under water, does not drain.
- Two stretches of sea at different levels joined under water: the higher
  one raises the lower.

## Out of sight

A cell beside a chunk that is not loaded treats it as a wall, and water in a
chunk that unloads is set aside until the chunk is back. Two things, both
off at first, make that matter less:

```march
-- keep the chunks moving water needs, wherever the focus is
let s1 = Strata.Stream.hold(s, "fluid", Strata.Fluid.wants(f))
-- run up to 4 steps a call while water that was set aside is back and moving
let fluid2 = Strata.Fluid.with_catch_up(fluid1, 4)
```

Call `hold` again as the water moves, a few times a second; each call
replaces the chunks that name held, and `wants` is empty once all is at
rest. `Strata.Sim.with_fluid_hold(sim, true)` does it four times a second.
At most 256 chunks are held a name. See `streaming.md` for what a held chunk
is. With both on, a flood left behind runs to its end as if it were watched,
while it stays within what can be held.

Catching up runs until the steps missed are made up, 1200 at most, or the
water is at rest. The extra steps stop where a call would handle more cells
than the cap. After loading a saved game, `Strata.Fluid.owe(f, steps)` says
how many steps the water missed.

In the viewer: `STRATA_PRESSURE=1`, and `STRATA_FLUID_HOLD=1` for both of
these. Scenes 161 and 162 are a U-tunnel cut open.

![A hole dug in the sea closes](../fluid-sea-closes.png)
![A breached lake draining](../fluid-lake.png)
![The same breach from below](../fluid-waterfall.png)

## In the water

A game asks the fluid three things, and tells the renderer one.

    Strata.Fluid.depth_in(f, w, x0, y0, z0, x1, y1, z1)   -- how much of a box is under liquid, 0 to 1
    Strata.Fluid.flow(f, w, x, y, z)                      -- which way the liquid at a cell moves, and how hard
    Strata.Fluid.surface(f, w, x, y, z)                   -- the height of the top of the liquid over a cell
    Strata.Render.set_underwater(surface_y, r, g, b, density)
    Strata.Render.clear_underwater()

Strata has no player. The viewer's body (`viewer/lib/walker.march`,
`step_in`) shows one way to use the answers: it floats with its head out,
swims up while jump is held, moves slower in water than on land, climbs out
at a bank, and is carried by flowing water toward a drop or a sink.

While the eye is under liquid the renderer shows the world through it:
distance fades into the liquid's colour, light dims and turns blue with
depth, the sun ripples on what it reaches, the surface overhead is a bright
window onto the sky with a mirror beyond it, and the view sways. This needs
light mode 1 or higher. There are no bubbles, no drifting specks and no
sound.
