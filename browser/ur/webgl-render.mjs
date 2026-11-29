import { cameraProjection } from './camera.mjs';
import { drawVisibleSceneRanges, indexSceneBatches, makeParcelOverlay, pickScene, uploadSceneBatches, wordsPerQuad } from './desktop-render.mjs?v=13';

const poseWidth = 256;
const poseRows = Math.ceil(17001 * 2 / poseWidth);
const atlasSide = 16;
const skyNight = [0.01, 0.015, 0.03];
const skyDay = [0.24, 0.38, 0.57];

const vertexSource = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in uvec4 quad;
layout(location = 1) in ivec4 origin;
uniform vec4 camera[3];
uniform highp sampler2D poses;
uniform bool sea;
out vec3 world;
out vec2 uv;
out vec3 normal;
flat out uint material;
flat out uint parcelTop;
const uint forward[] = uint[6](0u, 1u, 2u, 2u, 1u, 3u);
const uint reversed[] = uint[6](0u, 2u, 1u, 2u, 3u, 1u);
const vec3 normals[] = vec3[6](vec3(0, 1, 0), vec3(0, -1, 0), vec3(1, 0, 0),
  vec3(-1, 0, 0), vec3(0, 0, 1), vec3(0, 0, -1));

vec4 poseTexel(uint index) {
  return texelFetch(poses, ivec2(index % ${poseWidth}u, index / ${poseWidth}u), 0);
}

vec3 rotate(vec4 q, vec3 p) {
  vec3 t = 2.0 * cross(q.xyz, p);
  return p + q.w * t + cross(q.xyz, t);
}

void main() {
  uint corner = forward[gl_VertexID];
  if (sea) {
    world = vec3(float(corner & 1u) * 1024.0 - 256.0, 0, float(corner >> 1u) * 1024.0 - 256.0);
    uv = world.xz * 4.0;
    normal = normals[0];
    material = 3u;
    parcelTop = 1u;
  } else {
    uint word = quad.x;
    uint face = (word >> 25u) & 7u;
    if (face == 0u || face == 2u || face == 5u) corner = reversed[gl_VertexID];
    float height = float(1u + ((word >> 20u) & 31u));
    float u = float((corner & 1u) * (1u + ((word >> 15u) & 31u)));
    float v = float(corner >> 1u) * height;
    uint dipBits = (quad.y >> 16u) & 255u;
    if (face == 0u) dipBits >>= 2u * corner;
    float drop = float((word >> 28u) & 7u) / 8.0;
    if ((word >> 31u) != 0u) drop += float(dipBits & 3u) / 8.0;
    float up = corner < 2u ? 0.0 : v - drop;
    vec3 xyz = vec3(word & 31u, (word >> 5u) & 31u, (word >> 10u) & 31u);
    vec3 local;
    switch (face) {
      case 0u: local = vec3(u, 1.0 - drop, v); break;
      case 1u: local = vec3(u, 0, v); break;
      case 2u: local = vec3(1, up, u); break;
      case 3u: local = vec3(0, up, u); break;
      case 4u: local = vec3(u, up, 1); break;
      default: local = vec3(u, up, 0); break;
    }
    normal = normals[min(face, 5u)];
    world = (local + xyz + vec3(origin.xyz)) * 0.25;
    if (quad.w != 0u) {
      vec4 body = poseTexel(quad.w * 2u);
      vec4 rotation = poseTexel(quad.w * 2u + 1u);
      world = body.xyz + rotate(rotation, (local + xyz) * body.w);
      normal = rotate(rotation, normal);
    }
    uv = vec2(u, face < 2u ? v : height - up);
    material = quad.y & 65535u;
    parcelTop = face == 0u && origin.w < 10601 ? 1u : 0u;
  }
  vec4 point = vec4(world, 1);
  gl_Position = vec4(dot(camera[0], point), dot(camera[1], point), 2.0 * dot(camera[2], point) - 1.0, 1);
}
`;

const fragmentSource = `#version 300 es
precision highp float;
precision highp int;
in vec3 world;
in vec2 uv;
in vec3 normal;
flat in uint material;
flat in uint parcelTop;
uniform highp sampler2DArray atlas;
uniform highp usampler2D marks;
uniform sampler2D layers;
uniform sampler2D emission;
uniform vec3 eye;
uniform vec4 sun;
uniform vec3 sunlight;
uniform vec2 fog;
uniform bool sea;
out vec4 pixel;

vec3 displayColor(vec3 value) {
  vec3 over = max(value - 0.6, 0.0);
  vec3 mapped = min(value, 0.6) + 0.4 * (1.0 - exp(-over / 0.4));
  return mix(mapped * 12.92, 1.055 * pow(max(mapped, 0.0), vec3(1.0 / 2.4)) - 0.055,
    greaterThan(mapped, vec3(0.0031308)));
}

vec3 tint(vec3 color, vec4 layer, uint mark) {
  color = mix(color, layer.rgb, layer.a);
  if ((mark & 64u) != 0u) color = mix(color, vec3(0.35, 0.75, 0.71), 0.62);
  if ((mark & 32u) != 0u) color = mix(color, vec3(0.83, 0.95, 0.88), 0.26);
  if ((mark & 16u) != 0u) color = mix(color, vec3(0.96, 0.33, 0.12), 0.68);
  uint plan = mark & 7u;
  if (plan == 1u) return mix(color, vec3(0.27, 0.77, 0.66), 0.50);
  if (plan == 2u) return mix(color, vec3(0.85, 0.44, 0.18), 0.48);
  if (plan == 3u) return mix(color, vec3(0.92, 0.29, 0.20), 0.70);
  if (plan == 4u) return mix(color, vec3(1.0, 0.80, 0.45), 0.55);
  return color;
}

void main() {
  ivec2 lot = ivec2(floor(world.xz / 8.0));
  bool inside = all(greaterThanEqual(lot, ivec2(0))) && all(lessThan(lot, textureSize(marks, 0)));
  uint mark = inside ? texelFetch(marks, lot, 0).r : 0u;
  if (sea && (mark & 8u) != 0u) discard;
  vec3 n = normalize(normal);
  float day = smoothstep(-0.15, 0.25, sun.y);
  vec3 ambient = mix(vec3(0.016, 0.026, 0.047), vec3(0.15, 0.25, 0.40), day);
  ambient *= 0.55 + 0.45 * clamp(n.y, 0.0, 1.0);
  vec3 direct = sunlight * max(dot(n, sun.xyz), 0.0);
  vec3 radiance = texelFetch(emission, ivec2(int(material), 0), 0).rgb * 5.0;
  vec3 color = texture(atlas, vec3(uv, float(material))).rgb * (ambient + direct + radiance);
  float distance = length(world - eye);
  float haze = clamp((distance - fog.x) / max(fog.y - fog.x, 0.001), 0.0, 1.0);
  vec3 horizon = mix(vec3(${skyNight.join(", ")}), vec3(${skyDay.join(", ")}), day);
  color = displayColor(mix(color, horizon, haze * haze));
  if (parcelTop != 0u && inside) color = tint(color, texelFetch(layers, lot, 0), mark);
  pixel = vec4(color, 1);
}
`;

function program(gl) {
  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  const pipeline = gl.createProgram();
  for (const shader of [compile(gl.VERTEX_SHADER, vertexSource), compile(gl.FRAGMENT_SHADER, fragmentSource)]) {
    gl.attachShader(pipeline, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(pipeline);
  if (!gl.getProgramParameter(pipeline, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pipeline));
  return pipeline;
}

export function webglRenderer(canvas, width, depth, atlasLayers) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) throw new Error('Ur needs WebGPU or WebGL 2 to display its 3D world.');
  const pipeline = program(gl);
  gl.useProgram(pipeline);
  const uniform = name => gl.getUniformLocation(pipeline, name);
  const cameraMatrix = uniform('camera[0]'), eye = uniform('eye'), sea = uniform('sea');
  const sun = uniform('sun'), sunlight = uniform('sunlight'), fog = uniform('fog');

  function texture(name, unit, target, filter = gl.NEAREST) {
    const value = gl.createTexture();
    const bind = () => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, value);
    };
    bind();
    gl.uniform1i(uniform(name), unit);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return bind;
  }

  const bindAtlas = texture('atlas', 0, gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 5, gl.SRGB8_ALPHA8, atlasSide, atlasSide, atlasLayers);
  const bindPose = texture('poses', 1, gl.TEXTURE_2D);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, poseWidth, poseRows);
  const bindMarks = texture('marks', 2, gl.TEXTURE_2D);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8UI, width, depth);
  const bindLayers = texture('layers', 3, gl.TEXTURE_2D);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, depth);
  const bindEmission = texture('emission', 4, gl.TEXTURE_2D);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, atlasLayers, 1);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const overlay = makeParcelOverlay(width, depth, marks => {
    bindMarks();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, depth, gl.RED_INTEGER, gl.UNSIGNED_BYTE, marks);
  }, layers => {
    bindLayers();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, depth, gl.RGBA, gl.UNSIGNED_BYTE, layers);
  });

  function mesh(usage) {
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    function instanceOffset(first) {
      const stride = wordsPerQuad * 4;
      gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_INT, stride, first * stride);
      gl.vertexAttribIPointer(1, 4, gl.INT, stride, first * stride + 16);
    }
    for (let attribute = 0; attribute < 2; attribute++) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribDivisor(attribute, 1);
    }
    instanceOffset(0);
    let count = 0, capacity = 0, firstInstance = 0;
    return {
      replace(batches, previous) {
        const wordCount = batches.reduce((total, words) => total + words.length, 0);
        const bytes = wordCount * 4;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        if (bytes > capacity || bytes < capacity / 2) {
          // Reserve a quarter more for edits and release it on large shrinks.
          capacity = bytes + Math.ceil(bytes / 16) * 4;
          gl.bufferData(gl.ARRAY_BUFFER, capacity, usage);
          previous = [];
        }
        uploadSceneBatches(batches, previous, (offset, words) => gl.bufferSubData(gl.ARRAY_BUFFER, offset, words));
        count = wordCount / wordsPerQuad;
      },
      upload(words) {
        if (!words.length && !count) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, words, usage);
        count = words.length / wordsPerQuad;
      },
      draw(ranges, projection) {
        if (!count) return;
        gl.bindVertexArray(vao);
        if (!ranges) {
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
          return;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        drawVisibleSceneRanges(ranges, projection, (first, visible) => {
          if (first !== firstInstance) {
            instanceOffset(first);
            firstInstance = first;
          }
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, visible);
        });
      },
    };
  }

  const terrain = mesh(gl.STATIC_DRAW), moving = mesh(gl.DYNAMIC_DRAW);
  let meshBatches = [], terrainRanges = [];
  const empty = gl.createVertexArray();
  gl.vertexAttribI4ui(0, 0, 0, 0, 0);
  gl.vertexAttribI4i(1, 0, 0, 0, 0);
  const poseData = new Float32Array(poseWidth * poseRows * 4);
  const parcels = new Map();
  const pickState = { minY: 0, maxY: 6, cutMask: null };
  let staticPoses;
  function clearSky(sunHeight) {
    const fade = Math.max(0, Math.min(1, (sunHeight + 0.15) / 0.4));
    const daylight = fade * fade * (3 - 2 * fade);
    const color = skyNight.map((night, i) => 1.055 * (night + (skyDay[i] - night) * daylight) ** (1 / 2.4) - 0.055);
    gl.clearColor(...color, 1);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.uniform4f(sun, 0.4, 0.8, 0.44, 0);
  gl.uniform3f(sunlight, 1, 0.9, 0.75);
  gl.uniform2f(fog, 300, 540);
  clearSky(0.8);

  const desktop = {
    usesSunVolumes: false,
    lightingAvailable: Object.freeze(Array(8).fill(false)),
    configureSun() {},
    staticLights() {},
    preview: overlay.preview,
    cutaway(mask) {
      pickState.cutMask = mask;
      overlay.cutaway(mask);
    },
    textures(bytes, palette) {
      bindAtlas();
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, atlasSide, atlasSide, atlasLayers,
        gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      bindEmission();
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, atlasLayers, 1, gl.RGBA, gl.FLOAT, palette);
    },
    poses(values, first = 0) {
      const wordsPerRow = poseWidth * 4;
      const offset = first * 8;
      const row = Math.floor(offset / wordsPerRow);
      const end = Math.ceil((offset + values.length) / wordsPerRow);
      poseData.set(values, offset);
      bindPose();
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, poseWidth, end - row,
        gl.RGBA, gl.FLOAT, poseData.subarray(row * wordsPerRow, end * wordsPerRow));
      if (first === 0) staticPoses = poseData.subarray(0, values.length);
    },
    replace(batches, landingLots) {
      overlay.landings(landingLots);
      terrainRanges = indexSceneBatches(parcels, width, batches, pickState);
      terrain.replace(batches, meshBatches);
      meshBatches = batches;
    },
    frame(words, lighting) {
      moving.upload(words);
      gl.uniform4fv(sun, lighting.subarray(0, 4));
      gl.uniform3fv(sunlight, lighting.subarray(4, 7));
      gl.uniform2fv(fog, lighting.subarray(8, 10));
      clearSky(lighting[1]);
    },
    pick(u, v, camera, aspect) {
      return pickScene(parcels, width, depth, u, v, camera, staticPoses, aspect, pickState);
    },
  };

  function render(_parcels, _harbour, hover, _landing, camera, { preview, layerColors, eruption, inspectedLot } = {}) {
    overlay.preview(preview, inspectedLot, eruption, hover, layerColors);
    const view = cameraProjection(camera, canvas.clientWidth / (canvas.clientHeight || 1));
    gl.uniform4fv(cameraMatrix, view.slice(4));
    gl.uniform3fv(eye, view.slice(0, 3));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    gl.uniform1i(sea, 1);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.uniform1i(sea, 0);
    gl.enable(gl.CULL_FACE);
    terrain.draw(terrainRanges, view);
    moving.draw();
  }

  return Object.assign(render, { desktop, backend: 'webgl2' });
}
