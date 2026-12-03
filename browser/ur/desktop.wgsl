// Ur.Scene and Strata's desktop shaders supply the mesh format, sky and fog.
struct Quad { words: vec4u, origin: vec4i }
struct Pose { positionScale: vec4f, rotation: vec4f }
struct Lamp { position: vec4f, direction: vec4f }
struct View {
  map: vec4f, eye: vec4f,
  cameraX: vec4f, cameraY: vec4f, cameraZ: vec4f,
  priorX: vec4f, priorY: vec4f, priorZ: vec4f, history: vec4f,
}
struct Light { sun: vec4f, color: vec4f, fog: vec4f }
// The bridge's weather block (Strata's sv_set_weather, sv_set_rain,
// sv_set_rain_cells and sv_set_cloud_shadows).
struct Weather {
  sky: vec4f,   // overcast, wetness, lightning flash, rain
  fall: vec4f,  // the way rain falls, and its clock in seconds
  cloud: vec4f, // shadow blobs, how much of the sun one takes, the veil softening it
  rain: vec4f,  // rain cells, the rain everywhere, 1 when rain is local
  cells: array<vec4f, 16>,
  blobs: array<vec4f, 64>,
}
// The sea state Strata sets up each frame (sv_set_sea and sv_set_sea_map).
struct Sea {
  wind: vec4f,   // direction x, z, wave height in metres, whitecaps
  clock: vec4f,  // seconds, exposure grid width and depth, cell metres
  corner: vec4f, // exposure grid low corner x, z; 1 once the near sea is meshed
  waves: array<vec4f, 9>,
  amps: array<vec4f, 3>,
}
struct Lighting {
  skyRays: u32, reflections: u32, streetShadows: u32, carShadows: u32,
  buildingShadows: u32, reach: u32,
}
@group(0) @binding(0) var<storage, read> quads: array<Quad>;
@group(0) @binding(1) var<uniform> view: View;
@group(0) @binding(2) var atlas: texture_2d_array<f32>;
@group(0) @binding(3) var tileSampler: sampler;
@group(0) @binding(4) var<storage, read> poses: array<Pose>;
@group(0) @binding(5) var<uniform> light: Light;
@group(0) @binding(6) var shadowMap: texture_depth_2d;
@group(0) @binding(7) var shadowSampler: sampler_comparison;
@group(0) @binding(8) var<storage, read> lamps: array<Lamp>;
@group(0) @binding(9) var<storage, read> emission: array<vec4f>;
@group(0) @binding(10) var<storage, read> lampCells: array<vec2u>;
@group(0) @binding(11) var<storage, read> lampList: array<vec4f>;
@group(0) @binding(12) var filteredTiles: sampler;
@group(0) @binding(13) var<storage, read> solidVoxels: array<u32>;
@group(0) @binding(14) var<storage, read> deckVoxels: array<u32>;
@group(0) @binding(15) var priorSun: texture_2d<u32>;
@group(0) @binding(16) var planning: texture_2d<u32>;
@group(0) @binding(17) var<uniform> lighting: Lighting;
@group(0) @binding(18) var<storage, read> hitMaterials: array<u32>;
// Sky light at half resolution: colour and sample count packed in x and y, and
// in z the depth and face it was traced on.
@group(0) @binding(19) var priorSky: texture_2d<u32>;
@group(0) @binding(20) var selectedLayer: texture_2d<f32>;
@group(0) @binding(21) var<uniform> sea: Sea;
@group(0) @binding(22) var seaExposure: texture_2d<f32>;
@group(0) @binding(23) var<uniform> weather: Weather;

const normals = array(vec3f(0, 1, 0), vec3f(0, -1, 0), vec3f(1, 0, 0),
  vec3f(-1, 0, 0), vec3f(0, 0, 1), vec3f(0, 0, -1));

struct Surface { world: vec3f, normal: vec3f, uv: vec2f, material: u32 }
fn rotate(q: vec4f, p: vec3f) -> vec3f {
  let t = 2 * cross(q.xyz, p);
  return p + q.w * t + cross(q.xyz, t);
}

fn surface(v: u32, quad: Quad) -> Surface {
  let word = quad.words.x;
  let face = (word >> 25u) & 7u;
  let reverse = face == 0u || face == 2u || face == 5u;
  let corner = select(array(0u, 1u, 2u, 2u, 1u, 3u)[v],
    array(0u, 2u, 1u, 2u, 3u, 1u)[v], reverse);
  let h = f32(1u + ((word >> 20u) & 31u));
  let u = f32((corner & 1u) * (1u + ((word >> 15u) & 31u)));
  let t = f32(corner >> 1u) * h;
  let bits = (quad.words.y >> 16u) & 255u;
  let dipBits = select(bits, bits >> (2u * corner), face == 0u);
  let dip = select(0, f32(dipBits & 3u) / 8, word >> 31u != 0u);
  let drop = f32((word >> 28u) & 7u) / 8 + dip;
  let up = select(0, t - drop, corner >= 2u);
  let xyz = vec3f(f32(word & 31u), f32((word >> 5u) & 31u), f32((word >> 10u) & 31u));
  var local: vec3f;
  switch face {
    case 0u: { local = xyz + vec3f(u, 1 - drop, t); }
    case 1u: { local = xyz + vec3f(u, 0, t); }
    case 2u: { local = xyz + vec3f(1, up, u); }
    case 3u: { local = xyz + vec3f(0, up, u); }
    case 4u: { local = xyz + vec3f(u, up, 1); }
    default: { local = xyz + vec3f(u, up, 0); }
  }
  var normal = normals[face];
  var world = (local + vec3f(quad.origin.xyz)) * 0.25;
  if quad.words.w != 0u {
    let body = poses[quad.words.w];
    world = body.positionScale.xyz + rotate(body.rotation, local * body.positionScale.w);
    normal = rotate(body.rotation, normal);
  }
  return Surface(world, normal, vec2f(u, select(h - up, t, face < 2u)),
    quad.words.y & 65535u);
}

fn sunClip(world: vec3f) -> vec3f {
  let sun = light.sun.xyz;
  let right = normalize(cross(vec3f(0, 1, 0), sun));
  let up = cross(sun, right);
  let delta = world - vec3f(view.map.x * 4, 16, view.map.y * 4);
  return vec3f(dot(right, delta) / 320, dot(up, delta) / 320, 0.5 - dot(sun, delta) / 640);
}

@vertex fn shadowVertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(sunClip(surface(v, quads[i]).world), 1);
}

// The bridge marks seabed quads with their own slot; they keep light history
// under a surface ID no face uses.
const seabedSlot = 20000;
const seabed = 7u;

// The tunnel cutaway opens the seabed over the parcels it cuts.
fn cutAway(world: vec3f, normal: vec3f, surfaceId: u32) -> bool {
  return surfaceId == seabed && (parcelMarks(world - normal * 0.01) & 8u) != 0u;
}

struct Vertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) material: u32,
  @location(2) normal: vec3f,
  @location(4) world: vec3f,
  @location(5) @interpolate(flat) surfaceId: u32,
  @location(6) @interpolate(flat) ghost: u32,
}
// A planned road or canal's ghost: quads whose origin slot is ghostSlot draw tinted blue in place of the parcels
// they replace, whose present static geometry (marked 128 in the parcel marks) is hidden meanwhile.
const ghostSlot = 30000;
const ghostTint = vec3f(0.35, 0.6, 1.0);
fn ghostHidden(v: Vertex) -> bool {
  return v.ghost == 0u && v.surfaceId != 0u && (parcelMarks(v.world - v.normal * 0.01) & 128u) != 0u;
}
fn ghostColor(v: Vertex, color: vec4f) -> vec4f { return select(color, vec4f(mix(color.rgb, ghostTint, 0.45), 1), v.ghost == 1u); }
fn project(position: vec3f) -> vec4f {
  let world = vec4f(position, 1);
  return vec4f(dot(view.cameraX, world), dot(view.cameraY, world), dot(view.cameraZ, world), 1);
}

@vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Vertex {
  let quad = quads[i];
  let s = surface(v, quad);
  let face = ((quad.words.x >> 25) & 7u) + 1;
  let surfaceId = select(face, 0u, quad.origin.w >= 10601);
  let ghost = select(0u, 1u, quad.origin.w == ghostSlot);
  // lift the ghost a hair over the ground it copies, so it wins the depth test
  let lifted = s.world + vec3f(0, f32(ghost) * 0.03, 0);
  return Vertex(project(lifted), s.uv, s.material, s.normal, lifted,
    select(surfaceId, seabed, quad.origin.w == seabedSlot), ghost);
}

// Canal arches are Strata models: free triangles in metres.
@vertex fn modelVertex(@location(0) position: vec3f, @location(1) normal: vec3f,
  @location(2) uv: vec2f, @location(3) material: f32) -> Vertex {
  return Vertex(project(position), uv, u32(material), normal, position, 0u, 0u);
}

fn skyBase(d: vec3f) -> vec3f {
  let sun = light.sun.xyz;
  let day = smoothstep(-0.15, 0.25, sun.y);
  let low = 1 - smoothstep(0, 0.45, sun.y);
  var zenith = mix(vec3f(0.004, 0.006, 0.02), vec3f(0.10, 0.24, 0.62), day);
  var horizon = mix(vec3f(0.01, 0.015, 0.03), vec3f(0.46, 0.62, 0.84), day);
  horizon = mix(horizon, vec3f(0.62, 0.40, 0.26) * day, low * 0.55);
  zenith = mix(zenith, zenith * vec3f(0.55, 0.60, 0.85), low);
  let toward = max(dot(d, sun), 0);
  let clear = 1 - weather.sky.x;
  let color = mix(zenith, horizon, pow(1 - max(d.y, 0), 4)) +
    vec3f(1, 0.42, 0.12) * low * day * pow(toward, 5) * 0.7 * clear +
    light.color.rgb * 0.04 * pow(toward, 96) * clear;
  return weatherSky(color, d, day, low);
}

fn skyColor(d: vec3f) -> vec3f {
  return skyBase(d) + light.color.rgb * 12 * (1 - weather.sky.x) *
    smoothstep(0.99975, 0.99990, dot(d, light.sun.xyz));
}

fn skyFlat(n: vec3f) -> vec3f {
  let above = 0.5 * (skyBase(vec3f(0, 1, 0)) + skyBase(normalize(vec3f(n.x + 0.0001, 0.25, n.z))));
  return above * (0.25 + 0.35 * (0.5 + 0.5 * n.y));
}

fn headlight(world: vec3f, n: vec3f) -> vec3f {
  var color = vec3f(0);
  let reach2 = f32(lighting.reach * lighting.reach);
  for (var i = 0u; i < u32(light.fog.z); i++) {
    let lamp = lamps[i];
    // The desktop lamp attenuation uses quarter-metre voxels.
    let toLamp = (lamp.position.xyz - world) * 4;
    let distance2 = dot(toLamp, toLamp);
    let facing = dot(n, toLamp);
    if distance2 < reach2 && facing > 0 {
      let invDistance = inverseSqrt(max(distance2, 0.25));
      let aim = vec3f(lamp.direction.x * 0.97, -0.24, lamp.direction.z * 0.97);
      let beam = lamp.position.w == 0;
      let cone = select(1.0, smoothstep(0.70, 0.94, dot(aim, -toLamp) * invDistance), beam);
      if cone > 0 && (lighting.carShadows == 0u || lampVisible(world, n, toLamp, distance2)) {
        let falloff = (1 - smoothstep(0.25 * reach2, reach2, distance2)) * select(48.0, 140.0, beam) / (distance2 + 16);
        color += emission[u32(lamp.direction.w)].rgb * facing * invDistance * falloff * cone;
      }
    }
  }
  return color;
}

fn standingLight(world: vec3f, n: vec3f) -> vec3f {
  let lot = vec2i(floor(world.xz / 8));
  let size = vec2i(view.map.xy);
  if any(lot < vec2i(0)) || any(lot >= size) { return vec3f(0); }
  let range = lampCells[lot.x + lot.y * size.x];
  var color = vec3f(0);
  let reach2 = f32(lighting.reach * lighting.reach);
  for (var i = range.x; i < range.x + range.y; i++) {
    let lamp = lampList[i];
    let toLamp = (lamp.xyz - world) * 4;
    let distance2 = dot(toLamp, toLamp);
    let facing = dot(n, toLamp);
    if distance2 < reach2 && facing > 0 {
      let material = u32(lamp.w);
      let shadow = (lighting.streetShadows != 0u && material == 28u) ||
        (lighting.buildingShadows != 0u && (material == 26u || material == 27u));
      if !shadow || lampVisible(world, n, toLamp, distance2) {
        let falloff = (1 - smoothstep(0.25 * reach2, reach2, distance2)) * 140 / (distance2 + 16);
        color += emission[material].rgb * facing * inverseSqrt(max(distance2, 0.25)) * falloff;
      }
    }
  }
  return color;
}

fn noZero(direction: vec3f) -> vec3f {
  return select(direction, vec3f(1e-6), abs(direction) < vec3f(1e-6));
}

fn boxExit(origin: vec3f, inv: vec3f, low: vec3f, size: vec3f) -> f32 {
  let t = (select(low, low + size, inv >= vec3f(0)) - origin) * inv;
  return min(t.x, min(t.y, t.z));
}

fn hitFace(origin: vec3f, inv: vec3f, voxel: vec3i) -> u32 {
  let low = vec3f(voxel);
  let entry = (select(low + 1, low, inv >= vec3f(0)) - origin) * inv;
  if entry.x >= max(entry.y, entry.z) { return select(2u, 3u, inv.x > 0); }
  if entry.y >= entry.z { return select(0u, 1u, inv.y > 0); }
  return select(4u, 5u, inv.z > 0);
}

struct RayHit { distance: f32, face: u32, voxel: vec3i, normal: vec3f, deck: bool }
const missed = RayHit(-1, 0u, vec3i(0), vec3f(0), false);

// Walk the desktop deck bitfield in its own voxel coordinates. As on
// desktop, ignore the first contact when starting on the body's surface.
fn traceDeck(base: u32, origin: vec3f, direction: vec3f, reach: f32) -> RayHit {
  let body = poses[deckVoxels[base]];
  let scale = body.positionScale.w;
  let inverse = vec4f(-body.rotation.xyz, body.rotation.w);
  let o = rotate(inverse, origin * 0.25 - body.positionScale.xyz) / scale;
  let d = noZero(rotate(inverse, direction));
  let inv = 1 / d;
  let dims = vec3i(i32(deckVoxels[base + 1]), i32(deckVoxels[base + 2]), i32(deckVoxels[base + 3]));
  let a = -o * inv;
  let b = (vec3f(dims) - o) * inv;
  let lo = min(a, b);
  let hi = max(a, b);
  var t = max(0, max(lo.x, max(lo.y, lo.z)));
  let end = min(reach * 0.25 / scale, min(hi.x, min(hi.y, hi.z)));
  if t >= end { return missed; }
  var v = clamp(vec3i(floor(o + d * (t + 0.0001))), vec3i(0), dims - 1);
  let step = vec3i(sign(d));
  let jump = abs(inv);
  var next = (vec3f(v) + max(vec3f(step), vec3f(0)) - o) * inv;
  for (var i = 0; i < 72; i++) {
    if t > end || any(v < vec3i(0)) || any(v >= dims) { break; }
    let row = deckVoxels[base + 4 + u32(v.z * 4 + v.y)];
    if t > 0.05 && (row & (1u << u32(v.x))) != 0 {
      let face = hitFace(o, inv, v);
      return RayHit(t * scale * 4, face, v, rotate(body.rotation, normals[face]), true);
    }
    if next.x < next.y && next.x < next.z {
      v.x += step.x; t = next.x; next.x += jump.x;
    } else if next.y < next.z {
      v.y += step.y; t = next.y; next.y += jump.y;
    } else {
      v.z += step.z; t = next.z; next.z += jump.z;
    }
  }
  return missed;
}

// Ur uses opaque light classes for terrain and buildings. Empty 32-voxel
// layers and 8³ blocks can be crossed without walking their voxels.
fn traceVoxels(origin: vec3f, direction: vec3f, reach: f32, steps: u32) -> RayHit {
  let d = noZero(direction);
  let inv = 1 / d;
  let size = vec2i(view.map.xy);
  var t = 0.0;
  var lastCell = -1;
  var base = 0u;
  var deck = missed;
  var end = reach;
  for (var step = 0u; step < steps; step++) {
    if t >= end { break; }
    let p = origin + d * t;
    let voxel = vec3i(floor(p));
    let chunk = voxel >> vec3u(5);
    if any(chunk.xz < vec2i(0)) || any(chunk.xz >= size) || chunk.y < 0 || chunk.y >= 4 { break; }
    let cell = (chunk.z * size.x + chunk.x) * 4 + chunk.y;
    if cell != lastCell {
      lastCell = cell;
      base = u32(cell) * 1092;
      // Desktop light rays stop when leaving the uploaded chunk volume.
      if solidVoxels[base + 1] == 0 { break; }
      let start = deckVoxels[u32(cell) * 2];
      let length = deckVoxels[u32(cell) * 2 + 1];
      for (var i = 0u; i < length; i++) {
        let hit = traceDeck(deckVoxels[start + i], origin, d, end);
        if hit.distance >= 0 {
          deck = hit;
          end = hit.distance;
        }
      }
    }
    let local = voxel & vec3i(31);
    let top = i32(solidVoxels[base]);
    var edge = vec3f(voxel);
    var span = vec3f(1);
    if top == 0 || (d.y >= 0 && local.y >= top) {
      edge = vec3f(chunk * 32);
      span = vec3f(32);
    } else {
      let group = (local.y / 8) * 16 + (local.z / 8) * 4 + local.x / 8;
      let top8 = i32(solidVoxels[base + 4 + u32(group)]);
      if top8 == 0 || (d.y >= 0 && (local.y & 7) >= top8) {
        edge = vec3f(voxel & vec3i(~7));
        span = vec3f(8);
      } else {
        let column = solidVoxels[base + 68 + u32(local.z * 32 + local.x)];
        if (column & (1u << u32(local.y))) != 0 {
          let face = hitFace(origin, inv, voxel);
          return RayHit(t, face, voxel, normals[face], false);
        }
        if d.y > 0 {
          let higher = column & (0xffffffffu << u32(local.y));
          // In this column we can cross directly to the next solid voxel
          // or the chunk ceiling. The x/z exits still bound the step.
          let nextY = select(32, i32(firstTrailingBit(higher)), higher != 0);
          span.y = f32(nextY - local.y);
        }
      }
    }
    t = max(boxExit(origin, inv, edge, span), t) + 0.001;
  }
  return deck;
}

fn lampVisible(world: vec3f, n: vec3f, toLamp: vec3f, distance2: f32) -> bool {
  let distance = sqrt(distance2);
  // The light's own fixture never shadows it. Stop 2.5 voxels short.
  if distance <= 2.6 { return true; }
  return traceVoxels(world * 4 + n * 0.02, toLamp / distance, distance - 2.5, 96u).distance < 0;
}

fn rasterVisibility(world: vec3f, normal: vec3f) -> f32 {
  let sunAt = sunClip(world + normal * 0.12);
  let uv = sunAt.xy * vec2f(0.5, -0.5) + 0.5;
  return textureSampleCompareLevel(shadowMap, shadowSampler, uv, sunAt.z);
}

// The desktop hash gives each ray an independent pair of samples.
fn rand2(pixel: vec2u, frame: u32, salt: u32) -> vec2f {
  var h = pixel.x * 1973u + pixel.y * 9277u + frame * 26699u + salt * 7919u;
  h = (h ^ (h >> 16)) * 0x7feb352du;
  h = (h ^ (h >> 15)) * 0x846ca68bu;
  h ^= h >> 16;
  var k = h * 0x9e3779b9u + 0x85ebca6bu;
  k = (k ^ (k >> 16)) * 0x7feb352du;
  k ^= k >> 15;
  return vec2f(f32(h & 65535u), f32(k & 65535u)) / 65536;
}

fn sunToward(pixel: vec2u, frame: u32) -> vec3f {
  let sample = rand2(pixel, frame, 0u);
  let sun = light.sun.xyz;
  let basis = select(vec3f(1, 0, 0), vec3f(0, 1, 0), abs(sun.y) < 0.9);
  let a = normalize(cross(sun, basis));
  let b = cross(sun, a);
  let radius = sqrt(sample.x) * 0.02;
  let angle = sample.y * 6.2831853;
  return normalize(sun + (a * cos(angle) + b * sin(angle)) * radius);
}

// Where [v] sat in the last frame's buffers, in pixels and depth.
struct Prior { pixel: vec2f, depth: f32 }
fn priorPlace(position: vec3f, world: vec3f, size: vec2f) -> Prior {
  if view.history.z != 0 { return Prior(position.xy, position.z); }
  let at = vec4f(world, 1);
  let clip = vec2f(dot(view.priorX, at), dot(view.priorY, at));
  return Prior((clip * vec2f(0.5, -0.5) + 0.5) * size, dot(view.priorZ, at));
}

fn previousSun(v: Vertex) -> vec2f {
  if view.history.x == 0 || v.surfaceId == 0u { return vec2f(0); }
  let size = vec2f(textureDimensions(priorSun));
  let prior = priorPlace(v.position.xyz, v.world, size);
  let texel = vec2i(floor(prior.pixel));
  if any(texel < vec2i(0)) || any(texel >= vec2i(size)) { return vec2f(0); }
  let previous = textureLoad(priorSun, texel, 0).x;
  let previousDepth = f32((previous >> 17) & 4095u) / 4095;
  if abs(previousDepth - prior.depth) >= 0.00045 || (previous >> 29) != v.surfaceId { return vec2f(0); }
  return vec2f(f32(previous & 1023u) / 1023, f32((previous >> 10) & 127u));
}

fn packSky(sky: vec4f, depth: f32, face: u32) -> vec4u {
  return vec4u(pack2x16float(sky.rg), pack2x16float(sky.ba), u32(round(depth * 65535)) | (face << 16), 0u);
}

fn unpackSky(packed: vec4u) -> vec4f {
  return vec4f(unpack2x16float(packed.x), unpack2x16float(packed.y));
}

// The traced sky light round [v], from the half-resolution points on its face.
// Point (i, j) was traced at pixel (2i, 2j). A face too thin to hold a point at
// its own depth takes the flat sky.
fn skyAmbient(v: Vertex, n: vec3f) -> vec3f {
  if lighting.skyRays == 0u || v.surfaceId < 1u || v.surfaceId > 6u { return skyFlat(n); }
  let prior = priorPlace(v.position.xyz, v.world, vec2f(textureDimensions(priorSun)));
  let at = (prior.pixel - 0.5) * 0.5;
  let low = vec2i(floor(at));
  let part = at - vec2f(low);
  let size = vec2i(textureDimensions(priorSky));
  var near = vec4f(0);
  var far = vec4f(0);
  for (var i = 0; i < 4; i++) {
    let step = vec2i(i & 1, i >> 1);
    let texel = clamp(low + step, vec2i(0), size - 1);
    let packed = textureLoad(priorSky, texel, 0);
    if (packed.z >> 16) != v.surfaceId { continue; }
    let share = select(1 - part, part, step == vec2i(1));
    let weight = share.x * share.y + 0.001;
    let apart = abs(f32(packed.z & 65535u) / 65535 - prior.depth);
    let colour = vec4f(unpackSky(packed).rgb, 1) * weight;
    if apart < 0.0006 { near += colour; }
    if apart < 0.003 { far += colour; }
  }
  if near.a > 0 { return near.rgb / near.a; }
  if far.a > 0 { return far.rgb / far.a; }
  return skyFlat(n);
}

fn traceThisFrame(pixel: vec2u, frame: u32) -> bool {
  let tile = pixel >> vec2u(3);
  let side = max(1u, u32(view.history.w));
  let mask = side - 1u;
  return ((tile.x & mask) + side * (tile.y & mask)) == (frame & (side * side - 1u));
}

fn sunlight(v: Vertex, normal: vec3f, old: vec2f, selected: bool) -> vec2f {
  if dot(normal, light.sun.xyz) <= 0 || light.color.r <= 0 { return vec2f(0); }
  if old.y > 0 && !selected { return old; }
  let origin = v.world * 4 + normal * 0.02;
  let direction = sunToward(vec2u(v.position.xy), u32(view.map.w));
  let visible = select(1.0, 0.0, traceVoxels(origin, direction, 384, 160u).distance >= 0);
  let kept = min(old.y, view.history.y);
  return vec2f(mix(old.x, visible, 1 / (kept + 1)), kept + 1);
}

fn hitMaterial(hit: RayHit) -> u32 {
  // Raised deck shadows use the Ur.Scene road shape.
  if hit.deck { return 4u; }
  let chunk = hit.voxel >> vec3u(5);
  let cell = u32((chunk.z * i32(view.map.x) + chunk.x) * 4 + chunk.y);
  let local = vec3u(hit.voxel & vec3i(31));
  let voxel = (local.y << 10) | (local.z << 5) | local.x;
  let key = (voxel << 3) | hit.face;
  let first = hitMaterials[cell * 2];
  let end = first + hitMaterials[cell * 2 + 1];
  var low = first;
  var high = end;
  // Use the first material after the key, so overlaps use the last material
  // in the sorted entries for their face.
  while low < high {
    let middle = (low + high) / 2u;
    if (hitMaterials[middle] >> 8) <= key { low = middle + 1u; }
    else { high = middle; }
  }
  if low > first {
    let entry = hitMaterials[low - 1u];
    if (entry >> 11) == voxel { return entry & 255u; }
  }
  if low < end {
    let entry = hitMaterials[low];
    if (entry >> 11) == voxel { return entry & 255u; }
  }
  // A renderer-only face can be absent on the coarse shadow shape's surface.
  return 8u;
}

fn hitAlbedo(material: u32) -> vec3f {
  return textureSampleLevel(atlas, filteredTiles, vec2f(0.5), i32(material), 4).rgb;
}

// One sample of the sky light reaching [origin] (voxels) on a face with normal [n].
fn gatherSky(origin: vec3f, n: vec3f, pixel: vec2u) -> vec3f {
  let up = select(vec3f(1, 0, 0), vec3f(0, 1, 0), abs(n.y) < 0.9);
  let a = normalize(cross(n, up));
  let b = cross(n, a);
  let frame = u32(view.map.w);
  var gathered = vec3f(0);
  for (var i = 0u; i < lighting.skyRays; i++) {
    let r = rand2(pixel, frame, 1u + i);
    let radius = sqrt(r.x);
    let angle = r.y * 6.2831853;
    let direction = a * (radius * cos(angle)) + b * (radius * sin(angle)) + n * sqrt(1 - r.x);
    let hit = traceVoxels(origin, direction, 48, 40u);
    if hit.distance < 0 { gathered += skyBase(direction); }
    else {
      // Like the desktop sky pass, shade one diffuse bounce and gather
      // emission from the direct lamps separately.
      let direct = light.color.rgb * max(dot(hit.normal, light.sun.xyz), 0) * 0.5;
      gathered += hitAlbedo(hitMaterial(hit)) * (direct + skyFlat(hit.normal));
    }
  }
  return gathered / f32(lighting.skyRays);
}

@group(0) @binding(24) var sceneDepth: texture_depth_2d;
@group(0) @binding(25) var skyOut: texture_storage_2d<rgba32uint, write>;

// The world point at [depth] under pixel centre [pixel]: the camera is
// orthographic, so its three clip rows invert directly.
fn worldAt(pixel: vec2f, depth: f32, size: vec2f) -> vec3f {
  let clip = vec3f(pixel.x / size.x * 2 - 1, 1 - pixel.y / size.y * 2, depth) -
    vec3f(view.cameraX.w, view.cameraY.w, view.cameraZ.w);
  let x = view.cameraX.xyz;
  let y = view.cameraY.xyz;
  let z = view.cameraZ.xyz;
  return (cross(y, z) * clip.x + cross(z, x) * clip.y + cross(x, y) * clip.z) / dot(x, cross(y, z));
}

// Trace the sky at every other pixel of the frame in priorSun and sceneDepth,
// adding to what the last frame found at the same place.
@compute @workgroup_size(8, 8) fn skyTrace(@builtin(global_invocation_id) id: vec3u) {
  let half = textureDimensions(skyOut);
  if any(id.xy >= half) { return; }
  let size = textureDimensions(priorSun);
  let pixel = min(id.xy * 2u, size - 1u);
  let depth = textureLoad(sceneDepth, pixel, 0);
  let face = textureLoad(priorSun, pixel, 0).x >> 29;
  if depth >= 1 || face < 1u || face > 6u {
    textureStore(skyOut, id.xy, vec4u(0));
    return;
  }
  let centre = vec2f(pixel) + 0.5;
  let n = normals[face - 1u];
  let world = worldAt(centre, depth, vec2f(size));
  var old = vec4f(0);
  if view.history.x != 0 {
    let prior = priorPlace(vec3f(centre, depth), world, vec2f(size));
    let texel = vec2i(floor(prior.pixel * 0.5));
    if all(texel >= vec2i(0)) && all(texel < vec2i(half)) {
      let packed = textureLoad(priorSky, texel, 0);
      if (packed.z >> 16) == face && abs(f32(packed.z & 65535u) / 65535 - prior.depth) < 0.0006 {
        old = unpackSky(packed);
      }
    }
  }
  var sky = old;
  if old.w == 0 || traceThisFrame(id.xy, u32(view.map.w)) {
    let kept = min(old.w, view.history.y);
    sky = vec4f(mix(old.rgb, gatherSky(world * 4 + n * 0.05, n, id.xy), 1 / (kept + 1)), kept + 1);
  }
  textureStore(skyOut, id.xy, packSky(sky, depth, face));
}

fn surfaceRoughness(material: u32) -> f32 {
  return select(select(245.0, 116.0, material == 9u || material == 19u), 65.0, material == 3u) / 255;
}

fn sunHighlight(n: vec3f, towardEye: vec3f, roughness: f32, visibility: f32) -> vec3f {
  if dot(n, light.sun.xyz) <= 0 || visibility <= 0 { return vec3f(0); }
  let gloss = 1 - roughness;
  let h = normalize(light.sun.xyz + towardEye);
  let power = exp2(1 + 11 * gloss);
  return light.color.rgb * visibility * pow(max(dot(n, h), 0), power) * (0.25 + 6 * gloss * gloss * gloss) * gloss;
}

fn displayColor(c: vec3f) -> vec3f {
  let over = max(c - 0.6, vec3f(0));
  let mapped = min(c, vec3f(0.6)) + 0.4 * (1 - exp(-over / 0.4));
  return select(mapped * 12.92, 1.055 * pow(mapped, vec3f(1 / 2.4)) - 0.055, mapped > vec3f(0.0031308));
}

fn tile(uv: vec2f, material: u32) -> vec3f {
  let dx = dpdx(uv);
  let dy = dpdy(uv);
  let footprint = max(dot(dx, dx), dot(dy, dy)) * 256;
  // WebGPU requires all three filters to be linear for anisotropy. Retain
  // the desktop sampler's nearest magnification with a separate sampler.
  if footprint <= 1 {
    return textureSampleLevel(atlas, tileSampler, uv, i32(material), 0).rgb;
  }
  return textureSampleGrad(atlas, filteredTiles, uv, i32(material), dx, dy).rgb;
}

fn fogged(lit: vec3f, delta: vec3f) -> vec3f {
  let distance = length(delta);
  let fog = clamp((distance - light.fog.x) / max(light.fog.y - light.fog.x, 0.001), 0, 1);
  return mix(lit, skyBase(normalize(vec3f(delta.x, distance * 0.04, delta.z))), fog * fog);
}

fn mirrorShare(n: vec3f, towardEye: vec3f, headOn: f32) -> f32 {
  let grazing = 1 - clamp(dot(n, towardEye), 0, 1);
  return headOn + (1 - headOn) * pow(grazing, 5);
}

fn mirrorDirection(n: vec3f, towardEye: vec3f) -> vec3f {
  let direction = reflect(-towardEye, n);
  return normalize(direction + n * max(0.03 - dot(direction, n), 0));
}

fn reflected(world: vec3f, n: vec3f, direction: vec3f) -> vec3f {
  let origin = world * 4 + n * 0.02;
  let hit = traceVoxels(origin, direction, 400, 200u);
  if hit.distance < 0 { return skyColor(direction); }
  let at = origin + direction * hit.distance;
  let ndl = max(dot(hit.normal, light.sun.xyz), 0);
  var direct = vec3f(0);
  if ndl > 0 && traceVoxels(at + hit.normal * 0.02, light.sun.xyz, 384, 160u).distance < 0 {
    direct = light.color.rgb * ndl;
  }
  let material = hitMaterial(hit);
  let lit = hitAlbedo(material) * (direct + skyFlat(hit.normal)) + emission[material].rgb * 5;
  return fogged(lit, at * 0.25 - view.eye.xyz);
}

struct SkyVertex {
  @builtin(position) position: vec4f,
  @location(0) clip: vec2f,
}
@vertex fn skyVertex(@builtin(vertex_index) v: u32) -> SkyVertex {
  let clip = array(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3))[v];
  return SkyVertex(vec4f(clip, 1, 1), clip);
}

@fragment fn skyFragment(v: SkyVertex) -> @location(0) vec4f {
  let right = view.cameraX.xyz;
  let up = view.cameraY.xyz;
  let forward = view.cameraZ.xyz;
  let ray = right * v.clip.x / dot(right, right) + up * v.clip.y / dot(up, up) +
    forward / dot(forward, forward) + normalize(forward) * 0.1;
  return vec4f(displayColor(skyColor(normalize(ray))), 1);
}

fn parcelMarks(world: vec3f) -> u32 {
  let parcel = vec2i(floor(world.xz / 8));
  if any(parcel < vec2i(0)) || any(parcel >= vec2i(view.map.xy)) { return 0u; }
  return textureLoad(planning, parcel, 0).x;
}

fn tintPlan(base: vec3f, world: vec3f, marks: u32) -> vec3f {
  let lot = vec2i(floor(world.xz / 8));
  var color = base;
  if all(lot >= vec2i(0)) && all(lot < vec2i(view.map.xy)) {
    let layer = textureLoad(selectedLayer, lot, 0);
    color = mix(color, layer.rgb, layer.a);
  }
  if (marks & 64u) != 0u { color = mix(color, vec3f(0.35, 0.75, 0.71), 0.62); }
  if (marks & 32u) != 0u { color = mix(color, vec3f(0.83, 0.95, 0.88), 0.26); }
  if (marks & 16u) != 0u { color = mix(color, vec3f(0.96, 0.33, 0.12), 0.68); }
  let mark = marks & 7u;
  if mark == 1u { return mix(color, vec3f(0.27, 0.77, 0.66), 0.50); }
  if mark == 2u { return mix(color, vec3f(0.85, 0.44, 0.18), 0.48); }
  if mark == 3u { return mix(color, vec3f(0.92, 0.29, 0.20), 0.70); }
  if mark == 4u { return mix(color, vec3f(1.0, 0.80, 0.45), 0.55); }
  return color;
}

// Under cloud the sun's light comes from all over the sky: shadows soften and
// faces turned from it still get some.
struct SunLight { direct: vec3f, hard: f32 }
fn sunLight(world: vec3f, n: vec3f, visibility: f32) -> SunLight {
  let soft = 0.65 * weather.cloud.z;
  let clouded = cloudShadow(world);
  let term = max(dot(n, light.sun.xyz), 0) * visibility * (1 - soft) +
    soft * (0.45 + 0.55 * max(n.y, 0)) * mix(0.55, 1.0, visibility);
  return SunLight(light.color.rgb * term * clouded, visibility * (1 - soft) * clouded);
}

fn surfaceLight(v: Vertex, n: vec3f, albedo: vec3f, sun: SunLight, ambient: vec3f) -> vec3f {
  return albedo * (sun.direct + ambient + headlight(v.world, n) + standingLight(v.world, n) + emission[v.material].rgb * 5);
}

fn surfaceColor(v: Vertex, n: vec3f, albedo: vec3f, sunVisible: f32, lit: vec3f) -> vec4f {
  let delta = v.world - view.eye.xyz;
  let towardEye = normalize(-delta);
  let highlight = sunHighlight(n, towardEye, surfaceRoughness(v.material), sunVisible);
  let wet = weathered(lit + highlight, albedo, n, v.world, towardEye, sunVisible, v.surfaceId == 0u);
  let color = displayColor(fogged(wet, delta));
  return vec4f(select(color, tintPlan(color, v.world, parcelMarks(v.world)), v.surfaceId == 1u), 1);
}

@fragment fn rasterFragment(v: Vertex) -> @location(0) vec4f {
  if cutAway(v.world, v.normal, v.surfaceId) || ghostHidden(v) { discard; }
  let n = normalize(v.normal);
  let albedo = tile(v.uv, v.material);
  let sun = sunLight(v.world, n, rasterVisibility(v.world, n));
  return ghostColor(v, surfaceColor(v, n, albedo, sun.hard, surfaceLight(v, n, albedo, sun, skyFlat(n))));
}

struct LitFragment {
  @location(0) color: vec4f,
  @location(1) history: u32,
}
@fragment fn fragment(v: Vertex) -> LitFragment {
  if cutAway(v.world, v.normal, v.surfaceId) || ghostHidden(v) { discard; }
  let n = normalize(v.normal);
  var old = vec2f(0);
  if dot(n, light.sun.xyz) > 0 && light.color.r > 0 { old = previousSun(v); }
  let selected = traceThisFrame(vec2u(v.position.xy), u32(view.map.w));
  let history = sunlight(v, n, old, selected);
  let ambient = skyAmbient(v, n);
  let albedo = tile(v.uv, v.material);
  let sun = sunLight(v.world, n, history.x);
  var lit = surfaceLight(v, n, albedo, sun, ambient);
  if lighting.reflections != 0u && v.material == 44u {
    let towardEye = normalize(view.eye.xyz - v.world);
    let roughness = 28.0 / 255;
    let share = mirrorShare(n, towardEye, 0.12) * (1 - roughness);
    lit = mix(lit, reflected(v.world, n, mirrorDirection(n, towardEye)), share);
  }
  // 10 bits of visibility, 7 of sample count, 12 of depth and 3 of face ID.
  let packed = u32(round(history.x * 1023)) | (u32(history.y) << 10) |
    (u32(round(v.position.z * 4095)) << 17) | (v.surfaceId << 29);
  return LitFragment(ghostColor(v, surfaceColor(v, n, albedo, sun.hard, lit)), packed);
}

// Water, ported from Strata's water.frag. This pass blends in linear light
// through an sRGB view, as the desktop's swapchain does.
const voxel = 0.25;
const up = vec3f(0, 1, 0);
// The map's ring of parcels that carries its own sea (Ur.Ocean.ring), in metres.
const nearSea = 104.0;

struct WaterVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) data: u32,
  @location(3) @interpolate(flat) size: vec2f,
  @location(4) @interpolate(flat) shelter: u32,
}
@vertex fn waterVertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> WaterVertex {
  var quad = quads[i];
  var shelter = 0u;
  // An ocean quad keeps its sheltered corners where others keep their drop.
  if (quad.words.y >> 24u) == 249u {
    shelter = quad.words.x >> 28u;
    quad.words.x &= 0x0fffffffu;
  }
  let s = surface(v, quad);
  let size = vec2f(f32(1u + ((quad.words.x >> 15u) & 31u)), f32(1u + ((quad.words.x >> 20u) & 31u)));
  return WaterVertex(project(s.world), s.world, s.uv, quad.words.y, size, shelter);
}

fn oceanHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn oceanNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p) * fract(p) * (3 - 2 * fract(p));
  return mix(mix(oceanHash(i), oceanHash(i + vec2f(1, 0)), f.x),
    mix(oceanHash(i + vec2f(0, 1)), oceanHash(i + vec2f(1, 1)), f.x), f.y);
}

fn exposureCell(x: f32, z: f32) -> f32 { return textureLoad(seaExposure, vec2i(i32(x), i32(z)), 0).x; }

// How exposed open water is to the wind: the sea map's cells, bilinearly.
fn seaExposureAt(xz: vec2f) -> f32 {
  if sea.clock.y < 1 { return 1.0; }
  let top = sea.clock.yz - 1;
  let g = (xz - sea.corner.xy) / sea.clock.w - 0.5;
  let low = clamp(floor(g), vec2f(0), top);
  let high = min(low + 1, top);
  let f = clamp(g - low, vec2f(0), vec2f(1));
  return mix(mix(exposureCell(low.x, low.y), exposureCell(high.x, low.y), f.x),
    mix(exposureCell(low.x, high.y), exposureCell(high.x, high.y), f.x), f.y);
}

fn bilinear(c: vec4f, f: vec2f) -> f32 { return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y); }
fn sixBits(data: u32) -> vec4f { return vec4f((vec4u(data) >> vec4u(0u, 6u, 12u, 18u)) & vec4u(63u)); }

fn oceanColour(d: f32) -> vec3f {
  let shallow = vec3f(0.10, 0.52, 0.54);
  let middle = vec3f(0.04, 0.34, 0.47);
  let deep = vec3f(0.02, 0.13, 0.30);
  if d < 4 { return mix(shallow, middle, smoothstep(0.0, 4.0, d)); }
  return mix(middle, deep, smoothstep(4.0, 12.0, d));
}

fn shelteredNormal(n: vec3f, world: vec3f) -> vec3f {
  let q = floor(world.xz / voxel * 4) / 4;
  let t = sea.clock.x;
  return normalize(n + 0.010 * vec3f(sin(q.x * 2.3 + t * 1.3) + sin(q.y * 1.1 - t * 0.9), 0,
    sin(q.y * 2.9 + t * 1.6) + sin(q.x * 0.7 + t * 1.1)));
}

// How rough the sea is here, 0.15..1; -1 without a sea state.
fn seaScale(xz: vec2f) -> f32 {
  if sea.wind.z <= 0 { return -1.0; }
  return clamp(sea.wind.z / 3, 0.15, 1.0) * mix(0.25, 1.0, seaExposureAt(xz));
}

fn oceanNormal(world: vec3f, d: f32) -> vec3f {
  let q = floor(world.xz / voxel * 4) / 4 * voxel;
  let t = sea.clock.x;
  let s = seaScale(world.xz);
  var g = vec2f(0);
  var amp: f32;
  if s < 0 {
    let a = vec2f(0.8, 0.6);
    let b = vec2f(-0.45, 0.89);
    g = a * cos(dot(q, a) * 1.0472 + t * 0.6) + 0.5 * b * cos(dot(q, b) * 2.5133 + t * 1.1) +
      0.25 * vec2f(0.3, -0.95) * cos(dot(q, vec2f(0.3, -0.95)) * 4.1 + t * 1.7);
    amp = 0.06 * smoothstep(0.0, 3.0, d);
  } else {
    for (var i = 0; i < 3; i++) {
      let wave = sea.waves[i];
      g += sea.amps[0][i] * 2 * (wave.xy / wave.z) * cos(dot(q, wave.xy) - t * wave.w + f32(i) * 2.399);
    }
    amp = (0.03 + 0.07 * s) * smoothstep(0.0, 3.0, d);
  }
  // Each voxel's facet tilts its own way a little, so light breaks up.
  let cell = floor(world.xz / voxel);
  let phase = floor(t * 0.7);
  g += (vec2f(oceanHash(cell + phase), oceanHash(cell.yx + phase + 7)) - 0.5) * 1.6;
  return normalize(vec3f(-g.x * amp, 1, -g.y * amp));
}

// A column's height under the nine waves, with sharper crests than troughs.
fn seaColumn(p: vec2f, amp: f32, chop: f32) -> f32 {
  var height = 0.0;
  let sharp = 1 + 1.5 * chop;
  for (var i = 0; i < 9; i++) {
    let wave = sea.waves[i];
    let s = sin(dot(p, wave.xy) - wave.w * sea.clock.x + f32(i) * 2.399);
    height += sea.amps[i >> 2u][i & 3] * (2 * pow(clamp(0.5 * s + 0.5, 0.0, 1.0), sharp) - 1);
  }
  return amp * height;
}

// The open sea's five colours, trough to crest.
fn seaShade(i: i32) -> vec3f {
  var shades = array(vec3f(0.006, 0.040, 0.140), vec3f(0.008, 0.054, 0.172), vec3f(0.011, 0.070, 0.205),
    vec3f(0.017, 0.090, 0.236), vec3f(0.032, 0.118, 0.270));
  return shades[i];
}
fn seaGradient(t: f32) -> vec3f {
  let x = clamp(t, 0.0, 1.0) * 4;
  let i = min(i32(x), 3);
  return mix(seaShade(i), seaShade(i + 1), x - f32(i));
}

struct Water {
  base: vec3f, alpha: f32, depth: f32, slope: vec2f, sheltered: f32, openSea: f32, foam: f32, inlet: bool,
}

// The ocean's colour before lighting, from the depth at a quad's corners.
fn oceanWater(world: vec3f, uv: vec2f, data: u32, size: vec2f, mask: u32, px: f32) -> Water {
  let f = clamp(uv / max(size, vec2f(1)), vec2f(0), vec2f(1));
  let c = sixBits(data);
  let d = bilinear(c, f) * voxel;
  // Depth voxels per voxel: the same in metres per metre.
  let slope = vec2f(mix(c.y - c.x, c.w - c.z, f.y), mix(c.z - c.x, c.w - c.y, f.x)) / max(size, vec2f(1));
  let inlet = mask != 0u;
  var sheltered = 0.0;
  if inlet { sheltered = smoothstep(0.0, 1.0, bilinear(vec4f((vec4u(mask) >> vec4u(0u, 1u, 2u, 3u)) & vec4u(1u)), f)); }
  let exposed = 1 - sheltered;
  var base = oceanColour(d);
  var alpha = mix(0.6, 0.97, 1 - exp(-0.35 * d));
  if inlet {
    let calm = oceanColour(max(d, 1.0)) * vec3f(0.55, 0.50, 0.46);
    base = mix(base, calm, sheltered);
    alpha = mix(alpha, mix(0.65, 0.82, smoothstep(0.0, 3.0, d)), sheltered);
  }
  var openSea = 0.0;
  var foam = 0.0;
  if exposed > 0 && sea.wind.z > 0 {
    let swellPatch = oceanNoise(world.xz * 0.004 + vec2f(3.1, 7.7));
    let amp = 0.5 * sea.wind.z * mix(0.3, 1.0, seaExposureAt(world.xz)) * mix(0.35, 1.3, swellPatch);
    let chop = clamp(sea.wind.w, 0.0, 1.0);
    // Columns two voxels across, doubling as the view pulls back.
    let grow = exp2(max(ceil(log2(2.5 * px / (voxel * 2))), 0.0));
    let cs = voxel * 2 * grow;
    let rise = voxel * grow;
    let cell = floor(world.xz / cs);
    let middle = (cell + 0.5) * cs;
    let level = floor(seaColumn(middle, amp, chop) / rise);
    var t = clamp(level * rise / (2.2 * max(amp, 0.05)) + 0.5 +
      0.18 * (oceanNoise(world.xz * 0.0067 + 1.3) - 0.5), 0.0, 1.0);
    let near = 1 - smoothstep(4.0, 14.0, d);
    let patchy = smoothstep(0.35, 0.75, oceanNoise(world.xz * 0.02 + vec2f(5.3, 1.9)));
    t = 0.5 + (t - 0.5) * mix(0.3 + 0.45 * patchy, 1.35, near);
    let smoothSea = smoothstep(1.5, 4.0, grow);
    let zoomFade = smoothstep(0.12, 0.42, px);
    t = 0.5 + (t - 0.5) * mix(1.3, 1.0, smoothstep(0.05, 0.12, px)) * mix(1.0, 0.1, zoomFade);
    var colour = mix(seaShade(i32(floor(clamp(t, 0.0, 0.999) * 5))), seaGradient(t), smoothSea) *
      (0.93 + 0.14 * oceanHash(cell) * (1 - smoothSea));
    colour = mix(colour, oceanColour(d) * (0.55 + 0.75 * t), 0.75 * near);
    let detail = (1 - smoothSea) * (1 - zoomFade);
    if detail > 0 {
      let lx = floor(seaColumn(middle + vec2f(cs, 0), amp, chop) / rise);
      let lz = floor(seaColumn(middle + vec2f(0, cs), amp, chop) / rise);
      let g = fract(world.xz / cs);
      // The riser up to a higher neighbour stands in shadow.
      let shade = select(0.0, smoothstep(0.55, 1.0, g.x), lx > level) + select(0.0, smoothstep(0.55, 1.0, g.y), lz > level);
      colour *= 1 - 0.55 * detail * min(shade, 1.0);
      let steep = (abs(lx - level) + abs(lz - level)) * rise / cs;
      let clump = step(mix(0.35, 0.15, near), oceanHash(floor(world.xz / (cs * 3)) + 3.7));
      foam = detail * step(mix(0.9, 0.45, chop) * mix(1.0, 0.65, near), steep) * step(0.55, t) * clump *
        mix(0.6 * patchy, 1.0, near);
    }
    foam *= exposed;
    openSea = smoothstep(0.6, 3.5, d) * exposed;
    base = mix(base, colour, openSea);
    // Deep water closes fully, so the near sea matches the open sea beyond it.
    alpha = mix(alpha, 1.0, openSea * mix(0.8, 1.0, smoothstep(8.0, 15.0, d)));
  }
  return Water(base, alpha, d, slope, sheltered, openSea, foam, inlet);
}

struct Mirror { normal: vec3f, towardEye: vec3f, direction: vec3f, share: f32, roughness: f32, sky: f32 }

fn waterMirror(world: vec3f, water: Water, ocean: bool) -> Mirror {
  let towardEye = normalize(view.eye.xyz - world);
  let exposed = 1 - water.sheltered;
  let roughness = select(28.0 / 255, mix(0.03, 28.0 / 255, water.sheltered), ocean);
  let skyShare = select(0.0, smoothstep(0.4, 0.6, water.openSea), ocean);
  var n = up;
  if !ocean || exposed == 0 { n = shelteredNormal(up, world); }
  else {
    if skyShare < 1 { n = normalize(mix(oceanNormal(world, water.depth), up, skyShare)); }
    if water.inlet { n = normalize(mix(n, shelteredNormal(up, world), water.sheltered)); }
  }
  let share = mirrorShare(n, towardEye, 0.03) * (1 - roughness) * (1 - 0.65 * water.openSea);
  return Mirror(n, towardEye, mirrorDirection(n, towardEye), share, roughness, skyShare);
}

// Light the water: sun and sky, the mirror, glitter, breakers and shore foam.
fn lightWater(world: vec3f, water: Water, mirror: Mirror, seen: vec3f, mirrors: bool, sunVisible: f32, ocean: bool) -> vec4f {
  let t = sea.clock.x;
  let exposed = 1 - water.sheltered;
  let clouded = cloudShadow(world);
  var colour = water.base * (light.color.rgb * max(light.sun.y, 0) * sunVisible * clouded + skyFlat(up));
  var alpha = water.alpha;
  if mirrors { colour = mix(colour, seen, mirror.share); }
  if ocean { colour += exposed * 0.45 * (1 - water.openSea) * sunHighlight(mirror.normal, mirror.towardEye, 0.16, sunVisible); }
  if !ocean || water.inlet {
    colour += select(1.0, water.sheltered, water.inlet) * sunHighlight(mirror.normal, mirror.towardEye, mirror.roughness, sunVisible);
  }
  alpha = mix(alpha, 1.0, mirror.share);
  if !ocean { return vec4f(colour, alpha); }
  let daylight = clamp(0.25 + 0.85 * max(light.sun.y, 0), 0.12, 1.0);
  let tint = light.color.rgb * 0.5 + 0.5;
  let glitter = exposed * (1 - smoothstep(0.4, 0.6, water.openSea));
  if glitter > 0 {
    let r = reflect(-mirror.towardEye, oceanNormal(world, water.depth));
    // Voxel-sized sparkles that come and go on the crests.
    let cell = floor(world.xz / voxel);
    let sparkle = step(0.72, oceanHash(cell + floor(t * 3) * vec2f(17, 31)));
    colour += glitter * light.color.rgb * pow(max(dot(r, light.sun.xyz), 0), 160.0) * (0.15 + 1.2 * sparkle) *
      sunVisible * clouded * (1 - weather.sky.x);
    let moon = normalize(vec3f(-light.sun.x, 0.45, -light.sun.z));
    colour += glitter * vec3f(0.55, 0.62, 0.80) * 0.6 * smoothstep(0.05, -0.15, light.sun.y) * pow(max(dot(r, moon), 0), 220.0);
  }
  // Water never goes black or grey in any light.
  colour = mix(colour, max(colour, water.base * vec3f(0.06, 0.12, 0.25) + vec3f(0.010, 0.020, 0.040)), exposed);
  let rough = seaScale(world.xz);
  let steep = length(water.slope);
  if exposed > 0 && rough > 0 && steep > 0.002 {
    // Breakers roll shoreward, hardest where the shore faces the wind.
    let q = floor(world.xz / voxel * 4) / 4 * voxel;
    let shoreward = -water.slope / steep;
    let facing = clamp(dot(shoreward, sea.wind.xy), 0.0, 1.0);
    let roll = fract(dot(q, shoreward) / 5 - t * (0.25 + 0.2 * rough));
    let width = mix(0.10, 0.22, 1 - smoothstep(0.5, 2.5, water.depth));
    let band = (1 - smoothstep(0.0, width, roll)) * smoothstep(0.2, 0.6, water.depth) * (1 - smoothstep(1.8, 3.0, water.depth));
    let breaker = exposed * band * sqrt(facing) * smoothstep(0.08, 0.45, rough) *
      step(0.25, oceanHash(floor(world.xz / (voxel * 2)) + floor(t * 1.5)));
    colour = mix(colour, vec3f(0.93, 0.96, 0.97) * daylight * tint, breaker);
    alpha = max(alpha, mix(alpha, 0.92, breaker));
  }
  if water.foam > 0 {
    colour = mix(colour, vec3f(0.90, 0.95, 0.97) * daylight * tint, water.foam);
    alpha = max(alpha, water.foam);
  }
  if exposed > 0 {
    // Flecks that wash in and out where the water thins against the shore.
    let q = floor(world.xz / voxel) * voxel;
    let wash = oceanNoise(q * 1.3 + vec2f(t * 0.4, -t * 0.3)) * 0.6 + 0.4 * oceanNoise(q * 3.1 - t * 0.25);
    let edge = 1 - smoothstep(0.15, 0.9, water.depth);
    let foam = exposed * edge * step(0.45, wash + 0.35 * edge);
    colour = mix(colour, vec3f(0.80, 0.85, 0.86) * daylight * tint, foam);
    alpha = max(alpha, mix(alpha, 0.9, foam));
  }
  return vec4f(colour, alpha);
}

fn toDisplay(c: vec3f) -> vec3f {
  return select(c * 12.92, 1.055 * pow(c, vec3f(1 / 2.4)) - 0.055, c > vec3f(0.0031308));
}
fn toLinear(c: vec3f) -> vec3f {
  return select(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), c > vec3f(0.04045));
}

// Planning marks and map layers colour water as they colour the ground.
fn waterMarks(world: vec3f, color: vec4f) -> vec4f {
  let marks = parcelMarks(world);
  if (marks & 8u) != 0u { discard; }
  let lot = vec2i(floor(world.xz / 8));
  var layer = 0.0;
  if all(lot >= vec2i(0)) && all(lot < vec2i(view.map.xy)) { layer = textureLoad(selectedLayer, lot, 0).a; }
  let shown = toLinear(tintPlan(toDisplay(color.rgb), world, marks));
  return vec4f(shown, max(color.a, max(layer, select(0.0, 0.9, marks != 0u))));
}

fn mapped(colour: vec3f) -> vec3f {
  let over = max(colour - 0.6, vec3f(0));
  return min(colour, vec3f(0.6)) + 0.4 * (1 - exp(-over / 0.4));
}

// A flood's four samples of depth at the corners of its eight-voxel cell.
fn floodColor(world: vec3f, data: u32) -> vec4f {
  let cell = 8 * voxel;
  let uv = clamp((world.xz - floor(world.xz / cell) * cell) / cell, vec2f(0), vec2f(1));
  let amount = bilinear(sixBits(data) / 63, uv);
  return vec4f(mix(vec3f(0.31, 0.81, 0.95), vec3f(0.11, 0.37, 0.76), smoothstep(0.18, 0.90, amount)),
    0.72 * (1 - exp(-3 * amount)));
}

fn insideMap(world: vec3f) -> bool {
  let parcel = world.xz / 8;
  return all(parcel >= vec2f(0)) && all(parcel < view.map.xy);
}

fn skyMirror(world: vec3f, water: Water, ocean: bool) -> vec4f {
  let mirror = waterMirror(world, water, ocean);
  var sunVisible = 0.0;
  if light.sun.y > 0 { sunVisible = 1.0; }
  let lit = lightWater(world, water, mirror, skyColor(mirror.direction), lighting.reflections != 0u, sunVisible, ocean);
  return vec4f(mapped(fogged(lit.rgb, world - view.eye.xyz)), lit.a);
}

// Trace the sun and the mirror ray over the map's water.
fn tracedWater(world: vec3f, water: Water, ocean: bool) -> vec4f {
  let mirror = waterMirror(world, water, ocean);
  let inside = insideMap(world);
  var sunVisible = 0.0;
  if light.sun.y > 0 && light.color.r > 0 {
    sunVisible = 1.0;
    if inside && traceVoxels(world * 4 + up * 0.02, light.sun.xyz, 384, 160u).distance >= 0 { sunVisible = 0.0; }
  }
  var seen = vec3f(0);
  if lighting.reflections != 0u {
    if mirror.sky >= 1 || !inside { seen = skyColor(mirror.direction); }
    else { seen = mix(reflected(world, up, mirror.direction), skyColor(mirror.direction), mirror.sky); }
  }
  let lit = lightWater(world, water, mirror, seen, lighting.reflections != 0u, sunVisible, ocean);
  return vec4f(mapped(fogged(lit.rgb, world - view.eye.xyz)), lit.a);
}

// Canal water is a textured surface rippling in the lee of its walls.
fn channelWater(textured: vec4f) -> Water {
  return Water(textured.rgb, textured.a, 0, vec2f(0), 0, 0, 0, false);
}

fn waterAt(v: WaterVertex, px: f32, textured: vec4f) -> Water {
  if (v.data >> 24u) == 249u { return oceanWater(v.world, v.uv, v.data, v.size, v.shelter, px); }
  return channelWater(textured);
}

@fragment fn waterFragment(v: WaterVertex) -> @location(0) vec4f {
  let px = max(length(fwidth(v.world.xz)), 1e-5);
  let textured = tile(v.uv, 44u);
  let alpha = textureSampleLevel(atlas, tileSampler, v.uv, 44, 0).a;
  let kind = v.data >> 24u;
  if kind == 252u { return waterMarks(v.world, floodColor(v.world, v.data)); }
  return waterMarks(v.world, tracedWater(v.world, waterAt(v, px, vec4f(textured, alpha)), kind == 249u));
}

@fragment fn rasterWaterFragment(v: WaterVertex) -> @location(0) vec4f {
  let px = max(length(fwidth(v.world.xz)), 1e-5);
  let textured = tile(v.uv, 44u);
  let alpha = textureSampleLevel(atlas, tileSampler, v.uv, 44, 0).a;
  let kind = v.data >> 24u;
  if kind == 252u { return waterMarks(v.world, floodColor(v.world, v.data)); }
  return waterMarks(v.world, skyMirror(v.world, waterAt(v, px, vec4f(textured, alpha)), kind == 249u));
}

// The open sea to the horizon: a screen of rays met with sea level, so no
// plane's edge or near clip shows however far the view pulls back.
struct FarVertex {
  @builtin(position) position: vec4f,
  @location(0) clip: vec2f,
}
@vertex fn farSeaVertex(@builtin(vertex_index) v: u32) -> FarVertex {
  let clip = array(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3))[v];
  return FarVertex(vec4f(clip, 0, 1), clip);
}
struct FarFragment {
  @builtin(frag_depth) depth: f32,
  @location(0) color: vec4f,
}
// Once the near sea is meshed, the far sea shows only where nothing else was
// drawn: it lies at the back, so covered pixels are rejected before shading.
// A shader that writes its own depth is run for every pixel.
@vertex fn farSeaBackVertex(@builtin(vertex_index) v: u32) -> FarVertex {
  let clip = array(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3))[v];
  return FarVertex(vec4f(clip, 0.999999, 1), clip);
}
@fragment fn farSeaBackFragment(v: FarVertex) -> @location(0) vec4f { return farSea(v).color; }
// While the near sea is still being meshed, the far sea covers the map too and
// depth-tests against the land.
@fragment fn farSeaFragment(v: FarVertex) -> FarFragment { return farSea(v); }
fn farSea(v: FarVertex) -> FarFragment {
  let x = view.cameraX;
  let z = view.cameraY;
  let rhs = v.clip - vec2f(x.w, z.w);
  let det = x.x * z.z - x.z * z.x;
  let world = vec3f((rhs.x * z.z - x.z * rhs.y) / det, 0, (x.x * rhs.y - rhs.x * z.x) / det);
  let px = max(length(fwidth(world.xz)), 1e-5);
  let far = vec2f(view.map.xy * 8) + nearSea;
  let depth = dot(view.cameraZ, vec4f(world, 1));
  // Once the near sea is meshed, leave its water to those quads, except
  // where the camera's clip planes cut them away.
  if sea.corner.z > 0 && all(world.xz > vec2f(-nearSea)) && all(world.xz < far) && depth >= 0 && depth <= 1 { discard; }
  let water = oceanWater(world, vec2f(0), 0xffffffu, vec2f(1), 0u, px);
  let color = waterMarks(world, skyMirror(world, water, true));
  return FarFragment(clamp(depth, 0.0, 0.999999), vec4f(color.rgb, 1));
}

// Weather, ported from Strata's sky.glsl, reflect.glsl, composite.frag and
// the cloud branch of water.frag.

// How much of the sun gets past the clouds' shadow blobs.
fn cloudShadow(world: vec3f) -> f32 {
  let count = i32(weather.cloud.x);
  let sun = light.sun.xyz;
  if count == 0 || sun.y <= 0.02 { return 1.0; }
  var lit = 1.0;
  for (var k = 0; k < min(count, 64); k++) {
    let blob = weather.blobs[k];
    let toBlob = blob.xyz - world;
    let t = dot(toBlob, sun);
    if t <= 0 { continue; }
    let distance2 = dot(toBlob, toBlob) - t * t;
    let radius2 = blob.w * blob.w;
    lit *= 1 - weather.cloud.y * (1 - smoothstep(0.1 * radius2, radius2, distance2));
  }
  return lit;
}

// An overcast sky is a flat grey, a little lighter overhead and toward the
// sun; a lightning flash lights it from inside.
fn weatherSky(color: vec3f, d: vec3f, day: f32, low: f32) -> vec3f {
  let overcast = weather.sky.x;
  let flash = weather.sky.z;
  if overcast <= 0 && flash <= 0 { return color; }
  let upward = max(d.y, 0);
  var grey = mix(vec3f(0.006, 0.007, 0.010), vec3f(0.26, 0.28, 0.31), day);
  grey = mix(grey, grey * vec3f(0.92, 0.86, 0.84), low * day);
  grey *= 0.78 + 0.22 * upward + 0.25 * day * pow(max(dot(d, light.sun.xyz), 0), 3.0);
  return mix(color, grey, smoothstep(0.0, 1.0, overcast)) + vec3f(0.62, 0.66, 0.85) * flash * (0.6 + 0.4 * upward);
}

// How hard it rains at ground point xz: the rain everywhere, or more under a cell.
fn rainHere(xz: vec2f) -> f32 {
  if weather.rain.z < 0.5 { return weather.sky.w; }
  var amount = weather.rain.y;
  for (var k = 0; k < min(i32(weather.rain.x), 8); k++) {
    let cell = weather.cells[2 * k];
    amount = max(amount, cell.w * (1 - smoothstep(0.75 * cell.z, cell.z, distance(xz, cell.xy))));
  }
  return amount;
}
// How wet the ground is: the weather's wetness, or more where a cell is raining
// or has just passed.
fn wetHere(xz: vec2f) -> f32 {
  var wet = weather.sky.y;
  if weather.rain.z < 0.5 { return wet; }
  for (var k = 0; k < min(i32(weather.rain.x), 8); k++) {
    let cell = weather.cells[2 * k];
    let trail = weather.cells[2 * k + 1].xy;
    let offset = xz - cell.xy;
    let t = clamp(dot(offset, trail) / max(dot(trail, trail), 1e-4), 0.0, 1.0);
    let d = length(offset - trail * t);
    wet = max(wet, 0.9 * cell.w * (1 - 0.5 * t) * (1 - smoothstep(0.6 * cell.z, cell.z, d)));
  }
  return wet;
}

fn wetHash(c: vec2f) -> f32 { return fract(sin(dot(c, vec2f(127.1, 311.7))) * 43758.5453); }
fn wetNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p) * fract(p) * (3 - 2 * fract(p));
  return mix(mix(wetHash(i), wetHash(i + vec2f(1, 0)), f.x), mix(wetHash(i + vec2f(0, 1)), wetHash(i + vec2f(1, 1)), f.x), f.y);
}
// How much of the ground stands under a puddle: low spots fill first.
fn puddleAt(p: vec2f, wet: f32) -> f32 {
  let n = 0.65 * wetNoise(p * 0.6) + 0.35 * wetNoise(p * 1.7 + 17);
  let level = 1 - smoothstep(0.3, 1.0, wet) * 0.45;
  return smoothstep(level, level + 0.05, n);
}
// Rings falling drops make on a puddle.
fn rainRings(p: vec2f, rain: f32) -> f32 {
  if rain <= 0 { return 0.0; }
  let cell = floor(p * 2.5);
  let f = fract(p * 2.5);
  let h = wetHash(cell);
  let t = fract(weather.fall.w * (1.2 + 2 * h) + h * 7);
  let at = vec2f(wetHash(cell + 3.1), wetHash(cell + 5.7)) * 0.6 + 0.2;
  let ring = 1 - smoothstep(0.0, 0.06, abs(length(f - at) - t * 0.4));
  return ring * (1 - t) * step(h, 0.25 + 0.6 * rain);
}

// A lit colour made wet: darker, glossy on what faces up, the sky mirrored in
// puddles; and lit by a flash. Moving things hold no puddles, nor does grass.
fn weathered(color: vec3f, albedo: vec3f, n: vec3f, world: vec3f, towardEye: vec3f, sunVisible: f32, moving: bool) -> vec3f {
  var col = color;
  let wet = wetHere(world.xz);
  if wet > 0 {
    let upward = smoothstep(0.55, 0.95, n.y);
    col *= 1 - wet * (0.30 * upward + 0.16 * (1 - upward));
    let green = clamp((albedo.g - max(albedo.r, albedo.b)) * 6, 0.0, 1.0);
    var puddle = 0.0;
    if !moving { puddle = upward * (1 - green) * puddleAt(world.xz, wet); }
    var m = n;
    if puddle > 0 {
      let ring = rainRings(world.xz, rainHere(world.xz));
      m = normalize(n + vec3f(ring * 0.18, 0, ring * 0.11));
    }
    let fresnel = mirrorShare(n, towardEye, 0.04);
    let seen = skyBase(mirrorDirection(m, towardEye));
    col *= 1 - 0.25 * puddle;
    let share = max(upward * wet * (1 - green) * (0.08 + 0.40 * fresnel), puddle * (0.30 + 0.60 * fresnel));
    col = mix(col, seen, share);
    col += sunHighlight(m, towardEye, mix(0.45, 0.08, puddle), sunVisible) * upward * wet;
  }
  let flash = weather.sky.z;
  if flash > 0 { col += albedo * vec3f(0.75, 0.80, 1.0) * flash * (0.35 + 0.65 * max(n.y, 0)) * 1.4; }
  return col;
}

// Clouds: posed voxel bodies, grey with the sky's light, darker at the base
// and thinner at the outskirts and over the middle of the view.
struct CloudVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) @interpolate(flat) look: u32,
}
@vertex fn cloudVertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> CloudVertex {
  let s = surface(v, quads[i]);
  return CloudVertex(project(s.world), s.world, s.normal, quads[i].words.y);
}
@fragment fn cloudDepthFragment() -> @location(0) vec4f { return vec4f(0); }
@fragment fn cloudFragment(v: CloudVertex) -> @location(0) vec4f {
  // The orthographic camera's half width in metres.
  let zoom = 1 / max(length(view.cameraX.xyz), 0.0001);
  var fade = mix(0.07, 0.96, smoothstep(28.0, 100.0, zoom));
  let n = normalize(v.normal);
  var sky = skyFlat(up);
  sky = mix(vec3f(dot(sky, vec3f(0.3, 0.59, 0.11))), sky, 0.35);
  let height = f32((v.look >> 16u) & 255u) / 255;
  let outskirts = f32(v.look & 255u) / 255;
  let thin = f32((v.look >> 8u) & 15u) / 15;
  let dark = f32((v.look >> 12u) & 15u) / 15;
  let lit = light.color.rgb * (0.62 + 0.38 * max(dot(n, light.sun.xyz), 0)) + sky * 1.9;
  let shape = 0.52 + 0.48 * smoothstep(0.0, 0.85, height) + 0.05 * n.y;
  var colour = mapped(vec3f(0.93, 0.94, 0.96) * lit * shape * (1 - 0.6 * dark));
  fade *= (1 - 0.6 * smoothstep(0.5, 1.0, outskirts)) * (1 - 0.8 * thin);
  fade *= mix(0.35, 1.0, smoothstep(0.15, 0.65, length(project(v.world).xy)));
  colour = mix(colour, colour * vec3f(0.46, 0.49, 0.55), smoothstep(0.5, 1.0, weather.sky.x) * (0.4 + 0.6 * weather.sky.w));
  colour += vec3f(0.70, 0.75, 0.95) * weather.sky.z;
  return vec4f(colour, fade);
}

// Sprites: translucent quads facing the camera, volcanic ash and spray, lit by
// the sun and sky and blended far to near over the scene.
struct SpriteVertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) material: u32,
  @location(2) fade: f32,
}
@vertex fn spriteVertex(@location(0) position: vec3f, @location(1) extra: vec3f,
  @location(2) uv: vec2f, @location(3) material: f32) -> SpriteVertex {
  return SpriteVertex(project(position), uv, u32(material), extra.x);
}
@fragment fn spriteFragment(v: SpriteVertex) -> @location(0) vec4f {
  let texel = textureSampleLevel(atlas, tileSampler, v.uv, i32(v.material), 0);
  let lit = light.color.rgb * (0.45 + 0.55 * max(light.sun.y, 0)) + skyFlat(up) * 1.8;
  return vec4f(mapped(texel.rgb * lit), texel.a * v.fade);
}

// Rain over the view.
fn rainHash(x: f32) -> f32 { return fract(sin(x * 12.9898) * 43758.5453); }
// One depth of streaks: columns [width] pixels wide along [dir].
fn rainLayer(px: vec2f, dir: vec2f, width: f32, speed: f32, density: f32, seed: f32) -> f32 {
  let q = vec2f(dot(px, vec2f(-dir.y, dir.x)), dot(px, dir)) / width;
  let column = floor(q.x);
  let h = rainHash(column + seed);
  let along = q.y * 0.07 - weather.fall.w * speed * (0.8 + 0.4 * h) + h * 41;
  let slot = floor(along);
  let f = fract(along);
  let h2 = rainHash(column * 7.31 + slot * 1.73 + seed);
  if h2 > density { return 0.0; }
  let reach = 0.22 + 0.3 * rainHash(h2 * 91);
  let streak = smoothstep(0.0, 0.04, f) * (1 - smoothstep(reach * 0.5, reach, f));
  let across = abs(fract(q.x) - 0.5 - (h - 0.5) * 0.6);
  return streak * (1 - smoothstep(0.03, 0.14, across));
}
// Premultiplied: the haze of rain too fine to see, then the streaks over it.
@fragment fn rainFragment(v: FarVertex) -> @location(0) vec4f {
  // The viewport in pixels, from how fast clip space crosses it.
  let size = 2 / max(abs(vec2f(dpdx(v.clip.x), dpdy(v.clip.y))), vec2f(1e-6));
  // The rain falling on the ground under this pixel: its ray meeting y = 5 m.
  let x = view.cameraX;
  let z = view.cameraY;
  let rhs = v.clip - vec2f(x.w, z.w) - vec2f(x.y, z.y) * 5;
  let det = x.x * z.z - x.z * z.x;
  let ground = vec2f(rhs.x * z.z - x.z * rhs.y, x.x * rhs.y - rhs.x * z.x) / det;
  let rain = rainHere(ground);
  if rain <= 0 { return vec4f(0); }
  let fall = weather.fall.xyz * 4;
  let across = vec2f(dot(x.xyz, fall), -dot(z.xyz, fall)) * 0.5 * size;
  var dir = vec2f(0, 1);
  if length(across) > 1e-3 { dir = mix(dir, normalize(across), smoothstep(2.0, 12.0, length(across))); }
  let scale = size.y / 900;
  let px = v.position.xy;
  let s = 0.30 * rainLayer(px, dir, 17 * scale, 5.5, 0.10 + 0.25 * rain, 3.0) +
    0.22 * rainLayer(px, dir, 9 * scale, 4.0, 0.12 + 0.30 * rain, 11.0) +
    0.15 * rainLayer(px, dir, 5 * scale, 3.0, 0.15 + 0.35 * rain, 23.0);
  let day = smoothstep(-0.15, 0.25, light.sun.y);
  let drop = vec3f(0.70, 0.75, 0.82) * (0.05 + 0.68 * day) + vec3f(0.8, 0.85, 1.0) * weather.sky.z;
  let haze = 0.07 * rain;
  let streaks = clamp(s * (0.4 + 0.6 * rain), 0.0, 1.0);
  return vec4f(drop * 0.5 * haze * (1 - streaks) + drop * streaks, 1 - (1 - haze) * (1 - streaks));
}
