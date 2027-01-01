# Leviathan: a god game on its plugins

Leviathan is a working title. You are a god on an island made from a seed.
Villages believe in you, learn and raise armies. You have one leviathan, a
giant mythical animal that walks upright. Other gods have the same.
The code is in `games/leviathan`.

## What was decided

| Question | Answer |
|---|---|
| Control of the leviathan | It is taught, and has a leash. It acts on its own needs. Praise and blame change what it likes to do and how well it obeys. |
| How far the techs go | Stone, bronze, iron, gunpowder. |
| Armies | Direct control of each soldier: box selection, control groups, formations. |
| Winning | Take villages by force or by belief. A god with no village is out. |

## How the plugins meet

Each plugin is a value and the functions that step it. None knows of the
others' rules, and none edits the world. The game joins them.

| Plugin | Holds | Needs |
|---|---|---|
| `strata_tech` | a tree read from text, and one side's study | nothing |
| `strata_land` | heights, start places, resource nodes, ways to walk | Strata |
| `strata_tiles` | block textures from a pattern, two colours and a seed | Strata |
| `strata_command` | the selection, control groups, formations, the camera | Strata |
| `strata_army` | kinds of soldier, and soldiers in the field | `strata_land` |
| `strata_creature` | a creature's mind, and its body and clips | `strata_land` |
| `strata_faith` | mana, influence, belief | Strata |
| `strata_gesture` | strokes, and which shape one is | nothing |
| `strata_works` | the pieces of walls and ditches, and how they join | nothing |
| `strata_towns` | people, goods, buildings | `strata_land` |

The names of things live in the game: `lib/rules.march` holds the techs, the
soldiers, the buildings and the miracles. To change the balance, start there.

## One step

`Leviathan.Realm` is the whole game with no window. It steps ten times a
second. In a step it moves the villages, the armies and the leviathans, lets
faith flow, and then settles what one plugin did to another: a shot that hits
a wall, a leviathan that eats a villager, a village held by soldiers.

What the screen must show comes out as a list (`take_shows`). `Leviathan.Scene`
turns it into figures, particles and block edits, and `Leviathan.Sounds` turns
it into sound. So a war can be played with no screen, which is how the tests
and the bench work:

    STRATA_BENCH=1 STRATA_MINUTES=20 STRATA_MAP_SEED=11 ./run.sh

## Choices to know about

- **Villagers have no named jobs.** They do whatever task the village needs
  most, weighted by the focus you set. Real professions are still to design.
- **Villages build for themselves.** You can set a focus or ask for a building.
- **Rivals do not cheat.** `Leviathan.Rival` gives the same commands you can.
  It does see the whole map.
- **Rivals hold off at first.** Armies do not march on you for the first eight
  minutes on "fairly". Leviathans may still come.
- **Terrain change is small on purpose.** Raise Land, Sink Land, meteors,
  earthquakes and cannon change the ground. Nothing else digs.

## Fighting a leviathan

Each age has a soldier made for it. They go first for a leviathan when one is
in sight, and do little to walls.

| Age | Soldier | What it does |
|---|---|---|
| Bronze | Harpooner | on foot, short reach; its lines slow a leviathan down |
| Iron | Ballista | bolts from 48 metres |
| Powder | Harpoon Gun | chains that all but pin one |

The slowing is `StrataCreature.Mind.snare`, so any game with that plugin has
it. A bigger leviathan is held less, and works free in about eleven seconds.
Rivals raise these when an enemy's leviathan is large or near.

## The look

The world is a strange myth, not low fantasy.

- Each god is a domain (the Tide, the Ember Below, the Patient Bloom, the
  Unblinking Sun, the Dream with Teeth) with its own light and a sigil that
  turns over its villages.
- Block textures come from `strata_tiles`, at 32 pixels a side. `lib/look.march`
  names each block's pattern and colours.
- Woods grow in groves: green, blossom, gold, or teal with giant mushrooms.
- Off the shore stand older things: leviathan bones, stone hands that hold a
  light, and isles in the air. No one walks there, so they block nothing.
- A day takes nine minutes. Night is violet and never too dark to play in.
- Leviathans think out loud, and rivals comment. All of the words are in
  `lib/voice.march`.
- Flowers spring from a kind leviathan's steps, embers from a cruel one's.

## Saving

A save is the realm, not the blocks: the world is made from the realm on
loading, as it is when a map starts. The file is about 650 KB. Saving takes
about 25 ms and reading about 125 ms on the test machine.

There are three slots and an autosave, written every five minutes and when a
war is left. Files are in `~/.local/share/leviathan`, or the folder named by
`STRATA_SAVES`. A test plays a war and its loaded copy on for 90 seconds and
compares them byte for byte.

When a saved type changes shape, raise `version` in `lib/saves.march`. Older
files are then refused with a message. Kinds of soldier and building are kept
as numbers, so add new ones at the end of their lists.

## Peoples

There are four peoples (`Leviathan.Culture`): Ashkar of the highlands, Ixim of
the forests, Sumari of the marshes and Oruk of the steppe. Nobody
picks one. Villages that follow no god get the people their land suits: high,
wooded, by water or open, shared out evenly. Each god, the player too, wakes
among the people of the nearest such village.

| People | Gift to all their god's villages | Soldier of their own |
|---|---|---|
| Ashkar | builds faster, stands longer | guard: long reach, ruins riders |
| Ixim | learns faster | jaguar warrior: quick, hits hard, unarmoured |
| Sumari | richer fields | net thrower: holds leviathans, brings riders down |
| Oruk | grows faster | horse archer: shoots from the saddle, weak when caught |

A village keeps its people whoever rules it, and only they can train their own
soldier, from the Bronze age on. So which village to take is a choice, and a
god with many peoples has a richer army. The gift goes by the god's own
people, not the village's, so it does not change as villages change hands.

## Defences

Walls, gates, ditches, banks and stakes are made of square pieces 6 m across.
Each piece has a middle and an arm toward every neighbour it joins
(`strata_works`). The player drags a line or rings a village
(`Leviathan.Defence`); what is laid are plots, and the village builds them in
order as it can pay. A ring is refused if it would shut the people in.

A finished piece is a mark on the ways, not a blocked cell, because who may
pass depends on who asks:

| Mark | Its own people | Enemies | Enemy leviathans | Its own leviathan |
|---|---|---|---|---|
| palisade | no | no | over it once two thirds grown | over it |
| stone wall | no | no | no | over it |
| gate | yes | no | no | yes |
| ditch, stakes | slowly | slowly | slowly | slowly |

Whoever is stopped looks for a way round first. If there is none, the way is
found again as if walls could be walked through at a price, and they break
what stands on it. So a gap in a ring is worth more to an attacker than any
siege engine, and a ring with no gap costs them time under the towers.

Stakes wound and hold a leviathan that treads on them, and riders. Towers of
the Iron age trail ropes that slow one down. A heavy leviathan breaks a wooden
bridge. Ditches and banks become part of the land, so a second ditch in the
same place is too steep to climb. Blows from higher ground fall harder.

Rivers fill from the sea: their beds are cut below its level, 1.5 m down where
a river rises and 4.4 m by its mouth. People cannot wade. A leviathan wades
1.5 m when young and 3 m when grown, so the lower river stops every one that
cannot swim. Swimming is learnt: time in the water adds to it, praise given
there adds more, and each bit learnt lets it go a little deeper. It takes a
usual one about two minutes, and the Tarasque a third of that. A river has a
ford every 45 m, and a bridge is refused where it would save no one a walk.

## Drawing miracles

Each miracle has a shape (`signs.march`), and drawing it works the miracle on
the land behind the middle of the shape. A right drag draws at any time. The
left button draws after C or the "Draw one" button, which is how a finger on a
touchscreen does it, as GLFW gives a finger as the left button. A miracle can
still be chosen from the list and clicked.

`strata_gesture` stretches a stroke and every known shape to the same square
and takes the mean distance between them. Size, direction and a slant of up to
20 degrees do not matter. A stroke like no shape, or as like two, is refused,
as a wrong meteor is worse than none.

The sign hangs in the air on a sheet that faces the eye, a little over half
way to the land (`trails.march`). It is blue until it looks like a shape, then
gold. It falls on the land if the miracle works, and goes red and comes apart
if not.

## Not done

Soldiers standing on walls, and picking things up with the hand.
