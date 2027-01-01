# Growth on surfaces (attach, hang, climb): design

Status: built (hang, the face block, attach on stamped hosts and on props,
climb), at level 0. Date: 2026-12-31. The guide is `guide/population.md`,
"Growth on surfaces". Not built: attach on props in the viewer, which shows
stamped hosts only, and the cache of 8-voxel cubes for climb: the viewer
takes the way "Risks" names instead and samples its noise once over the steep
columns of a chunk column. Built differently from the text below:

- `blocks` and `tip` name shape sets, as every layer does, not block names.
  A tip ends only a run that reached its full length.
- `freeze` cannot see a Ground, so the game promises ceilings with
  `ground_ceilings` and `with_density` with `ground_solid`.
- `register_growth(registry, texture)` takes no name: the registry has none.
- attach takes growth blocks as well as templates, and picks variants evenly.
- A climb step has four ways on, one a direction of the face, and each has one
  outcome: straight on, round an outer corner, or onto an inner one. `light`
  counts open air above and outside the block: the generator knows no sun.
- A walk starts at the foot of a wall of two voxels or more beside a column's
  top. A walk and its branches lay at most four times `length`.
- A guest of a prop that is cut itself comes off its host, whole or in parts.
Follows: `2026-11-12-population-design.md` section 7 and its stage 5, and
`2026-11-19-shapes-design.md` section 12.

## Intent

Everything the population places today stands on a floor. Nothing hangs from a
cave roof, grows on a trunk or creeps up a wall. The population design names
three placers for this. This one settles their rules.

## Goals

- **hang**: roots, stalactites and vines from ceilings.
- **attach**: moss, mushrooms and vines on the instances of another layer.
- **climb**: ivy and roots over walls and cliffs.
- All three follow the existing rule: what grows is a pure function of the
  seed and the place. Chunks may load in any order.

## Non-goals

- Growth over time.
- Vines that swing.
- Climbing on blocks the player placed. The placers read the generator, not
  the edited world.

## What exists

- `Strata.Populate.with_surfaces` already takes ceilings (kind 1) as well as
  floors. Placers visit only the floors, and no generator supplies ceilings.
- `instances_with` lists a scatter layer's instances round a chunk, by the same
  hash from every chunk. That is what attach needs.
- Props can be carved and remembered. Each has a hash.

## The design

### 1. hang

For each ceiling surface, the rule's density and a hash decide if something
hangs there. A second hash picks its length.

    [layer cave_roots]  kind = hang  blocks = root  tip = root_tip
                        length = 2..9  salt = 31

- It fills voxels downward from the ceiling. It stops at the length, or one
  voxel above the first solid voxel or water.
- With `shapes = SET` in place of `blocks`, it hangs a template by its top.
- A run of length n can reach n voxels below its ceiling. So a chunk must see
  the ceilings up to the greatest length above it. The Ground gets the
  ceilings of that many extra rows.

A generator with caves supplies its ceilings. The viewer's island already
finds its cave floors in `with_surfaces`; the ceilings come from the same
scan.

### 2. attach

    [layer trunk_moss]  kind = attach  host = forest  where = side
                        shapes = moss_pads  count = 0..4  height = 0.1..0.6

`where` is one of three:

- `side`: on the outside of the host, at a height given as a share of the
  host's own
- `top`: on its highest solid voxel in a column
- `under`: beneath its lowest solid voxel in a column, such as a crown's edge

The spots are worked out per host variant and turn, not per instance: a list
of (voxel, face) for each `where`. An instance picks from the list with its
host's hash and the guest's number.

**If the host is stamped**, the guest is stamped too.

**If the host is a prop**, the guest is a prop. Its pose is in the host's
frame, and it keeps the host's hash as its parent:

- A guest whose supporting voxel is carved away falls.
- A guest on a part that breaks off goes with that part. Its voxels join the
  part's grid before `add_shape`.
- A host remembered as gone takes its guests with it. They need no record.

A layer may attach only to a scatter layer. Guests of guests are refused by
`freeze`.

### 3. climb

A walk over solid faces from a hashed start.

    [layer ivy]  kind = climb  blocks = ivy  cell = 8  length = 24
                 up = 0.6  light = 0.2  wander = 0.4

State is a cell of air and the solid face beside it. Each step has up to
eight choices: the four ways along the same face, turning round an outside
corner, or turning onto an inside one. Each gets a score:

    score = up * (dy) + light * (openness toward the sun side) + wander * hash01(seed, cell, step)

The best choice not already on the walk wins. The walk ends at `length`, or
when there is no choice. It may branch: at each step, with a hashed chance, a
second walk starts with half the length left.

**Solid** is asked of the generator, not of chunks. The game supplies it:

    Strata.Populate.with_density(ground, fn (x, y, z) -> Bool)

A 24-step walk asks about 200 times. To avoid repeated noise, the placer reads
through a small cache of 8-voxel cubes that lasts for one chunk column.

A chunk must list every walk that could reach it, so it looks at start cells
within `length` of itself. This is what limits `length` to 32. A longer vine
is several layers' worth of short ones, or a start that is itself hashed along
an earlier walk's end.

A walk ignores other layers. Where it crosses a tree, the earlier layer keeps
its voxels.

### 4. Blocks that lie on a face

Ivy and moss need a flat block on any of six faces. The mesher has crosses and
models. This adds one model shape, `pane_on_face`, with the face as the
block's state: six ids per kind, registered with

    Strata.Blocks.register_growth(registry, name, texture)   -- answers the first of six ids

They do not collide. An edit that removes the block behind one removes it too,
through the list `Strata.Edit` already gives of what an edit left hanging.

### 5. The far field

Levels 1 and above skip these layers. At 2 m a voxel a vine is not visible.

## Budget

Targets, not measurements. Chunk generation already misses its own target (3.7
ms against 1 ms), so growth must be cheap where there is none.

| | target |
|---|---|
| hang, a chunk with 300 ceiling columns | 0.1 ms |
| attach, 10 hosts with 4 guests each, stamped | 0.1 ms |
| climb, 16 walks of 24 steps | 0.5 ms |
| a chunk where no rule passes | 0.02 ms |

## Testing

- Chunks made in any order, alone or together, agree on every voxel of a
  growth that crosses their border.
- Nothing hangs from a floor. Nothing hangs into water or rock.
- Every climbing block has a solid block behind its face.
- Cutting a host prop leaves no guest in the air.
- `freeze` refuses: an unknown host, a host that is itself attached, a length
  over 32, and a hang layer in a game that gives no ceilings.
- New golden scenes: a cave with roots, a mossy trunk, an ivy wall.

## Order of work

1. hang with blocks, and ceilings from the island's caves.
2. The face block.
3. attach on stamped hosts.
4. climb.
5. attach on props. It needs the part-breaking rules above and is the hardest.

## Risks

- **The cost of density.** The island's cave density is noise sampled on a
  lattice. Asking for single voxels outside it may be slow. If climb misses its
  target, a layer samples one lattice for all its walks in a column.
- **Growth and edits.** A chunk generated after a dig next door still shows ivy
  on the wall that was dug away in its neighbour. Plants have this today.
