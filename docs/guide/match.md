# The match

A small complete game in the viewer, to show the parts working together: a
free-for-all between the player and eleven computer fighters, first to 30
kills (`docs/2026-11-12-combat-design.md`).

```sh
MARCH_PIN_MAIN=1 STRATA_SHORE=1 STRATA_COMBAT=1 STRATA_LIGHT=4 ./viewer/.march/build/release/strata_viewer
```

- **You**: slot 1 is a bow (accurate, 35 a hit, an arrow every 0.6 s), slot 2
  fire (60 where it lands, less out to 2 m, yourself included; a fireball
  every 1.5 s). Hold the left button to shoot. Slots 3 to 9 are blocks: the
  left button digs one block within 6 m, the right places one. Fire burns
  wood, leaves, tall grass and ice within 2 m and turns grass to dirt.
- **They**: seven rushers (100 health, a swing for 25) and four shooters (60
  health, arrows). Each goes for the nearest fighter it can see, whoever that
  is. They find their way (`Strata.Nav`): round a wall, a pit or a cliff when
  the straight way is shut, through water if that is the way, and a rusher
  goes on for 6 s after a target that steps out of sight. They swim, climb
  out at a low bank, and cannot attack from the water. They do not dig,
  place or burn. `STRATA_COMBAT_NAV=0` plays the match without path finding.
- **Keys**: Tab the table, Enter another match once one is won. Flight is off.
  More than 150 m from the field the match is paused.
- A fighter is an entity (`Strata.Entities`) drawn as a figure (`Strata.Anim`)
  the match places each frame; shots are flying entities; the rules are pure
  March in `viewer/lib/combat.march`, the rest in `viewer/lib/match.march` and
  `match_hud.march`. `scripts/combat_check.sh` plays eleven scripted scenes
  hidden, each twice, and the gate runs it.

Not in it: melee for the player, fighters that keep clear of each other (one
blocked by another sidesteps; one stuck 20 s is put back at a spawn point),
enemies that dig or burn, fire
that spreads, drowning, new sounds, a flash on a hit (waiting on a per-figure
tint in the animation work).
