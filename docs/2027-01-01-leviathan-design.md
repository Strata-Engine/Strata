# Leviathan: a god game on seven plugins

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
- One made-up culture, drawn from old Persia and the Classic Maya cities:
  terraces, roof combs and painted stucco with halls of columns, stepped
  merlons and glazed brick. Stone is thatch on daub, Bronze white stucco with
  a red foot, Iron red stucco carved in cream, Powder cream brick under
  turquoise. A god's colour is kept for cloth, light and dress. Carved signs
  are invented and spell nothing. `lib/style.march` carves the menus.
  `STRATA_SHOW=6` lays out every building in every age.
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

## Not done

Walls with gates, and picking things up with the hand.
