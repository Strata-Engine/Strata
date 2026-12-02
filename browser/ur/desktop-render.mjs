import { parcelRay } from './camera.mjs';
import { buildDeckGrid } from './sun-volumes.mjs';
import { archVertexWords, joinWords, seaWaves } from './water.mjs';
import { farToNear, rains, weatherFloats } from './weather.mjs';

// Posed bodies, the bridge's POSE_LIMIT + 1 (ur_scene_pose_count).
export const poseCount = 17641;

// Desktop Ur emits two Strata quad words and a chunk origin in quarter metres.
export const wordsPerQuad = 8;
const atlasSide = 16;
const mipLevels = 1 + Math.log2(atlasSide);
const maxQuads = 1 << 20;
const lightingDefaults = [0, 1, 1, 0, 0, 0, 0, 0];
const lightingMaxima = [1, 2, 2, 1, 1, 1, 1, 3];

// Index visible voxel faces by chunk and local position. Rays still use the
// compact occupancy volume, and only read this table once they hit a surface.
function meshMaterials(words, width, depth) {
  const chunks = new Map();
  for (let i = 0; i < words.length; i += wordsPerQuad) {
    if (words[i + 3]) continue;
    const word = words[i];
    const face = (word >>> 25) & 7;
    if (face >= 6) continue;
    const x0 = (words[i + 4] | 0) + (word & 31);
    const y0 = (words[i + 5] | 0) + ((word >>> 5) & 31);
    const z0 = (words[i + 6] | 0) + ((word >>> 10) & 31);
    const material = words[i + 1] & 255;
    const uLength = 1 + ((word >>> 15) & 31);
    const vLength = 1 + ((word >>> 20) & 31);
    for (let v = 0; v < vLength; v++) {
      const y = y0 + (face < 2 ? 0 : v);
      if (y < 0 || y >= 128) continue;
      for (let u = 0; u < uLength; u++) {
        const x = x0 + (face === 2 || face === 3 ? 0 : u);
        const z = z0 + (face < 2 ? v : face < 4 ? u : 0);
        if (x < 0 || x >= width * 32 || z < 0 || z >= depth * 32) continue;
        const chunk = ((z >> 5) * width + (x >> 5)) * 4 + (y >> 5);
        let entries = chunks.get(chunk);
        if (!entries) chunks.set(chunk, entries = []);
        const voxel = ((y & 31) << 10) | ((z & 31) << 5) | (x & 31);
        entries.push((voxel << 11) | (face << 8) | material);
      }
    }
  }
  for (const [chunk, entries] of chunks) chunks.set(chunk, Uint32Array.from(entries).sort());
  return chunks;
}

// Match Vulkan's linear-filtered sRGB blit when building each atlas level.
const linearByte = Float64Array.from({ length: 256 }, (_, byte) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function downsampleAtlas(bytes, side, atlasLayers) {
  const smaller = side / 2;
  const result = new Uint8Array(smaller * smaller * atlasLayers * 4);
  for (let layer = 0; layer < atlasLayers; layer++) {
    for (let y = 0; y < smaller; y++) {
      for (let x = 0; x < smaller; x++) {
        const input = (layer * side * side + y * 2 * side + x * 2) * 4;
        const output = (layer * smaller * smaller + y * smaller + x) * 4;
        for (let channel = 0; channel < 4; channel++) {
          const a = bytes[input + channel], b = bytes[input + 4 + channel];
          const c = bytes[input + side * 4 + channel], d = bytes[input + (side + 1) * 4 + channel];
          if (channel === 3) {
            result[output + channel] = Math.round((a + b + c + d) * 0.25);
            continue;
          }
          const average = (linearByte[a] + linearByte[b] + linearByte[c] + linearByte[d]) * 0.25;
          const encoded = average <= 0.0031308 ? 12.92 * average : 1.055 * average ** (1 / 2.4) - 0.055;
          result[output + channel] = Math.round(encoded * 255);
        }
      }
    }
  }
  return result;
}

// The sea covers the map and a 13-parcel ring (Ur.Ocean), 8 m to a parcel.
export const seaRing = 13;
export const seaUniformFloats = 60;

// The sea state as the shaders read it: wind, clock, exposure grid and waves.
export function seaUniform(state, seconds, width, depth, nearReady) {
  const [windX, windZ, height, whitecaps] = state;
  const values = new Float32Array(seaUniformFloats);
  const { waves, amplitudes } = seaWaves(windX, windZ, height);
  const corner = -seaRing * 8;
  values.set([windX, windZ, height, whitecaps, seconds, width + 2 * seaRing, depth + 2 * seaRing, 8,
    corner, corner, Number(nearReady), 0]);
  values.set(waves, 12);
  values.set(amplitudes, 48);
  return values;
}

export function makeParcelOverlay(width, depth, uploadMarks, uploadLayer) {
  const marks = new Uint8Array(width * depth);
  const blankLayer = new Uint8Array(marks.length * 4);
  let report, inspectedLot, eruption, hover, layer, cutMask, landingLots, ghostLots;

  function refreshMarks() {
    for (let i = 0; i < marks.length; i++) {
      let mark = report?.tiles[i] ? (report.valid ? 1 : 2) : 0;
      if (report?.blocked === i) mark = 3;
      if (inspectedLot === i) mark = 4;
      marks[i] = mark | (cutMask?.[i] ? 8 : 0) | (eruption?.[i] ? 16 : 0) |
        (hover === i ? 32 : 0) | (landingLots?.[i] ? 64 : 0) | (ghostLots?.[i] ? 128 : 0);
    }
    uploadMarks(marks);
  }

  return {
    preview(nextReport, inspection, nextEruption, nextHover, nextLayer) {
      if (report !== nextReport || inspectedLot !== inspection || eruption !== nextEruption || hover !== nextHover) {
        report = nextReport;
        inspectedLot = inspection;
        eruption = nextEruption;
        hover = nextHover;
        refreshMarks();
      }
      if (layer !== nextLayer) {
        layer = nextLayer;
        uploadLayer(layer ?? blankLayer);
      }
    },
    cutaway(mask) {
      cutMask = mask;
      refreshMarks();
    },
    // Parcels a plan's ghost replaces: their present geometry is hidden while the ghost shows.
    ghost(lots) {
      if (ghostLots === lots) return;
      ghostLots = lots;
      refreshMarks();
    },
    landings(lots) {
      if (landingLots === lots) return;
      landingLots = lots;
      refreshMarks();
    },
  };
}

const sceneBatchIndexes = new WeakMap();

function indexSceneBatch(words, width) {
  const cached = sceneBatchIndexes.get(words);
  if (cached?.width === width) return cached;
  const index = { width, minY: 0, maxY: 6, lots: [], bounds: null };
  let positioned = false;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const lotOf = offset => words[offset + 4] / 32 + width * words[offset + 6] / 32;
  for (let start = 0; start < words.length;) {
    const lot = lotOf(start);
    let end = start + wordsPerQuad;
    while (end < words.length && lotOf(end) === lot) end += wordsPerQuad;
    for (let i = start; i < end; i += wordsPerQuad) {
      if (words[i + 3]) {
        positioned = true;
        continue;
      }
      const x = (words[i + 4] | 0) / 4, y = (words[i + 5] | 0) / 4, z = (words[i + 6] | 0) / 4;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      maxZ = Math.max(maxZ, z);
    }
    index.lots.push([lot, words.subarray(start, end)]);
    start = end;
  }
  index.minY = Math.min(0, minY / 8);
  index.maxY = Math.max(6, maxY / 8 + 2);
  if (!positioned && words.length) {
    // Local coordinates and quad spans each use five bits in quarter metres.
    // Include room for both and for the vertex drop on sloping faces.
    const lowY = minY - 0.25;
    const highX = maxX + 16, highY = maxY + 16, highZ = maxZ + 16;
    index.bounds = [
      (minX + highX) / 2, (lowY + highY) / 2, (minZ + highZ) / 2,
      (highX - minX) / 2, (highY - lowY) / 2, (highZ - minZ) / 2,
    ];
  }
  sceneBatchIndexes.set(words, index);
  return index;
}

export function indexSceneBatches(parcels, width, batches, pickState) {
  parcels.clear();
  pickState.minY = 0;
  pickState.maxY = 6;
  const ranges = [];
  let first = 0;
  for (const words of batches) {
    if (!words.length) continue;
    const { minY, maxY, lots, bounds } = indexSceneBatch(words, width);
    pickState.minY = Math.min(pickState.minY, minY);
    pickState.maxY = Math.max(pickState.maxY, maxY);
    for (const [lot, slice] of lots) parcels.set(lot, slice);
    const count = words.length / wordsPerQuad;
    ranges.push({ first, count, bounds });
    first += count;
  }
  return ranges;
}

function outsideClip(bounds, projection, row) {
  const [x, y, z, radiusX, radiusY, radiusZ] = bounds;
  const a = projection[row], b = projection[row + 1], c = projection[row + 2];
  const centre = a * x + b * y + c * z + projection[row + 3];
  const radius = Math.abs(a) * radiusX + Math.abs(b) * radiusY + Math.abs(c) * radiusZ;
  return Math.abs(centre) > 1.001 + radius;
}

// Half a drawing buffer, rounded up so every pixel has a traced point beside it.
export function halfSize(width, height) {
  return [Math.ceil(width / 2), Math.ceil(height / 2)];
}

export function drawVisibleSceneRanges(ranges, projection, draw) {
  let first = 0, count = 0;
  for (const range of ranges) {
    // Posed batches are kept because their positions are applied by the shader.
    if (range.bounds && (outsideClip(range.bounds, projection, 4) || outsideClip(range.bounds, projection, 8))) continue;
    if (first + count !== range.first) {
      if (count) draw(first, count);
      first = range.first;
      count = 0;
    }
    count += range.count;
  }
  if (count) draw(first, count);
}

// Unchanged batches are shared by identity. If one changes length, upload
// later batches at their new offsets until the old and new offsets align.
export function uploadSceneBatches(batches, previous, upload) {
  let offset = 0, previousOffset = 0;
  let start = 0, startOffset = 0, pendingWords = 0;

  function flush(end) {
    if (!pendingWords) return;
    if (end === start + 1) {
      upload(startOffset * 4, batches[start]);
    } else {
      const words = new Uint32Array(pendingWords);
      let cursor = 0;
      for (let i = start; i < end; i++) {
        words.set(batches[i], cursor);
        cursor += batches[i].length;
      }
      upload(startOffset * 4, words);
    }
    pendingWords = 0;
  }

  for (const [index, batch] of batches.entries()) {
    const before = previous[index];
    if (batch === before && offset === previousOffset) {
      flush(index);
    } else if (batch.length) {
      if (!pendingWords) {
        start = index;
        startOffset = offset;
      }
      pendingWords += batch.length;
    }
    offset += batch.length;
    previousOffset += before?.length ?? 0;
  }
  flush(batches.length);
}

// A depth format copies can read and write, so a still frame's solid world can be kept.
export const depthFormat = 'depth32float';

export async function desktopRenderer(device, format, waterFormat, viewBuffer, width, depth, rasterSun, canvas, atlasLayers) {
  const atlas = device.createTexture({
    size: [atlasSide, atlasSide, atlasLayers], format: 'rgba8unorm-srgb', mipLevelCount: mipLevels,
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  });
  const repeat = { addressModeU: 'repeat', addressModeV: 'repeat' };
  const nearest = device.createSampler(repeat);
  const filtered = device.createSampler({
    ...repeat, magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8,
  });
  const atlasView = atlas.createView({ dimension: '2d-array' });
  const shadowSampler = rasterSun ? device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' }) : null;
  const shadow = rasterSun ? device.createTexture({
    size: [2048, 2048], format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  }).createView() : null;
  const response = await fetch(new URL('./desktop.wgsl', import.meta.url), { cache: 'no-cache' });
  if (!response.ok) throw new Error('Could not load the Ur WebGPU shader.');
  const shader = device.createShaderModule({ code: await response.text() });
  let traceSide = 2;
  const shadowPipeline = rasterSun ? await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: shader, entryPoint: 'shadowVertex' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
  }) : null;
  const historyFormats = ['r32uint'];
  // The last frame's sunlight, depth and face, kept at the drawing buffer's size.
  const historyFor = () => rasterSun ? [] : Array.from({ length: 2 }, () => historyFormats.map(historyFormat => device.createTexture({
    size: [canvas.width, canvas.height], format: historyFormat,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })));
  let historyTextures = historyFor();
  let history = historyTextures.map(pair => pair.map(texture => texture.createView()));
  // Sky light is traced at half the drawing buffer's size, after the frame whose
  // surfaces it lights; the next frame reads it back.
  const skyFor = () => rasterSun ? [] : [0, 1].map(() => device.createTexture({
    size: halfSize(canvas.width, canvas.height), format: 'rgba32uint',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  }));
  let skyTextures = skyFor();
  let skyViews = skyTextures.map(texture => texture.createView());
  const targets = rasterSun ? [{ format }] : [{ format }, ...historyFormats.map(format => ({ format }))];
  const backgroundTargets = targets.map((target, index) => index ? { ...target, writeMask: 0 } : target);
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto', primitive: { topology: 'triangle-list', cullMode: 'back' },
    vertex: { module: shader, entryPoint: 'vertex' },
    fragment: { module: shader, entryPoint: rasterSun ? 'rasterFragment' : 'fragment', targets },
    depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
  });
  const modelPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', primitive: { topology: 'triangle-list', cullMode: 'back' },
    vertex: { module: shader, entryPoint: 'modelVertex', buffers: [{ arrayStride: archVertexWords * 4, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32' },
    ] }] },
    fragment: { module: shader, entryPoint: rasterSun ? 'rasterFragment' : 'fragment', targets },
    depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
  });
  // Water draws after the solid world, blending in linear light.
  const waterTarget = { format: waterFormat, blend: {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  } };
  const farSeaPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: shader, entryPoint: 'farSeaVertex' },
    fragment: { module: shader, entryPoint: 'farSeaFragment', targets: [{ format: waterFormat }] },
    depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
  });
  const farSeaBackPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: shader, entryPoint: 'farSeaBackVertex' },
    fragment: { module: shader, entryPoint: 'farSeaBackFragment', targets: [{ format: waterFormat }] },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less' },
  });
  // Clouds blend far to near, each laying down its depth first so only its
  // nearest faces show. Rain falls over the whole view.
  const cloudDepthPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', primitive: { topology: 'triangle-list', cullMode: 'back' },
    vertex: { module: shader, entryPoint: 'cloudVertex' },
    fragment: { module: shader, entryPoint: 'cloudDepthFragment', targets: [{ format: waterFormat, writeMask: 0 }] },
    depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
  });
  const cloudPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', primitive: { topology: 'triangle-list', cullMode: 'back' },
    vertex: { module: shader, entryPoint: 'cloudVertex' },
    fragment: { module: shader, entryPoint: 'cloudFragment', targets: [waterTarget] },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const spritePipeline = await device.createRenderPipelineAsync({
    layout: 'auto', primitive: { topology: 'triangle-list' },
    vertex: { module: shader, entryPoint: 'spriteVertex', buffers: [{ arrayStride: archVertexWords * 4, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32' },
    ] }] },
    fragment: { module: shader, entryPoint: 'spriteFragment', targets: [waterTarget] },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less' },
  });
  const rainPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: shader, entryPoint: 'farSeaVertex' },
    fragment: { module: shader, entryPoint: 'rainFragment', targets: [{ format: waterFormat, blend: {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    } }] },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
  });
  const waterPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: shader, entryPoint: 'waterVertex' },
    fragment: { module: shader, entryPoint: rasterSun ? 'rasterWaterFragment' : 'waterFragment', targets: [waterTarget] },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const skyTracePipeline = rasterSun ? null : await device.createComputePipelineAsync({
    layout: 'auto', compute: { module: shader, entryPoint: 'skyTrace' },
  });
  const skyPipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module: shader, entryPoint: 'skyVertex' },
    fragment: { module: shader, entryPoint: 'skyFragment', targets: backgroundTargets },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const makeBuffer = (size, usage) => device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
  const buffer = makeBuffer(maxQuads * wordsPerQuad * 4, GPUBufferUsage.STORAGE);
  const movingBuffer = makeBuffer((1 << 16) * wordsPerQuad * 4, GPUBufferUsage.STORAGE);
  const poses = makeBuffer(poseCount * 8 * 4, GPUBufferUsage.STORAGE);
  const light = makeBuffer(12 * 4, GPUBufferUsage.UNIFORM);
  const lamps = makeBuffer(128 * 8 * 4, GPUBufferUsage.STORAGE);
  const lampCells = makeBuffer(width * depth * 8, GPUBufferUsage.STORAGE);
  let lampList = makeBuffer(16, GPUBufferUsage.STORAGE);
  const volumeWords = 1092;
  const deckWords = 132;
  const volumeBuffer = makeBuffer(rasterSun ? 4 : width * depth * 4 * volumeWords * 4, GPUBufferUsage.STORAGE);
  const deckBuffer = makeBuffer(rasterSun ? 4 : width * depth * (8 + 64 + deckWords) * 4, GPUBufferUsage.STORAGE);
  const emission = makeBuffer(atlasLayers * 4 * 4, GPUBufferUsage.STORAGE);
  const lightingBuffer = makeBuffer(8 * 4, GPUBufferUsage.UNIFORM);
  let materialBuffer = rasterSun ? null : makeBuffer(width * depth * 4 * 8, GPUBufferUsage.STORAGE);
  const lightingAvailable = Object.freeze(lightingDefaults.map((_, i) => !rasterSun || i === 7));
  let settings;
  let lightReach = 4;
  let staticBatches = [];
  let meshBatches = [];
  let indexedMesh;
  const materialCache = new WeakMap();
  const planning = device.createTexture({
    size: [width, depth], format: 'r8uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const layer = device.createTexture({
    size: [width, depth], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const seaWidth = width + 2 * seaRing, seaDepth = depth + 2 * seaRing;
  const seaBuffer = makeBuffer(seaUniformFloats * 4, GPUBufferUsage.UNIFORM);
  const exposure = device.createTexture({
    size: [seaWidth, seaDepth], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const weatherBuffer = makeBuffer(weatherFloats * 4, GPUBufferUsage.UNIFORM);
  const parcelBindings = [{ binding: 16, resource: planning.createView() }, { binding: 20, resource: layer.createView() }];
  const bufferAt = (binding, buffer) => ({ binding, resource: { buffer } });
  const bind = (pipeline, entries) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
  const tiles = [{ binding: 2, resource: atlasView }, { binding: 3, resource: nearest },
    { binding: 12, resource: filtered }];
  const air = bufferAt(23, weatherBuffer);
  const sky = bind(skyPipeline, [bufferAt(1, viewBuffer), bufferAt(5, light), air]);
  const spriteGroup = bind(spritePipeline, [bufferAt(1, viewBuffer), bufferAt(5, light), tiles[0], tiles[1], air]);
  function colorEntries(index) {
    const color = [bufferAt(1, viewBuffer), bufferAt(4, poses), bufferAt(5, light),
      ...tiles, bufferAt(8, lamps), bufferAt(9, emission), bufferAt(10, lampCells), bufferAt(11, lampList),
      ...parcelBindings, bufferAt(13, volumeBuffer), bufferAt(14, deckBuffer), bufferAt(17, lightingBuffer), air];
    if (rasterSun) color.push({ binding: 6, resource: shadow }, { binding: 7, resource: shadowSampler });
    else color.push({ binding: 15, resource: history[index][0] }, bufferAt(18, materialBuffer),
      { binding: 19, resource: skyViews[index] });
    return color;
  }
  function bindings(quads) {
    const geometry = [bufferAt(0, quads), bufferAt(1, viewBuffer), bufferAt(4, poses), bufferAt(5, light)];
    return {
      shadow: rasterSun ? bind(shadowPipeline, geometry) : null,
      color: (rasterSun ? [null] : history).map((_, index) =>
        bind(pipeline, [bufferAt(0, quads), ...colorEntries(index)])),
    };
  }
  const seaEntries = [bufferAt(21, seaBuffer), { binding: 22, resource: exposure.createView() }];
  function waterBindings(quads) {
    const entries = [bufferAt(0, quads), bufferAt(1, viewBuffer), bufferAt(4, poses), bufferAt(5, light),
      ...tiles, ...parcelBindings, bufferAt(17, lightingBuffer), ...seaEntries, air];
    if (!rasterSun) entries.push(bufferAt(9, emission), bufferAt(13, volumeBuffer),
      bufferAt(14, deckBuffer), bufferAt(18, materialBuffer));
    return bind(waterPipeline, entries);
  }
  const farSeaEntries = [bufferAt(1, viewBuffer), bufferAt(5, light), ...parcelBindings,
    bufferAt(17, lightingBuffer), ...seaEntries, air];
  const farSea = bind(farSeaPipeline, farSeaEntries);
  const farSeaBack = bind(farSeaBackPipeline, farSeaEntries);
  // Quad lists that grow with the city, uploaded a changed batch at a time.
  const growing = () => ({ buffer: makeBuffer(wordsPerQuad * 4, GPUBufferUsage.STORAGE), batches: [], count: 0 });
  const bed = growing(), lotWater = growing(), oceanWater = growing();
  // The utility network drawn over a utility map layer.
  const network = growing();
  // The ghost of a planned road or canal (quads with the ghost slot, see desktop.wgsl).
  const ghost = growing();
  let archBuffer = null, archCount = 0;
  // Smooth models posed this frame (wildlife), drawn like the arches.
  let posedModelBuffer = null, posedModelCount = 0;
  // Translucent sprites (ash, spray), sorted far to near by the core.
  let spriteBuffer = null, spriteCount = 0;
  const rain = bind(rainPipeline, [bufferAt(1, viewBuffer), bufferAt(5, light), air]);
  // Cloud bodies share one quad list; each draws its own range in its own pose.
  let cloudBodies = [], cloudGroups = null, cloudOrder = [], cloudPoses = new Float32Array(0);
  const cloudPoseBuffer = makeBuffer(33 * 8 * 4, GPUBufferUsage.STORAGE);
  let bound;
  // The sky trace's groups, made again when the depth texture or a buffer changes.
  let skyGroups = null, skyDepth = null;
  // Trace the frame just written (history[1 - index]), reusing sky[index].
  function skyGroup(depthTexture, index) {
    if (!skyGroups || skyDepth !== depthTexture) {
      skyDepth = depthTexture;
      const depthView = depthTexture.createView();
      skyGroups = [0, 1].map(previous => bind(skyTracePipeline, [bufferAt(1, viewBuffer), bufferAt(4, poses),
        bufferAt(5, light),
        ...tiles.filter(entry => entry.binding !== 3), bufferAt(13, volumeBuffer), bufferAt(14, deckBuffer),
        bufferAt(17, lightingBuffer), bufferAt(18, materialBuffer), air,
        { binding: 15, resource: history[1 - previous][0] }, { binding: 19, resource: skyViews[previous] },
        { binding: 24, resource: depthView }, { binding: 25, resource: skyViews[1 - previous] }]));
    }
    return skyGroups[index];
  }
  function rebind() {
    skyGroups = null;
    bound = {
      stationary: bindings(buffer), moving: bindings(movingBuffer), bed: bindings(bed.buffer),
      network: bindings(network.buffer), ghost: bindings(ghost.buffer),
      arches: (rasterSun ? [null] : history).map((_, index) => bind(modelPipeline, colorEntries(index))),
      lotWater: waterBindings(lotWater.buffer), oceanWater: waterBindings(oceanWater.buffer),
    };
  }
  rebind();
  function replaceQuads(list, batches) {
    const words = batches.reduce((total, batch) => total + batch.length, 0);
    let previous = list.batches;
    if (words * 4 > list.buffer.size) {
      list.buffer.destroy();
      list.buffer = makeBuffer(Math.ceil(words * 1.25 / wordsPerQuad) * wordsPerQuad * 4, GPUBufferUsage.STORAGE);
      previous = [];
      rebind();
    }
    uploadSceneBatches(batches, previous, (offset, data) => device.queue.writeBuffer(list.buffer, offset, data));
    list.batches = batches;
    list.count = words / wordsPerQuad;
  }
  let raining = false;
  let nearSeaReady = false, seaState = [1, 0, 0, 0], seaSeconds = 0;
  function writeSea() {
    device.queue.writeBuffer(seaBuffer, 0, seaUniform(seaState, seaSeconds, width, depth, nearSeaReady));
  }
  function writeExposure(values) {
    device.queue.writeTexture({ texture: exposure }, values, { bytesPerRow: seaWidth * 4 }, [seaWidth, seaDepth]);
  }
  writeExposure(new Float32Array(seaWidth * seaDepth).fill(1));
  writeSea();
  function writeStorage(target, data) {
    if (data.byteLength > target.size) {
      target.destroy();
      target = makeBuffer(data.byteLength, GPUBufferUsage.STORAGE);
    }
    if (data.byteLength) device.queue.writeBuffer(target, 0, data);
    return target;
  }
  function uploadMaterials() {
    if (indexedMesh === meshBatches) return;
    const tableWords = width * depth * 4 * 2;
    const chunks = new Map();
    for (const batch of meshBatches) {
      let indexed = materialCache.get(batch);
      if (!indexed) {
        indexed = meshMaterials(batch, width, depth);
        materialCache.set(batch, indexed);
      }
      for (const [cell, entries] of indexed) {
        const previous = chunks.get(cell);
        if (!previous) {
          chunks.set(cell, entries);
          continue;
        }
        const combined = new Uint32Array(previous.length + entries.length);
        combined.set(previous);
        combined.set(entries, previous.length);
        chunks.set(cell, combined.sort());
      }
    }
    const wordCount = [...chunks.values()].reduce((total, entries) => total + entries.length, tableWords);
    const table = new Uint32Array(wordCount);
    let offset = tableWords;
    for (const [cell, entries] of chunks) {
      table[cell * 2] = offset;
      table[cell * 2 + 1] = entries.length;
      table.set(entries, offset);
      offset += entries.length;
    }
    const previous = materialBuffer;
    materialBuffer = writeStorage(materialBuffer, table);
    indexedMesh = meshBatches;
    if (previous !== materialBuffer) rebind();
  }
  function uploadLamps() {
    const cells = Array.from({ length: width * depth }, () => []);
    for (const batch of staticBatches) {
      for (let i = 0; i < batch.length; i += 4) {
        const x = batch[i], z = batch[i + 2];
        const minX = Math.max(0, Math.floor((x - lightReach) / 8));
        const maxX = Math.min(width - 1, Math.floor((x + lightReach) / 8));
        const minZ = Math.max(0, Math.floor((z - lightReach) / 8));
        const maxZ = Math.min(depth - 1, Math.floor((z + lightReach) / 8));
        const lamp = batch.subarray(i, i + 4);
        for (let cz = minZ; cz <= maxZ; cz++) {
          for (let cx = minX; cx <= maxX; cx++) cells[cx + cz * width].push(lamp);
        }
      }
    }
    const ranges = new Uint32Array(cells.length * 2);
    let count = 0;
    for (const [index, cell] of cells.entries()) {
      ranges[index * 2] = count;
      ranges[index * 2 + 1] = cell.length;
      count += cell.length;
    }
    const positions = new Float32Array(count * 4);
    let offset = 0;
    for (const cell of cells) {
      for (const lamp of cell) {
        positions.set(lamp, offset);
        offset += 4;
      }
    }
    device.queue.writeBuffer(lampCells, 0, ranges);
    const previous = lampList;
    lampList = writeStorage(lampList, positions);
    if (previous !== lampList) rebind();
  }
  let movingCount = 0, sunlit = false, shadowDirty = true;
  let count = 0;
  let terrainRanges = [];
  let historyIndex = 0, historyValid = false, movingSun = false;
  let lastSun;
  const parcels = new Map();
  const pickState = { minY: 0, maxY: 6, cutMask: null };
  let staticPoses;
  const overlay = makeParcelOverlay(width, depth,
    marks => device.queue.writeTexture({ texture: planning }, marks, { bytesPerRow: width }, [width, depth]),
    colors => device.queue.writeTexture({ texture: layer }, colors, { bytesPerRow: width * 4 }, [width, depth]));
  const renderer = {
    lightingAvailable,
    usesSunVolumes: !rasterSun,
    setLighting(values) {
      const next = lightingDefaults.map((value, i) => lightingAvailable[i]
        ? Math.max(0, Math.min(lightingMaxima[i], Math.trunc(values[i] ?? value) || 0)) : value);
      if (settings && next.every((value, index) => value === settings[index])) return;
      const hadMaterials = settings?.[0] || settings?.[3];
      const resetHistory = !settings || next.slice(0, 3).some((value, i) => value !== settings[i]);
      settings = next;
      const [sky, rays, detail, reflections, street, car, building, reach] = settings;
      traceSide = [4, 2, 1][detail];
      const metres = 4 * (reach + 1);
      if (metres !== lightReach) {
        lightReach = metres;
        uploadLamps();
      }
      if (!hadMaterials && (sky || reflections) && meshBatches.length) uploadMaterials();
      device.queue.writeBuffer(lightingBuffer, 0, new Uint32Array([sky ? 1 << rays : 0, reflections, street, car,
        building, metres * 4, 0, 0]));
      if (resetHistory) historyValid = false;
    },
    // The canvas has a new size, so the saved lighting no longer lines up with it.
    resize() {
      if (rasterSun) return;
      for (const pair of historyTextures) for (const texture of pair) texture.destroy();
      historyTextures = historyFor();
      history = historyTextures.map(pair => pair.map(texture => texture.createView()));
      for (const texture of skyTextures) texture.destroy();
      skyTextures = skyFor();
      skyViews = skyTextures.map(texture => texture.createView());
      historyValid = false;
      rebind();
    },
    preview: overlay.preview,
    cutaway(mask) {
      pickState.cutMask = mask;
      overlay.cutaway(mask);
    },
    configureSun(volumeStride, deckStride) {
      if (volumeStride !== volumeWords || deckStride !== deckWords) throw new Error('Incompatible Ur sunlight volume layout.');
    },
    sunVolumes(batches, decks) {
      for (const [first, words] of batches) {
        device.queue.writeBuffer(volumeBuffer, first * 4 * volumeWords * 4, words);
      }
      if (decks) {
        const grid = buildDeckGrid(decks, staticPoses, width, depth);
        if (grid.byteLength > deckBuffer.size) throw new Error('Ur deck shadows exceed the browser volume capacity.');
        device.queue.writeBuffer(deckBuffer, 0, grid);
      }
    },
    water(batches) { replaceQuads(lotWater, batches); },
    network(words) {
      replaceQuads(network, words.length ? [words] : []);
      historyValid = false;
    },
    ghost(words, lots) {
      overlay.ghost(words.length ? lots : null);
      if (!words.length && !ghost.count) return;
      replaceQuads(ghost, words.length ? [words] : []);
      historyValid = false;
    },
    cloudMeshes(meshes) {
      const words = joinWords(meshes);
      const quads = makeBuffer(words.byteLength, GPUBufferUsage.STORAGE);
      device.queue.writeBuffer(quads, 0, words);
      let first = 0;
      cloudBodies = meshes.map(mesh => {
        const body = { first, count: mesh.length / wordsPerQuad };
        first += body.count;
        return body;
      });
      const posed = [bufferAt(0, quads), bufferAt(1, viewBuffer), bufferAt(4, cloudPoseBuffer)];
      cloudGroups = {
        depth: bind(cloudDepthPipeline, posed),
        color: bind(cloudPipeline, [...posed, bufferAt(5, light), air]),
      };
    },
    // Pose 0 marks an unposed quad, so body i takes pose i + 1.
    clouds(poses) {
      cloudPoses = poses.slice();
      device.queue.writeBuffer(cloudPoseBuffer, 8 * 4, cloudPoses);
    },
    weather(values) {
      device.queue.writeBuffer(weatherBuffer, 0, values);
      raining = rains(values);
    },
    ocean(floor, surface) {
      replaceQuads(bed, floor);
      replaceQuads(oceanWater, surface);
      nearSeaReady = true;
      writeSea();
      if (settings[0] || settings[3]) uploadMaterials();
      historyValid = false;
    },
    arches(batches) {
      const length = batches.reduce((total, vertices) => total + vertices.length, 0);
      archCount = length / archVertexWords;
      if (!length) return;
      if (!archBuffer || length * 4 > archBuffer.size) {
        archBuffer?.destroy();
        archBuffer = makeBuffer(length * 4, GPUBufferUsage.VERTEX);
      }
      let offset = 0;
      for (const vertices of batches) {
        if (vertices.length) device.queue.writeBuffer(archBuffer, offset, vertices);
        offset += vertices.byteLength;
      }
    },
    sprites(vertices) {
      spriteCount = vertices.length / archVertexWords;
      if (!spriteCount) return;
      if (!spriteBuffer || vertices.byteLength > spriteBuffer.size) {
        spriteBuffer?.destroy();
        spriteBuffer = makeBuffer(Math.max(vertices.byteLength, 65536), GPUBufferUsage.VERTEX);
      }
      device.queue.writeBuffer(spriteBuffer, 0, vertices);
    },
    movingModels(vertices) {
      posedModelCount = vertices.length / archVertexWords;
      if (!posedModelCount) return;
      if (!posedModelBuffer || vertices.byteLength > posedModelBuffer.size) {
        posedModelBuffer?.destroy();
        posedModelBuffer = makeBuffer(Math.max(vertices.byteLength, 65536), GPUBufferUsage.VERTEX);
      }
      device.queue.writeBuffer(posedModelBuffer, 0, vertices);
    },
    sea(state, seconds) {
      seaState = Array.from(state);
      seaSeconds = seconds;
      writeSea();
    },
    exposure: writeExposure,
    textures(bytes, palette) {
      for (let level = 0, side = atlasSide; level < mipLevels; level++, side /= 2) {
        device.queue.writeTexture({ texture: atlas, mipLevel: level }, bytes,
          { bytesPerRow: side * 4, rowsPerImage: side }, [side, side, atlasLayers]);
        if (side > 1) bytes = downsampleAtlas(bytes, side, atlasLayers);
      }
      device.queue.writeBuffer(emission, 0, palette);
    },
    poses(values, first = 0) {
      device.queue.writeBuffer(poses, first * 8 * 4, values);
      if (first === 0) staticPoses = values.slice();
      shadowDirty = true;
    },
    staticLights(batches) {
      staticBatches = batches;
      uploadLamps();
    },
    frame(words, lighting, headlights) {
      movingCount = words.length / wordsPerQuad;
      if (movingCount && words.byteLength <= movingBuffer.size) device.queue.writeBuffer(movingBuffer, 0, words);
      else if (movingCount) throw new Error('Ur traffic exceeds the browser mesh capacity.');
      device.queue.writeBuffer(light, 0, lighting);
      if (headlights.length) device.queue.writeBuffer(lamps, 0, headlights);
      const sun = lighting.slice(0, 3);
      if (lastSun) {
        const delta = Math.hypot(...sun.map((value, i) => value - lastSun[i]));
        movingSun = delta > 0.001;
        if (delta > 0.05) historyValid = false;
      }
      lastSun = sun;
      sunlit = lighting[4] > 0 && lighting[1] > 0;
      shadowDirty = true;
    },
    drawShadows(encoder) {
      if (!shadowDirty) return;
      shadowDirty = false;
      const pass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: {
        view: shadow, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store',
      } });
      if (sunlit) {
        pass.setPipeline(shadowPipeline);
        if (count) {
          pass.setBindGroup(0, bound.stationary.shadow);
          pass.draw(6, count);
        }
        if (movingCount) {
          pass.setBindGroup(0, bound.moving.shadow);
          pass.draw(6, movingCount);
        }
      }
      pass.end();
    },
    replace(batches, landingLots) {
      const wordCount = batches.reduce((total, words) => total + words.length, 0);
      if (wordCount / wordsPerQuad > maxQuads) throw new Error('Ur scene exceeds the browser mesh capacity.');
      overlay.landings(landingLots);
      terrainRanges = indexSceneBatches(parcels, width, batches, pickState);
      uploadSceneBatches(batches, meshBatches, (offset, words) => device.queue.writeBuffer(buffer, offset, words));
      count = wordCount / wordsPerQuad;
      meshBatches = batches;
      if (settings[0] || settings[3]) uploadMaterials();
      historyValid = false;
      shadowDirty = true;
    },
    historyState(sameCamera) { return [Number(historyValid), movingSun ? 4 : 64, Number(sameCamera), traceSide]; },
    historyAttachments() {
      return history[1 - historyIndex].map(view => ({ view, loadOp: 'clear', storeOp: 'store' }));
    },
    draw(pass, projection) {
      pass.setPipeline(pipeline);
      if (count) {
        pass.setBindGroup(0, bound.stationary.color[historyIndex]);
        drawVisibleSceneRanges(terrainRanges, projection, (first, visible) => pass.draw(6, visible, 0, first));
      }
      if (movingCount) {
        pass.setBindGroup(0, bound.moving.color[historyIndex]);
        pass.draw(6, movingCount);
      }
      if (bed.count) {
        pass.setBindGroup(0, bound.bed.color[historyIndex]);
        pass.draw(6, bed.count);
      }
      if (network.count) {
        pass.setBindGroup(0, bound.network.color[historyIndex]);
        pass.draw(6, network.count);
      }
      if (ghost.count) {
        pass.setBindGroup(0, bound.ghost.color[historyIndex]);
        pass.draw(6, ghost.count);
      }
      if (archCount) {
        pass.setPipeline(modelPipeline);
        pass.setBindGroup(0, bound.arches[historyIndex]);
        pass.setVertexBuffer(0, archBuffer);
        pass.draw(archCount);
      }
      if (posedModelCount) {
        pass.setPipeline(modelPipeline);
        pass.setBindGroup(0, bound.arches[historyIndex]);
        pass.setVertexBuffer(0, posedModelBuffer);
        pass.draw(posedModelCount);
      }
      pass.setPipeline(skyPipeline);
      pass.setBindGroup(0, sky);
      pass.draw(3);
    },
    // Follows [draw]'s pass: light the half-resolution sky from what it wrote.
    traceSky(encoder, depthTexture) {
      if (rasterSun) return;
      if (settings[0]) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(skyTracePipeline);
        pass.setBindGroup(0, skyGroup(depthTexture, historyIndex));
        pass.dispatchWorkgroups(...halfSize(canvas.width, canvas.height).map(side => Math.ceil(side / 8)));
        pass.end();
      }
      historyIndex ^= 1;
      historyValid = true;
    },
    drawWater(pass, projection) {
      pass.setPipeline(nearSeaReady ? farSeaBackPipeline : farSeaPipeline);
      pass.setBindGroup(0, nearSeaReady ? farSeaBack : farSea);
      pass.draw(3);
      pass.setPipeline(waterPipeline);
      for (const [list, group] of [[oceanWater, bound.oceanWater], [lotWater, bound.lotWater]]) {
        if (!list.count) continue;
        pass.setBindGroup(0, group);
        pass.draw(6, list.count);
      }
      if (cloudGroups) {
        cloudOrder = farToNear(cloudPoses, projection);
        for (const i of cloudOrder) {
          const { first, count } = cloudBodies[i];
          pass.setPipeline(cloudDepthPipeline);
          pass.setBindGroup(0, cloudGroups.depth);
          pass.draw(6, count, 0, first);
          pass.setPipeline(cloudPipeline);
          pass.setBindGroup(0, cloudGroups.color);
          pass.draw(6, count, 0, first);
        }
      }
      if (spriteCount) {
        pass.setPipeline(spritePipeline);
        pass.setBindGroup(0, spriteGroup);
        pass.setVertexBuffer(0, spriteBuffer);
        pass.draw(spriteCount);
      }
      if (raining) {
        pass.setPipeline(rainPipeline);
        pass.setBindGroup(0, rain);
        pass.draw(3);
      }
    },
    pick(u, v, camera, aspect) { return pickScene(parcels, width, depth, u, v, camera, staticPoses, aspect, pickState); },
  };
  // Frames since anything the solid pass draws last changed. Methods that only
  // feed the water, clouds, sprites and drawing leave it; the per-frame uploads
  // count as a change only when their data differs; every other method is one.
  let changed = true, stillFrames = 0;
  const kept = new Map();
  const differs = (key, values) => {
    const last = kept.get(key);
    let same = last && last.length === values.length;
    for (let i = 0; same && i < values.length; i++) same = last[i] === values[i];
    if (!same) kept.set(key, values.slice());
    return !same;
  };
  const passive = new Set(['draw', 'drawWater', 'traceSky', 'drawShadows', 'historyState', 'historyAttachments',
    'pick', 'clouds', 'sprites', 'sea', 'exposure', 'settle']);
  const compared = {
    frame: (words, lighting, headlights) => differs('words', words) | differs('light', lighting) | differs('lamps', headlights),
    poses: (values, first = 0) => first === 0 || differs(`poses${first}`, values),
    movingModels: vertices => differs('models', vertices),
    // The rain clock moves only the rings on puddles, which need wet ground.
    weather: values => differs('weather', values[1] > 0 ? values : Float32Array.from(values, (v, i) => i === 7 ? 0 : v)),
    preview: (...args) => differs('preview', args),
  };
  for (const [name, method] of Object.entries(renderer)) {
    if (typeof method !== 'function' || passive.has(name)) continue;
    const test = compared[name];
    renderer[name] = function (...args) {
      if (!test || test(...args)) changed = true;
      return method.apply(this, args);
    };
  }
  renderer.settle = () => {
    stillFrames = changed ? 0 : stillFrames + 1;
    changed = false;
    return stillFrames;
  };
  renderer.setLighting(lightingDefaults);
  return renderer;
}

export function pickScene(parcels, width, depth, u, v, camera, staticPoses, aspect, { minY = 0, maxY = 6, cutMask } = {}) {
  const [ox, oz, dx, dz] = parcelRay(camera, u, v, aspect);
  const seaX = Math.floor(ox), seaZ = Math.floor(oz);
  const seaOpen = seaX >= 0 && seaX < width && seaZ >= 0 && seaZ < depth && cutMask?.[seaZ * width + seaX];
  const bottom = seaOpen ? minY : 0;
  let best = -1, height = -Infinity;
  const within = (value, low, span) => value >= low - 1e-6 && value <= low + span + 1e-6;
  const lowerX = ox + bottom * dx, lowerZ = oz + bottom * dz;
  const upperX = ox + maxY * dx, upperZ = oz + maxY * dz;
  const minZ = Math.max(0, Math.floor(Math.min(lowerZ, upperZ)) - 1);
  const maxZ = Math.min(depth - 1, Math.floor(Math.max(lowerZ, upperZ)) + 1);
  const minX = Math.max(0, Math.floor(Math.min(lowerX, upperX)) - 1);
  const maxX = Math.min(width - 1, Math.floor(Math.max(lowerX, upperX)) + 1);
  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      const lot = z * width + x;
      const words = parcels.get(lot);
      if (!words) continue;
      let lastPose = -1;
      let origin, direction;
      for (let i = 0; i < words.length; i += wordsPerQuad) {
        const pose = words[i + 3];
        if (pose !== lastPose) {
          if (pose && !staticPoses) continue;
          [origin, direction] = pose ? localRay(staticPoses, pose * 8, [ox, 0, oz], [dx, 1, dz])
            : [[ox - x, 0, oz - z], [dx, 1, dz]];
          lastPose = pose;
        }
        const word = words[i], face = (word >>> 25) & 7;
        const [rx, ry, rz] = origin, [vx, vy, vz] = direction;
        const qx = (word & 31) / 32, qz = ((word >>> 10) & 31) / 32;
        const qy = ((pose ? 0 : words[i + 5] | 0) + ((word >>> 5) & 31)) / 32;
        const w = (1 + ((word >>> 15) & 31)) / 32;
        const h = (1 + ((word >>> 20) & 31)) / 32;
        const drop = ((word >>> 28) & 7) / 8;
        let y, hit;
        if (face < 2 && Math.abs(vy) > 1e-9) {
          y = (qy + (face === 0 ? (1 - drop) / 32 : 0) - ry) / vy;
          hit = within(rx + vx * y, qx, w) && within(rz + vz * y, qz, h);
        } else if (face >= 2 && face < 4 && Math.abs(vx) > 1e-9) {
          y = (qx + (face === 2 ? 1 / 32 : 0) - rx) / vx;
          hit = within(ry + vy * y, qy, h) && within(rz + vz * y, qz, w);
        } else if (face >= 4 && Math.abs(vz) > 1e-9) {
          y = (qz + (face === 4 ? 1 / 32 : 0) - rz) / vz;
          hit = within(ry + vy * y, qy, h) && within(rx + vx * y, qx, w);
        }
        if (hit && y >= bottom && y > height) { height = y; best = lot; }
      }
    }
  }
  return best;
}

function localRay(poses, offset, origin, direction) {
  const [px, py, pz, scale, qx, qy, qz, qw] = poses.subarray(offset, offset + 8);
  function inverseRotate([x, y, z]) {
    const tx = 2 * (qz * y - qy * z);
    const ty = 2 * (qx * z - qz * x);
    const tz = 2 * (qy * x - qx * y);
    return [(x + qw * tx + qz * ty - qy * tz) * 0.25 / scale,
      (y + qw * ty + qx * tz - qz * tx) * 0.25 / scale,
      (z + qw * tz + qy * tx - qx * ty) * 0.25 / scale];
  }
  return [inverseRotate([origin[0] - px / 8, origin[1] - py / 8, origin[2] - pz / 8]), inverseRotate(direction)];
}
