import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindSaves, instantiateUr } from './core.mjs';
import { cameraProjection, drawingSize, parcelRay, resolutionGovernor, trafficCamera } from './camera.mjs';
import { drawVisibleSceneRanges, halfSize, indexSceneBatches, pickScene, uploadSceneBatches } from './desktop-render.mjs';
import { buildDrawbridgeDemo, buildDrawbridgeRow, buildLockDemo, drawbridgeRowLeaves, drawbridgeTaxiSlot } from './lock-demo.mjs';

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

// The drawing buffer has a pixel for every screen pixel, up to a budget.
assert.deepEqual(drawingSize(900, 620, 2), [1800, 1240]);
assert.deepEqual(drawingSize(1200, 700, 1), [1200, 700]);
assert.deepEqual(drawingSize(1728, 1000, 2), [3456, 2000], 'a full-screen laptop draws every pixel');
const [wide, tall] = drawingSize(2560, 1440, 2);
assert.ok(wide * tall <= 3840 * 2160 && wide * tall > 3830 * 2155, 'a larger display stays within a 4K budget');
assert.ok(Math.abs(wide / tall - 16 / 9) < 0.01, 'the budget keeps the shape of the view');
assert.equal(drawingSize(0, 0, 2), null, 'a hidden view keeps its buffer');
// A slow GPU steps the resolution down, a fast one back up, without flicker.
assert.deepEqual(drawingSize(1000, 500, 2, undefined, 0.5), [1000, 500]);
const governor = resolutionGovernor();
const feed = (ms, frames) => { let changes = 0; for (let i = 0; i < frames; i++) changes += governor.record(ms); return changes; };
assert.equal(feed(10, 300), 0, 'a frame within budget keeps full resolution');
assert.equal(feed(25, 29), 0, 'a step waits until half the recent frames are slow');
assert.equal(feed(25, 1), 1);
assert.equal(governor.scale, 0.85);
assert.equal(feed(25, 89), 0, 'the next step waits for frames at the new size');
feed(25, 1000);
assert.equal(governor.scale, 0.5, 'the lowest step holds');
assert.equal(feed(10, 300), 0, 'a frame between the thresholds holds the step');
feed(5, 1000);
assert.equal(governor.scale, 1, 'a fast GPU returns to full resolution');
// Sky light is traced at every other pixel, the last row and column included.
assert.deepEqual(halfSize(1801, 1240), [901, 620]);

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
  const decks = new Map(), surface = [];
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
      // An overpass shades from one layer under its bed, as wide as the street.
      const solid = 0xffffffff >>> (32 - length);
      assert.ok(width >= 24);
      assert.equal(shapes[offset + 4], solid);
      assert.equal(shapes[offset + 4 + (width - 1) * 4], solid, 'far edge missing from the shadow');
      assert.equal(shapes[offset + 6], 0, 'a shadow above the bed would darken the road');
      decks.set(shapes[offset], pose(shapes[offset]).slice());
    }
    const arches = new Float32Array(core.memory.buffer, core.ur_scene_arch_ptr(), core.ur_scene_arch_count() * 24);
    for (let quad = 0; quad < arches.length; quad += 24) {
      for (let v = 0; v < 4; v++) {
        surface.push([0, 1, 2].map(axis => arches[quad + v * 5 + axis] + arches[quad + 21 + axis]));
      }
    }
  }
  return { decks, lamps, layers, surface };
}

const day = meshes(0.9), night = meshes(1.5);
assert.equal(day.decks.size, 5);
// The deck leaves each street on the street's own cross-section: pavements two
// voxels in from the parcel edges, and the asphalt level with the road.
for (const [z, height] of [[16 * 32 + 16, 12], [20 * 32 + 16, 9]]) {
  const end = day.surface.filter(vertex => vertex[2] === z);
  const across = end.map(vertex => vertex[0] - 9 * 32);
  assert.deepEqual([Math.min(...across), Math.max(...across)], [2, 30], 'the deck end is not as wide as the street');
  assert.equal(Math.max(...end.map(vertex => vertex[1])), height + 2, 'the deck end stands proud of the pavement');
  assert.ok(end.some(vertex => vertex[0] === 9 * 32 + 6 && vertex[1] === height + 1), 'the carriageway does not line up');
}
assert.ok(day.layers > 100, 'terrain shadow volumes missing');
assert.deepEqual(day.decks, night.decks, 'lighting changed the overpass geometry');
assert.equal(day.lamps, 0);
const changedPtr = core.ur_scene_changes(0.9, 1.5);
const affected = new Uint8Array(core.memory.buffer, changedPtr, 2640 / core.ur_scene_batch_size());
const changes = affected.reduce((total, changed) => total + changed, 0);
assert.ok(changes > 0 && changes < affected.length, 'night lighting did not target specific batches');
assert.ok(night.lamps > 0, 'the powered street has no lamps at night');
for (const [x, y, z, scale, qx, qy, qz, qw] of day.decks.values()) {
  assert.ok(x >= 9 * 8 && x < 10 * 8 && y > 0 && z >= 16 * 8 && z < 21 * 8);
  // A ramp section stretches its voxels along its slope.
  assert.ok(scale >= 0.24 && scale <= 0.29);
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
let headlights = 0, warmBytes, copied = 0, staleAir = 0;
for (let f = 0; f < 1440; f++) {
  const time = f * 0.05;
  const hour = (9 + time) % 24;
  const start = performance.now();
  const count = core.ur_scene_frame(time, 0.05, (9 + time) * 0.075);
  times.push(performance.now() - start);
  copied += core.ur_frame_copied_bytes();
  staleAir += core.ur_frame_air_stale();
  const light = new Float32Array(core.memory.buffer, core.ur_scene_light(), 12);
  if (hour >= 18 || hour < 6) headlights = Math.max(headlights, light[10]);
  else assert.equal(light[10], 0);
  if (hour === 12) assert.ok(light[1] > 0 && light[4] > 0);
  if (hour === 0) assert.equal(light[4], 0);
  const words = readScene(count);
  for (let i = 0; i < words.length; i += 8) {
    const slot = words[i + 7] - 1;
    if (slot < 16120 || slot >= 17000) continue;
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
// Cars and walkers are meshed again every frame. Their faces are written in
// place: a March mesh copied for each face costs megabytes a frame. The traffic
// step still copies its lane arrays on some frames.
const copiedKiB = Math.round(copied / times.length / 1024);
assert.ok(copiedKiB < 1024, `a street frame copied ${copiedKiB} KiB of arrays on average`);
// The day's air and rain cells are kept with the sky, so the weather builds them
// once, not every frame.
assert.ok(staleAir <= 1, `${staleAir} frames rebuilt the day's air`);
assert.equal(core.memory.buffer.byteLength, warmBytes, 'WASM memory grew during the final day');
// A wind turbine's rotor is a posed body drawn every frame, turning.
const windy = await instantiateUr(readFileSync(path));
assert.equal(windy.ur_step(-3, 0), 1);
const windySaves = bindSaves(windy);
const windyCity = JSON.parse(new TextDecoder().decode(windySaves.save({ cx: 94, cz: 147, zoom: 38, yaw: 0.5 })));
const turbineLot = windyCity.game.city.heights.findIndex((h, lot) => h > 0 && !windyCity.game.city.roads[lot] &&
  !windyCity.game.city.buildings[lot] && !windyCity.game.city.zones[lot]);
assert.ok(turbineLot >= 0, 'the traffic city has an open lot for a turbine');
windyCity.game.city.plants[turbineLot] = 12;
windySaves.load(new TextEncoder().encode(JSON.stringify(windyCity)));
const rotorSlot = 4 * 2640 + 40 + turbineLot, rotorAngles = new Set();
for (let f = 0; f < 20; f++) {
  const count = windy.ur_scene_frame(f * 0.05, 0.05, 0.9 + f * 0.004);
  const words = new Uint32Array(windy.memory.buffer, windy.ur_scene_ptr(), count * 8);
  let rotor = 0;
  for (let i = 0; i < words.length; i += 8) if (words[i + 7] - 1 === rotorSlot) rotor++;
  assert.ok(rotor > 0, 'the turbine rotor is drawn');
  rotorAngles.add([...new Float32Array(windy.memory.buffer, windy.ur_scene_poses() + (rotorSlot + 1) * 32, 8)].join());
}
assert.ok(rotorAngles.size > 10, 'the turbine rotor turns');

// Close to the bay, wildlife kept in the bridge is shown: birds and turtles as
// voxel bodies, fish, sharks and crabs as smooth models moved to their pose.
const bay = await instantiateUr(readFileSync(path));
assert.equal(bay.ur_step(-1, 0), 1);
assert.equal(bay.ur_start_scenario(3), 1);
assert.ok(bay.ur_ocean_sync() > 0, 'the bay is surveyed');
bay.ur_set_view(72, 196, 30, 1.6, 0.55);
let wildVoxels = 0, wildModels = 0;
for (let f = 0; f < 600; f++) {
  const count = bay.ur_scene_frame(f * 0.02, 0.02, 1.2, 0, 0.05);
  const words = new Uint32Array(bay.memory.buffer, bay.ur_scene_ptr(), count * 8);
  for (let i = 7; i < words.length; i += 8) if (words[i] > 14200 && words[i] <= 14392) { wildVoxels++; break; }
  if (bay.ur_scene_model_count()) wildModels++;
}
assert.ok(wildVoxels > 100, `wildlife bodies were shown on ${wildVoxels} frames`);
assert.ok(wildModels > 100, `wildlife models were shown on ${wildModels} frames`);
// Out over open water a whale surfaces and blows: spray droplets as sprites.
bay.ur_set_view(40, 240, 45, 1.6, 0.55);
let sprayFrames = 0;
for (let f = 0; f < 1500; f++) {
  bay.ur_scene_frame(f * 0.05, 0.05, 1.2, 0, 0.05);
  if (bay.ur_scene_sprite_count() > 0) sprayFrames++;
}
assert.ok(sprayFrames > 0, 'a whale\'s spray was drawn');

// An erupting volcano's lava is kept in the bridge and drawn, and glows.
const erupting = await instantiateUr(readFileSync(path));
assert.equal(erupting.ur_step(-1, 0), 1);
assert.equal(erupting.ur_start_scenario(2), 1);
erupting.ur_pause_emergencies(0);
let lavaQuads = 0, glow = 0, ashFrames = 0;
for (let f = 0; f < 1200; f++) {
  if (f % 2 === 0) erupting.ur_step_emergencies(100, 0);
  const count = erupting.ur_scene_frame(f * 0.05, 0.05, 0.9, 0, 0.05);
  const words = new Uint32Array(erupting.memory.buffer, erupting.ur_scene_ptr(), count * 8);
  let kept = 0;
  for (let i = 7; i < words.length; i += 8) if (words[i] > 14200 && words[i] <= 15224) kept++;
  lavaQuads = Math.max(lavaQuads, kept);
  const light = new Float32Array(erupting.memory.buffer, erupting.ur_scene_light(), 12);
  glow = Math.max(glow, light[10]);
  const sprites = new Float32Array(erupting.memory.buffer, erupting.ur_scene_sprites_ptr(), erupting.ur_scene_sprite_count() * 24);
  for (let i = 20; i < sprites.length; i += 24) if (sprites[i] >= 57 && sprites[i] <= 59) { ashFrames++; break; }
}
// Ash puffs are kept bodies too: the bridge used to lose them to another body's
// upload, so they showed for a frame or two.
assert.ok(ashFrames > 300, `the ash plume showed on ${ashFrames} of 1200 frames`);
assert.ok(lavaQuads > 1000, `the eruption drew ${lavaQuads} quads of lava and steam`);
assert.ok(glow > 0, 'the lava glows');

// A canal freight route with a factory and a warehouse on its banks gets two
// cranes, whose cables are smooth models; a ferry rides the swell.
const port = await instantiateUr(readFileSync(path));
const parcel = (x, z) => z * 60 + x;
const portPlan = (tool, start, target) => {
  port.ur_clear_pins();
  assert.equal(port.ur_plan(tool, start, target, 0, 4, 4, 0, 0, 1), 1);
};
assert.equal(port.ur_step(-1, 0), 1);
assert.equal(port.ur_step(1, parcel(42, 7)), 1);
const portSaves = bindSaves(port);
const portCity = () => JSON.parse(new TextDecoder().decode(portSaves.save({ cx: 0, cz: 0, zoom: 30, yaw: 0.55 })));
let portSave = portCity();
const flat = Math.max(4, portSave.game.city.heights[parcel(44, 18)]);
for (let z = 16; z <= 20; z++) for (let x = 43; x <= 49; x++) {
  const i = parcel(x, z);
  portSave.game.city.heights[i] = flat;
  portSave.game.city.roads[i] = portSave.game.city.zones[i] = portSave.game.city.buildings[i] = portSave.game.city.plants[i] = 0;
}
portSaves.load(new TextEncoder().encode(JSON.stringify(portSave)));
portPlan(127, parcel(44, 18), parcel(48, 18));
portPlan(1, parcel(44, 17), parcel(48, 17));
portPlan(131, -1, parcel(44, 18));
portPlan(131, parcel(44, 18), parcel(48, 18));
portPlan(37, -1, parcel(42, 7));
portPlan(37, parcel(42, 7), parcel(25, 8));
portSave = portCity();
assert.equal(portSave.game.city.canal_docks[parcel(44, 18)], 2, 'the quays carry freight');
assert.equal(portSave.game.city.ferries[parcel(42, 7)] - 1, parcel(25, 8), 'the ferry crosses the bay');
portSave.game.city.buildings[parcel(44, 19)] = 2;
portSave.game.city.zones[parcel(44, 19)] = 4;
portSave.game.city.plants[parcel(48, 19)] = 24;
portSaves.load(new TextEncoder().encode(JSON.stringify(portSave)));
port.ur_ocean_sync();
let craneFrames = 0, cableFrames = 0;
const ferryHeights = new Set(), ferrySlot = 4 * 2640 + 40 + parcel(42, 7);
for (let f = 0; f < 200; f++) {
  port.ur_set_water_time(f * 0.05);
  const count = port.ur_scene_frame(f * 0.05, 0.05, 1.0, 0, 0.05);
  const words = new Uint32Array(port.memory.buffer, port.ur_scene_ptr(), count * 8);
  for (let i = 7; i < words.length; i += 8) if (words[i] - 1 >= 15300 && words[i] - 1 < 15860) { craneFrames++; break; }
  if (port.ur_scene_model_count()) cableFrames++;
  ferryHeights.add(new Float32Array(port.memory.buffer, port.ur_scene_poses() + (ferrySlot + 1) * 32, 2)[1]);
}
assert.equal(craneFrames, 200, 'the canal cranes are drawn');
assert.equal(cableFrames, 200, 'the crane cables are drawn');
assert.ok(ferryHeights.size > 100, `the ferry rode ${ferryHeights.size} heights of the swell`);

// A navigation lock's gate leaves, chamber water and lamps are bodies drawn every
// frame at its slots (17000 + lock * 10 + part); as the taxi works through it,
// the leaves swing and the chamber water moves between the canal levels.
const locked = buildLockDemo(await instantiateUr(readFileSync(path)));
const lockPose = slot => new Float32Array(locked.memory.buffer, locked.ur_scene_poses() + (slot + 1) * 32, 8).slice();
const leafTurns = [0, 1, 2, 3].map(() => new Set());
const waterHeights = new Set();
let lockFrames = 0;
for (let f = 0; f < 900; f++) {
  const count = locked.ur_scene_frame(f * 0.05, 0.05, 1.0, 0, 0.05);
  const words = new Uint32Array(locked.memory.buffer, locked.ur_scene_ptr(), count * 8);
  const parts = new Set();
  for (let i = 7; i < words.length; i += 8) if (words[i] - 1 >= 17000 && words[i] - 1 < 17010) parts.add(words[i] - 1 - 17000);
  if ([0, 1, 2, 3, 4].every(part => parts.has(part)) && [5, 6, 7, 8].every(part => parts.has(part))) lockFrames++;
  for (let part = 0; part < 4; part++) leafTurns[part].add(lockPose(17000 + part)[5].toFixed(3));
  const water = lockPose(17004)[1];
  assert.ok(water >= 2 - 1e-4 && water <= 4 + 1e-4, `the chamber water stands at ${water} m, between the canal levels`);
  waterHeights.add(water.toFixed(3));
}
assert.equal(lockFrames, 900, 'the lock gates, chamber water and lamps are drawn every frame');
for (let part = 0; part < 4; part++) assert.ok(leafTurns[part].size > 10, `gate leaf ${part} swung through ${leafTurns[part].size} angles`);
assert.ok(waterHeights.size > 10, `the chamber water moved through ${waterHeights.size} heights`);

// A drawbridge's two leaves are bodies drawn every frame at 17600 and 17601.
// They rise as the water taxi comes under them (Ur.Lift.step lifts the deck)
// and lower after it. While a leaf is up, no car, bus or walker is on the
// leaves' parcels (9, 12) and (9, 13): road traffic waits at the raised deck.
const drawbridge = buildDrawbridgeDemo(await instantiateUr(readFileSync(path)));
// A month in, the harbour's residents work north of the canal.
assert.equal(drawbridge.ur_step(0, 0), 1);
const bodyPose = slot => new Float32Array(drawbridge.memory.buffer, drawbridge.ur_scene_poses() + (slot + 1) * 32, 8);
const leafPitches = [new Set(), new Set()];
let leafFrames = 0, raisedUnderTaxi = 0, closedUnderTaxi = 0, loweredAfter = 0, roadUsers = 0, onRaisedLeaf = 0;
let wasRaised = false;
for (let f = 0; f < 2400; f++) {
  const count = drawbridge.ur_scene_frame(f * 0.05, 0.05, 0.5 + (f % 1000) * 0.0008, 0, 0.05);
  const words = new Uint32Array(drawbridge.memory.buffer, drawbridge.ur_scene_ptr(), count * 8);
  const leaves = new Set(), counted = new Set();
  const raised = Math.abs(bodyPose(17600)[4]) > 0.05;
  for (let i = 0; i < words.length; i += 8) {
    const slot = words[i + 7] - 1;
    if (slot >= 17600 && slot < 17640) leaves.add(slot);
    // Buses (15940-16119) and citizens' cars and walkers (16120-16999), once each.
    if (slot < 15940 || slot >= 17000 || counted.has(slot)) continue;
    counted.add(slot);
    const [x, , z] = words[i + 3] ? bodyPose(words[i + 3] - 1) : [words[i + 4] / 4, 0, words[i + 6] / 4];
    if (x > 72 && x < 80 && z > 96 && z < 112) {
      roadUsers++;
      if (raised) onRaisedLeaf++;
    }
  }
  if (leaves.has(17600) && leaves.has(17601)) leafFrames++;
  for (let k = 0; k < 2; k++) {
    const q = bodyPose(17600 + k);
    leafPitches[k].add(`${q[4].toFixed(3)},${q[6].toFixed(3)}`);
  }
  // The taxi's pose sits half a hull behind its middle; the leaves span 72 to 80 m.
  const taxi = bodyPose(drawbridgeTaxiSlot)[0] + 1.875;
  if (taxi > 72 && taxi < 80) raised ? raisedUnderTaxi++ : closedUnderTaxi++;
  if (wasRaised && !raised) loweredAfter++;
  wasRaised = raised;
}
assert.equal(leafFrames, 2400, 'the drawbridge leaves are drawn every frame');
for (let k = 0; k < 2; k++) assert.ok(leafPitches[k].size > 10, `drawbridge leaf ${k} moved through ${leafPitches[k].size} angles`);
assert.ok(raisedUnderTaxi > 0 && closedUnderTaxi === 0, `the leaves are up whenever the taxi is under them (${raisedUnderTaxi} up, ${closedUnderTaxi} down)`);
assert.ok(loweredAfter > 0, 'the leaves lower after the taxi has passed');
assert.ok(roadUsers > 0, 'road traffic crosses the drawbridge');
assert.equal(onRaisedLeaf, 0, `no road user is on a raised leaf (${onRaisedLeaf} of ${roadUsers} sightings)`);

// Past the 40 leaf bodies (20 drawbridges), the rest of the leaves draw as
// still decks with the city, so no drawbridge loses its deck.
const row = buildDrawbridgeRow(await instantiateUr(readFileSync(path)));
const stillDecks = new Set();
for (let lot = 0; lot < 2640; lot += row.ur_scene_batch_size()) {
  row.ur_scene_batch(lot, 0.9);
  const stride = row.ur_scene_deck_words();
  const shapes = new Uint32Array(row.memory.buffer, row.ur_scene_decks_ptr(), row.ur_scene_batch_size() * stride);
  for (let offset = 0; offset < shapes.length; offset += stride) if (shapes[offset]) stillDecks.add(shapes[offset]);
}
const rowCount = row.ur_scene_frame(0, 0.05, 0.9, 0, 0.05);
const rowWords = new Uint32Array(row.memory.buffer, row.ur_scene_ptr(), rowCount * 8);
const leafBodies = new Set();
for (let i = 0; i < rowWords.length; i += 8) {
  const slot = rowWords[i + 7] - 1;
  if (slot >= 17600 && slot < 17640) leafBodies.add(slot);
}
// A deck records its pose index, one past its body slot lot * 4 + 3.
const still = drawbridgeRowLeaves.filter(lot => stillDecks.has(lot * 4 + 4));
assert.equal(leafBodies.size, 40, 'the first 40 leaves are posed bodies');
assert.deepEqual(still, drawbridgeRowLeaves.slice(40), 'every leaf past the bodies draws as a still deck');

times.sort((a, b) => a - b);
console.log({ frames: times.length, deckSections: day.decks.size, nightLamps: night.lamps, headlights, copiedKiB,
  p95Ms: times[Math.floor(times.length * 0.95)].toFixed(2), wasmMiB: (warmBytes / (1024 * 1024)).toFixed(2) });
