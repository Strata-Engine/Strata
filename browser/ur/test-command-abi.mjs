import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindCommands, bindSaves, bindSnapshot, dayProgress, instantiateUr, readCalendar, readOverview } from './core.mjs';

const path = process.argv[2] ?? 'browser/.build/ur/core.wasm';
const core = await instantiateUr(readFileSync(path));
assert.equal(core.ur_abi_version(), 1);
const board = bindSnapshot(core);
assert.deepEqual([board.width, board.depth], [60, 44]);
assert.equal(core.ur_snapshot_revision(), 0);
const pending = () => new Int32Array(core.memory.buffer, core.ur_command_buffer(), core.ur_command_capacity());
const dispatch = (...words) => {
  pending().set(words);
  return core.ur_apply_command(words.length);
};
const info = () => [...board.read().stats];
const road = lot => board.read().parcels[lot * 3 + 1];
const startup = () => readOverview(core).step;

assert.equal(dispatch(2, 1, 0), 0, 'unknown ABI version');
assert.equal(dispatch(1, 99, 0), 0, 'unknown command');
assert.equal(dispatch(1, 1, 10), 0, 'unknown starting fixture');
assert.equal(dispatch(1, 1, 0, 0), 0, 'unexpected argument');
assert.equal(dispatch(1, 1, 0), 1);
assert.equal(info()[0], -1);
assert.equal(startup(), 1);
assert.equal(dispatch(1, 7), 0, 'settlement requires a founded city');
assert.equal(dispatch(1, 8), 0, 'there is no pending settlement');
assert.equal(core.ur_snapshot_revision(), 1);
assert.equal(board.landings()[462], 1);
assert.equal(dispatch(1, 1, 0), 0, 'an initialized instance cannot be started again');
assert.equal(dispatch(1, 2, 0), 0, 'founding requires a landing parcel');
assert.equal(core.ur_snapshot_revision(), 1, 'rejected founding does not publish another snapshot');
assert.equal(dispatch(1, 2, 462), 1);
assert.equal(info()[0], 462);
assert.equal(startup(), 2);
assert.equal(readOverview(core).title, 'Build your first street');
assert.equal(readOverview(core).residents, 24);
assert.equal(core.ur_snapshot_revision(), 2);
assert.equal(dispatch(1, 4, 1, 463, 464, 0, 4, 6, 0, 0, 1, 1), 0, 'missing pin pair');
assert.equal(dispatch(1, 4, 1, 463, 464, 0, 4, 6, 0, 0, 1, 1, 3000, 0), 0, 'invalid pin parcel');
assert.equal(dispatch(1, 4, 1, 463, 464, 0, 4, 6, 0, 0, 1, 1, 463, 2), 0, 'invalid pin orientation');
assert.equal(road(463), 0);
assert.equal(core.ur_undo_count(), 1);
assert.equal(core.ur_snapshot_revision(), 2);
assert.equal(dispatch(1, 4, 1, 463, 464, 0, 4, 6, 0, 0, 1, 0), 1);
assert.equal(new Int32Array(core.memory.buffer, core.ur_plan_result(), 3)[2], 1);
assert.equal(road(463), 1);
assert.equal(startup(), 3);
assert.equal(readOverview(core).title, 'Connect a power source');
assert.equal(dispatch(1, 5, 463, 2), 0, 'a road has no staffing command');

const beforeSettlement = info();
const revision = core.ur_snapshot_revision();
const camera = { cx: 4, cz: 4, zoom: 60, yaw: 0 };
const saves = bindSaves(core);
const beforeBytes = saves.save(camera);
assert.equal(dispatch(1, 7, 0), 0, 'begin takes no arguments');
assert.equal(dispatch(1, 7), 1);
assert.equal(dispatch(1, 7), 0, 'settlement cannot begin twice');
assert.equal(dispatch(1, 8, 0), 0, 'step takes no arguments');
assert.equal(dispatch(1, 8), 1);
assert.equal(dispatch(1, 3), 0, 'settlement cannot be restarted synchronously');
assert.equal(dispatch(1, 6), 0, 'cannot undo a partially settled month');
assert.equal(core.ur_undo(), 0, 'direct undo also rejects pending settlement');
assert.equal(core.ur_save_city(4, 4, 60, 0), 0, 'cannot save a partially settled month');
let phases = 1;
let step;
do {
  assert.deepEqual(info(), beforeSettlement, 'the snapshot stays stable during settlement');
  assert.equal(core.ur_snapshot_revision(), revision);
  assert.ok(++phases < 10000, 'settlement did not finish');
  step = dispatch(1, 8);
} while (step === 1);
assert.equal(step, 2);
assert.equal(dispatch(1, 8), 0, 'settlement has finished');
assert.equal(core.ur_snapshot_revision(), revision + 1);
assert.equal(info()[1], 1);

const reference = await instantiateUr(readFileSync(path));
const referenceCommands = bindCommands(reference);
const referenceSaves = bindSaves(reference);
assert.equal(referenceCommands.start(0), 1);
referenceSaves.load(beforeBytes);
assert.equal(referenceCommands.advanceMonth(), 1);
assert.deepEqual(saves.save(camera), referenceSaves.save(camera));

assert.equal(dispatch(1, 6), 1);
assert.equal(road(463), 0);
assert.equal(info()[1], 0, 'undo recovered the pre-edit city');
assert.equal(startup(), 2, 'undoing the street restores the road milestone');
assert.equal(dispatch(1, 6), 1);
assert.equal(startup(), 1, 'undoing the harbour restores the initial startup milestone');
assert.equal(core.ur_apply_command(core.ur_command_capacity() + 1), 0);

saves.load(beforeBytes);
const calendarCommands = bindCommands(core);
const { daysPerMonth } = readCalendar(core);
for (let day = 0; day < daysPerMonth; day++) {
  const beforeDay = core.ur_snapshot_revision();
  assert.equal(readCalendar(core).day, day);
  assert.equal(calendarCommands.beginDay(), 1);
  assert.equal(calendarCommands.stepMonth(), 0, 'a day task must use the day command');
  let phases = 0;
  do {
    assert.ok(++phases < 10000, 'the day did not finish');
    assert.equal(core.ur_snapshot_revision(), beforeDay);
    step = calendarCommands.stepDay();
  } while (step === dayProgress.pending);
  assert.equal(step, dayProgress.settled);
  assert.equal(core.ur_snapshot_revision(), beforeDay + 1);
}
assert.equal(readCalendar(core).day, 0);
assert.equal(info()[1], 1);
assert.deepEqual(saves.save(camera), referenceSaves.save(camera), 'daily play must settle the same city as the monthly command');
assert.equal(core.ur_day_scene_changed(), 1, 'month rollover needs a terrain refresh');

assert.equal(core.ur_set_game_speed(5), 0, 'there is no speed above 4x');
assert.equal(core.ur_set_game_speed(4), 1);
assert.equal(core.ur_game_speed(), 4);
assert.equal(core.ur_set_game_speed(3), 1);
assert.equal(core.ur_game_paused(), 0);
assert.equal(core.ur_set_game_speed(0), 1);
const pausedAtThree = saves.save(camera);
referenceSaves.load(pausedAtThree);
assert.equal(reference.ur_game_paused(), 1);
assert.equal(reference.ur_game_speed(), 3, 'a paused save retains its selected speed');

const gate = await instantiateUr(readFileSync(path));
const gateCommands = bindCommands(gate);
const gateSaves = bindSaves(gate);
assert.equal(gateCommands.start(0), 1);
assert.equal(gateCommands.found(462), 1);
assert.equal(gate.ur_set_sea_storms(0), 1);
const gateCity = () => JSON.parse(new TextDecoder().decode(gateSaves.save(camera))).game.city;
const gateSave = JSON.parse(new TextDecoder().decode(gateSaves.save(camera)));
gateSave.game.city.canals ??= Array(2640).fill(0);
gateSave.game.city.canals[464] = 6;
gateSaves.load(new TextEncoder().encode(JSON.stringify(gateSave)));
const closedGate = gateCity();
assert.equal(closedGate.canals[464], 6);
assert.equal(closedGate.flood_active, false);
assert.equal(gateCommands.beginDay(), 1);
let gateProgress;
for (let phase = 0; phase < 10000; phase++) {
  gateProgress = gateCommands.stepDay();
  if (gateProgress !== dayProgress.pending) break;
}
assert.equal(gateProgress, dayProgress.settled);
const openGate = gateCity();
assert.equal(openGate.canals[464], 5, 'the automatic gate reopens on a calm day');
assert.equal(openGate.flood_active, false);
assert.equal(gate.ur_day_scene_changed(), 1, 'a reopened gate must refresh the scene');

console.log('Versioned browser commands passed validation, construction, settlement and undo.');
