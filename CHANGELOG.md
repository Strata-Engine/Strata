# Changelog

Strata's versions. The API is not yet stable: a minor version may change any
call, and the entry says which parts moved.

## Unreleased

**Battles seen from the ground.** In Leviathan, Enter goes down to the nearest
battle: time slows, the village panels make way for both armies' morale and
strength, and every regiment has a card with its men, nerve, breath and
supplies. `StrataCommand.View` can now be lowered, leaned and sent to a place;
its `CmView` has three more fields. `strata_supply` is a new plugin: the food and
water that regiments carry. `strata_army` regiments can be veiled, tire uphill,
charge and shoot by their height over the enemy, and hide under trees when they
do not hurry. `strata_land` makes battlefields (`StrataLand.Arenas`) between the
villages, and can say how well a place would hold (`StrataLand.Holds`); ground
made by hand needs `gd_fields`. Saves from before are refused (version 22).

**Waves on a shore, birds, fish and herds.** `Strata.Render.set_shore` takes a
grid of how far water is from land, and waves then break along that shore on
water made of blocks. The ocean's own swell is unchanged, and so is water with
no shore set. The sea map may now have 65536 cells. `StrataLand.Shore` makes the
grid. `strata_fauna` is a new plugin: flocks of birds, schools of fish, dolphins,
and herds of sheep and cows. In Leviathan birds fly up from leviathans and
armies, crows come to a battlefield, and three of the four peoples keep
livestock. Saves from before are refused (version 21).

**Ground cover.** `strata_flora` is a new plugin: small voxel plants, rocks and
ruins, and patches to scatter them in. `strata_tiles` has sprites with clear
pixels for grasses and flowers, six more ground patterns, and see-through tiles.
In `strata_land`, `cells` asks for a surface block by its place.

**Rain stops.** In `Strata.Weather`, rain and storm that are no longer wanted now
reach zero. They only got fainter before, so thin streaks fell from a clear sky
for good. In Leviathan the end of a war is told on a card, with what each rival
was after all along.

**Other gods to deal with.** `strata_accord` is a new plugin. It keeps what sides
and places think of each other, offers, alliances and truces, leagues, trade
routes and travellers on foot, and characters with aims. In Leviathan villages
trade, and belief goes both ways along the road. Missionaries carry it one way.
Gods can be allies, and allies can win together. Each rival has a character, and
an aim that is never told but shows in what it does. On a large map with three
rivals or more there are junior gods with one village each, and three allied gods
can become a pantheon. I opens the panel for all of it. `StrataFaith.tell` and
`StrataTowns.send_off` are new. Saves from before are refused (version 16).

**Towns that grow through the ages.** `strata_plans` is a new plugin: street
plans (a grid, a warren, rings, plazas on an axis) from a seed, a style and the
land, and plots along their streets. `strata_towns` builds along a plan when
given styles (`styled`, `found_as`), and rebuilds a town's buildings larger and
in the new way when its age changes. `TwKind`, `TwPlace`, `TwTown`, `TwPerks` and
`TwState` have new fields, there is a new event (13, grown), and
`StrataTowns.Saved.to_towns` takes the styles. In `strata_land` ways have a mark
for streets, which are walked faster, and `level_but` spares a neighbour's
ground. In Leviathan every building has a new form in each age, each people lays
out its towns in its own way, and streets are laid on the land. Saves from
before are refused.

**Creatures that learn.** `StrataCreature.Craft` is new: the deeds a creature
can do, the skills they use and the roles it can be given, as plain records a
game adds to. A creature gets better at a skill by doing it, by being shown, by
practice and by praise, its head has only so much room, and what it does not use
fades. `born`, `step`, `teach` and `doing` now take the craft. Swimming is
skill 0, so `cr_swim` is gone, and so are `deeds`, `deed_name` and `nature`. The
body has 25 clips. `StrataTowns.aided` is work on a building by someone from
outside the town.

**Training your leviathan.** In Leviathan, K opens a panel with what it is doing
and why, what praise would be for, its last lesson, its ten skills and its role.
It builds, harvests, hauls, throws, fights other leviathans in turns, works
miracles it has watched you work, performs, menaces villages, guards, puts out
fires and plants trees. It is bad at all of them to begin with. Rivals train
theirs by their nature. Saves from before are refused.

**Seats of power.** `strata_seats` is a new plugin. It finds the peaks, river
banks, capes, woods and hollows of a land, and keeps the strength of a holy place
that is only as strong as its stones and the land it stands on. In Leviathan a
god gets a seat when it is named, and can lose its gift with it.
`StrataLand.Ground.hollow` digs a round pool. Saves from before are refused.

**A camera that films the war.** `StrataCommand.Film` chooses shots of whatever
matters most, cuts between six kinds of them, and stays above land, woods, roofs
and heads. In Leviathan, O starts it with nothing else on the screen, J cuts, and
great blows go by in slow motion. Z only puts the panels away.

**Villages grow and shrink for reasons.** In `strata_towns` people have an age:
children grow up before they work, and the old die. `StrataTowns.Life` is new
and holds the sums of births, room, food, health and hunger. People move between
towns of a side, `settle` founds a town from another, `labour` sets a great work
and `life` tells what makes a town grow. `TwPerson`, `TwTown` and `TwPerks` have
new fields, and there are four new events. `newborn` is now `arrival` and takes
an age. In `strata_faith` a god's only town now asks three times the belief.

**Techs with choices, and ages that take more.** `strata_tech` trees can say
`instead` (one or the other), `only` (for a trait) and, for an era, `asks`. An
era that asks for something is entered by the game with `coming` and `enter`. A
tech that has to wait no longer holds up what is queued behind it. In Leviathan
an age takes people, goods and a great work, and every tech does something.
Leviathan's saves from before are refused.

**A god of something.** In Leviathan, what a god does in the Stone Age decides
what its people name it for when the Bronze Age comes: War, Love, Harvest,
Storms, Fire, Rivers, the Forest, the Open Sky, the Mountains, Beasts or Dread.
Each has a gift, a smaller price and a hand of its own. Saves from before are
refused.

**Leviathan's title is the game itself.** A leviathan stands over a village at
first light and the view turns slowly about it, behind carved buttons. The
leviathan and the sign you choose change there at once. Bridges have rails, and
harpoons in flight look like harpoons.

**Regiments.** `StrataArmy.Field` holds regiments (`ArBand`) now, not lone
soldiers. Each has a front, a formation, a stance and a nerve, and breaks and runs
before its last man falls. Orders (`march`, `attack`, `halt`, `stance` and the new
`formed`, `running`, `firing`, `merge`) take regiment ids, and `march` takes posts
(`post`). `step_suited` takes a scene (`ArScene`): marks, auras that give heart or dread,
and where the broken run to. `StrataArmy.Ranks` has six formations and
`StrataArmy.Nerve` the rules of nerve. Flanks, charges, braced spears and tiredness count.

**Army formations.** In `strata_command`, a drag with the right button draws a
front (`CmLined`, `lining`, `front`), and alt with a number asks for an army formation
(`CmPlanned`). `StrataCommand.Array` draws several regiments up by role, and keeps an
arrangement so that another army can take it. `StrataCommand.Saved` writes it to a file.

**Battles worth fighting.** `strata_army` has regiments that hide (`unseen`), dig in, crowd
each other (`jammed`), learn, lose heart when friends run and wheel off to charge again.
`ArBand` has `ab_jam`. In Leviathan a general leads each computer army: it scouts, draws up,
sends its wings round and goes in as one. Each people has three soldiers of its own, eight
of them new, and is good at some common kinds and poor at others. War yards keep so many soldiers and no
more, and rivals dare more as a war grows long. Men are thrown by charges, and arms,
banners and trampled earth stay on the field for a while. Drums, cheers and a word after the
battle. `STRATA_BENCH=3` fights trial battles. Saves from before are refused.

**War in Leviathan.** Armies are regiments with banners. Seven new soldiers bring the
kinds to 22. There are four ready made army formations and five places for your own, which are
kept between wars. Rivals raise mixed armies, flank, and withdraw. Barding is a new
tech. Saves from before are refused.

**The hand is a god's hand.** `StrataHand.Pose` is made anew: three joints a
finger, nine moving clips (rest, point, reach, clutch, pinch, fist, cradle, wind
up, fling) and `HpManner`, which eases it from one way of
holding itself to the next. `StrataHand.Look` says what it is made of: plain, or
one of eleven dresses with a sign on its back and plumes that sway. `rig` takes the look and the sign, and `manner` and `stood`
replace `pointing` and `gripping`. `Grab.carried` and `Grab.flung` are for what
a game puts in the hand itself: Leviathan's fireball lies in it. A viewer shows
the hand doing each thing.

**Four peoples, four ages.** In Leviathan, Sumari now build arched reed halls and
Oruk felt tents and log halls, and both have dress of their own. Every people's
buildings grow richer through the Bronze, Iron and Powder Ages and keep their
own outline. `strata_tiles` has two new patterns, `cones` and `logs`.

**A god has a sign.** A new war in Leviathan asks which of twelve emblems you go
by. It hangs over your villages and stands by their names; rivals take others.
Saves from before are refused.

**Leviathan has a new HUD.** Carved cards with painted icons, bars for what
fills up, a tray of miracles that shows each one's sign, a tree of techs by age,
and an explanation of every control under the pointer.

**Faith is kept in villages.** `StrataFaith` has no mana any more: each town
makes, stores and spends its own faith (`faith`, `spend`, `makes`, and `give` to
a town). `TwPerks` has `px_pray`, how much worship is wanted. Leviathan's saves
from before are refused.

**A hand.** `strata_hand` is a new plugin: a voxel hand with four poses, one
button to lift, put down and throw with, and the flight of thrown things. In
Leviathan it takes trees, boulders and people. `StrataTowns.Held` is new, for
people who are off their feet. Taking a tree or a boulder away on a slope no
longer leaves its foot in the ground. Leviathan's saves from before are
refused.

**Lightning and fireballs.** Leviathan has a fireball to throw, and lightning
from the start. `StrataCommand.Throw` is new: a thing held over the land,
swung and let go. Leviathan's saves from before are refused.

**Miracles are drawn.** `strata_gesture` is a new plugin that tells shapes
drawn in one stroke apart. In Leviathan each miracle has a shape, drawn in the
air over the land. In `strata_command` the right button now points as it comes
up, and not at all if it was dragged; `CmHand` has a new field, and
`View.in_air` gives a place in the air under the pointer.

**Weather.** `strata_weather` is a new plugin: a sky that changes from a seed,
weather laid over one place for a time, soil that wets and dries, and fire
that spreads with the wind and the dryness of what burns. Leviathan has all of
it, with six new miracles: Rain, Clear Skies, Mist, Wildfire, Part Waters and
Tempest. Its saves from before are refused. `StrataLand.Ground` can part a
river for a time (`part`, `unpart`). `StrataArmy.Field.step_suited` changes
what soldiers can do by where they stand. `StrataCreature.Mind.feel` gives a
creature a mood about its surroundings. The perks that `StrataTowns.step` asks
for are now by town, not by side, and `CrMind` has a new field.

**Rivers, walls and bridges.** `strata_land` can cut rivers with fords into an
island, lay bridge decks over the ground, and mark its ways with walls, gates
and rough ground. `strata_works` is a new plugin for long things built of
pieces. Soldiers break walls they cannot go round and hit harder from high
ground; leviathans pound walls or step over them, and cannot cross deep water until they have learnt to swim. Leviathan has all of it, and
its saves from before are refused. `LdGround`, `LdShape`, `LdWays` and
`LdWalker` have new fields.

**Four peoples in Leviathan.** Gods and villages belong to one of four peoples,
each with its own village names, gift and soldier. The land decides who lives
where, and a god has the people it wakes among. A village keeps its people
when it is taken.
Stone Age buildings, wells, bridges, walls and dress differ by people; two of
the four still borrow their shapes from the others.

**Text after a window is opened again.** A game that closed its window and
opened another drew no text in the second one. It does now.

**A game's own state in one file.** `Strata.Pack` turns a tree of plain
values into a checksummed file and back. The land, army, creature, faith and
towns plugins each have a `Saved` module that gives their state as such a
tree. Leviathan has a save menu, quick saves and autosaves built on them.

**Block textures without image files.** `strata_tiles` paints 36 patterns
(grass, turf, bark, brick, thatch and so on) from two colours and a seed.

**Seven strategy plugins, and a game on them.** `strata_tech`, `strata_land`,
`strata_command`, `strata_army`, `strata_creature`, `strata_faith` and
`strata_towns`, each usable alone. `games/leviathan` is a god game built from
them all; `docs/2027-01-01-leviathan-design.md` says how they meet.

Built and tested with March `main` at `3b727461b` (0.10.0 development).

**Capture sets.** March now rejects passing a record that holds functions with
authority (a world whose generator reads a file, a store with writes in
flight) to a public function whose signature does not allow for it. Strata's
public functions that take such a value (`World`, `Stream`, `SmSim`, `Shapes`,
`Sound`, `Fluid`, `SaveStore`, callbacks) now say `needs capture`, and so do
the three plugins'. Behaviour is unchanged. A game that wraps these calls in
public functions of its own may need the same on its signatures; `forge fix`
writes most of it.

**Linux.** `native/strata_vox.cpp` compiles with libstdc++, and the gate's C
tests link the maths library.

**Chunk changes have named readers.** `Strata.Stream.take_changed_for(s, name)`
answers what changed since the reader called `name` last asked, so several
systems can follow one stream. `Strata.Entities` and `Strata.Shapes` each have
their own, and a game may run both. `take_changed(s)` is the reader named `""`:
a game that shared its lists between the two by hand still works.
`drop_reader(s, name)` stops keeping changes for a reader.

**The save lock is atomic.** `store.lock` is now a symbolic link whose text is
the owner's token. Making a link fails when the name is taken, so of several
games opening one folder at the same moment, one gets it and the rest are
refused. A lock file left by 0.3 or older is still honoured. 0.3 and older do
not see the new lock, so do not open one folder with both.

**Hit tests pose only what they could reach.** After an update that skipped
figures out of view, `hit_ray` and `hit_box` posed every skipped figure. They
now pose the ones whose bounds the ray or box could meet. With 500 skipped
figures of 16 parts, a ray went from 0.287 ms to 0.038 ms. Two hits at exactly
the same distance now always go to the lower figure id.

**See-through surfaces where detail levels meet.** Chunks of different levels
were drawn by the distance of their centres, which can put a far one in front.
They are now compared by the cells that hold them, coarsest first
(`native/strata_order.h`). Pictures with one level near the eye are unchanged.

**Light in the far field.** `Strata.Render.set_far_light(radius, top)` keeps a
height map of every level, so hills shade far and near ground, far valleys are
darker than ridges, and water and wet ground reflect far hills. Off until
called. In the viewer, `STRATA_FAR_LIGHT=1`; 2 draws the map.

**Waves cross behind an island.** `Strata.Waves.solve_crossing` keeps both
halves of a swell that wraps round an island, and `Strata.Render.set_sea_field`
draws them added together; `Waves.height` and the rest give the same sea.
`solve_sea` is unchanged. `Swell` has two new fields, `phase2` and `amp2`: code
that builds one by hand gives them as empty arrays. Viewer scenes 163 and 164
show it.

**A colour for one figure.** `Strata.Anim.tint`, `flash` and `clear_tint`
colour one figure over its rig's palette. A flash fades to the tint by itself.
Above half strength the figure glows a little, so a hit reads at night. Mirrors
show it on traced figures. Colour changes no mark, hit or hash. In the viewer's
match a fighter flashes when hit.

**Growth on surfaces.** Populations have three new layers: `hang` (roots and
stalactites from ceilings), `attach` (moss and mushrooms on the instances of
another layer, stamped or props) and `climb` (ivy over walls).
`Strata.Blocks.register_growth` makes blocks that lie on a face, and
`Strata.Edit.unsupported` lists them when what is behind them goes. Guests of a
prop fall or leave with it. `Strata.Populate.with_density` tells a Ground what
is solid. Functions of `Strata.Populate` that take a Ground now take `Ground
needs capture`. The viewer shows examples with `STRATA_GROWTH=1` and in scenes
155 to 157.

**Water pressure.** `Strata.Fluid.with_pressure(f, 8, 2048)` lets connected
water find one level: a U-shaped tunnel fills on both sides, and a shaft joined
to the sea fills to its level. Off by default, and the simulation is then what
it was. `Strata.Stream.hold` keeps up to 256 chunks a name loaded away from the
focus, unmeshed; `Strata.Fluid.wants` lists those that moving water needs, and
`Strata.Sim.with_fluid_hold` joins the two. `Strata.Fluid.with_catch_up` runs a
few steps a call while water that was set aside makes up what it missed. A game
whose code reaches `Strata.Fluid` (`Strata.Sound` does) must list
`native/strata_noise.c` in its `[ffi]` sources, and `Strata.Sim.step` and
`Strata.Fluid.begin` now need `IO.Foreign`.

**Props are solid, and fallen parts are saved.** Each standing shape has boxes
that stop walkers (`Strata.Shapes.sweep`, `drive`), entities
(`Strata.Entities.shapes`) and paths (`Strata.Nav.find_past` with
`Strata.Shapes.blocked`). `Strata.Shapes.promote`, or
`Strata.Sim.step_among`, puts the shapes near moving bodies in their way, so a
falling trunk can rest on a standing tree. `Strata.Shapes.settle` takes a
fallen part at rest out of physics and stands it as a shape where it lies; it
is saved with the rest. The `shapes` section is now version 2: version 1 still
loads, and older builds refuse version 2. A game that does not call these pays
nothing.

**Traced figures have their whole shape.** The shapes the rays see of a
figure's parts were read 32 bytes off, so small parts such as arms had holes
in mirrors, shadows and glow, and mirrored voxels could take a neighbour's
colour. They are now read right; scenes with traced figures look different.

**Faster streaming and generation.** Entering a new chunk costs under half what
it did in `Stream.set_focus`; `Fluid.wants`, `Stream.hold`, `Shapes.sweep` and
the far map's upkeep are at least twice as fast. An island surface chunk
takes about half the time, with or without growth. What is made, and the order
it comes in, is unchanged. New: `Strata.Shape.meets`,
`Strata.Query.first_boxes`. Figures in `RESULTS.md`.

## 0.3.0 — 2026-12-03

A small engine release: most of the work since 0.2.0 was Ur's browser game,
which now lives in the Ur repo. Built and gated with March `main` (0.7.0).

**Weather.** `Strata.Weather.holding_shadows` keeps the sun and its shadows
until the cloud cover passes a given share; `veil` is how closed the sky is to
the sun, handed to the renderer by `apply` (`sv_set_cloud_veil`). Games that
do not call it light as before. `Weather` gains a `hold` field, so code
that builds a `Weather` record must set it.

**Waves.** `Strata.Waves` can refract a sea a share at a time, so a game
spreads the solve across frames instead of stalling one: `begin_solve_sea`
returns a `SolveWork`, `step_solve(work, budget)` runs about `budget` cells'
worth and returns `SolvePending(work)` or `SolveDone(swell)`, and
`finish_solve` runs it to the end. Any budget gives the same swell as
`solve_sea`, which is now built on them. New types: `SolveSetup`,
`SolveWork`, `SolveStep`.

**Browser runtime.** In `browser/native/arrays.c` the array operations,
`march_panic_user`, `__multi3` and the Float boxes are weak, so a March
runtime that supplies its own wins and an older one links Strata's. March has
supplied Int and Float arrays since march-language/march#1372, and now
supplies I32, U8 and F32 arrays too. `native_arr_copied_bytes` counts the
bytes copied when a set in this file finds its array shared, for catching a
per-element copy in a hot loop. It stays 0 when the arrays are March's.

**Browser host.** `configureWebGPUCanvas` in `browser/host.mjs` takes an
optional `usage` after `viewFormats`; callers that leave it out configure
the canvas as before.

**Ur.** Ur's browser game moved to the Ur repo (`web/ur`), and
`browser/ur` is gone. Strata keeps the shared browser runtime;
`browser/README.md` lists the files Ur reads by path, which should not be
renamed or moved without a matching Ur change.

## 0.2.0 — 2026-11-29

The first tagged release. Everything built since the scaffold (0.1.0, which
was never tagged) is in it. Built and gated with March `main` (0.7.0).

**Core.** Block registry with state families and models; uniform, paletted
and direct chunks; the greedy mesher and its 8-byte quads; the world, edits
and blasts; streaming on workers around focus points; raycasts and swept-box
collision; levels of detail and a far field of coarser chunk rings.

**Generation.** The island: a cached per-seed atlas (erosion, drainage,
rivers, lakes, regions, sites), 3D density with caves, thermal scree,
surface layers, procedural trees and corals, ruins from templates and `.vox`
files, and the scale rule (the same island at 1, 0.5 and 0.25 m a voxel).
The population system: fields, zones, shapes and layers in code or a text
file, with cover, scatter and site placers and props. City and map tools:
roads, lots, the building grammar, ground levelling, the seabed and wave
refraction.

**Rendering.** A Vulkan renderer with ray-traced voxel lighting (sun
shadows, sky light, reflections, emissive blocks), underwater views,
weather and rain, an ocean shader fed by `Strata.Waves`, overlays, GPU
particles that can meet the world, and translucent sorting inside a chunk.

**Simulation.** Finite fluids with lakes, sinks and seas; rigid bodies,
fracture and support; standing shapes that carve and fall; jointed figures
posed by a C kernel; entities kept as rows in C; path finding and steering;
ballistics.

**Saving.** A store saved as the world is played: region files written by
workers, the game's own sections, player records, crash-safe writes.

**Sound.** A mixer on its own thread, patches, placed sound with binaural
headphone rendering, block occlusion and room echo, fluids heard
automatically, and level groups.

**Interface and input.** A 2D layer, shaped bidirectional text, the
`Strata.Gui` toolkit, and named input actions over keyboard, mouse and
gamepad.

**Plugins.** The plugin shape (`Strata.Plugin`) and three plugins:
`strata_tactics` (a tactical grid), `strata_kit` (modular mechs) and
`strata_maps` (bounded battle maps).

**Tools.** The devtools MCP server, through which an agent drives a running
viewer or game and measures it; the gate (`scripts/verify.sh`) with golden
images and audio; benchmarks.

**Browser.** The core compiled to WebAssembly with native/WASM mesh parity,
a WebGPU terrain sandbox, a static-site game packager, and the browser
build of Ur with save slots and previews.

**Documentation.** The README rewritten as an overview; each feature's
reference moved to `docs/guide/`.
