import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateUr } from './core.mjs';

const [modulePath = 'browser/.build/ur/core.wasm', referencePath] = process.argv.slice(2);
async function load(path) {
  return instantiateUr(readFileSync(path));
}

const core = await load(modulePath);
const reference = referencePath && await load(referencePath);
const MiB = 1024 * 1024;
function snapshot(c) {
  return Buffer.concat([
    Buffer.from(new Uint8Array(c.memory.buffer, c.ur_info(), 12)),
    Buffer.from(new Uint8Array(c.memory.buffer, c.ur_parcels(), 2640 * 12)),
  ]);
}
function step(action, parcel, compare) {
  assert.equal(core.ur_step(action, parcel), 1);
  if (compare && reference) {
    assert.equal(reference.ur_step(action, parcel), 1);
    assert.deepEqual(snapshot(core), snapshot(reference));
  }
}

for (const [action, parcel] of [[-1, 0], [1, 462], [1, 463], [2, 464], [3, 523]])
  step(action, parcel, true);
const startingBytes = core.memory.buffer.byteLength;
let lastStorm = core.ur_sand_day();
let shapingStorms = 0;
let peakLiveBytes = 0;
for (let month = 1; month <= 300; month++) {
  step(0, 0, month <= 90);
  const report = new Int32Array(core.memory.buffer, core.ur_info(), 3);
  assert.equal(report[1], month);
  if (month === 1)
    assert.deepEqual([...report], [462, 1, 17881], 'first settlement differs from Ur.Clock.month');

  const storm = core.ur_sand_day();
  if (storm > lastStorm) {
    shapingStorms++;
    lastStorm = storm;
  }
  const waves = core.ur_wave_samples();
  assert.ok(waves > 0 && waves <= 16 * 22, 'wave sample cache exceeded its forecast domain');
  const liveBytes = core.ur_live_bytes();
  peakLiveBytes = Math.max(peakLiveBytes, liveBytes);
  // Shaping storms replace the wave cache, so bound the absolute working set
  // on this fixed map even when successive samples cover different coasts.
  assert.ok(liveBytes <= 12 * MiB, `month ${month} retained ${liveBytes} bytes after collection`);
  assert.ok(core.memory.buffer.byteLength < 128 * MiB, `month ${month} used more than 128 MiB`);
}
assert.ok(shapingStorms >= 2, 'expected repeated shoreline changes');
console.log({ startingBytes, peakBytes: core.memory.buffer.byteLength, peakLiveBytes, shapingStorms });
