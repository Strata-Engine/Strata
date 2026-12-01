// Host-side setup for the desktop water: Strata computes these in C each frame.

// Each row is a wavelength share, an amplitude share and an angle off the wind,
// in three layers: swell, chop and ripples. Matches sv_set_sea.
const layers = [
  [1.00, 0.50, 0.00], [0.80, 0.30, 0.21], [1.25, 0.25, -0.30],
  [0.33, 0.12, 0.52], [0.27, 0.10, -0.66], [0.40, 0.09, 0.96],
  [0.12, 0.03, -1.05], [0.09, 0.03, 1.22], [0.15, 0.03, 0.35],
];
const tileMetres = 256;

export function seaWaves(windX, windZ, height) {
  const wavelength = Math.max(6, Math.min(60, 29.9 * height));
  const wind = Math.atan2(windZ, windX);
  // Whole cycles across the tile, as the desktop sea snaps them.
  const cycles = tileMetres / (2 * Math.PI);
  const waves = new Float32Array(9 * 4);
  const amplitudes = new Float32Array(3 * 4);
  for (const [i, [share, amplitude, offset]] of layers.entries()) {
    const angle = wind + offset;
    const wanted = 2 * Math.PI / (wavelength * share);
    let kx = Math.round(wanted * Math.cos(angle) * cycles) / cycles;
    const kz = Math.round(wanted * Math.sin(angle) * cycles) / cycles;
    if (kx === 0 && kz === 0) kx = 1 / cycles;
    const k = Math.hypot(kx, kz);
    waves.set([kx, kz, k, Math.sqrt(9.81 * k)], i * 4);
    amplitudes[i] = amplitude;
  }
  return { waves, amplitudes };
}

// Ur.Sea.sector: 16 compass sectors of the heading the wind blows toward.
export function windSector(windX, windZ) {
  return ((Math.floor(Math.atan2(windZ, windX) / (Math.PI / 8) + 0.5) % 16) + 16) % 16;
}

export function joinWords(parts) {
  if (parts.length === 1) return parts[0];
  const words = new Uint32Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    words.set(part, offset);
    offset += part.length;
  }
  return words;
}

// A bridge arch arrives as Strata model quads: four corners of (x, y, z, u, v)
// in strip order, a texture, then the voxel origin. Expand each into two
// triangles of (position in metres, normal, uv, material).
export const archRecordWords = 24;
export const archVertexWords = 9;

// Sprite records (camera-facing quads: four corners of x, y, z in quarter-metres,
// u, v, then the material and how opaque) as vertices for the sprite pipeline.
export function spriteVertices(records) {
  const count = records.length / archRecordWords;
  const vertices = new Float32Array(count * 6 * archVertexWords);
  let at = 0;
  for (let quad = 0; quad < count; quad++) {
    const base = quad * archRecordWords;
    for (const i of [0, 1, 2, 2, 1, 3]) {
      const corner = base + i * 5;
      vertices[at] = records[corner] * 0.25;
      vertices[at + 1] = records[corner + 1] * 0.25;
      vertices[at + 2] = records[corner + 2] * 0.25;
      vertices[at + 3] = records[base + 21];
      vertices[at + 4] = vertices[at + 5] = 0;
      vertices[at + 6] = records[corner + 3];
      vertices[at + 7] = records[corner + 4];
      vertices[at + 8] = records[base + 20];
      at += archVertexWords;
    }
  }
  return vertices;
}

export function archVertices(records) {
  const count = records.length / archRecordWords;
  const vertices = new Float32Array(count * 6 * archVertexWords);
  let at = 0;
  for (let quad = 0; quad < count; quad++) {
    const base = quad * archRecordWords;
    const corner = i => records.subarray(base + i * 5, base + i * 5 + 5);
    const a = corner(0), b = corner(1), c = corner(2);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...normal) || 1;
    for (const i of [0, 1, 2, 2, 1, 3]) {
      const p = corner(i);
      for (let axis = 0; axis < 3; axis++) vertices[at + axis] = (records[base + 21 + axis] + p[axis]) * 0.25;
      for (let axis = 0; axis < 3; axis++) vertices[at + 3 + axis] = length > 0 ? normal[axis] / length : 0;
      vertices[at + 6] = p[3];
      vertices[at + 7] = p[4];
      vertices[at + 8] = records[base + 20];
      at += archVertexWords;
    }
  }
  return vertices;
}
