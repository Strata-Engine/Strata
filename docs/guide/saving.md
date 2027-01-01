# Saving

A game keeps its world in a folder, a **store**, and the world saves as it
is played: there is no moment the player waits for. Every chunk that
differs from what its generator makes, and every edit queued for a chunk
that is not loaded, reaches a region file (8 x 8 x 8 chunks) a couple of
seconds after it last changed, encoded and written on a worker. Once
written, an edited chunk that is not loaded leaves memory; a coarse copy a
seventh of its size stays so the far field still shows it. Loading is the
stream doing what it always does: its generation workers read the saved
regions and a saved chunk takes the generated one's place. The store also
carries the game's own bytes at three levels (the world, a region, a
player) and the entity snapshot, and never reads them. Design:
`docs/2026-11-12-save-design.md`.

| Call | Does |
|---|---|
| `Strata.Save.identity(dir)` | the seed, voxel scale and generator version in a store's header, before a generator that needs the seed is built |
| `Strata.Save.open(dir, world, generator_version)` | the store and the world with its change log on, or a refusal with its reason; a missing or empty folder becomes a new store. `open_forcing` takes over the lock a crashed game left |
| `Strata.Stream.with_store(stream, Strata.Save.region_source(store))` | generation consults the saved regions; once, right after `open` and before the stream's first tick |
| `Strata.Save.tick(store, stream, dt)` | once a frame after `Strata.Stream.tick`: marks changed regions dirty, starts at most one region write (after 2 s of quiet), the header and changed player records every 5 s, folds in finished writes. It never waits for a write |
| `Strata.Save.set_section(store, name, bytes)`, `section` | the game's data for the whole world, in the header |
| `Strata.Save.set_region_section(store, region, name, bytes)`, `region_section`, `region_of(x, y, z, scale)` | the game's data for one region, saved with that region's chunks |
| `Strata.Save.set_player(store, id, bytes)`, `player`, `players` | one record a player |
| `Strata.Save.set_entities(store, arrays)`, `entities` | the entity snapshot (`Strata.Entities.snapshot_arrays`, `snapshot_of`), in the header |
| `Strata.Save.set_generator_version(store, v)` | after `Strata.World.regenerate` |
| `Strata.Save.edited_keys(store)`, `wake_outcome(store, world)` | the chunks the store holds; `Strata.Fluid.wake(fluid, world, wake_outcome(store, world))` after the surroundings have loaded sets disturbed water moving again |
| `Strata.Save.flush(store, stream, physics, snapshot, held_bodies)` | loose bodies written into the world as blocks, everything dirty written now, every write waited for |
| `Strata.Save.close(store, stream, physics, snapshot, held_bodies)` | `flush`, then the lock released. `close_unflushed(store)` for a store that never streamed |
| `Strata.Save.stats(store)`, `reason(store)` | dirty regions, writes in flight, writes failed, files set aside; the last refusal or failure |

A store made with another generator still loads, with **seams**: chunks
the player edited keep their saved content, everything never touched comes
from the new generator, and each region file keeps the generator version it
was first written with, so a game can find where the two meet. What `open`
refuses, each with its reason: a store from another block registry (its
fingerprint covers every field that changes what a block is, not its
textures), another seed or voxel scale, a newer format, a damaged header
(set aside as `store.bin.bad`), and a folder another game holds. The lock is
a symbolic link, `store.lock`, so the folder must be on a disk that can hold
one: exFAT, for example, cannot. A damaged region or player file costs that region or that player,
not the world: it is renamed `.bad`, counted, and its chunks generate.
Every file is written whole to `<name>.tmp` and renamed, so a crash of the
game leaves each file old or new, never half. Power loss is not covered:
March cannot force a file's data to disk (GAPS S49).

In the viewer, `STRATA_STORE=<dir>` keeps the walked world in that folder:
carve, quit, start again with the same folder and the craters are there,
the walker where it stood. Costs are in `RESULTS.md`.

## A game whose state is not the world

Some games make their world from their own state: a strategy map from its
heights and buildings, say. They need no store. `Strata.Pack` keeps such a
state as one file:

```
Strata.Pack.write(path, PkList([PkInt(1), PkText(title), StrataLand.Saved.of_ground(land)]))
```

`read` answers the tree again, or a reason: "no file", or what is wrong with
it. Match the tree by shape, put a version number first, and refuse versions
you cannot read. Arrays of whole numbers are kept as runs, so a height map
of 590,000 columns takes a few hundred kilobytes. `games/leviathan/lib/saves.march`
is an example.
