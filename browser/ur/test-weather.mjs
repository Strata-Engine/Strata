// The browser publishes the desktop weather: sky, wetness, rain cells, cloud
// shadows and the posed cloud bodies.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindSaves, instantiateUr, readCalendar } from './core.mjs';
import { trafficCamera } from './camera.mjs';
import { readWeather, weatherFloats } from './weather.mjs';

const path = process.argv[2] ?? 'browser/.build/ur/core.wasm';
const bytes = readFileSync(path);

async function start() {
  const core = await instantiateUr(bytes);
  assert.equal(core.ur_step(-3, 0), 1);
  return core;
}
const encode = save => new TextEncoder().encode(JSON.stringify(save));
// Load the fixture on the first day of the year whose weather passes [wanted].
async function onDay(wanted) {
  const core = await start();
  const saves = bindSaves(core);
  const save = JSON.parse(new TextDecoder().decode(saves.save(trafficCamera)));
  for (let day = 0; day < 360; day++) {
    save.game.city.month = Math.floor(day / 30);
    save.game.city.calendar_day = day % 30;
    saves.load(encode(save));
    const { weather } = readCalendar(core);
    if (wanted(weather)) return { core, weather };
  }
  assert.fail('no such weather in a year');
}
let seconds = 0;
// Advance the streets and the sky [count] frames of 0.1 s, at noon.
function run(core, count, dt = 0.1) {
  for (let i = 0; i < count; i++) {
    seconds += 0.1;
    core.ur_scene_frame(seconds, dt, 0.9, 0, 0.1);
  }
  return readWeather(new Float32Array(core.memory.buffer, core.ur_weather(), weatherFloats).slice());
}
function clouds(core) {
  const poses = new Float32Array(core.memory.buffer, core.ur_cloud_poses(), core.ur_cloud_count() * 8);
  return Array.from({ length: core.ur_cloud_count() }, (_, i) => poses.slice(i * 8, i * 8 + 8));
}
const shown = core => clouds(core).filter(pose => pose[3] > 0);

const fair = await onDay(weather => weather === 'Clear');
const clear = run(fair.core, 20);
assert.ok(clear.overcast < 0.2 && clear.rain === 0 && clear.wet === 0, 'a clear day is dry and open');

const wild = await onDay(weather => weather === 'Severe rain' || weather === 'Heavy rain');
const storm = run(wild.core, 20);
assert.ok(storm.overcast > 0.8, `${wild.weather} is overcast`);
assert.ok(storm.wet > 0.3, 'the streets are wet');
assert.ok(Math.abs(Math.hypot(...storm.fall) - 1) < 1e-5 && storm.fall[1] < -0.5, 'rain falls, slanted by the wind');
assert.ok(storm.clock > clear.clock * 0.5, 'the rain has its own clock');
if (storm.local) {
  assert.ok(storm.cells.length <= 8 && storm.baseline >= 0 && storm.baseline <= 1);
  assert.ok(storm.cells.every(cell => cell.radius > 0 && cell.rain > 0 && cell.rain <= 1));
} else assert.ok(storm.rain > 0.3, 'uniform rain falls everywhere');
assert.ok(storm.blobs.length > 0 && storm.blobs.length <= 64 && storm.darkness > 0 && storm.darkness <= 1,
  'low clouds cast shadows');
assert.ok(storm.blobs.every(blob => blob.every(Number.isFinite) && blob[3] > 0));
assert.ok(shown(wild.core).length > shown(fair.core).length, 'a storm gathers more cloud');
for (const [x, y, z, voxel, qx, qy, qz, qw] of shown(wild.core)) {
  assert.ok(Number.isFinite(x + z) && y >= 30 && y <= 140 && voxel > 0.3 && voxel < 4);
  assert.ok(Math.abs(Math.hypot(qx, qy, qz, qw) - 1) < 1e-5);
}

// A merely cloudy sky keeps most of its sun for crisp shadows; a storm closes it.
const grey = await onDay(weather => weather === 'Cloudy');
const dull = run(grey.core, 20);
assert.ok(dull.overcast > 0.5 && dull.veil < 0.3, `a cloudy day veils the sun ${dull.veil} of ${dull.overcast}`);
assert.ok(storm.veil > 0.9, 'a storm closes the sky to the sun');

// Clouds drift with the wind while the clock runs and hold while it is paused.
const before = shown(wild.core).map(pose => [pose[0], pose[2]]);
run(wild.core, 5, 0);
assert.deepEqual(shown(wild.core).map(pose => [pose[0], pose[2]]), before, 'a paused sky holds still');
assert.ok(run(wild.core, 1, 0).clock > storm.clock, 'rain keeps falling while paused');
run(wild.core, 50);
assert.notDeepEqual(shown(wild.core).map(pose => [pose[0], pose[2]]), before, 'the wind carries the clouds');

// An edit keeps the sky drawn: it does not settle the weather again.
const held = run(wild.core, 1);
assert.equal(wild.core.ur_step(1, 200), 1);
const after = run(wild.core, 1);
assert.ok(after.clock > held.clock, `an edit reset the weather clock from ${held.clock} to ${after.clock}`);

// Each of the 32 cloud bodies is a mesh of its own, posed by its slot.
let cloudQuads = 0;
for (let body = 0; body < wild.core.ur_cloud_count(); body++) {
  const count = wild.core.ur_cloud_body(body);
  assert.ok(count > 0 && count < 20000, `cloud body ${body} has ${count} faces`);
  const words = new Uint32Array(wild.core.memory.buffer, wild.core.ur_cloud_quads(), count * 8);
  for (let i = 0; i < words.length; i += 8) {
    assert.equal(words[i + 1] >>> 24, 250);
    assert.equal(words[i + 3], body + 1);
  }
  cloudQuads += count;
}

console.log({ weather: wild.weather, local: storm.local, cells: storm.cells.length, blobs: storm.blobs.length,
  shown: shown(wild.core).length, fairShown: shown(fair.core).length, cloudQuads,
  wasmMiB: (wild.core.memory.buffer.byteLength / 1048576).toFixed(1) });
