// The weather block the bridge publishes, laid out as the shaders' uniform:
// sky, fall, cloud and rain vectors, then 16 rain-cell and 64 shadow vectors.
export const weatherFloats = (4 + 16 + 64) * 4;
const cellsAt = 16, blobsAt = cellsAt + 16 * 4;

// Whether any rain falls anywhere: the single rain, a cell or the rain everywhere.
export function rains(values) {
  return values[14] > 0 ? values[12] > 0 || values[13] > 0 : values[3] > 0;
}

// The cloud bodies showing, farthest first, for blending. Poses are position,
// voxel size and rotation; a body's 32-voxel grid stands about its middle.
export function farToNear(poses, projection) {
  const depth = [];
  for (let i = 0; i * 8 < poses.length; i++) {
    const [x, y, z, voxel, , qy, , qw] = poses.subarray(i * 8, i * 8 + 8);
    if (!voxel) continue;
    const sin = 2 * qy * qw, cos = 1 - 2 * qy * qy, half = 16 * voxel;
    const centre = [x + half * (cos + sin), y + 8 * voxel, z + half * (cos - sin)];
    depth.push([i, centre.reduce((sum, value, axis) => sum + value * projection[8 + axis], projection[11])]);
  }
  return depth.sort((a, b) => b[1] - a[1]).map(([i]) => i);
}

export function readWeather(values) {
  const [overcast, wet, flash, rain, x, y, z, clock, blobCount, darkness, veil] = values;
  const cellCount = values[12], baseline = values[13], local = values[14] > 0;
  const cells = Array.from({ length: cellCount }, (_, i) => {
    const [cx, cz, radius, amount] = values.subarray(cellsAt + i * 8, cellsAt + i * 8 + 4);
    return { x: cx, z: cz, radius, rain: amount };
  });
  const blobs = Array.from({ length: blobCount }, (_, i) => values.slice(blobsAt + i * 4, blobsAt + i * 4 + 4));
  return { overcast, wet, flash, rain, fall: [x, y, z], clock, darkness, veil, local, baseline, cells, blobs };
}
