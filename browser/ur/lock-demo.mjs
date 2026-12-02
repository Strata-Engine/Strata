// Ur.Scenario.canal_lock_demo through the browser's command ABI: a ridge cut by a
// canal at level 16, a lock at x 28 down to a canal at level 8, and a water taxi
// from x 25 to x 31, all on row 13.
import assert from 'node:assert/strict';
import { bindSaves } from './core.mjs';

export const lot = (x, z) => z * 60 + x;
export const lockLot = lot(28, 13);
export const taxiLots = [lot(25, 13), lot(31, 13)];
// Ur.Scene.rotor_slot: the canal boat docked at the taxi pair's first quay.
export const taxiSlot = 4 * 2640 + 40 + taxiLots[0];

function ridgeProfile(row) {
  switch (Math.abs(row - 13)) {
    case 0: return [20, 34, 20, 12, 12, 12, 12];
    case 1: return [20, 30, 20, 12, 12, 12, 12];
    default: return [14, 20, 14, 11, 11, 11, 11];
  }
}

function plan(core, tool, start, target) {
  core.ur_clear_pins();
  assert.equal(core.ur_plan(tool, start, target, 0, 4, 4, 0, 0, 1), 1, `tool ${tool}`);
  const [valid, changed, committed] = new Int32Array(core.memory.buffer, core.ur_plan_result(), 6);
  assert.ok(valid && changed && committed, `tool ${tool} at ${target} was not built`);
}

export function buildLockDemo(core) {
  assert.equal(core.ur_step(-2, 0), 1);
  const saves = bindSaves(core);
  const save = JSON.parse(new TextDecoder().decode(saves.save({ cx: 0, cz: 0, zoom: 30, yaw: 0 })));
  const city = save.game.city;
  for (let row = 11; row < 16; row++) {
    ridgeProfile(row).forEach((height, k) => { city.heights[lot(25 + k, row)] = height; });
  }
  city.cash += 100000;
  saves.load(new TextEncoder().encode(JSON.stringify(save)));
  plan(core, 127, lot(25, 13), lot(27, 13));
  plan(core, 128, -1, lockLot);
  plan(core, 127, lot(29, 13), lot(31, 13));
  plan(core, 130, -1, taxiLots[0]);
  plan(core, 130, -1, taxiLots[1]);
  const built = JSON.parse(new TextDecoder().decode(saves.save({ cx: 0, cz: 0, zoom: 30, yaw: 0 }))).game.city;
  assert.equal(built.canals[lockLot], 2, 'the demo has a lock');
  assert.equal(built.ferries[taxiLots[0]] - 1, taxiLots[1], 'the demo has a water taxi pair across the lock');
  return core;
}

// Beside the harbour, flattened at height 12: a two-parcel canal (rows 12 and
// 13, x 4..16) crossed by a drawbridge on x 9 (z 9 to 16, 2 m rise) that carries
// the harbour street north to a street with workplaces, and a water taxi from
// x 5 to x 15 that passes under the bridge's leaves at (9, 12) and (9, 13).
export const drawbridgeTaxi = lot(5, 13);
export const drawbridgeTaxiSlot = 4 * 2640 + 40 + drawbridgeTaxi;
export function buildDrawbridgeDemo(core) {
  assert.equal(core.ur_step(-2, 0), 1);
  const saves = bindSaves(core);
  const read = () => JSON.parse(new TextDecoder().decode(saves.save({ cx: 0, cz: 0, zoom: 30, yaw: 0 })));
  const write = save => saves.load(new TextEncoder().encode(JSON.stringify(save)));
  const save = read();
  for (let z = 4; z <= 15; z++) for (let x = 3; x <= 19; x++) {
    const i = lot(x, z);
    save.game.city.heights[i] = 12;
    for (const key of ['roads', 'zones', 'buildings', 'plants']) save.game.city[key][i] = 0;
  }
  save.game.city.cash += 200000;
  write(save);
  plan(core, 127, lot(4, 12), lot(16, 12));
  plan(core, 127, lot(4, 13), lot(16, 13));
  plan(core, 1, lot(9, 5), lot(9, 9));
  core.ur_clear_pins();
  for (const pin of [lot(9, 9), lot(9, 16)]) assert.equal(core.ur_add_pin(pin, 0), 1);
  assert.equal(core.ur_plan(126, lot(9, 9), lot(9, 16), 2, 4, 2, 0, 0, 1), 1);
  assert.equal(new Int32Array(core.memory.buffer, core.ur_plan_result(), 6)[2], 1, 'the drawbridge was built');
  plan(core, 130, -1, drawbridgeTaxi);
  plan(core, 130, -1, lot(15, 13));
  // Workplaces north of the canal, so the harbour's residents cross the bridge.
  plan(core, 3, -1, lot(10, 7));
  plan(core, 3, -1, lot(10, 6));
  plan(core, 28, -1, lot(8, 7));
  const built = read();
  for (const [x, z] of [[10, 7], [10, 6], [8, 7]]) built.game.city.buildings[lot(x, z)] = 2;
  write(built);
  return core;
}

// Twenty-six drawbridges, more than the browser has leaf bodies for: a canal
// two parcels wide (rows 12 and 13, x 3..56) under streets on rows 9 and 16,
// joined by a drawbridge on every even x from 4 to 54. Its leaves are listed in
// parcel order, the order the browser gives leaves their bodies.
export const drawbridgeRowLeaves = [];
for (const z of [12, 13]) for (let x = 4; x <= 54; x += 2) drawbridgeRowLeaves.push(lot(x, z));
export function buildDrawbridgeRow(core) {
  assert.equal(core.ur_step(-2, 0), 1);
  const saves = bindSaves(core);
  const save = JSON.parse(new TextDecoder().decode(saves.save({ cx: 0, cz: 0, zoom: 30, yaw: 0 })));
  for (let z = 4; z <= 18; z++) for (let x = 2; x <= 57; x++) {
    const i = lot(x, z);
    save.game.city.heights[i] = 12;
    for (const key of ['roads', 'zones', 'buildings', 'plants']) save.game.city[key][i] = 0;
  }
  save.game.city.cash += 5000000;
  saves.load(new TextEncoder().encode(JSON.stringify(save)));
  plan(core, 127, lot(3, 12), lot(56, 12));
  plan(core, 127, lot(3, 13), lot(56, 13));
  plan(core, 1, lot(3, 9), lot(56, 9));
  plan(core, 1, lot(3, 16), lot(56, 16));
  for (let x = 4; x <= 54; x += 2) {
    core.ur_clear_pins();
    for (const pin of [lot(x, 9), lot(x, 16)]) assert.equal(core.ur_add_pin(pin, 0), 1);
    assert.equal(core.ur_plan(126, lot(x, 9), lot(x, 16), 2, 4, 2, 0, 0, 1), 1);
    assert.equal(new Int32Array(core.memory.buffer, core.ur_plan_result(), 6)[2], 1, `the drawbridge at x ${x} was built`);
  }
  return core;
}
