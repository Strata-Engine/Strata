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
let settledLiveBytes;
for (let month = 1; month <= 300; month++) {
  step(0, 0, month <= 90);
  const report = new Int32Array(core.memory.buffer, core.ur_info(), 3);
  assert.equal(report[1], month);
  if (month === 1) {
    assert.deepEqual([...report], [462, 1, 17881], 'first settlement differs from Ur.Clock.month');
    assert.ok(core.memory.buffer.byteLength < 128 * 1024 * 1024, 'first settlement used more than 128 MiB');
  }
  if (month === 120) warmBytes = core.memory.buffer.byteLength;
  if (month === 240) settledLiveBytes = core.ur_live_bytes();
}
const finalBytes = core.memory.buffer.byteLength;
const liveBytes = core.ur_live_bytes();
console.log({ startingBytes, warmBytes, finalBytes, settledLiveBytes, liveBytes });
assert.ok(finalBytes <= warmBytes + 1024 * 1024, 'Linear memory grew more than 1 MiB after month 120');
// Linear memory retains transient high-water pages. Bound the memory that
// remains live after collection independently of those temporary peaks.
assert.ok(liveBytes <= settledLiveBytes + 65536, 'Live memory grew more than 64 KiB after month 240');
