// The browser publishes the desktop water meshes beside each scene batch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindSaves, instantiateUr } from './core.mjs';
import { trafficCamera } from './camera.mjs';
import { archVertices, seaWaves } from './water.mjs';

const path = process.argv[2] ?? 'browser/.build/ur/core.wasm';
const bytes = readFileSync(path);
const width = 60;
// Ur.Scene material 44 is canal water. Flags 252 mark a flood's scalar field.
const canalFlags = 45, floodFlags = 252;

async function fixture(edit) {
  const core = await instantiateUr(bytes);
  assert.equal(core.ur_step(-3, 0), 1);
  if (edit) {
    const saves = bindSaves(core);
    const save = JSON.parse(new TextDecoder().decode(saves.save(trafficCamera)));
    edit(save.game.city);
    saves.load(new TextEncoder().encode(JSON.stringify(save)));
  }
  return core;
}

function quads(words) {
  return Array.from({ length: words.length / 8 }, (_, i) => {
    const [word0, word1, , pose, x, y, z] = words.subarray(i * 8, i * 8 + 8);
    return {
      face: (word0 >>> 25) & 7, drop: (word0 >>> 28) & 7, flags: word1 >>> 24, texture: word1 & 0xffff, pose,
      slot: words[i * 8 + 7],
      x: (x | 0) + (word0 & 31), y: (y | 0) + ((word0 >>> 5) & 31), z: (z | 0) + ((word0 >>> 10) & 31),
    };
  });
}

function batch(core, lot) {
  const first = lot - lot % core.ur_scene_batch_size();
  const count = core.ur_scene_batch(first, 0.9, 0, 0);
  const solid = quads(new Uint32Array(core.memory.buffer, core.ur_scene_ptr(), count * 8).slice());
  const water = quads(new Uint32Array(core.memory.buffer, core.ur_scene_water_ptr(),
    core.ur_scene_water_count() * 8).slice());
  return { solid, water };
}
const lotOf = quad => Math.floor(quad.x / 32) + width * Math.floor(quad.z / 32);
const lotOfOcean = quad => (Math.floor(quad.z / 32) + 13) * 86 + Math.floor(quad.x / 32) + 13;
const clear = (city, lot) => {
  for (const key of ['roads', 'zones', 'buildings', 'plants']) city[key][lot] = 0;
};
// A canal parcel stores its water level; a dug one holds its natural level (Ur.Sim.natural_canal_level).
const dig = (city, lot) => {
  city.canals[lot] = 1;
  city.canal_levels[lot] = Math.floor(Math.min(Math.max(city.heights[lot] - 2, 0), 96) / 8) * 8;
};

// A dry batch publishes no water, and a later batch does not keep an earlier one's.
const canalLot = 1093;
const canal = await fixture(city => {
  clear(city, canalLot);
  city.heights[canalLot] = 12;
  dig(city, canalLot);
});
const textures = new Uint8Array(canal.memory.buffer, canal.ur_scene_textures() + 44 * 1024, 1024);
assert.equal(textures[3], 214, 'canal water keeps its translucency');

const channel = batch(canal, canalLot);
assert.equal(channel.water.length, 16, 'a canal lot with no neighbours holds water in its middle square');
assert.ok(channel.water.every(quad => lotOf(quad) === canalLot && quad.flags === canalFlags && quad.texture === 44));
assert.ok(channel.water.every(quad => quad.face === 0 && quad.drop === 6 && quad.y === 8 && quad.pose === 0),
  'the channel stands at the canal level');
assert.ok(!channel.solid.some(quad => quad.flags === canalFlags), 'water is kept apart from solid geometry');
assert.equal(batch(canal, 0).water.length, 0, 'the water buffer is emptied for each batch');

const floodLot = 1093;
const flooded = await fixture(city => {
  clear(city, floodLot);
  city.heights[floodLot] = 12;
  city.surface_water[floodLot] = 8;
  city.flood_active = true;
});
const flood = batch(flooded, floodLot);
assert.ok(flood.water.length > 0, 'a flooded lot publishes its water');
assert.ok(flood.water.every(quad => quad.flags === floodFlags && quad.face === 0 && quad.y >= 12),
  'flood water lies over the ground as the desktop overlay');

// A canal under a raised street makes the desktop's arched deck.
const archMiddle = 18 * width + 9;
const arched = await fixture(city => { dig(city, archMiddle); });
function archQuads(core, lot) {
  batch(core, lot);
  return new Float32Array(core.memory.buffer, core.ur_scene_arch_ptr(), core.ur_scene_arch_count() * 24).slice();
}
const arch = archQuads(arched, archMiddle);
assert.ok(arch.length > 0, 'a canal crossing publishes its arch');
assert.ok(arch.every(Number.isFinite));
for (let i = 0; i < arch.length; i += 24) {
  assert.ok(arch[i + 21] >= 9 * 32 && arch[i + 21] < 10 * 32, 'the arch sits on its street');
}
assert.ok(!batch(arched, archMiddle).solid.some(quad => quad.pose && lotOf(quad) === archMiddle),
  'the arch replaces the straight deck');
const dry = await fixture();
assert.ok(archQuads(dry, archMiddle).length > 0, 'a dry crossing publishes its smooth deck');
assert.ok(!batch(dry, archMiddle).solid.some(quad => quad.pose && lotOf(quad) === archMiddle),
  'only the shadow of a dry crossing is posed');

const triangles = archVertices(arch);
assert.equal(triangles.length, arch.length / 24 * 6 * 9);
for (let i = 0; i < triangles.length; i += 9) {
  assert.ok(Math.abs(Math.hypot(...triangles.subarray(i + 3, i + 6)) - 1) < 1e-5, 'arch normals are unit length');
}
assert.ok(triangles.some((value, i) => i % 9 === 4 && value > 0.7), 'the deck surface faces up');

// The ocean covers the map and its ring, built from the desktop's coast field.
const ocean = await fixture();
const cells = ocean.ur_ocean_cells();
assert.equal(cells, 86 * 70);
const started = performance.now();
assert.equal(ocean.ur_ocean_sync(), cells, 'the first sync draws every parcel');
const fieldMs = performance.now() - started;
assert.equal(ocean.ur_ocean_sync(), 0, 'an unchanged coast draws nothing');
const block = ocean.ur_ocean_block();
function oceanBlock(core, first) {
  const solid = [], water = [];
  // A block of dense reef takes more than one pass.
  for (let cell = first; cell < Math.min(first + block, cells); cell = core.ur_ocean_next()) {
    const count = core.ur_scene_ocean(cell);
    solid.push(...quads(new Uint32Array(core.memory.buffer, core.ur_scene_ptr(), count * 8).slice()));
    water.push(...quads(new Uint32Array(core.memory.buffer, core.ur_scene_water_ptr(),
      core.ur_scene_water_count() * 8).slice()));
    assert.ok(core.ur_ocean_next() > cell, 'each pass advances');
  }
  return { solid, water };
}
const corner = oceanBlock(ocean, 0);
assert.ok(corner.water.length > 0);
assert.ok(corner.water.every(quad => quad.flags === 249 && quad.face === 0 && quad.y === -1),
  'ocean quads lie at sea level');
let solidQuads = 0, waterQuads = 0, largest = 0;
const meshStarted = performance.now();
for (let first = 0; first < cells; first += block) {
  const part = oceanBlock(ocean, first);
  solidQuads += part.solid.length;
  waterQuads += part.water.length;
  largest = Math.max(largest, part.solid.length);
  assert.ok(part.solid.every(quad => quad.y >= -64 && quad.y < 32 && quad.pose === 0));
  assert.ok(part.solid.every(quad => quad.slot === 20000), 'the renderers can open the seabed over a tunnel');
}
const meshMs = performance.now() - meshStarted;
assert.ok(solidQuads > 0, 'the shallows have a seabed');

// Turning one parcel to water redraws only the coast around it.
const shoreLot = 1093;
const saves = bindSaves(ocean);
const edited = JSON.parse(new TextDecoder().decode(saves.save(trafficCamera)));
clear(edited.game.city, shoreLot);
edited.game.city.heights[shoreLot] = 0;
saves.load(new TextEncoder().encode(JSON.stringify(edited)));
const changed = ocean.ur_ocean_sync();
assert.ok(changed > 0 && changed < 40, `a one-parcel edit redraws a small area, not ${changed}`);
const list = new Uint32Array(ocean.memory.buffer, ocean.ur_ocean_changed_ptr(), changed);
const shoreCell = (18 + 13) * 86 + 13 + 13;
assert.ok(list.includes(shoreCell));
const around = oceanBlock(ocean, shoreCell - shoreCell % block);
assert.ok(around.water.some(quad => lotOfOcean(quad) === shoreCell), 'the new water has an ocean surface');

// An edit away from the shore is dismissed without comparing the whole coast.
function reload(edit) {
  const save = JSON.parse(new TextDecoder().decode(saves.save(trafficCamera)));
  edit(save.game.city);
  saves.load(new TextEncoder().encode(JSON.stringify(save)));
  const before = performance.now();
  const count = ocean.ur_ocean_sync();
  return { count, ms: performance.now() - before };
}
const inland = reload(city => { city.roads[200] = 1; });
assert.equal(inland.count, 0, 'an inland street leaves the sea alone');
assert.ok(inland.ms < 40, `checking the coast after an inland edit took ${inland.ms.toFixed(0)} ms`);
// A canal opened beside that water moves the coast again.
assert.ok(reload(city => { clear(city, shoreLot + 1); city.heights[shoreLot + 1] = 4; dig(city, shoreLot + 1); }).count > 0,
  'a new canal redraws its water');

// Exposure is measured over the same parcels for the wind's sector.
const exposure = new Float32Array(ocean.memory.buffer, ocean.ur_ocean_exposure(0), cells);
assert.ok(exposure.every(value => value >= 0 && value <= 1));
assert.equal(exposure[0], 1, 'the open ring is fully exposed');
ocean.ur_scene_frame(0.05, 0.05, 0.9, 0);
const sea = new Float32Array(ocean.memory.buffer, ocean.ur_sea_state(), 4);
assert.ok(sea[2] > 0 && Math.abs(Math.hypot(sea[0], sea[1]) - 1) < 1e-3, 'the frame publishes the sea state');

// The founding region has the map's reefs, whose corals are many small faces.
const region = await instantiateUr(bytes);
assert.equal(region.ur_step(-1, 0), 1);
assert.equal(region.ur_ocean_sync(), cells);
let regionQuads = 0;
for (let first = 0; first < cells; first += block) regionQuads += oceanBlock(region, first).solid.length;
assert.ok(regionQuads > solidQuads, 'the reefs add their corals to the seabed');
const regionMiB = region.memory.buffer.byteLength / 1048576;
assert.ok(regionMiB < 160, `meshing the reefs used ${regionMiB.toFixed(1)} MiB`);

// Wave setup matches Strata's sv_set_sea.
const waves = seaWaves(1, 0, 1);
assert.equal(waves.waves.length, 36);
assert.deepEqual([...waves.amplitudes.slice(0, 4)], [0.5, 0.3, 0.25, 0.12].map(Math.fround));
for (let i = 0; i < 36; i += 4) {
  const [kx, kz, k, speed] = waves.waves.subarray(i, i + 4);
  assert.ok(Math.abs(kx * 256 / (2 * Math.PI) - Math.round(kx * 256 / (2 * Math.PI))) < 1e-4,
    'each wave repeats across the 256 m tile');
  assert.ok(Math.abs(k - Math.hypot(kx, kz)) < 1e-5);
  assert.ok(Math.abs(speed - Math.sqrt(9.81 * k)) < 1e-4);
}
assert.ok(Math.abs(waves.waves[2] - 2 * Math.PI / 29.9) < 0.03, 'the swell follows the wave height');

console.log({ canalQuads: channel.water.length, floodQuads: flood.water.length, archQuads: arch.length / 24,
  solidQuads, waterQuads, largestBlock: largest, fieldMs: fieldMs.toFixed(0), meshMs: meshMs.toFixed(0),
  wasmMiB: (ocean.memory.buffer.byteLength / 1048576).toFixed(1), regionMiB: regionMiB.toFixed(1),
  regionQuads });
