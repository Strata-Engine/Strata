import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindSaves, instantiateUr } from './core.mjs';
import { cameraProjection, parcelRay, trafficCamera } from './camera.mjs';
import { drawVisibleSceneRanges, indexSceneBatches, pickScene, uploadSceneBatches } from './desktop-render.mjs';

// Apply upload ranges to a local buffer to check both their contents and offsets.
const batch = (...words) => Uint32Array.from(words);
const first = batch(10, 11), signal = batch(20, 21), empty = batch();
const middle = batch(30), fourth = batch(40, 41), last = batch(50);
const buffer = new Uint32Array(10);
function uploads(batches, previous) {
  const writes = [];
  uploadSceneBatches(batches, previous, (offset, words) => {
    buffer.set(words, offset / 4);
    writes.push([offset, Array.from(words)]);
  });
  return writes;
}

const initial = [first, signal, empty, middle, fourth, last];
assert.deepEqual(uploads(initial, []), [[0, [10, 11, 20, 21, 30, 40, 41, 50]]]);
const relit = [first, batch(22, 23), empty, middle, fourth, last];
assert.deepEqual(uploads(relit, initial), [[8, [22, 23]]]);
assert.deepEqual(uploads(relit, relit), []);
const shifted = [first, batch(24, 25, 26), empty, middle, batch(42), last];
assert.deepEqual(uploads(shifted, relit), [[8, [24, 25, 26, 30, 42]]]);
assert.deepEqual([...buffer.slice(0, 8)], [10, 11, 24, 25, 26, 30, 42, 50]);
const removed = [first, empty, empty, middle, batch(42), last];
assert.deepEqual(uploads(removed, shifted), [[8, [30, 42, 50]]]);
assert.deepEqual([...buffer.slice(0, 5)], [10, 11, 30, 42, 50]);

const quad = (x, y, z, pose = 0) => batch(0, 0, 0, pose, x * 4, y * 4, z * 4, 0);
const edge = quad(32, 0, 0);
const twoAtEdge = Uint32Array.from([...edge, ...edge]);
const parcels = new Map();
const pickBounds = {};
const ranges = indexSceneBatches(parcels, 60, [
  quad(-80, 0, 0),
  quad(0, 0, 0),
  empty,
  twoAtEdge,
  quad(96, 80, 0),
  quad(80, 0, 0, 1),
  quad(8, -44, 0),
], pickBounds);
const clipProjection = new Float32Array(16);
clipProjection[4] = clipProjection[9] = 1 / 32;
const draws = [];
drawVisibleSceneRanges(ranges, clipProjection, (first, count) => draws.push([first, count]));
assert.deepEqual(draws, [[1, 3], [5, 2]], 'keep edge, posed and partly visible batches in buffer order');
assert.ok(parcels.has(12), 'the picking index retains offscreen geometry');
assert.equal(pickBounds.minY, -5.5, 'culling preserves the cutaway picking bounds');

const path = process.argv[2] ?? 'browser/.build/ur/core.wasm';
const core = await instantiateUr(readFileSync(path));
assert.equal(core.ur_step(-3, 0), 1);

function readScene(count) {
  return new Uint32Array(core.memory.buffer, core.ur_scene_ptr(), count * 8);
}
function pose(index) {
  return new Float32Array(core.memory.buffer, core.ur_scene_poses() + index * 32, 8);
}
function meshes(phase) {
  const decks = new Map();
  let lamps = 0, layers = 0;
  for (let lot = 0; lot < 2640; lot += core.ur_scene_batch_size()) {
    const words = readScene(core.ur_scene_batch(lot, phase));
    lamps += core.ur_scene_static_count();
    const stride = core.ur_scene_volume_words();
    const volume = new Uint32Array(core.memory.buffer, core.ur_scene_volume_ptr(), core.ur_scene_batch_size() * 4 * stride);
    for (let offset = 0; offset < volume.length; offset += stride) {
      if (!volume[offset + 1]) continue;
      assert.ok(volume[offset] > 0 && volume[offset] <= 32);
      layers++;
    }
    const deckStride = core.ur_scene_deck_words();
    const shapes = new Uint32Array(core.memory.buffer, core.ur_scene_decks_ptr(), core.ur_scene_batch_size() * deckStride);
    for (let offset = 0; offset < shapes.length; offset += deckStride) {
      if (!shapes[offset]) continue;
      const length = shapes[offset + 1];
      const width = shapes[offset + 3];
      const solid = 0xffffffff >>> (32 - length);
      assert.equal(shapes[offset + 4], solid);
      assert.equal(shapes[offset + 6], solid, 'outside rail missing from the shadow shape');
      assert.equal(shapes[offset + 10], 0, 'the open deck interior must not cast shadows above the road');
      assert.equal(shapes[offset + 4 + (width - 1) * 4 + 2], solid, 'far rail missing');
    }
    for (let i = 0; i < words.length; i += 8) {
      const index = words[i + 3];
      if (index) decks.set(index, pose(index).slice());
    }
  }
  return { decks, lamps, layers };
}

const day = meshes(0.9), night = meshes(1.5);
assert.equal(day.decks.size, 3);
assert.ok(day.layers > 100, 'terrain shadow volumes missing');
assert.deepEqual(day.decks, night.decks, 'lighting changed the overpass geometry');
assert.equal(day.lamps, 0);
const changedPtr = core.ur_scene_changes(0.9, 1.5);
const affected = new Uint8Array(core.memory.buffer, changedPtr, 2640 / core.ur_scene_batch_size());
const changes = affected.reduce((total, changed) => total + changed, 0);
assert.ok(changes > 0 && changes < affected.length, 'night lighting did not target specific batches');
assert.ok(night.lamps > 0, 'the powered street has no lamps at night');
for (const [x, y, z, scale, qx, qy, qz, qw] of day.decks.values()) {
  assert.ok(x >= 9 * 8 && x < 10 * 8 && y > 0 && z >= 18 * 8 && z < 21 * 8);
  assert.ok(scale >= 0.25 && scale <= 0.26);
  assert.ok(Math.abs(Math.hypot(qx, qy, qz, qw) - 1) < 1e-6);
  assert.ok(Math.abs(qx) + Math.abs(qz) > 0.01, 'the deck has no slope');
}
const batchCount = 2640 / core.ur_scene_batch_size();
function changedBatches(tick) {
  const pointer = core.ur_scene_changes(0.9, 0.9, 0, tick);
  return new Uint8Array(core.memory.buffer, pointer, batchCount);
}
let signalTick = 1;
while (signalTick < 32 && !changedBatches(signalTick).includes(1)) signalTick++;
assert.ok(signalTick < 32, 'the fixture junction did not change its signal');
assert.equal(changedBatches(signalTick).reduce((sum, flag) => sum + flag, 0), 1);
const junction = changedBatches(signalTick).indexOf(1) * core.ur_scene_batch_size();
const beforeSignal = readScene(core.ur_scene_batch(junction, 0.9, 0)).slice();
const afterSignal = readScene(core.ur_scene_batch(junction, 0.9, signalTick));
assert.equal(beforeSignal.length, afterSignal.length);
assert.notDeepEqual(beforeSignal, afterSignal, 'the lit signal materials stayed the same');

const tunnelCore = await instantiateUr(readFileSync(path));
assert.equal(tunnelCore.ur_step(-3, 0), 1);
const tunnelSaves = bindSaves(tunnelCore);
const channel = JSON.parse(new TextDecoder().decode(tunnelSaves.save(trafficCamera)));
channel.game.city.heights[1093] = 0;
channel.game.city.roads[1093] = 0;
tunnelSaves.load(new TextEncoder().encode(JSON.stringify(channel)));
assert.equal(tunnelCore.ur_add_pin(1090, 0), 1);
assert.equal(tunnelCore.ur_add_pin(1095, 0), 1);
assert.equal(tunnelCore.ur_plan(52, -1, -1, 0, 4, 4, 0, 0, 0), 1);
const tunnelProfile = tunnelCore.ur_plan_profile();
assert.ok(tunnelProfile, 'valid tunnel preview must publish a crossing profile');
const samples = new Float32Array(tunnelCore.memory.buffer, tunnelProfile, 46 * 3);
assert.ok(samples.every(Number.isFinite));
assert.ok(samples.some((value, i) => i % 3 === 2 && value === 0), 'profile must show the water above the tunnel');
assert.equal(tunnelCore.ur_plan(52, 1090, 1095, 0, 4, 4, 0, 0, 1), 1);
assert.equal(tunnelCore.ur_plan_profile(), 0, 'building the tunnel clears the preview');
assert.equal(new Int32Array(tunnelCore.memory.buffer, tunnelCore.ur_plan_result(), 3)[2], 1);
function tunnelBatch(side) {
  const count = tunnelCore.ur_scene_batch(1092, 0.9, 0, side);
  const holes = new Uint8Array(tunnelCore.memory.buffer, tunnelCore.ur_scene_cut_mask(), 4).slice();
  const quads = new Int32Array(tunnelCore.memory.buffer, tunnelCore.ur_scene_ptr(), count * 8).slice();
  return { holes, quads };
}
const surface = tunnelBatch(0);
assert.deepEqual([...surface.holes], [0, 0, 0, 0]);
const section = tunnelBatch(4);
assert.deepEqual([...section.holes], [1, 1, 1, 1]);
assert.notDeepEqual(section.quads, surface.quads);
assert.ok(section.quads.some((word, i) => i % 8 === 5 && word < 0), 'missing below-ground tunnel geometry');
assert.deepEqual(tunnelBatch(0), surface, 'disabling cutaway should restore the original batch');

const targetLot = 1093;
const tunnelQuads = [];
for (let i = 0; i < section.quads.length; i += 8) {
  const [word, , , , x, y, z] = section.quads.subarray(i, i + 8);
  if (x / 32 + 60 * z / 32 !== targetLot) continue;
  if (y < 0 && ((word >>> 25) & 7) === 0) tunnelQuads.push(i);
}
assert.ok(tunnelQuads.length > 0);
const i = tunnelQuads[0];
const word = section.quads[i];
const pointInTunnel = [section.quads[i + 4] + (word & 31) + (1 + ((word >>> 15) & 31)) / 2,
  section.quads[i + 5] + ((word >>> 5) & 31) + 1,
  section.quads[i + 6] + ((word >>> 10) & 31) + (1 + ((word >>> 20) & 31)) / 2].map(value => value / 4);
const projected = cameraProjection(trafficCamera);
const clipFor = offset => [...pointInTunnel, 1].reduce((sum, value, axis) => sum + value * projected[offset + axis], 0);
const tunnelU = (1 + clipFor(4)) / 2, tunnelV = (1 - clipFor(8)) / 2;
const [groundX, groundZ] = parcelRay(trafficCamera, tunnelU, tunnelV);
const openedSea = new Uint8Array(60 * 44);
openedSea[Math.floor(groundZ) * 60 + Math.floor(groundX)] = 1;
const pickableTunnel = new Map([[targetLot, new Uint32Array(section.quads.slice(i, i + 8))]]);
const pickTunnel = cutMask => pickScene(pickableTunnel, 60, 44, tunnelU, tunnelV, trafficCamera, null, undefined,
  { minY: -2, maxY: 6, cutMask });
assert.equal(pickTunnel(null), -1, 'water should occlude submerged geometry');
assert.equal(pickTunnel(openedSea), targetLot, 'exposed submerged tunnel geometry should be selectable');

const view = cameraProjection(trafficCamera);
const u = 0.6, v = 0.4, y = 13;
const [ox, oz, dx, dz] = parcelRay(trafficCamera, u, v);
const point = [ox * 8 + dx * y, y, oz * 8 + dz * y, 1];
const clip = offset => point.reduce((sum, value, index) => sum + value * view[offset + index], 0);
assert.ok(Math.abs(clip(4) - (2 * u - 1)) < 1e-10);
assert.ok(Math.abs(clip(8) - (1 - 2 * v)) < 1e-10);

assert.equal(core.ur_overpass(0, 1), 0, 'accepted an invalid crossing');

const drivers = new Map(), walkers = new Map();
const times = [];
let headlights = 0, warmBytes;
for (let f = 0; f < 1440; f++) {
  const time = f * 0.05;
  const hour = (9 + time) % 24;
  const start = performance.now();
  const count = core.ur_scene_frame(time, 0.05, (9 + time) * 0.075);
  times.push(performance.now() - start);
  const light = new Float32Array(core.memory.buffer, core.ur_scene_light(), 12);
  if (hour >= 18 || hour < 6) headlights = Math.max(headlights, light[10]);
  else assert.equal(light[10], 0);
  if (hour === 12) assert.ok(light[1] > 0 && light[4] > 0);
  if (hour === 0) assert.equal(light[4], 0);
  const words = readScene(count);
  for (let i = 0; i < words.length; i += 8) {
    const slot = words[i + 7] - 1;
    if (slot < 16120 || slot >= core.ur_scene_pose_count() - 1) continue;
    const driver = (slot - 16120) % 2 === 1;
    const set = driver ? drivers : walkers;
    if (!set.has(slot)) set.set(slot, new Set());
    const [x, y, z] = driver ? pose(words[i + 3]) : words.subarray(i + 4, i + 7);
    set.get(slot).add(`${x},${y},${z}`);
  }
  if (f === 960) warmBytes = core.memory.buffer.byteLength;
}
assert.ok([...drivers.values()].some(positions => positions.size > 20), 'no cars travelled');
assert.ok([...walkers.values()].some(positions => positions.size > 20), 'no pedestrians walked');
assert.ok(headlights > 0, 'night traffic had no headlights');
assert.equal(core.memory.buffer.byteLength, warmBytes, 'WASM memory grew during the final day');
times.sort((a, b) => a - b);
console.log({ frames: times.length, deckSections: day.decks.size, nightLamps: night.lamps, headlights,
  p95Ms: times[Math.floor(times.length * 0.95)].toFixed(2), wasmMiB: (warmBytes / (1024 * 1024)).toFixed(2) });
