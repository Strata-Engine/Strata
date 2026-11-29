import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bindSaves, instantiateUr } from './core.mjs';
import { readInspector } from './inspector.mjs';

const [modulePath, fixtureDir] = process.argv.slice(2);
assert.ok(modulePath && fixtureDir, 'Usage: node test-emergencies.mjs <core.wasm> <native fixtures>');
const wasm = readFileSync(modulePath);
const camera = { cx: 80, cz: 160, zoom: 44, yaw: 0.55 };
const read = name => readFileSync(join(fixtureDir, `${name}.json`));
const byId = trips => [...trips].sort((a, b) => a.id - b.id);
const byParcel = entries => [...entries].sort((a, b) => a - b);

async function open(bytes) {
  const core = await instantiateUr(wasm);
  assert.equal(core.ur_step(-1, 0), 1);
  const saves = bindSaves(core);
  saves.load(bytes);
  return { core, save: () => JSON.parse(Buffer.from(saves.save(camera))), bytes: () => saves.save(camera) };
}

function tick(core, tenths, streets = false, clock = core.ur_initial_clock() / 1000) {
  for (let i = 0; i < tenths; i++) {
    if (streets) core.ur_set_street_clock(clock);
    core.ur_step_emergencies(100, Number(streets));
  }
}

for (const [name, field] of [['volcano', 'basalt'], ['subsea', 'subsea_depths']]) {
  const initial = JSON.parse(read(name));
  const expected = JSON.parse(read(`${name}-settled`));
  const first = await open(read(name));
  assert.ok(first.core.ur_active_emergencies() & 4, `${name} is active after import`);
  assert.ok(new Uint8Array(first.core.memory.buffer, first.core.ur_eruption_lots(), 2640).some(Boolean));
  tick(first.core, 10);
  assert.equal(first.save().game.city.volcano_ms, 52000, 'paused eruption must hold its phase');
  assert.deepEqual(first.save().lava_route, initial.lava_route, 'the stored cooling route must survive export');
  first.core.ur_pause_emergencies(0);
  tick(first.core, 5);
  const reloaded = await open(first.bytes());
  assert.equal(reloaded.core.ur_emergencies_paused(), 0);
  assert.equal(reloaded.save().game.city.volcano_ms, 52500);
  tick(reloaded.core, 5);
  const settled = reloaded.save();
  assert.equal(settled.game.city.volcano_ms, 53000);
  assert.equal(reloaded.core.ur_active_emergencies() & 4, 0);
  assert.equal(settled.lava_route, undefined);
  assert.deepEqual(byParcel(settled.game.city[field]), byParcel(expected.game.city[field]), `${name} terrain must match native`);
}

const growingShelf = await open(read('subsea'));
growingShelf.core.ur_pause_emergencies(0);
tick(growingShelf.core, 10);
assert.equal(growingShelf.save().game.city.volcano_ms, 53000);
assert.ok(growingShelf.core.memory.buffer.byteLength < 180 * 1024 * 1024,
  'subsea cooling must leave memory for monthly settlement');

const burning = JSON.parse(read('volcano'));
const burningLot = 850, edit = 252;
burning.game.city.volcano_ms = 12000;
burning.game.city.buildings[burningLot] = 2;
burning.game.city.zones[burningLot] = 1;
burning.game.city.roads[burningLot] = 0;
const hot = await open(Buffer.from(JSON.stringify(burning)));
assert.equal(hot.save().game.city.buildings[burningLot], 2);
assert.equal(hot.core.ur_plan(1, edit, edit, 0, 4, 6, 0, 0, 1), 1);
assert.equal(new Int32Array(hot.core.memory.buffer, hot.core.ur_plan_result(), 6)[2], 1);
assert.equal(hot.save().game.city.buildings[burningLot], 0, 'construction must apply reached lava even when paused');
assert.equal(hot.core.ur_undo(), 1);
assert.equal(hot.save().game.city.buildings[burningLot], 0, 'undo must preserve lava damage');
assert.equal(hot.save().game.city.roads[edit], 0, 'undo must still restore the construction edit');
assert.equal(hot.save().game.city.volcano_ms, 12000);

const shaded = JSON.parse(read('volcano'));
const solar = shaded.game.city;
solar.grid.fill(1);
solar.plants[912] = 13;
solar.clock_ms = 900;
solar.volcano_ms = 12000;
const ash = await open(Buffer.from(JSON.stringify(shaded)));
assert.equal(readInspector(ash.core, 912, 12)['Power output'], '40', 'active ash must restore solar losses');
ash.core.ur_pause_emergencies(0);
ash.core.ur_set_street_clock(0);
ash.core.ur_step_emergencies(50, 0);
assert.equal(readInspector(ash.core, 912, 0)['Power output'], '0', 'the array stops producing at night');
ash.core.ur_set_street_clock(0.9);
ash.core.ur_step_emergencies(50, 0);
assert.equal(readInspector(ash.core, 912, 12)['Power output'], '40', 'daylight restores generation with the active ash loss');
solar.volcano_ms = 65000;
const quiet = await open(Buffer.from(JSON.stringify(shaded)));
assert.equal(readInspector(quiet.core, 912, 12)['Power output'], '48', 'cooled volcano has no ash loss');

const outbound = JSON.parse(read('evacuation'));
const shelter = JSON.parse(read('evacuation-sheltered'));
const first = await open(read('evacuation'));
assert.ok(first.core.ur_active_emergencies() & 1);
tick(first.core, 10);
first.core.ur_scene_frame(0.1, 0.1, 0.9, 0);
assert.deepEqual(byId(first.save().evacuation), byId(outbound.evacuation), 'paused evacuation must retain active routes');
first.core.ur_pause_emergencies(0);
tick(first.core, 10, true);
const moving = first.save();
assert.notDeepEqual(byId(moving.evacuation), byId(outbound.evacuation), 'resumed evacuation must move in the planning view');
const reopened = await open(first.bytes());
assert.deepEqual(byId(reopened.save().evacuation), byId(moving.evacuation), 'reloading must keep in-flight evacuation progress');
// The native fixture steps travel at midnight, without daytime shelter commutes.
tick(reopened.core, 450, true, 0);
const arrivals = byId(reopened.save().evacuation);
assert.deepEqual(arrivals.map(t => [t.id, t.shelter]),
  byId(shelter.evacuation).map(t => [t.id, t.location]), 'the same residents must reach the native shelter');
assert.ok(arrivals.every(trip => trip.activity === 8 ? trip.location === trip.shelter : [11, 12].includes(trip.activity)),
  'residents must be sheltered or commuting from that shelter');

const returning = await open(read('evacuation-returning'));
assert.ok(returning.core.ur_active_emergencies() & 1);
returning.core.ur_pause_emergencies(0);
tick(returning.core, 450, true, 0);
assert.deepEqual(returning.save().evacuation ?? [], [], 'residents must finish returning to the repaired home');
assert.equal(returning.core.ur_active_emergencies() & 1, 0);

const unclaimed = JSON.parse(read('subsea'));
unclaimed.game.city.harbour = -1;
unclaimed.game.city.harbour_basin = -1;
const region = await open(Buffer.from(JSON.stringify(unclaimed)));
assert.equal(region.save().game.city.harbour, -1, 'a volcanic region can be saved before founding');
assert.equal(region.save().game.city.volcano_ms, 52000);
console.log('Active evacuations and land and subsea eruptions survived save and reload and matched native outcomes.');
