// Keep the browser's meshes and poses tied to the desktop Scene implementation.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [input, output] = process.argv.slice(2);
const scene = readFileSync(input, 'utf8');
const reef = readFileSync(new URL('reef_render.march', pathToFileURL(input)), 'utf8');
function definition(name, kind = 'p?fn', from = scene) {
  const source = from.match(new RegExp(`^  ${kind} ${name}\\b[\\s\\S]*?(?=^  (?:p?fn |type |doc |--)|^end$)`, 'm'));
  if (!source) throw new Error(`Ur.Scene is missing ${name}`);
  return source[0].trimEnd();
}
const names = [...scene.matchAll(/^  p?fn (\w+)\(/gm)].map(match => match[1]);
const local = {
  // The browser poses its 32 cloud bodies by their number.
  cloud_slot: '  pfn cloud_slot(i : Int) : Int do i end',
  citizen_chunk_slots: '  fn citizen_chunk_slots() : Int do 17000 end',
  citizen_walker_slot: '  pfn citizen_walker_slot(slot : Int) : Int do 16120 + slot * 2 end',
  // Water buses take the desktop's overlay slots, which the browser does not use.
  water_bus_slot: '  pfn water_bus_slot(i : Int) : Int do 13240 + i end',
  // Incident vehicles and the trash truck take overlay slots too: the desktop's
  // fall among the browser's citizen slots.
  incident_slot: '  pfn incident_slot(index : Int) : Int do 14000 + index * 2 end',
  sanitation_slot: '  pfn sanitation_slot() : Int do 14100 end',
  // A canal crane's four parts, by its quay: the desktop's slots lie past the
  // browser's poses. Two crane quays 140 parcels apart would share them.
  crane_slot: '  pfn crane_slot(quay : Int, part : Int) : Int do 15300 + int_mod_euclid(quay, 140) * 4 + part end',
  // A navigation lock's ten parts (four gate leaves, the chamber water and four
  // lamps, one spare), past the citizens and below POSE_LIMIT: 60 locks. The
  // slots taken: rotors and ferries from 10600, water buses from 13240,
  // incidents and sanitation 14000-14100, kept poses 14200-15224, cranes
  // 15300-15859, food from 15880, fleet from 15940, citizens from 16120 to
  // 17000, locks 17000-17599, drawbridge leaves 17600-17639 (drawbridge_slot).
  lock_slot: '  pfn lock_slot(i : Int, part : Int) : Int do 17000 + i * 10 + part end',
  lock_capacity: '  pfn lock_capacity() : Int do 60 end',
};
const functions = new Set();
function include(name) {
  if (functions.has(name)) return;
  functions.add(name);
  if (Object.hasOwn(local, name)) return;
  const source = definition(name);
  for (const called of source.matchAll(/(?<![.\w])(\w+)\(/g)) {
    if (names.includes(called[1])) include(called[1]);
  }
}
for (const name of ['colour', 'pixels', 'material_count', 'heights', 'surface', 'occupied', 'high_ground',
  'bridge_deck', 'deck_mesh', 'deck_rotation', 'deck_shadow', 'underside_shadow', 'lighting_on', 'sign_parts', 'new_weather',
  'daylight', 'fleet', 'food_vehicles', 'citizen_vehicles', 'walker_mesh', 'vehicles', 'water_buses', 'float_ferries', 'incidents', 'sanitation_moment', 'sanitation_shift_indexed', 'sanitation_traffic', 'sanitation_truck', 'empty_sanitation',
  'section_heights', 'section_tunnel', 'road_snap', 'empty_flood', 'flood_probe', 'parcel_water',
  'seabed_heights', 'any_water', 'seabed_kinds', 'seabed', 'sea_surface', 'dry_sand',
  'cloud_bodies', 'cloud_puffs', 'cloud_grid', 'cloud_mesh', 'type_thin', 'type_dark', 'place_clouds',
  'rain_cells_for', 'mountains', 'layer_floor', 'utility_mesh', 'canal_locks']) include(name);
// The sea's meshers append straight to the browser's buffers. A reef has
// thousands of faces in a parcel, too many to size a March mesh for.
const seaFaces = new Set(['seabed_rows', 'top_runs', 'z_runs', 'x_walls', 'sea_wall', 'dry_sand']);
function appendSeaFaces(name, source) {
  if (name === 'cloud_face') {
    const body = /    let words = NativeArray\.set_i32\(m\.words, n, (Q\.pack0\([^\n]*\))\)\n    \{ words: NativeArray\.set_i32\(words, n \+ 1, (Q\.pack1\([^\n]*\))\), quads: m\.quads \+ 1 \}/;
    assert.match(source, body, 'Ur.Scene.cloud_face no longer appends one quad');
    return source.replace('\n    let n = m.quads * 2', '').replace(body, `    browser_cloud_quad($1, $2)
    { m with quads: m.quads + 1 }`);
  }
  if (name === 'ocean_surface_quad') {
    const body = /    let n = m\.quads \* 2\n[\s\S]*?\{ words: [^\n]*quads: m\.quads \+ 1 \}/;
    assert.match(source, body, 'Ur.Scene.ocean_surface_quad no longer appends one quad');
    return source.replace(body, `    browser_ocean_surface(Q.with_ocean_shelter(Q.pack0(x, 31, z, size, size, 0), shelter), water)
    m`);
  }
  if (!seaFaces.has(name)) return source;
  return source.replace(/(?<![.\w])face\(/g, 'sea_face(').replace(/(?<![.\w])wall\(/g, 'sea_riser(');
}
// Ur.Scene.wall, appending the same way for the seabed's risers.
const seaRiser = definition('wall').replace('pfn wall(', 'pfn sea_riser(').replace(/(?<![.\w])face\(/g, 'sea_face(');
assert.ok(seaRiser.includes('sea_face('), 'Ur.Scene.wall no longer emits a face');
// Ur.ReefRender's coral mesher, appending the same way.
const corals = ['coral_chance', 'colony', 'coral_put', 'coral_spots', 'coral_at', 'coral_faces']
  .map(name => definition(name, 'p?fn', reef).replace(/(?<![.\w])face\(/g, 'sea_face('));
assert.ok(corals.at(-1).includes('sea_face('), 'Ur.ReefRender.coral_faces no longer emits faces');
// Ur.Ocean's shoreline test for one parcel, so an edit checks only where it built.
const ocean = readFileSync(new URL('ocean.march', pathToFileURL(input)), 'utf8');
const shore = ['land', 'low_or_shore', 'cells_wet_differ', 'same_ints']
  .map(name => definition(name, 'p?fn', ocean).replace(/(?<![.\w])ring\(\)/g, 'Ur.Ocean.ring()'));
const cloudAdapters = {
  chunk_show: 'browser_chunk_show', slot_voxel: 'browser_cloud_voxel', slot_pose: 'browser_cloud_pose',
};
// Distinct names keep the transpiled FFI calls from resolving to other modules' helpers.
const adapters = {
  set_fog: 'browser_fog', set_sun: 'browser_sun', headlight: 'browser_headlight',
  body_begin: 'browser_body_begin', chunk_begin: 'browser_chunk_begin', chunk_part: 'browser_chunk_part',
  chunk_commit: 'browser_chunk_commit', slot_voxel: 'browser_voxel', slot_pose: 'browser_pose',
  chunk_free: 'browser_chunk_free', footprint: 'browser_footprint',
  beacon: 'browser_beacon', time: 'browser_time',
  model_set: 'browser_model_set', chunk_show: 'browser_body_show',
};
const emissive = [...definition('palette').matchAll(
  /^(?: +)(\d+) -> Strata\.Blocks\.with_emission\(d, (\d+), (\d+), (\d+), (\d+)\)/gm)];
assert.ok(emissive.length, 'Ur.Scene has no emissive materials');
// Ur.SceneMesh.face and box, writing into the mesh's own words. A March set
// copies an array read out of a record, so the desktop face copies the whole
// mesh for every face, and moving vehicles and walkers are meshed every frame.
// Two meshes extended from one base share its words, so Scene must not keep both.
const mesher = readFileSync(new URL('scene_mesh.march', pathToFileURL(input)), 'utf8');
function browserMesher() {
  const body = /    let quads = m\.quads\n    let words = m\.words\n    let n = quads \* 2\n    \{ words: NativeArray\.set_i32\(NativeArray\.set_i32\(words, n, (Q\.pack0\([^\n]*?\))\), n \+ 1, (Q\.pack1\([^\n]*?\))\), quads: quads \+ 1 \}/;
  const face = definition('face', 'fn', mesher);
  assert.match(face, body, 'Ur.SceneMesh.face no longer appends one quad');
  const box = definition('box', 'fn', mesher);
  return [face.replace(body, `    browser_mesh_face(m.words, m.quads, $1, $2)
    { m with quads: m.quads + 1 }`), box]
    .map(source => source.replace(/^  fn /, '  pfn ').replace(/: Mesh\b/g, ': Ur.SceneMesh.Mesh')).join('\n');
}
// Keep the desktop's clipping and lamp order. Once the terrain is in the
// browser buffer, append pieces there without copying a March mesh per face.
function browserPieces() {
  const source = definition('pieces');
  const paint = /          let emissive = [^\n]+\n          let volume_piece = [^\n]+\n          let a = paint\(a, volume_piece, low, high, p\.x, p\.z\)/;
  const box = 'let m = box(m, p.x, low, p.z, p.w, high - low, p.d, p.material)';
  const lamp = /          -- Write the lamp[^\n]+\n          if ([^\n]+) do\n            let \(m, a\) = pieces\([^\n]+\)\n            (let index = [^\n]+)\n            \(m, NativeArray\.set_u8\(a, index, p\.material \+ 1\)\)/;
  assert.match(source, paint, 'Ur.Scene.pieces no longer paints an occupancy volume');
  assert.ok(source.includes(box), 'Ur.Scene.pieces no longer emits a box');
  assert.match(source, lamp, 'Ur.Scene.pieces no longer writes its lamp voxel separately');
  return source
    .replace('m : Ur.SceneMesh.Mesh, a : NativeU8Arr, ', '')
    .replace('y : Int, window', 'x : Int, y : Int, z : Int, window')
    .replace(' : (Ur.SceneMesh.Mesh, NativeU8Arr)', ' : Unit')
    .replace('Nil -> (m, a)', 'Nil -> ()')
    .replace(paint, '          if y < 128 do browser_volume_box(p.x, low, p.z, p.w, high, p.d) else () end')
    .replace(box, 'browser_piece(x, y, z, p.x, low, p.z, p.w, high - low, p.d, p.material)')
    .replace(lamp, `          if $1 do
            $2
            browser_static_lamp(x, y, z, index, p.material, if every do 1 else 0 end)
            pieces(rest, x, y, z, window || use_window, shop || use_shop, every)`)
    .replaceAll('pieces(m, a, rest, y,', 'pieces(rest, x, y, z,');
}
const adapted = names.filter(name => functions.has(name)).map(name => {
  if (Object.hasOwn(local, name)) return local[name];
  let source = definition(name);
  if (name === 'citizen_walker') {
    const instance = /    let prototype = [\s\S]+?(?=\n  end)/;
    assert.match(source, instance, 'Ur.Scene.citizen_walker no longer uploads a template instance');
    source = source.replace(instance, `    let m = walker_mesh(kind, coat, skin, hair, gait)
    if browser_chunk_begin(slot, x - 1, y, z - 1, 0) && browser_chunk_part(0, m.words, m.quads) && browser_chunk_commit() do ()
    else browser_failed() end`);
  }
  // The WebGPU renderer consumes sun and fog. Strata.Weather.apply calls the native rain renderer.
  if (name === 'daylight') source = source.replace('\n    Strata.Weather.apply(w)', '');
  if (name === 'section_tunnel' || name === 'section_band') {
    source = source.replace(/Ur\.AppError\.stop\("Tunnel cutaway [^"]*"\)/g, 'browser_failed()');
  }
  source = appendSeaFaces(name, source);
  if (seaFaces.has(name)) {
    assert.doesNotMatch(source, /(?<![.\w])(face|box|terrain_wall)\(/, `Ur.Scene.${name} still builds a March mesh`);
  }
  // Cloud bodies have poses of their own, apart from the parcels'.
  const calls = name === 'place_clouds' ? cloudAdapters : adapters;
  return source.replace(/Vk\.(\w+)/g, (_, call) => {
    assert.ok(calls[call], `Ur.Scene.${name} uses unsupported Vk.${call}`);
    return calls[call];
  });
});
writeFileSync(output, `mod Ur.BrowserScene do
  needs IO.Foreign
  alias Strata.Quad as Q
  alias Ur.Sim as S
  alias Ur.Landscape as L
  alias Ur.Architecture as A
  import Ur.SceneMesh.{empty, vehicle_body}
${['Lighting', 'CarPose', 'RaisedDeck', 'Projection', 'FloodProbe', 'Peak', 'Puff', 'SanitationShift', 'SanitationMoment', 'LockBody'].map(name => definition(name, 'type')).join('\n')}
  extern "browser_scene" : Cap(IO.Foreign) do
    fn browser_mesh_face(words : NativeI32Arr, quad : Int, word0 : Int, word1 : Int) : Unit = "ur_mesh_face"
    fn browser_mesh(x : Int, y : Int, z : Int, words : NativeI32Arr, count : Int) : Unit = "ur_scene_mesh"
    fn browser_water(x : Int, y : Int, z : Int, words : NativeI32Arr, count : Int) : Unit = "ur_scene_water"
    fn browser_arch(x : Int, y : Int, z : Int, floats : NativeF32Arr, count : Int) : Unit = "ur_scene_arch"
    fn browser_ocean_origin(x : Int, y : Int, z : Int) : Unit = "ur_ocean_origin"
    fn browser_ocean_quad(word0 : Int, word1 : Int) : Unit = "ur_ocean_quad"
    fn browser_ocean_surface(word0 : Int, word1 : Int) : Unit = "ur_ocean_surface_quad"
    fn browser_cloud_quad(word0 : Int, word1 : Int) : Unit = "ur_cloud_quad"
    fn browser_cloud_show(body : Int, shown : Int) : Unit = "ur_cloud_show"
    fn browser_cloud_voxel(body : Int, scale : Float) : Unit = "ur_cloud_voxel"
    fn browser_cloud_pose(body : Int, x : Float, y : Float, z : Float, qx : Float, qy : Float, qz : Float, qw : Float) : Unit = "ur_cloud_pose"
    fn browser_cloud_shadows(blobs : NativeF32Arr, count : Int, darkness : Float) : Unit = "ur_cloud_shadows"
    fn browser_rain_cells(cells : NativeF32Arr, count : Int, baseline : Float) : Unit = "ur_rain_cells"
    fn browser_weather(overcast : Float, wet : Float, flash : Float, rain : Float, wind_x : Float, wind_z : Float, clock : Float) : Unit = "ur_publish_weather"
    fn browser_cloud_veil(veil : Float) : Unit = "ur_cloud_veil"
    fn browser_quad(x : Int, y : Int, z : Int, word0 : Int, word1 : Int) : Unit = "ur_scene_quad"
    fn browser_emission(id : Int, r : Int, g : Int, b : Int, strength : Int) : Unit = "ur_scene_emission"
    fn browser_texture(id : Int, bytes : NativeU8Arr) : Unit = "ur_scene_texture"
    fn browser_begin(slot : Int, x : Int, y : Int, z : Int, posed : Int) : Unit = "ur_scene_begin"
    fn browser_part(words : NativeI32Arr, count : Int) : Unit = "ur_scene_part"
    fn browser_voxel(slot : Int, scale : Float) : Unit = "ur_scene_voxel"
    fn browser_pose(slot : Int, x : Float, y : Float, z : Float, qx : Float, qy : Float, qz : Float, qw : Float) : Unit = "ur_scene_pose"
    fn browser_fog(near : Float, far : Float) : Unit = "ur_scene_fog"
    fn browser_sun(x : Float, y : Float, z : Float, r : Float, g : Float, b : Float) : Unit = "ur_scene_sun"
    fn browser_model_store(index : Int, floats : NativeF32Arr, quads : Int) : Int = "ur_scene_model_set"
    fn browser_instance(words : NativeI32Arr, count : Int) : Unit = "ur_scene_instance"
    fn browser_body_shown(slot : Int, shown : Int) : Unit = "ur_scene_body_show"
    fn browser_beacon(x : Float, y : Float, z : Float, material : Int) : Unit = "ur_scene_beacon"
    fn browser_time() : Float = "ur_scene_time"
    fn browser_lamp(x : Float, y : Float, z : Float, dx : Float, dz : Float, material : Int) : Unit = "ur_scene_lamp"
    fn browser_volume_begin(x : Int, y : Int, z : Int, hs : NativeIntArr) : Unit = "ur_scene_volume_begin"
    fn browser_volume_box(x : Int, low : Int, z : Int, w : Int, high : Int, d : Int) : Unit = "ur_scene_volume_box"
    fn browser_deck(slot : Int, shape : NativeU8Arr, x : Int, y : Int, z : Int) : Unit = "ur_scene_deck"
    fn browser_changed_lot(lot : Int) : Unit = "ur_scene_changed_lot"
    fn browser_cut_lot(lot : Int) : Unit = "ur_scene_cut_lot"
    fn browser_static_lamp(x : Int, y : Int, z : Int, index : Int, material : Int, every : Int) : Unit = "ur_scene_static_lamp"
    fn browser_flush_lamps(x : Int, y : Int, z : Int) : Unit = "ur_scene_flush_lamps"
    fn browser_footprint(slot : Int, x : Float, y : Float, z : Float, dx : Float, dz : Float, length : Float, width : Float) : Unit = "ur_scene_footprint"
    fn browser_night() : Int = "ur_scene_night"
    fn browser_failed() : Unit = "ur_scene_failed"
    fn browser_network(x : Int, y : Int, z : Int, words : NativeI32Arr, count : Int) : Unit = "ur_network_quads"
  end
  fn browser_chunk_begin(slot : Int, x : Int, y : Int, z : Int, level : Int) : Bool do
    browser_begin(slot, x, y, z, 0)
    true
  end
  fn browser_body_begin(slot : Int) : Bool do
    browser_begin(slot, 0, 0, 0, 1)
    true
  end
  fn browser_chunk_part(partition : Int, words : NativeI32Arr, count : Int) : Bool do
    -- Partition 3 holds smooth model instances (Strata.Quad.pack_instance0).
    if partition == 3 do browser_instance(words, count) else browser_part(words, count) end
    true
  end
  fn browser_model_set(index : Int, floats : NativeF32Arr, quads : Int) : Bool do browser_model_store(index, floats, quads) == 1 end
  fn browser_body_show(slot : Int, shown : Bool) : Unit do browser_body_shown(slot, if shown do 1 else 0 end) end
  fn browser_chunk_commit() : Bool do true end
  fn browser_chunk_free(slot : Int) : Unit do () end
  fn browser_headlight(x : Float, y : Float, z : Float, dx : Float, dz : Float, material : Int) : Bool do
    if browser_night() == 0 do false else
      browser_lamp(x, y, z, dx, dz, material)
      true
    end
  end
${adapted.join('\n').replaceAll(/Ur\.AppError\.stop\("[^"]+"\)/g, 'browser_failed()')}
${browserMesher()}

  -- The utility network over a utility map layer, as Ur.Scene.layer_tiles
  -- draws it: each parcel on the network gets its hub and arms, at the layer floor.
  fn utility_network(c : Ur.Sim.City, st : Ur.Sim.Stats, layer : Int, lot : Int, last : Int) : Unit do
    if lot >= last || lot >= S.count() || (!Ur.Layers.is_utility(layer) && layer != 29) do () else
      -- the wind layer's arrows, flat over each sampled parcel, where Ur.Scene.layer_tiles poses a turned one
      if layer == 29 do
        let tex = Ur.Layers.material(c, st, layer, lot)
        if tex >= 0 do
          let wind = S.local_wind(c, lot, S.hour_now(c))
          let x = lot % S.width() * 32
          let z = lot / S.width() * 32
          let mesh = Ur.Layers.wind_arrow(wind.heading, wind.speed, tex)
          browser_network(x, layer_floor(c, x, z) + 2, z, mesh.words, mesh.quads)
        else () end
      else if S.get(if layer == 2 do c.grid else c.pipes end, lot) > 0 do
        let tex = Ur.Layers.material(c, st, layer, lot)
        if tex >= 0 do
          let x = lot % S.width() * 32
          let z = lot / S.width() * 32
          let floor = layer_floor(c, x, z)
          let mesh = utility_mesh(c, lot, floor, layer, tex)
          browser_network(x, floor, z, mesh.words, mesh.quads)
        else () end
      else () end end
      utility_network(c, st, layer, lot + 1, last)
    end
  end

  fn scheduled_walkers(c : Ur.Sim.City, map : Ur.Citizens.WalkMap, roster : Ur.Citizens.Roster) : Unit do
    Ur.Citizens.each_walk(roster, fn (slot, person) ->
      if citizen_car_slot(slot) < citizen_chunk_slots() do
        citizen_vehicle(c, map, person, person.progress, citizen_walker_slot(slot), false)
      else () end)
  end

  fn palette() : Unit do
${emissive.map(([, id, r, g, b, strength]) => `    browser_emission(${id}, ${r}, ${g}, ${b}, ${strength})`).join('\n')}
  end

  fn textures(id : Int) : Unit do
    if id >= material_count() do () else
      let (r, g, b) = colour(id)
      -- Ur.Scene.palette's translucent materials: canal water, steam and the
      -- volcanic ash, whose tiles are soft puffs (sprites draw them blended).
      let steam = id - Ur.VolcanoRender.steam_material()
      let alpha = if id == canal_material() do 214 else if id >= 32 && id <= 34 do 122 - (id - 32) * 31
        else if steam >= 0 && steam < 3 do 142 - steam * 53 else 255 end end end
      let ash = id - Ur.VolcanoRender.ash_material()
      browser_texture(id, if ash >= 0 && ash < Ur.VolcanoRender.ash_materials() do Ur.VolcanoRender.ash_texture(ash)
        else pixels(NativeArray.make_u8(1024, alpha), id, 0, r, g, b) end)
      textures(id + 1)
    end
  end

  pfn browser_piece(ox : Int, oy : Int, oz : Int, x : Int, y : Int, z : Int, w : Int, h : Int, d : Int, tex : Int) : Unit do
    -- Same six faces and order as Ur.SceneMesh.box.
    let material = Q.pack1(tex, 255, tex + 1)
    browser_quad(ox, oy, oz, Q.pack0(x, y + h - 1, z, w, d, 0), material)
    browser_quad(ox, oy, oz, Q.pack0(x, y, z, w, d, 1), material)
    browser_quad(ox, oy, oz, Q.pack0(x + w - 1, y, z, d, h, 2), material)
    browser_quad(ox, oy, oz, Q.pack0(x, y, z, d, h, 3), material)
    browser_quad(ox, oy, oz, Q.pack0(x, y, z + d - 1, w, h, 4), material)
    browser_quad(ox, oy, oz, Q.pack0(x, y, z, w, h, 5), material)
  end

${browserPieces()}

  fn layers(c : Ur.Sim.City, i : Int, x : Int, z : Int, hs : NativeIntArr, peak : Int, parts : List(Ur.Architecture.Piece), probe : FloodProbe, layer : Int, every : Bool) : Unit do
    if layer >= 6 do () else
      let y = layer * 32
      let flood = probe.high >= y && probe.low < y + 32
      let level = S.canal_level(c, i)
      -- a lock draws the upper level past its high gates, which may lie in the next layer up
      let upper = if S.get(c.canals, i) == 2 do S.canal_lock_upper(c, i) else level end
      let channel = S.canal_water(c, i) && ((level > 0 && level >= y && level < y + 32) || (upper > 0 && upper >= y && upper < y + 32))
      if peak > y || occupied(parts, y) || flood || channel do
        if layer < 4 do browser_volume_begin(x, y, z, hs) else () end
        let volcanic = S.volcanic_highland(c, x / 32, z / 32)
        let terrain = surface(c, empty(), hs, x, z, volcanic, y, 0)
        browser_mesh(x, y, z, terrain.words, terrain.quads)
        pieces(parts, x, y, z, false, false, every)
        if every do browser_flush_lamps(x, y, z) else () end
        if flood || channel do
          let water = parcel_water(c, i, hs, probe, S.canal_water(c, i), y, 0, { words: NativeArray.make_i32(128, 0), quads: 0 })
          browser_water(x, y, z, water.words, water.quads)
        else () end
      else () end
      layers(c, i, x, z, hs, peak, parts, probe, layer + 1, every)
    end
  end

  fn overpass(c : Ur.Sim.City, lot : Int) : Unit do
    -- A drawbridge's leaves move, so the frame draws them (drawbridges); a
    -- leaf past drawbridge_capacity() has no body and draws here as a still deck.
    if S.movable_leaf(c, lot) && drawbridge_posed(c, lot) do () else
    match bridge_deck(c, lot, S.bridge_opening(c, lot)) do
      None -> ()
      Some(deck) ->
        let slot = lot * 4 + 3
        let source = S.grade_source(c, lot)
        -- A smooth deck is drawn with the arches; only its shadow is posed here.
        let smooth = S.smooth_deck(c, source, S.grade_peer(c, source))
        let blank = NativeArray.make_u8(deck.cells * deck.width * 4, 0)
        browser_begin(slot, 0, 0, 0, 1)
        let shadow = if smooth do underside_shadow(blank, deck.cells, deck.width, 0) else
          let m = deck_mesh(deck, S.bridge_style(c, source) == 2)
          browser_part(m.words, m.quads)
          deck_shadow(blank, deck.cells, deck.width, 0)
        end
        browser_deck(slot, shadow, deck.cells, 4, deck.width)
        browser_voxel(slot, deck.scale *. 0.25)
        let (qx, qy, qz, qw) = deck_rotation(deck)
        let y = if smooth do deck.y -. 1.0 else deck.y end
        browser_pose(slot, deck.x *. 0.25, y *. 0.25, deck.z *. 0.25, qx, qy, qz, qw)
    end
    end
  end

  -- A drawbridge leaf's body: past the locks, below POSE_LIMIT (40 leaves, 20 bridges).
  fn drawbridge_slot(k : Int) : Int do 17600 + k end
  fn drawbridge_capacity() : Int do 40 end

  -- True for a leaf among the first drawbridge_capacity(), which drawbridges poses.
  fn drawbridge_posed(c : Ur.Sim.City, lot : Int) : Bool do
    List.length(List.filter(List.range(0, lot), fn other -> S.movable_leaf(c, other))) < drawbridge_capacity()
  end

  -- The parcels holding a drawbridge's leaves, at most drawbridge_capacity().
  fn drawbridge_leaves(c : Ur.Sim.City) : List(Int) do
    List.take(List.filter(List.range(0, S.count()), fn lot -> S.movable_leaf(c, lot)), drawbridge_capacity())
  end

  -- Ur.Scene.movable_bridges for the browser's one-frame bodies: every leaf is
  -- meshed and posed each frame at the angle its lift has reached (Ur.Lift.step),
  -- so the deck rises while a boat waits and lowers after it. A leaf casts no
  -- deck shadow.
  fn drawbridges(c : Ur.Sim.City, leaves : List(Int), k : Int) : Unit do
    match leaves do
      Nil -> ()
      Cons(lot, rest) ->
        match bridge_deck(c, lot, S.bridge_opening(c, lot)) do
          None -> ()
          Some(deck) ->
            let slot = drawbridge_slot(k)
            browser_begin(slot, 0, 0, 0, 1)
            let m = deck_mesh(deck, false)
            browser_part(m.words, m.quads)
            browser_voxel(slot, deck.scale *. 0.25)
            let (qx, qy, qz, qw) = deck_rotation(deck)
            browser_pose(slot, deck.x *. 0.25, deck.y *. 0.25, deck.z *. 0.25, qx, qy, qz, qw)
        end
        drawbridges(c, rest, k + 1)
    end
  end

  fn relight(c : Ur.Sim.City, power : Ur.Sim.UtilityDelivery, controls : NativeIntArr, before : Int, after : Int, before_tick : Int, after_tick : Int, window_lamps_changed : Bool, lot : Int) : Unit do
    if !S.valid(lot) do () else
      let old = lighting_on(c, lot, { hour: before, electric: power })
      let now = lighting_on(c, lot, { hour: after, electric: power })
      let signal_changed = before_tick != after_tick && S.get(controls, lot) == 2 &&
        (S.signal_green(lot, 0, before_tick) != S.signal_green(lot, 0, after_tick) ||
         S.signal_green(lot, 2, before_tick) != S.signal_green(lot, 2, after_tick))
      if old != now || signal_changed || (window_lamps_changed && now % 4 != 0) do browser_changed_lot(lot) else () end
      relight(c, power, controls, before, after, before_tick, after_tick, window_lamps_changed, lot + 1)
    end
  end

  -- The parcel fields Ur.Landscape.ground_height reads.
  pfn ground_edited(a : Ur.Sim.City, b : Ur.Sim.City, i : Int) : Bool do
    S.get(a.heights, i) != S.get(b.heights, i) || S.get(a.grades, i) != S.get(b.grades, i) ||
      S.get(a.roads, i) != S.get(b.roads, i) || S.get(a.road_shapes, i) != S.get(b.road_shapes, i) ||
      S.get(a.buildings, i) != S.get(b.buildings, i) || S.get(a.construction, i) != S.get(b.construction, i) ||
      S.get(a.plants, i) != S.get(b.plants, i) || S.get(a.parks, i) != S.get(b.parks, i) ||
      S.get(a.quays, i) != S.get(b.quays, i) || S.get(a.canals, i) != S.get(b.canals, i) ||
      S.get(a.transit, i) != S.get(b.transit, i) || S.get(a.stops, i) != S.get(b.stops, i) ||
      S.campus_root(a, i) != S.campus_root(b, i) || S.building_offline(a, i) != S.building_offline(b, i)
  end
  pfn shore_moved_at(a : Ur.Sim.City, b : Ur.Sim.City, i : Int) : Bool do
    S.canal_water(a, i) != S.canal_water(b, i) || S.canal_approach_mask(a, i) != S.canal_approach_mask(b, i) ||
      ((low_or_shore(a, i, 0) || low_or_shore(b, i, 0)) && cells_wet_differ(a, b, i, 0))
  end
  -- An edit reaches the ground of the parcels around it too.
  pfn shore_moved_near(a : Ur.Sim.City, b : Ur.Sim.City, i : Int, k : Int) : Bool do
    if k >= 9 do false else
      let x = i % S.width() + k % 3 - 1
      let z = i / S.width() + k / 3 - 1
      (x >= 0 && z >= 0 && x < S.width() && z < S.depth() && shore_moved_at(a, b, S.index(x, z))) ||
        shore_moved_near(a, b, i, k + 1)
    end
  end
  pfn shore_moved(a : Ur.Sim.City, b : Ur.Sim.City, i : Int) : Bool do
    if i >= S.count() do false
    else if ground_edited(a, b, i) && shore_moved_near(a, b, i, 0) do true
    else shore_moved(a, b, i + 1) end end
  end
  -- Ur.Ocean.floor_differs, comparing the shore only where the ground was edited.
  fn coast_changed(a : Ur.Sim.City, b : Ur.Sim.City) : Bool do
    a.sea_features != b.sea_features || a.world_seed != b.world_seed || a.founding_map != b.founding_map ||
      !same_ints(a.sand_changes, b.sand_changes, 0) || Ur.Ocean.seabed_touched(a, b) ||
      ((a.harbour != b.harbour || a.harbour_basin != b.harbour_basin || S.public_work_visuals_changed(a, b)) &&
        Ur.Ocean.coast_touched(a, b)) ||
      shore_moved(a, b, 0)
  end

  pfn browser_chunk_show(body : Int, shown : Bool) : Unit do browser_cloud_show(body, if shown do 1 else 0 end) end

  -- Ur.Scene.setup_clouds' mesh for one body.
  fn cloud_body(i : Int) : Unit do
    if i >= 0 && i < cloud_bodies() do
      let puffs = cloud_puffs(i)
      let t = cloud_type(i)
      let top = List.fold_left(puffs, 1, fn (h, p) -> if p.py + p.ry > h do p.py + p.ry else h end)
      let _ = cloud_mesh(cloud_grid(puffs), if top > 31 do 31 else top end, type_thin(t) + 16 * type_dark(t), 0,
        { words: NativeArray.make_i32(2, 0), quads: 0 })
      ()
    else () end
  end

  -- Ur.Scene.clouds and Strata.Weather.apply, without the volcano's ash: the
  -- clouds and their shadows, the rain cells active now and the sky drawn.
  fn weather_frame(w : Strata.Weather.Weather, phase : Float, offset : (Float, Float), peaks : List(Peak), c : Ur.Sim.City) : Unit do
    let hour = (phase -. Math.floor(phase /. S.day_seconds()) *. S.day_seconds()) *. 24.0 /. S.day_seconds()
    let local = !S.uniform_rain(c)
    let active = if local do List.filter(S.day_cells(c), fn cell -> hour >= cell.start && hour <= cell.stop) else Nil end
    let storms = List.filter(active, fn cell -> cell.level >= 4)
    let bands = List.filter(active, fn cell -> cell.level == 3)
    let air = if local do c.air else Ur.Air.empty() end
    let sky = Strata.Weather.now(w)
    let (blobs, count) = place_clouds(sky, hour, offset, peaks, storms, bands, air, 0, NativeArray.make_f32(64 * 4, 0.0), 0)
    browser_cloud_shadows(blobs, count, Strata.Weather.shadow_darkness(w))
    let (cells, active_count, baseline) = rain_cells_for(c, hour, active, local)
    browser_rain_cells(cells, active_count, baseline)
    browser_weather(sky.overcast, Strata.Weather.wet(w), Strata.Weather.flash(w), sky.rain, sky.wind_x, sky.wind_z, w.clock)
    browser_cloud_veil(Strata.Weather.veil(w))
  end

  -- Ur.SceneMesh.face, appended to the browser. Only the quad count advances,
  -- which is what caps a parcel's corals.
  pfn sea_face(m : Ur.SceneMesh.Mesh, x : Int, y : Int, z : Int, w : Int, h : Int, direction : Int, tex : Int) : Ur.SceneMesh.Mesh do
    browser_ocean_quad(Q.pack0(x, y, z, w, h, direction), Q.pack1(tex, 255, tex + 1))
    { m with quads: m.quads + 1 }
  end

${seaRiser}

${corals.join('\n')}

${shore.join('\n')}

  -- Ur.ReefRender.add's corals for a parcel already given its seabed.
  pfn add_corals(f : Ur.Ocean.Field, x : Int, z : Int) : Unit do
    if List.is_empty(f.corals) do () else
      let (grid, placed) = coral_spots(f, NativeArray.make_i32(32768, 0), x, z, int_div_euclid(x, 8) - 1, int_div_euclid(z, 8) - 1, 0)
      if placed == 0 do () else
        let _ = coral_faces({ words: NativeArray.make_i32(2, 0), quads: 0 }, grid, 0)
        ()
      end
    end
  end

  -- Ur.Scene.seabed_parcel, publishing to the browser's solid and water buffers.
  fn ocean_parcel(f : Ur.Ocean.Field, cell : Int) : Unit do
    let x = (cell % Ur.Ocean.padded_width() - Ur.Ocean.ring()) * 32
    let z = (cell / Ur.Ocean.padded_width() - Ur.Ocean.ring()) * 32
    let hs = seabed_heights(f, x, z, NativeArray.make_int(100, 0), 0)
    if any_water(hs, 0) do
      let ks = seabed_kinds(f, x, z, NativeArray.make_int(100, 0), 0)
      let none = { words: NativeArray.make_i32(2, 0), quads: 0 }
      browser_ocean_origin(x, -32, z)
      let _ = seabed(none, f, hs, ks, -32)
      add_corals(f, x, z)
      let _ = sea_surface(f, x, z, Ur.Ocean.canal_parcel(f, cell))
      browser_ocean_origin(x, 0, z)
      let _ = dry_sand(none, hs, 0)
      ()
    else () end
  end

  fn batch(c : Ur.Sim.City, power : Ur.Sim.UtilityDelivery, controls : NativeIntArr, hour : Int, tick : Int, i : Int, remaining : Int, side : Int, window_lamps : Bool) : Unit do
    if remaining <= 0 || !S.valid(i) do () else
      let x = i % S.width() * 32
      let z = i / S.width() * 32
      if section_cut(c, i % S.width(), i / S.width(), side) do
        browser_cut_lot(i)
        if tunnel_lot(c, i) do section_tunnel(c, i, i * 4, x, z)
        else
          let rock = face({ words: NativeArray.make_i32(2, 0), quads: 0 }, 0, 0, 0, 32, 32, 0, 13)
          browser_mesh(x, -34, z, rock.words, rock.quads)
        end
      else
        let hs = heights(c, x, z, NativeArray.make_int(100, 0), 0)
        let hs = if side > 0 do section_heights(c, x, z, hs, 0, side) else hs end
        let lighting = lighting_on(c, i, { hour: hour, electric: power })
        let parts = sign_parts(c, i, S.get(controls, i), tick, 0, L.structures(c, i, lighting))
        let probe = if S.get(c.heights, i) > 0 && (c.flood_active || S.rain_here(c, i) == 4) do
          flood_probe(c, i, fn lot -> S.surface_flood(c, lot), 0, empty_flood())
        else empty_flood() end
        layers(c, i, x, z, hs, high_ground(hs, 0, 0), parts, probe, 0, window_lamps && lighting % 4 != 0)
      end
      match Ur.BridgeMesh.arch(c, i) do
        Some(deck) ->
          browser_arch(x, deck.floor, z, Strata.Model.floats(deck.geometry), Strata.Model.count(deck.geometry))
          let source = S.grade_source(c, i)
          if S.canal_arch(c, source, S.grade_peer(c, source)) do () else overpass(c, i) end
        None ->
          let source = S.grade_source(c, i)
          if S.grade_kind(c, source) == 1 && S.grade_link(c, source, S.grade_peer(c, source)) do overpass(c, i) else () end
      end
      batch(c, power, controls, hour, tick, i + 1, remaining - 1, side, window_lamps)
    end
  end
end
`);
