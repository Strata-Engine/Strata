import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateUr } from './core.mjs';

const [path = 'browser/.build/ur/core.wasm'] = process.argv.slice(2);
const core = await instantiateUr(readFileSync(path));
const count = 60 * 44;
const lot = (x, z) => z * 60 + x;
const decoder = new TextDecoder();
const ints = (ptr, n) => new Int32Array(core.memory.buffer, ptr, n);
const bytes = (ptr, n) => new Uint8Array(core.memory.buffer, ptr, n);
const info = () => [...ints(core.ur_info(), 3)];
const parcel = index => [...ints(core.ur_parcels() + index * 12, 3)];

function string(ptr) {
  const memory = new Uint8Array(core.memory.buffer);
  const end = memory.indexOf(0, ptr);
  assert.ok(end >= ptr, 'expected a terminated string from the browser bridge');
  return decoder.decode(memory.subarray(ptr, end));
}

function toolbar() {
  const length = core.ur_read_toolbar();
  const rows = ints(core.ur_toolbar_ptr(), length * 12);
  return Array.from({ length }, (_, i) => {
    const [group, page, tool, name, icon, lock, cost, upkeep, kind, rise, minRise, maxRise] =
      rows.subarray(i * 12, (i + 1) * 12);
    return { group, page, tool, name: string(name), icon: string(icon), lock: string(lock),
      cost, upkeep, kind, rise, minRise, maxRise };
  });
}

function plan(tool, target, { start = -1, mode = 0, spot = 0, flags = 0, pins = [], commit = 0 } = {}) {
  core.ur_clear_pins();
  for (const pin of pins) assert.equal(core.ur_add_pin(pin, 0), 1);
  assert.equal(core.ur_plan(tool, start, target, mode, 4, 4, spot, flags, commit), 1, `tool ${tool}`);
  const [valid, changed, committed, cost, blocked, upkeep, rise, tileCount, end] = ints(core.ur_plan_result(), 9);
  const mask = bytes(core.ur_plan_tiles(), count);
  const tiles = [];
  for (let i = 0; i < count; i++) if (mask[i]) tiles.push(i);
  return { valid, changed, committed, cost, blocked, upkeep, rise, tileCount, end, tiles, message: string(core.ur_plan_message()) };
}

function state() {
  return { info: info(), parcels: ints(core.ur_parcels(), count * 3).slice(),
    buildings: ints(core.ur_buildings(), count).slice() };
}

function build(tool, target, options = {}) {
  const before = state();
  const preview = plan(tool, target, options);
  assert.ok(preview.valid && preview.changed && !preview.committed, `tool ${tool}: ${preview.message}`);
  assert.deepEqual(state(), before, `tool ${tool} preview mutated the city`);
  const applied = plan(tool, target, { ...options, commit: 1 });
  assert.ok(applied.valid && applied.changed && applied.committed, `tool ${tool}: ${applied.message}`);
  assert.equal(applied.cost, preview.cost, `tool ${tool} quote changed on commit`);
  assert.deepEqual(applied.tiles, preview.tiles, `tool ${tool} preview and committed footprint differ`);
  assert.equal(info()[2], before.info[2] - applied.cost, `tool ${tool} did not charge its quote`);
  assert.notEqual(applied.message, '', `tool ${tool} omitted a result message`);
  return { preview, applied };
}

const harbour = lot(42, 7);
assert.equal(core.ur_step(-1, 0), 1);
assert.equal(info()[0], -1);
assert.equal(core.ur_plan(1, -1, harbour, 0, 4, 4, 0, 0, 1), 0, 'building must wait for the harbour');
assert.equal(bytes(core.ur_landings(), count)[harbour], 1);
assert.equal(core.ur_step(1, harbour), 1);
assert.equal(info()[0], harbour);

const rows = toolbar();
assert.deepEqual(rows.filter(r => r.page === -1 && r.tool === -1).map(r => [r.group, r.name]), [
  [1, 'Roads'], [2, 'Zoning'], [3, 'Transit'], [4, 'Utilities'], [5, 'Civic'], [6, 'Terrain'], [7, 'Layers'],
]);
const cards = new Map(rows.filter(r => r.tool >= 0).map(r => [`${r.group}/${r.page}/${r.tool}`, r]));
function card(group, page, tool) {
  const result = cards.get(`${group}/${page}/${tool}`);
  assert.ok(result, `Missing toolbar card ${group}/${page}/${tool}`);
  return result;
}

const page = rows.find(r => r.group === 1 && r.page === 4 && r.tool === -1);
assert.equal(page?.name, 'Canals');
assert.ok(!rows.some(r => r.group === 6 && r.page >= 0 && r.tool === -1), 'terrain has no page tabs');
assert.deepEqual([card(1, 0, 1).icon, card(1, 0, 1).cost, card(1, 0, 1).kind], ['road', 60, 3]);
assert.equal(card(2, 0, 28).name, 'Mixed-use zone');
assert.equal(card(3, 1, 35).lock, 'Build a bus depot first');
assert.equal(card(4, 0, 8).lock, 'Build a trade school first');
assert.deepEqual([card(4, 0, 26).kind, card(4, 0, 26).lock], [4, '']);
assert.deepEqual([card(5, 1, 53).cost, card(5, 1, 53).upkeep], [45, 1]);
assert.equal(card(5, 2, 56).kind, 5);
assert.equal(card(6, 0, 6).cost, 180);
assert.deepEqual([card(1, 1, 156).name, card(1, 1, 156).cost, card(1, 1, 156).kind], ['Canal footbridge', 300, 0]);
assert.deepEqual([card(6, 0, 6).name, card(6, 0, 6).kind], ['Lower land', 1], 'Lower land drags over an area');
assert.deepEqual([card(6, 0, 157).name, card(6, 0, 157).kind], ['Raise land', 1]);
assert.deepEqual([card(6, 0, 158).name, card(6, 0, 158).kind], ['Level land', 1]);
const bridge = card(1, 1, 124);
assert.equal(bridge.kind, 2);
assert.ok(bridge.minRise > 0 && bridge.minRise <= bridge.rise && bridge.rise <= bridge.maxRise);
assert.deepEqual([card(7, 0, 9).kind, card(7, 7, 35).kind], [6, 6]);
assert.equal(card(7, 7, 35).lock, '');
const beforeLock = state();
const locked = plan(8, lot(47, 8), { commit: 1 });
assert.equal(locked.committed, 0);
assert.match(locked.message, /Build a trade school first/);
assert.deepEqual(state(), beforeLock);

const roadStart = lot(43, 7);
const roadEnd = lot(48, 7);
const beforeRoad = state();
const sea = lot(49, 7);
const rejected = plan(1, sea, { start: roadStart, commit: 1 });
assert.equal(rejected.valid, 0);
assert.equal(rejected.committed, 0);
assert.equal(rejected.blocked, sea);
assert.match(rejected.message, /land|water/i);
assert.deepEqual(state(), beforeRoad, 'rejected road left a partial build');
assert.equal(core.ur_plan_ghost(roadStart), 0, 'a refused plan has no ghost');

// The ghost: a preview keeps the city it would build and draws any of its parcels.
const pending = plan(1, roadEnd, { start: roadStart });
assert.ok(pending.valid && pending.changed);
assert.ok(pending.rise >= 0, 'the preview reports its steepest step');
assert.equal(pending.tileCount, pending.tiles.length, 'the preview reports its size');
assert.ok(core.ur_plan_ghost(pending.tiles[1]) > 0, 'a ghost parcel of the planned street has quads');
assert.deepEqual(state(), beforeRoad, 'drawing the ghost left the city alone');
assert.equal(core.ur_plan_ghost(-1), 0);
assert.equal(core.ur_plan_ghost(count), 0);

const road = build(1, roadEnd, { start: roadStart });
assert.equal(road.applied.cost, 360);
assert.deepEqual(road.applied.tiles, Array.from({ length: 6 }, (_, i) => roadStart + i));
assert.ok(road.applied.tiles.every(index => parcel(index)[1] === 1));
const afterRoad = state();
assert.equal(core.ur_plan_ghost(roadStart), 0, 'a built plan leaves no ghost');
assert.equal(plan(1, roadEnd, { start: roadStart, commit: 1 }).changed, 0, 'existing street was charged again');
assert.deepEqual(state(), afterRoad);

const housing = build(2, lot(44, 8), { start: lot(43, 8) });
assert.equal(housing.applied.cost, 40);
assert.deepEqual(housing.applied.tiles.map(index => parcel(index)[2]), [1, 1]);
build(3, lot(45, 8));
assert.equal(parcel(lot(45, 8))[2], 2);
build(28, lot(46, 8));
assert.equal(parcel(lot(46, 8))[2], 3);

const grade = lot(49, 8);
const oldHeight = parcel(grade)[0];
build(6, grade);
assert.equal(parcel(grade)[0], Math.max(4, oldHeight - 8));

const cable = build(26, roadEnd, { start: harbour, pins: [lot(45, 7)], flags: 6 });
assert.ok(cable.preview.upkeep > 0);
assert.match(cable.preview.message, /Enter to build/);
const water = build(18, roadEnd, { start: harbour, flags: 6 });
assert.ok(water.applied.upkeep > 0);
const station = build(4, lot(47, 8));
assert.equal(station.applied.cost, 1800);
assert.match(station.preview.message, /work days/);
assert.match(station.applied.message, /construction ordered/i);
assert.equal(plan(4, lot(47, 8), { commit: 1 }).committed, 0, 'the construction order was not retained');

assert.equal(build(53, lot(48, 8)).applied.cost, 45);
assert.match(build(56, roadStart, { spot: 0 }).applied.message, /tree placed/i);
assert.equal(plan(56, roadStart, { spot: 0, commit: 1 }).committed, 0, 'duplicate planting changed the city');

const busRoute = build(34, roadEnd, { start: roadStart });
assert.equal(busRoute.applied.tiles.length, 6);
assert.match(build(41, roadStart).applied.message, /bus stop/i);

const overpassStart = lot(44, 7), overpassEnd = lot(47, 7);
const incomplete = plan(50, overpassEnd, { pins: [overpassStart], commit: 1 });
assert.equal(incomplete.committed, 0);
assert.match(incomplete.message, /pins/);
const short = plan(50, lot(46, 7), { pins: [overpassStart, lot(46, 7)], commit: 1 });
assert.equal(short.committed, 0, 'an overpass of three parcels was built');
assert.match(short.message, /at least four parcels/);
const overpass = build(50, overpassEnd, { pins: [overpassStart, overpassEnd] });
assert.equal(overpass.applied.cost, 640);
assert.match(overpass.applied.message, /overpass opened/i);

const canalStart = lot(43, 18), canalEnd = lot(47, 18), crossing = lot(45, 18);
// A chained canal segment (snapped straight) previews the same canal, and its ghost carries water.
// An off-axis click snaps: the plan reports where the segment really ends, so a chain carries on from there.
const offAxis = plan(127, lot(47, 19), { mode: 9, pins: [canalStart] });
assert.equal(offAxis.end, canalEnd, 'a snapped segment ends on the snapped parcel, not the click');
const live = core.ur_live_bytes();
for (let k = 0; k < 20; k++) core.ur_plan_ghost(canalStart + (k % 5));
core.ur_plan_ghost_done();
assert.ok(core.ur_live_bytes() <= live + 65536, 'ghost parcels leave no garbage once the ghost is done');
const canalSegment = plan(127, canalEnd, { mode: 9, pins: [canalStart] });
assert.ok(canalSegment.valid && canalSegment.changed, canalSegment.message);
assert.deepEqual(canalSegment.tiles, Array.from({ length: 5 }, (_, i) => canalStart + i));
assert.equal(canalSegment.rise, 0, 'level ground needs no earthworks');
assert.ok(core.ur_plan_ghost(canalStart + 2) > 0 && core.ur_scene_water_count() > 0, 'a canal ghost parcel has water');
const canal = build(127, canalEnd, { start: canalStart });
assert.equal(canal.applied.cost, 700);
assert.deepEqual(canal.applied.tiles, Array.from({ length: 5 }, (_, i) => canalStart + i));
const footbridge = build(156, crossing);
assert.equal(footbridge.applied.cost, 300);
assert.match(footbridge.applied.message, /canal footbridge built/i);
assert.equal(plan(156, crossing, { commit: 1 }).committed, 0, 'a second footbridge was charged');

assert.equal(core.ur_read_layer(9), 1);
const colors = bytes(core.ur_layer_colors(), count * 4);
assert.ok(colors[roadStart * 4 + 3] > 0, 'traffic layer omitted the built road');
assert.equal(colors[sea * 4 + 3], 0, 'traffic layer tinted the sea');
assert.notEqual(string(core.ur_layer_legend()), '', 'traffic layer omitted its legend');
assert.equal(core.ur_network_count(), 0, 'the traffic layer drew a utility network');

// Water tools open the water layer, which draws the pipes as the desktop does.
assert.deepEqual([18, 17, 4, 53].map(tool => core.ur_tool_layer_of(tool)), [1, 31, 2, 0]);
assert.equal(core.ur_read_layer(1), 1);
const pipeQuads = new Uint32Array(core.memory.buffer, core.ur_network_ptr(), core.ur_network_count() * 8);
assert.ok(pipeQuads.length > 0, 'the water layer drew no pipes');
const pipeLots = new Set();
for (let i = 0; i < pipeQuads.length; i += 8) pipeLots.add(pipeQuads[i + 4] / 32 + 60 * pipeQuads[i + 6] / 32);
for (const tile of water.applied.tiles) assert.ok(pipeLots.has(tile), `no pipe drawn on parcel ${tile}`);
assert.equal(core.ur_read_layer(35), 0, 'cutaway is a 3D scene, not a parcel overlay');
assert.equal(core.ur_read_layer(0), 1);
assert.ok(bytes(core.ur_layer_colors(), count * 4).every(byte => byte === 0));

console.log(`Toolbar and building integration passed (${rows.length} rows).`);
