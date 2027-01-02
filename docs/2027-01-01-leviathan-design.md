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
| Armies | Direct control of regiments: box selection, control groups, fronts drawn on the ground, formations, nerve. |
| Winning | Take villages by force or by belief. A god with no village is out. The war is also won when every god left has been allied with every other for five minutes and you are in the Bronze Age; junior gods do not count. |

## How the plugins meet

Each plugin is a value and the functions that step it. None knows of the
others' rules, and none edits the world. The game joins them.

| Plugin | Holds | Needs |
|---|---|---|
| `strata_tech` | a tree read from text, and one side's study | nothing |
| `strata_land` | heights, start places, resource nodes, ways to walk | Strata |
| `strata_tiles` | block textures from a pattern, two colours and a seed | Strata |
| `strata_command` | the selection, control groups, fronts drawn with the mouse, army formations, the camera | Strata |
| `strata_army` | kinds of soldier, regiments in the field, their formations and nerve | `strata_land` |
| `strata_supply` | the food and water regiments carry | nothing |
| `strata_creature` | a creature's mind, and its body and clips | `strata_land` |
| `strata_faith` | towns' faith, influence, belief | Strata |
| `strata_hand` | a hand that lifts and throws, and thrown-body flight | `strata_command` |
| `strata_seats` | finding peaks, banks, capes, woods and hollows, and the strength of a holy place | `strata_land` |
| `strata_accord` | feelings between sides and places, offers, alliances, leagues, trade routes, travellers, characters and aims | nothing but Strata |
| `strata_gesture` | strokes, and which shape one is | nothing |
| `strata_works` | the pieces of walls and ditches, and how they join | nothing |
| `strata_weather` | the sky, how wet the soil is, and fire | Strata |
| `strata_plans` | street plans: a grid, a warren, rings, plazas on an axis, and plots along them | none |
| `strata_flora` | plants, rocks and ruins as shapes, and patches to scatter them in | nothing |
| `strata_fauna` | flocks, schools and herds, and their figures | Strata |
| `strata_towns` | people, goods, buildings | `strata_land`, `strata_plans` |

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

## Armies

Soldiers live and fight in regiments (`StrataArmy.Field`). A regiment has a
banner, a front, a formation, a stance, and a nerve of its own. Orders go to
regiments. Each man has a place in the ranks and keeps to it; when one falls,
another steps up.

One order at a war yard takes one villager and raises a file: six foot, four
hunters, skirmishers or grenadiers, three riders, or one engine. The button
orders a full regiment, as far as the village can pay. Against leviathans,
buildings and villagers a man counts for his part of a file (`share`), so a
file does there what one soldier did before.

| To do this | Do this |
|---|---|
| Pick regiments | click a man or a banner, or drag a box |
| March | right click. They keep the army formation in use. |
| Attack | right click on an enemy |
| Draw the front | drag with the right button from left to right. They face away from you. |
| Fight on the way, add orders, stop | F, Shift, X |
| Formation, stance, run, shoot at will, join up | G, Y, N, U, M |
| Army formation | Alt and 1 to 9 |
| Keep one of your own | Ctrl Alt and 5 to 9, or "Keep this" |
| Control groups | Ctrl and 1 to 9, then 1 to 9 |

**Formations** (`StrataArmy.Ranks`). A kind knows only those that suit it.

| Formation | Good for | Bad for |
|---|---|---|
| Line | the most blows and shots to the front | its flanks |
| Column | quick marches, gates and bridges | fighting |
| Square | no flank and no rear; stops riders | marching, and shots fall thick in it |
| Wedge | a charge that goes deep | standing to be hit |
| Loose order | fewer hit by shots and stones | being charged |
| Shield wall | shots from the front, standing fast | slow, and hits less |

**Stances.** Hold: stand, fight only what comes. Guard: meet what comes near and
go back. Charge: go at what is seen. Skirmish: shoot, and draw off.

**Nerve** (`StrataArmy.Nerve`) goes from 0 to 100. It drifts toward what the
moment calls for, down faster than up. The marks are steady, shaken (under 50),
wavering (under 32) and running (under 16). These wear it down: men lost, blows
from the flank and the rear, a charge taken, weariness, greater numbers, friends
who run, and an enemy's leviathan near. These lift it: a captain, a shrine, your own
leviathan, a healing, and time. Fire from the sky frightens all it falls among. A
broken regiment runs to the nearest village of its god. There it may come together
again. The bar on the banner is the nerve; its colour is the mood.

**Army formations** (`StrataCommand.Array`, `drills.march`). Four are ready made:
battle line, bows forward, horns, hedge. Five places are for your own. A kept one
holds each regiment's place, width, formation and stance, and what part it plays. Set
on another army, each place is filled by the same kind if there is one, then by
the same role, then by one that can stand in. Regiments left over stand beside
their own sort. They are in `formations.save` beside the saved wars, so they serve
in every war.

**Soldiers.** Each has a job and something to fear (`job` in `rules.march`).

| Age | Soldier | Opened by | Job | Fears |
|---|---|---|---|---|
| Stone | Clubman | the start | cheap line | arrows, everything later |
| Stone | Skirmisher | the start | harries, and bites through armour | archers, riders |
| Stone | Archer | Archery | shoots over the line | riders |
| Bronze | Spearman | Spearmen | holds, stops riders | archers, swords |
| Bronze | Axeman | Bronze Working | hews armour and doors | arrows, riders |
| Bronze | Captain | Bronze Working | steadies those near him | being reached |
| Bronze | Horseman | Riding | flanks, runs down archers | spears |
| Bronze | Harpooner | Harpoons | slows a leviathan | soldiers |
| each | each people's own, three of them | its age | see Peoples | |
| Iron | Swordsman | Swordsmen | beats other foot | axes, bolts, guns |
| Iron | Pikeman | Iron Working | no charge gets through | flanks, shots |
| Iron | Crossbowman | Ballistics | pierces armour | being reached while loading |
| Iron | Cataphract | Barding | one great charge | pikes, bolts, tiring |
| Iron | Catapult, Ballista | Siegecraft, Ballistics | walls and deep ranks; leviathans | anyone near |
| Powder | Grenadier | Gunpowder | bombs on packed men and walls | longer reach, riders |
| Powder | Musketeer | Muskets | volleys from two ranks | swords between shots |
| Powder | Cannon, Harpoon Gun | Cannon, Harpoon Guns | walls and ranks; leviathans | anyone near |

**Rivals** (`warlord.march`) raise whole regiments of the role their army most
lacks. They choose an army formation by who they will meet, send riders round the side at
the shooters, keep engines on the walls, and go home when outmatched or when their men
lose heart. They count strength in villagers. They prefer the kinds a village's people
are good at. Little idle regiments of one kind join up. An attack gathers first. One
quick regiment scouts, the army stops about 80 m short and draws up, and only then it
goes in. The regiments at home meet whoever comes near. Late in a war they dare more,
and most of all against the strongest god, so that wars end.

**How many.** A god can keep six files and eight more for each village with a war yard,
sixty at most (`Realm.room`). The tip of the soldier count shows both numbers.

**Generals** (`general.march`) lead both sides in a battle, whoever owns them. Shooters
go first while the line waits behind. Riders and eagle runners go round, out of
sight, and come in from behind. Points turn a square to riders and a line to foot. Foot
that comes late goes in at the side of someone a friend already holds. An army that is
stronger by an eighth keeps one regiment in four back until a third of the line is at
it. Equals keep none: the trials show that a reserve is then a hole in the line.

**Ground** (`terrain.march`). Woods hide a regiment that stands quiet in them until an
enemy is about 20 m away. They break up close order and slow riders. Mud and fords slow
all but light feet. High ground gives shots reach and blows weight. Regiments that
crowd each other fight worse.

**Experience.** Regiments that fight learn, in three steps, and keep it. Recruits who
join them thin it out. The gold lines on a banner count the steps. A red wedge at each side of a
banner means that they are struck from the flank or the rear.

**What is seen** (`fray.march`). Those who fall go over, and a charge, a bomb or a
leviathan flings them. Shields, spears, arrows and fallen banners lie where they fell. Earth
is trampled where lines lock and burnt where bombs burst. All of it fades in time, and
there is a fixed most of each: 90 fallen and 320 things. None of it is in the war, so it is
not saved and cannot change who wins. Each regiment carries a standard in its front rank.
Drums beat faster as lines close. A word about the fight comes ten seconds after the last
blow. `RsMoment` tells the camera of turning points: a charge, a rout, a captain's fall, a
leviathan down.

**Trials** (`trials.march`). `STRATA_BENCH=3` fights battles between generals, with no
window and no villages. `STRATA_TRIAL` is 1 for one regiment against one, 2 for plans, 3
for one kind against a mixed army at equal cost, 4 for the peoples, 5 for how long
battles last; `STRATA_TIMES` is how many of each. Change a number in the rules, then run them.

`STRATA_BENCH=2` times a battle of four hundred men. `STRATA_SHOW=10` draws one,
`STRATA_WARP` seconds in, and with `STRATA_FILM` as the camera sees it.

## A battle seen from the ground

Battles are fought on the map itself, not on one made for them. Walls, bridges,
woods and villages are then part of the battle, and the war goes on round it.
Enter goes down to the nearest one (`Leviathan.Fight`), and Enter again leaves.

- **The view** comes as near as 5 metres and looks along the land. Drag the
  middle button to turn and lean it. Page Up and Page Down lean it too. `/` goes
  with the regiments picked, `[` and `]` step from one to the next.
- **Time** runs at about a third. Backspace sets that on or off. P still stops it.
- **Over the field** are both armies' men and morale, and how the strength is
  shared. An army's morale is its regiments' nerve, man for man. Those who run
  count as nothing. Enemies you cannot see are not counted.
- **Attacks** are shown by corners on the ground about the enemy, and by a thin arc
  one can see through, from each regiment picked to the one it is to attack.
- **Under it** is a card for each regiment: men, the one thing that matters most
  now, and bars for nerve, breath and supplies. A click picks it, Shift adds it,
  a second click goes to it. The orders are over the cards.

## Ground

- **Battlefields.** The map has three, five or seven by its size, between the
  villages: a knoll, a pass, a ridge or a hollow (`StrataLand.Arenas`). Woods are
  planted at their sides.
- **Height.** Shots carry 3% further a voxel. A charge gains or loses 16% a
  voxel, between a quarter and twice. Men with an enemy near take heart from
  height, and tire climbing.
- **Woods** hide a regiment that does not hurry. They slow foot by 35% and riders
  by 55%. The Ixim's forest soldiers are not slowed.
- **The veil** is a miracle (a closed eye). It hides your regiments for 45
  seconds, wherever they go, until they fight.
- **Rivals** look for the best ground near them (`StrataLand.Holds.worth`) and
  meet you there. They go round a side rather than attack uphill, keep a force
  waiting on good ground, and may show a quick regiment to draw you on.

## Supplies

Each regiment carries food for five minutes and water for a little over three. In
a village of yours or an ally's it eats from the store. At a river, a spring or a
village it drinks. With none it loses heart, tires sooner, goes slower and breaks
easily. Rivals go to drink, and turn home when they are hungry.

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
- Ground is painted in patches: grass, meadow, leaf litter, moss, pebbles and
  cracked earth. `lib/garden.march` puts grasses, flowers, reeds and mushrooms
  on it, and now and then a bush, a log, a boulder or a ruin. They block no one.
  Building on them or moving the earth clears them.
- The sea can be seen into, and darkens with depth. Waves roll in and wash up
  the shore. `StrataLand.Shore` says how far each piece of water is from land.
  Rivers and pools have no waves.
- Gulls keep to the shore, small birds to the woods, crows to dark ground and
  eagles to high ground. Fish swim in the shallows and dolphins further out.
  Birds on the ground fly up when a leviathan or a regiment comes near, and crows
  come to where men have fallen. `lib/fauna.march` decides where they live. They
  are for the eye and ear only and are not saved.
- Woods grow in groves: green, blossom, gold, or teal with giant mushrooms.
- Off the shore stand older things: leviathan bones, stone hands that hold a
  light, and isles in the air. No one walks there, so they block nothing.
- A day takes nine minutes. Night is violet and never too dark to play in.
- Leviathans think out loud, and rivals comment. All of the words are in
  `lib/voice.march`.
- Flowers spring from a kind leviathan's steps, embers from a cruel one's.

## Training a leviathan

A leviathan has skills from 0 to 1, shown as untaught, beginner (0.15), able
(0.4), skilled (0.65) and master (0.88). `StrataCreature.Craft` holds the
deeds, skills and roles as plain records, and `StrataCreature.Mind` does them
and learns. `Leviathan.Lessons` is this game's own list, and says what each
deed does to the realm as a list of acts. `Leviathan.Realm` carries those out.

| Skill | Untaught | Master | Shown by |
|---|---|---|---|
| Swimming | wades | swims | nothing: time in the water |
| Building | 16 s of a person's work a load | 52 s, and mends walls and the seat | putting a tree or boulder by hand on a building that wants work |
| Tending | 7 food a load, 34 harm to the field | 25 food, no harm; plants woods | planting by hand; Bounty, Grove, Rain, Clear Skies |
| Lifting | throws land up to 13 m off; 0.9 of a tree's wood | on the spot; 1.8 of it | lifting and throwing by hand |
| War | a sweep, half of it felt by its own side | sweep, stomp, roar and charge; spares its own | its god's soldiers fighting near it; cruel miracles |
| Wrestling | blows | guards, grapples and throws | nothing: doing it |
| Magic | miracles 0.35 as strong as its god's | 0.8 | watching any miracle |
| Showing off | a dance | a dance, a bow, a feat of strength, a leap, a song | another leviathan's feats |
| Menace | 3 belief lost a roar | 10 | cruel miracles |
| Guarding | 2 heart to soldiers by it | 8; puts out fires well | soldiers standing near it; Healing, Mist |

**How it learns.** A deed done gives 0.035. Praise for it gives 0.045 more, and
makes it like the deed better. Being shown gives 0.07, up to 0.5. Practice
gives 0.009 every three seconds, up to 0.42, so mastery takes real work.
Praise and blame are always for the deed it did last, and the training panel
says which that is before you press.

**Limits.** Its head holds 2.2 skills and 1.2 more for each point of its
species' wits. Past that, each thing learnt pushes out what it has not used for
longest. Skills also fade slowly when unused. Swimming takes no room.

**Magic.** It learns a miracle by seeing it about three times, and holds four.
It learns none that shape the land, and not Earthquake or Meteor. It then works
it by itself, at most every half minute, at the cost of its own rest. A kind
one looks for the hungry and the hurt, a cruel one for enemies.

**Mistakes.** The less it knows, the more goes wrong: the chance is 0.32 for the
untaught and falls with the square of what is still to learn. It drops trees on
houses, eats the harvest it carries, drops a boulder on its own foot, fans a
fire, eats the sapling and sets off magic in its own face.

**Roles.** As it likes, Builder, Gatherer, Warrior, Entertainer, Guard, Terror.
A role makes its deeds up to three times as pressing, and others a quarter, as
far as the leviathan heeds it. While its village has less than 20 ore it takes
home a boulder before a tree. It heeds it as it obeys, and less when the role
is against its manner: a kind one makes a poor Terror. Hunger, rest and wounds
come first. An order still goes before a role.

**Rivals.** `Lessons.schooling` gives a role and a skill to practise by a god's
nature, and `Lessons.regard` what it praises. Warlike gods raise warriors and
terrors, devout ones entertainers and mages, learned ones builders and
gatherers. All turn to war when an enemy is at their gates. One
under two thirds of its strength is slower to go looking for a fight, and one
under a third does not.

A fight between two goes in turns of 1.6 seconds: blows, guards, grapples and
throws, and one that is out of breath stands open. Against soldiers the blow of
a master is 1.1 of the old one and that of the untaught 0.66.

For pictures, `STRATA_ACT=k` plays on until your leviathan does clip k.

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

## The title

`lib/menu.march` is the title: a small map of its own, always the same, with the
leviathan and sign chosen so far. It is raised after the first two frames and
streams in while the buttons already work; a painted mound covers it until all
of it is there. The war then gets a window of its own, so nothing of the title's
land is left in it. `STRATA_MENU=1` with `STRATA_FRAMES` takes its picture.

## Peoples

There are four peoples (`Leviathan.Culture`): Ashkar of the highlands, Ixim of
the forests, Sumari of the marshes and Oruk of the steppe. Nobody
picks one. Villages that follow no god get the people their land suits: high,
wooded, by water or open, shared out evenly. Each god, the player too, wakes
among the people of the nearest such village.

| People | Gift to all their god's villages | Soldiers of their own |
|---|---|---|
| Ashkar | builds faster, stands longer | slinger (Stone): outranges bows, further from a height; guard (Bronze): ruins riders; sapper (Powder): digs in, shots do half |
| Ixim | learns faster | blowpiper (Stone): hides, its darts tire; jaguar warrior (Bronze): fierce charge, unarmoured; eagle runner (Iron): flanks on foot through woods |
| Sumari | richer fields | net thrower (Bronze): holds leviathans, brings riders down; chariot (Bronze): shakes all who face it; firepot thrower (Iron): scares, burns houses |
| Oruk | has more children, sends settlers from a smaller village | horse archer (Bronze): shoots from the saddle; keshik (Iron): charges, wheels off, charges again; war wagon (Powder): a wall on wheels with guns |

Each people is also good at some of the soldiers all can raise, and poor at others
(`cu_bents`). It goes with the village that raised the regiment.

| People | Good at | Poor at |
|---|---|---|
| Ashkar | points and heavy foot: stand longer, longest on high ground | riders: weak charge, soon tired |
| Ixim | light foot, axemen, skirmishers, powder carriers: quick, long winded, at home in woods | armour and horses: lose heart sooner |
| Sumari | points, archers and crossbows: turn and close ranks faster, load faster, not slowed by mud and fords | clubs, axes and swords: tire and lose heart sooner |
| Oruk | riders: quicker, harder, longer winded, and they wheel off after a charge | foot loses heart sooner, and engines load slower |

`lib/build.march` says what each people builds with in each age and paints its
Stone Age. `lib/grand.march` has the ages after that, a new form for each:
Ashkar go from flat roofs to a turquoise dome and then to slender towers, Ixim
from thatch on steps to white vaults and then red stone with jade, Sumari from
reed arches to brick barrels on terraces with trees and then blue glaze, Oruk
from one roof to roof over roof with gold horns. A building there is a list of
parts (`lib/parts.march`), drawn once into a box of blocks. `STRATA_SHOW=8` with
`STRATA_ERA` stands one of every building out to look at, and `=9` the soldiers.

Buildings grow in what there is to see more than in size. The sides, in metres,
by age (`Leviathan.Grand.size`), and the height of the box:

| Building | Stone | Bronze | Iron | Powder |
|---|---|---|---|---|
| Centre | 9 x 9 x 11 | 10 x 10 x 13 | 12 x 12 x 15 | 13 x 13 x 16.5 |
| House | 6 x 5 x 9 | 7 x 5 x 9 | 7 x 6 x 10 | 8 x 6 x 11 |
| Hall of study | 9 x 7 x 9 | 10 x 8 x 10 | 11 x 9 x 12 | 13 x 10 x 13.5 |
| Shrine | 6 x 6 x 7.5 | 7 x 7 x 9 | 8 x 8 x 10.5 | 9 x 9 x 11.5 |
| War yard | 10 x 8 x 6 | 10 x 8 x 7 | 11 x 9 x 8 | 11 x 9 x 8.5 |
| Tower | 4 x 4 x 12.5 | 4 x 4 x 12.5 | 4 x 4 x 13.5 | 4 x 4 x 14 |

Each people lays out its towns in its own way (`Leviathan.Streets.styles`), and
a village keeps its plan, like its people, whoever rules it:

- **Sumari:** a grid, with a wide way to the temple and basins beside it.
- **Ashkar:** a warren. Lanes bend every few steps, houses lean on each other,
  and rooms are thrown over the lanes.
- **Oruk:** rings of tents about cairns, with open ground and winding paths.
- **Ixim:** plazas on a broad straight causeway, and clusters of houses about
  yards and gardens on either side.

`STRATA_PEOPLE` and `STRATA_AGE` give your own village to any people in any age,
and `STRATA_GROWN=26` puts up that many buildings more, with their streets
(`lib/tableau.march`). `STRATA_VISIT=100` stands a grown leviathan, 22 m tall, and two
regiments in it, to judge the scale.

A village keeps its people whoever rules it, and only they can train their own
soldiers, each from its age on. So which village to take is a choice, and a
god with many peoples has a richer army. The gift goes by the god's own
people, not the village's, so it does not change as villages change hands.

## Herds

The Ashkar keep sheep, the Sumari keep cows and the Oruk keep both. The Ixim
keep none. `lib/herds.march` has the numbers.

- A herd grazes on open, level ground outside its village and moves to a new
  place every three minutes. Lambs and calves grow up in two minutes.
- It grows with the village, up to nine beasts, or eleven for the Oruk. A
  village short of food has no young ones.
- A grown sheep brings in a sixth of what a grown villager eats, and a cow a
  third. A whole herd feeds less than a fifth of its village.
- Beasts run from leviathans and regiments. A hungry leviathan may eat one,
  whoever's it is. That is a deed of its own, so praise and punishment teach it.
- Miracles, boulders and blasts kill them.
- A captured village keeps its herd.

## Streets, and rebuilding

`StrataPlans` makes a plan from a seed, a style, the town's middle and the land.
Nothing of it is saved, for the same four give the same plan. A building asks it
for a plot: the nearest free frontage that fits the size it will have in the
last age, so it can grow where it stands. Its floor is level with the street at
its door, and the town checks that one can walk from there to the middle. In the
Stone Age plots are spread out, so the pattern shows only later.

When a village's god enters an age, the village rebuilds: one building at a time
(more at once for each 16 people), the nearest to the middle first, from a third
of its height, with the builders it has. People live in it meanwhile. Walls are
faced anew a few pieces at a time. Then the squares and lanes are dressed. In
Iron and Powder homes and the centre hold one more, each age makes a building 15
in 100 tougher, and a shrine stores 20 more faith for each age.

`Leviathan.Streets` paints the streets that lead to a door, a few columns a
second, as skins of the land. The land is all that is remembered, so a street
that is burnt or dug up is mended. In the Stone Age they are trodden paths. A
street lets one walk a fifth faster, and the ways prefer it.

## How villages grow

`StrataTowns.Life` has the sums, over plain numbers. People are born, work from
75 seconds old, and die of age at 11 to 19 minutes. Children eat half as much
and are drawn smaller. Births come with the number of grown people, times:

- **Food:** none when hungry, all of them with five to a head in store.
- **Room:** the full rate until the homes are about five sixths full, none when
  they are a tenth too full. Villages build homes for themselves, but only for
  as many as can live there in health.
- **Health:** crowded homes, foul water and hunger bring sickness. It slows
  births, and past a point people die of it. A village does well up to 15
  people with no well and 30 with one, and more in each age.
- **Belief:** three quarters of the usual children where you are not loved, a
  fifth more where you are.
- The Growth focus, techs, and what people and domain the god has.

Hunger comes in steps. With nothing in store births stop at once, health sinks
over half a minute, and only then does someone die every 12 seconds. The hungry
leave other work for the fields, and work them as well as ever. Every ill eases
as people leave or die, so a village neither grows without end nor dies out.

People leave a hungry or overfull village for the nearest of the same god with
three beds and food to spare. From the Bronze age, 8 grown people can be sent to
found a village on free land (20 grown people needed, 16 for a god of the Oruk,
4 fewer with Wagon Homes; 60 food and 60 wood). Islands have three more level
places than villages, and a ruined village's place is free again. Also from the Bronze
age, goods go every ten seconds from your best stocked village to your poorest.

The card of a village shows its health, how many people it gains or loses in a
minute, and in a few words what holds it back. The tip gives each share.

## Techs and ages

The tree is text in `lib/rules.march`. Three pairs shut each other out (marked
"either" on the card), and each people has one tech that only a god with a
village of theirs can learn.

| Age | Either | Or |
|---|---|---|
| Stone | Kinship: a third more children | Council of Elders: study a third faster |
| Bronze | Temple Tithes: more faith, and room for it | The Levy: soldiers cheaper in food and time |
| Iron | Free Cities: room for a quarter more | Garrisons: harder to seize, towers hit twice as hard |

Of the peoples, all in the Bronze age: Qanats (Ashkar: no drought hurts, less
sickness), the Long Count (Ixim: study and worship), Floating Gardens (Sumari:
more food, no flood hurts), Wagon Homes (Oruk: children, and sooner settlers).

A tech costs an eighth more for each village after the first, and less for each
rival that knows it. Everyone learns a little with no hall at all.

An age is more than its tech. With the tech known, the people there and the
goods in store, its great work is begun (Tab, "Begin"; rivals do the same). The
goods are taken, and the largest village works at its store until it is done.
Lose the village and the work is lost. While only goods are wanting, villages
leave the wood alone that the work will take.

| Age | Asks for | Changes |
|---|---|---|
| Bronze | 24 people; 60 wood, 30 ore, 50 faith; 600 seconds of one person's work | goods go between villages, settlers, own soldiers, a fifth more room, the god is named |
| Iron | 50 people; 120, 80, 140; 850 | two files trained at once in a yard, tower ropes, roofs burn less, bridges hold, more room |
| Powder | 65 people; 200, 140, 350; 1400 | three files at once, building half as fast again, more room |

When it is done light goes up over every village of the god's, a horn sounds,
the news says what has changed, every building is drawn anew, and those who see
it believe more.

Rivals save for an age once they can have it, turn every other village to
growth when they are short of people, fill their homes before they raise
soldiers in peace, and send settlers. With faith to spare they strike enemy
villages in reach, or feed their own poorest one. None charms a god's only
village in the first ten minutes.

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
as a wrong meteor is worse than none. A test draws each of the fifteen
shapes with a shaky hand and allows no wrong one.

The sign hangs in the air on a sheet that faces the eye, a little over half
way to the land (`trails.march`). It is blue until it looks like a shape, then
gold. It falls on the land if the miracle works, and goes red and comes apart
if not.

## The HUD

- `hud.march` says what is on each card, as rows of faces (`FcFace`): a chip that
  only tells, a button, a slot, a bar, a name on cloth, a tech. `tip` says what
  each control is; a test fails if one has nothing to say.
- `faces.march` turns the cards into layers for `Strata.Gui`, and then draws each
  face where the toolkit laid it out.
- `icons.march` holds the icons, 12 by 12, as rows of letters. They go to the
  renderer as one image when the game starts.
- `style.march` draws the carved panels.
- `warcard.march` is the card for the regiments picked, and its tips.
  `banners.march` draws the banners, and the front as it is drawn on the ground.
- `emblems.march` holds the twelve signs a god can go by, as rows of `#`. The
  sigil over a village and the icon on a panel are both made from them. A god's
  is `go_sign`; the seed deals the rivals theirs.

Red words on a slot mean the thing cannot be paid for; faint ones, that it is not
known yet.

## Faith

Faith is a village's good, like food and wood. There is no pool that belongs to
the god.

- **Making it:** every villager of a god makes a little, and one at worship about
  ten times more. A village that loves its god makes up to three times what one
  with no love for it does.
- **Keeping it:** a village holds 80, and 120 more for each shrine. Fewer people
  go to worship as the store fills.
- **Spending it:** a miracle is paid for by the village nearest to it, then the
  next. Storm Rites and Cataclysm take faith too, as Bronze Working takes ore.
- **Losing it:** a village taken by force brings half its store to its new god.
  One won by belief brings all of it. Villages that follow no god have none.

## Lightning and fireballs

Both can be worked from the start. Lightning strikes one spot, and after Storm
Rites it leaps on to the three nearest foes within 18 m.

A fireball chosen or drawn is not paid for yet: it catches light in the hand,
on the upturned palm. Press, swing and
let go, and it flies on with the hand's speed (`StrataCommand.Throw`). A click
drops it, and a right click puts it out at no cost. It must be let go inside
the god's influence but may land well outside it. `StrataHand.Flight` flies it: it
skips off the land up to twice when low and fast, water puts it out, and it
bursts on buildings, walls and leviathans. Its own god's buildings stop it and
can catch fire, though the blast does not hurt them. Rivals lob theirs from
over their nearest village.

## The hand

The god's own hand hangs over the land at the pointer. In the Stone Age it is a
plain, simple hand. When the god gets a name (see below) the hand is dressed to
match (`StrataHand.Look`): a skin, claws, a cuff, the god's sign on its back, an
eye in its palm and seven plumes of flame, water, leaves or whatever suits. Its
first finger is at the pointer and the rest lies nearer the viewer, so it does
not cover the place. It keeps about the same size in the window from any
distance.

Each finger has three joints, and the hand has a motion for each thing it does
(`StrataHand.Pose`): it rests with its fingers stirring, points, reaches over a
thing it can take, and closes on it one finger after another. A boulder is
clutched, a tree held by the trunk in a fist, a person pinched by the scruff,
and a fire carried on the palm. A throw flings the fingers open. Its turn and
place ease from one manner to the next, and its grips are turned so that the
viewer sees what is held.

Press on a tree, a boulder or one of the people and hold still for a fifth of
a second, and it comes up. A quicker click still selects, and a drag begun at
once is still a box. Stop and let go to put the thing down; let go in a swing
to throw it. A right click also puts it down. Things are lifted and carried
only inside the god's influence, but may land outside it. Soldiers and
leviathans cannot be lifted.

| Thing | Put down gently | Thrown |
|---|---|---|
| Tree | takes root, the same tree | breaks, hurting what is close; alight, it starts a fire |
| Boulder | settles | skips, rolls and crushes, friend or foe; loses a piece at each blow until it is rubble |
| Person | goes on with life, or sets to the field, building, tree or rock they are by | is hurt by a hard landing, less so in crops or trees; swims ashore from water |

A tree or a boulder let go over your own store becomes wood or ore. Your
people believe less in a god who throws or crushes them; other gods' people
run.

`Leviathan.Loose` says what each thing is like, fireballs too, and
`StrataHand.Flight` flies them all. What is held and what is in the air are
part of the realm and its saves. A save, the menu and the end of a war put a
held thing back where it was picked up. Rival gods do not use a hand.
`grasp.march` draws it.

## Filming a war

People will watch this game as well as play it, so a battle has to look good with
nobody at the camera. `StrataCommand.Film` takes a list of places with a weight
from 0 to 1 and does the rest: it holds a shot for six to nine seconds, then cuts
to another kind. The first is always a wide one. A place much weightier than the
one on screen cuts in early.

`Leviathan.Filming` gives the weights. Regiments in contact count most, then
those about to meet, the broken, leviathans with soldiers round them, and quiet
villages. Explosions and the realm's `RsMoment` shows are added for a few
seconds. A great one near the camera runs time at about a quarter speed for two
seconds, at most once in fourteen.

O films, J cuts, and moving the view goes back to where it was. Z hides the
panels and leaves the player in control.

## Seats of power

When a god is named its power comes to rest in one place near its greatest
village: a grove for the Forest, a river gate for Rivers, a cape for Storms, a
cenote for Harvest. `Leviathan.Sanctum` lists them all, and what stands there.

A seat is as strong as the weaker of its stones and its land. Blows, and eight
men standing unopposed, wear down the stones. Felling the trees, filling the pool
or sinking the hill takes the land. Both mend, the stones by themselves.

While it stands it feeds faith to the nearest village, carries miracles round it,
heartens its soldiers and strikes at enemies every four seconds. Broken, its
god's gift stops and the price stays, its villages waver and fall sooner, and
whoever broke it gains faith. A god with no village lives 150 seconds more if
its seat stands.

Rival gods send leviathans, miracles and armies at seats. A god that is secretly
after a seat marches on it most of the time. Others do so now and then, and more
often against a god with three villages or more. An army at a seat stays until it
breaks or is met. Every god's army comes to defend its own.

## Relations, trade, missionaries and alliances

`strata_accord` keeps the numbers and walks the travellers. What a deed is worth
and what follows from it is the game's: `Leviathan.Pacts` has the numbers,
`Leviathan.Envoys` the rules, `Leviathan.Diplomat` what a rival does with them,
and `Leviathan.Court` the panel (I).

**Feelings** go from -100 to 100, between each two gods and between each village
and each god. They go back to nothing by 0.015 a second, and between allies to
40. What a village makes of a god (its *regard*) is what it thinks of that god
and half of what its own god thinks.

| Deed | The village | Its god |
|---|---|---|
| one of its people killed | -2 | -1 |
| a building broken | -3 | -1 |
| someone thrown | -8 | -3 |
| the village taken | -25 | -15 |
| won by belief | +10 | -8 |
| its god's seat of power broken | -10 | -20 |
| a gift of food by miracle | +8 | +3 |
| a trader comes | +6 | +2.5 |
| a gift between gods | +8 | +12 |
| its trader robbed | -10 | -8 |
| a missionary comes | 0 | -6 |
| each ten seconds of preaching | +1 | -1 |

A village that likes a god hears more in its wonders: half as much where it hates
it, half as much again where it loves it.

**Trade.** Pick a village and press Trade: your nearest village that can opens a
route. A village has two routes at most, no longer than 420 m and only where
people can walk. A trader takes up to 30 of what one village has most more of,
half as much again between allies, and brings something back. Each end hears of
the god of the other: 14 belief a visit where the other end believes 60, in
proportion, 24 at most. So trade with a stronger faith can lose you a village.
Traders can be killed, and who kills one takes the load.

**Missionaries** cost one grown person and 60 faith. They preach for 60 seconds,
8 belief each ten seconds, times how well the village listens. Nothing comes
back. Where regard is under about -25 they are driven out, under about -55
killed, with chance moving that line by 12 either way.

**Alliances.** A god says yes at 30 points: what it thinks of you, 25 for an
enemy you share (10 more if that one is the stronger), 10 for trade between you,
15 for a common ally, and what its character and aim add. Allies do not fight:
soldiers, towers, leviathans, seats of power and miracles leave each other alone,
nobody takes an ally's village, and rivals come to help one that is attacked.
What an ally knows costs a fifth less to study. A god has one full ally, or two
where a pantheon can form. Breaking an alliance costs 60 with the one betrayed
and 21 with everyone else. A truce of 20 seconds comes first, and the two make no
new alliance for 300.

**Winning with an ally.** The war is over when every full god that is left is
allied with every other, and they win together. The youngest of those alliances
must be five minutes old, and you must be in the Bronze Age; the panel of gods
shows the time left. When only two are left the other
says yes only at a feeling of 70, so the last two mostly fight it out. The last
stand of a god without a village, and the seats, work as before.

## Characters and aims

Each rival is dealt one of nine characters from the map's seed, never the same as
another's. A character is seven traits from 0 to 1 (ally, trade, preach, war,
forgive, word, care) that set how often it does each thing, how soon it thinks it
has soldiers enough (0.8 to 1.2 times as many), how fast it forgives and how much
it bears before it breaks its word. Its manner of building and study (warlike,
devout, learned) is part of it.

Each rival also has an aim: another god's seat broken, every village of one
people, a pantheon, one god gone, to be left alone, three trade routes at once,
or to be believed in by three villages that are not its own. An aim changes which
village it attacks, whom it courts and what it sends. One that is reached or out
of reach gives way to another. An aim never wins or ends a war by itself.

The game does not tell an aim. What a god does is counted as evidence, and about
every five minutes it says a line that hints at it with no name. The panel lists
what you have noticed. It makes a guess only from 3 points of evidence, and only
when that is half as much again as for anything else. The guess may be wrong.

## Junior gods and pantheons

They exist on a large map (448 m) with three rivals or more, and the screen for a
new war says so. There is one junior god for each rival but the first. Each has one
village, its own name, sign, domain and character, and comes out of the villages
of no god. It has no leviathan and no seat, never attacks or grows, throws
lightning at those who besiege it, and need not be beaten to win. One whose
village is taken or won is gone. Warlike rivals attack them, others leave them be
and court them.

A junior god joins a god it likes by 25 whose land it lies in: within 150 m of a
village of that god or an ally, or where its influence reaches. It then stands
with all the allies of that god. It leaves for another only if it likes that one
by 25 more. It thinks more of those who keep besiegers off (0.3 a second) and less
of an ally who does not come.

Three gods or more, two of them full ones, each allied with every other for 180
seconds, are a **pantheon**. It gets a name, lights over its villages and roaring
leviathans. Each member has a tenth more faith, and a leviathan a tenth stronger
and harder, for each other full god and a twentieth for each junior one, three
tenths at most; a junior god gets half. The gods outside think 15 less of each
member and 15 more of each other. It ends when fewer than three are left or only
one is a full god. Who breaks with one member breaks with all, pays the full price
with each, 36 with everyone else, and a third of its faith.

A pantheon does not keep a war from ending: when no full god is left outside it,
it has won. Two full allies and no third is the most a god can have, so on a map
with four rivals there is always someone outside to begin with.

## What a god is the god of

A god starts with no name. What it does in the Stone Age adds up toward eleven
domains, and when its people enter the Bronze Age they name it for the one it
leans to most. That is for good. `domain.march` has all of it as data.

| God of | Comes from | Gift | Price |
|---|---|---|---|
| War | soldiers, war yards, towers, taking villages | soldiers cost 25% less | villages grow 10% slower |
| Love | Healing, houses, winning villages by belief | villages grow 15% faster, Healing half price | soldiers cost 15% more |
| Harvest | Bounty, farms, Rain | fields give 20% more, Bounty half price | study 10% slower |
| Storms | Lightning, Rain, Tempest | those cost a third less | fields give 8% less |
| Fire | Fireball, Wildfire | those and Meteor cost a third less | buildings 10% weaker, Rain costs 50% more |
| Rivers | wells, bridges, any miracle beside a river | leviathan can swim, Part Waters and Rain a third less, fields 8% more | fire miracles cost 25% more |
| The Forest | Grove, planting trees by hand | wood 25% faster, Grove half price | fire miracles cost 25% more, building 5% slower |
| The Open Sky | Clear Skies, Mist, halls of study | study 12% faster, those two half price | buildings 8% weaker |
| The Mountains | Raise and Sink Land, boulders, walls, banks | buildings 20% stronger, land miracles a third less | villages grow 8% slower |
| Beasts | praising and punishing the leviathan | leviathan learns 25% faster, hits 10% harder | study 10% slower |
| Dread | throwing people | building 15% faster, Lightning, Meteor and Earthquake 20% less | worship gives 10% less faith |

The player's own choices count for more than what villagers build by themselves.
The sign at the top left tells what the god leans to, and later its gift and
price. A god who does nothing is named for its people's land. Rivals are named
by the same rule, but never take a name that is already another god's.

## Weather

`strata_weather` runs three things and knows nothing of the game. The **sky**
changes from a seed: fair, cloudy, rain, storm, drought, fog, gale. A god can
lay other weather over a circle of it for a time. The **soil** is a grid of
8 m squares that rain wets and sun dries; squares by open water never dry out.
**Fire** burns on 4 m squares and spreads by wind, dryness and what there is
to burn. `lib/skies.march` says what these mean in Leviathan, and
`Leviathan.Realm` applies them once a second.

- **Fields** give 50% in dust, 65% in a flood, and up to 125% on good soil in
  bright sun. A village with a well never falls below 90% in a drought.
- **Fire** takes trees and timber buildings, and hurts whoever stands in it.
  Trees leave stumps, and about a tenth grow back every half minute or so if
  the ground is not parched. Stone walls do not burn. From the age of Iron
  roofs burn less, and a well halves the danger.
- **Fog** cuts sight and shooting range by up to half, for towers too.
  **Mud** slows engines by up to 60%.
- **Lightning** strikes anyone. A Tempest spares the god who sent it.
- **Part Waters** opens a river for 30 seconds. Most of those still on the bed
  when it closes drown, and so will a young leviathan that cannot swim.
- **Leviathans** have views. The fenrir loves storms, the behemoth loves rain
  and dreads drought, the tarasque does not mind fire, the kitsune dreads
  storms and the roc dreads fog. A frightened one gets used to it with time.

Rain, Clear Skies and Mist are open from the start; Shift with F1 to F7 picks
the new six. Rivals bring rain to their own fires and dry fields, clear the
sky over flooded ones, and use mist, wildfire and tempests against an army at
their gates. They do not part rivers.

An early version let rivals charm villages with rain at any time. Wars then
went on for ever, as each god won back what it had lost. Now rain only wins
hearts where the fields are dry, and sun where they are drowned. Wars are
still longer than before the weather: of seven played by the computer, four
ended within 25 minutes, where six had.

To see one thing, set `STRATA_SKY` (the weather) or `STRATA_CAST` (a miracle)
with `STRATA_LOOK`; the top of `lib/leviathan.march` lists them.

## Not done

Soldiers standing on walls.
