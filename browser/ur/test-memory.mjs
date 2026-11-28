import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateUr } from './core.mjs';

const [modulePath = 'browser/.build/ur/core.wasm', referencePath] = process.argv.slice(2);
async function load(path) {
  return instantiateUr(readFileSync(path));
}

const core = await load(modulePath);
const reference = referencePath && await load(referencePath);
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
let warmBytes;
let warmWaves;
let settledLiveBytes;
let settledWaves;
for (let month = 1; month <= 300; month++) {
  step(0, 0, month <= 90);
  const report = new Int32Array(core.memory.buffer, core.ur_info(), 3);
  assert.equal(report[1], month);
  if (month === 1) {
    assert.deepEqual([...report], [462, 1, 17881], 'first settlement differs from Ur.Clock.month');
    assert.ok(core.memory.buffer.byteLength < 128 * 1024 * 1024, 'first settlement used more than 128 MiB');
  }
  if (month === 120) {
    warmBytes = core.memory.buffer.byteLength;
    warmWaves = core.ur_wave_samples();
  }
  if (month === 240) {
    settledLiveBytes = core.ur_live_bytes();
    settledWaves = core.ur_wave_samples();
  }
}
const finalBytes = core.memory.buffer.byteLength;
const liveBytes = core.ur_live_bytes();
const waves = core.ur_wave_samples();
// At most 22 different wavelengths in each of 16 sectors. Sector exposure is
// shared. Each additional solution retains one f32 per parcel and two records.
const waveBytes = 2640 * Float32Array.BYTES_PER_ELEMENT + 256;
assert.ok(waves >= settledWaves && settledWaves >= warmWaves && warmWaves > 0 && waves <= 16 * 22, 'Wave sample cache exceeded its forecast domain');
console.log({ startingBytes, warmBytes, finalBytes, settledLiveBytes, liveBytes, warmWaves, settledWaves, waves });
assert.ok(finalBytes <= warmBytes + (waves - warmWaves) * waveBytes + 1024 * 1024, 'Linear memory grew more than 1 MiB beyond new wave samples after month 120');
// Linear memory retains transient high-water pages. Bound the memory that
// remains live after collection, accounting for newly cached wavelengths.
assert.ok(liveBytes <= settledLiveBytes + (waves - settledWaves) * waveBytes + 65536, 'Live memory grew more than 64 KiB beyond new wave samples after month 240');
