import { cameraProjection, fitCanvas } from './camera.mjs?v=5';
import { archVertexWords } from './water.mjs';
import { farToNear, rains, weatherFloats } from './weather.mjs';
import { drawVisibleSceneRanges, indexSceneBatches, makeParcelOverlay, pickScene, poseCount, uploadSceneBatches, seaRing, wordsPerQuad } from './desktop-render.mjs?v=23';

const poseWidth = 256;
const poseRows = Math.ceil(poseCount * 2 / poseWidth);
const atlasSide = 16;
const skyNight = [0.01, 0.015, 0.03];
const skyDay = [0.24, 0.38, 0.57];
// The vertex and fragment shaders' draws.
const draws = Object.freeze({ solid: 0, farSea: 1, water: 2, model: 3, cloud: 4, rain: 5 });

const vertexSource = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in uvec4 quad;
layout(location = 1) in ivec4 origin;
layout(location = 2) in vec3 modelPosition;
layout(location = 3) in vec3 modelNormal;
layout(location = 4) in vec2 modelUv;
layout(location = 5) in float modelMaterial;
uniform vec4 camera[3];
uniform highp sampler2D poses;
uniform int draw;
uniform vec4 cloudPose[2];
out vec3 world;
out vec2 uv;
out vec3 normal;
flat out uint material;
flat out uint parcelTop;
flat out uint data;
flat out vec2 size;
out vec2 clip;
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
  data = 0u;
  size = vec2(1);
  clip = vec2(0);
  if (draw == ${draws.farSea} || draw == ${draws.rain}) {
    // The open sea and the rain fill the screen; the fragment finds the ground.
    clip = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    world = vec3(0);
    uv = vec2(0);
    normal = normals[0];
    material = 3u;
    parcelTop = 0u;
    gl_Position = vec4(clip, 0, 1);
    return;
  }
  if (draw == ${draws.model}) {
    world = modelPosition;
    uv = modelUv;
    normal = modelNormal;
    material = uint(modelMaterial);
    parcelTop = 0u;
  } else {
    uint corner = forward[gl_VertexID];
    uint word = quad.x;
    data = quad.y;
    // An ocean quad keeps its sheltered corners where others keep their drop.
    if (draw == ${draws.water} && (quad.y >> 24u) == 249u) word &= 0x0fffffffu;
    size = vec2(float(1u + ((word >> 15u) & 31u)), float(1u + ((word >> 20u) & 31u)));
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
    if (draw == ${draws.cloud}) {
      world = cloudPose[0].xyz + rotate(cloudPose[1], (local + xyz) * cloudPose[0].w);
      normal = rotate(cloudPose[1], normal);
    } else if (quad.w != 0u) {
      vec4 body = poseTexel(quad.w * 2u);
      vec4 rotation = poseTexel(quad.w * 2u + 1u);
      world = body.xyz + rotate(rotation, (local + xyz) * body.w);
      normal = rotate(rotation, normal);
    }
    uv = vec2(u, face < 2u ? v : height - up);
    material = quad.y & 65535u;
    // 1: a parcel's top face, which takes planning tints. 2: the seabed.
    parcelTop = origin.w == 20000 ? 2u : face == 0u && origin.w < 10601 ? 1u : 0u;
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
flat in uint data;
flat in vec2 size;
in vec2 clip;
uniform vec4 camera[3];
uniform highp sampler2DArray atlas;
uniform highp usampler2D marks;
uniform sampler2D layers;
uniform sampler2D emission;
uniform vec3 eye;
uniform vec4 sun;
uniform vec3 sunlight;
uniform vec2 fog;
uniform int draw;
uniform bool nearSea;
// The weather block (weather.mjs): sky, fall, cloud, rain, 16 cell and 64 shadow vectors.
uniform vec4 air[${weatherFloats / 4}];
uniform vec2 viewport;
out vec4 pixel;

vec3 displayColor(vec3 value) {
  vec3 over = max(value - 0.6, 0.0);
  vec3 mapped = min(value, 0.6) + 0.4 * (1.0 - exp(-over / 0.4));
  return mix(mapped * 12.92, 1.055 * pow(max(mapped, 0.0), vec3(1.0 / 2.4)) - 0.055,
    greaterThan(mapped, vec3(0.0031308)));
}

float cloudShadow(vec3 at) {
  float lit = 1.0;
  if (sun.y <= 0.02) return lit;
  for (int k = 0; k < min(int(air[2].x), 64); k++) {
    vec4 blob = air[20 + k];
    vec3 toward = blob.xyz - at;
    float t = dot(toward, sun.xyz);
    if (t <= 0.0) continue;
    float distance2 = dot(toward, toward) - t * t, radius2 = blob.w * blob.w;
    lit *= 1.0 - air[2].y * (1.0 - smoothstep(0.1 * radius2, radius2, distance2));
  }
  return lit;
}

float rainHere(vec2 at) {
  if (air[3].z < 0.5) return air[0].w;
  float amount = air[3].y;
  for (int k = 0; k < min(int(air[3].x), 8); k++) {
    vec4 cell = air[4 + 2 * k];
    amount = max(amount, cell.w * (1.0 - smoothstep(0.75 * cell.z, cell.z, distance(at, cell.xy))));
  }
  return amount;
}

float wetHere(vec2 at) {
  float wet = air[0].y;
  if (air[3].z < 0.5) return wet;
  for (int k = 0; k < min(int(air[3].x), 8); k++) {
    vec4 cell = air[4 + 2 * k];
    vec2 trail = air[5 + 2 * k].xy, offset = at - cell.xy;
    float t = clamp(dot(offset, trail) / max(dot(trail, trail), 1e-4), 0.0, 1.0);
    wet = max(wet, 0.9 * cell.w * (1.0 - 0.5 * t) * (1.0 - smoothstep(0.6 * cell.z, cell.z, length(offset - trail * t))));
  }
  return wet;
}

// The ground under this pixel's ray at height [y].
vec3 groundAt(float y) {
  vec2 rhs = clip - vec2(camera[0].w, camera[1].w) - vec2(camera[0].y, camera[1].y) * y;
  float det = camera[0].x * camera[1].z - camera[0].z * camera[1].x;
  return vec3((rhs.x * camera[1].z - camera[0].z * rhs.y) / det, y,
    (camera[0].x * rhs.y - rhs.x * camera[1].x) / det);
}

float rainHash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
float rainLayer(vec2 px, vec2 dir, float width, float speed, float density, float seed) {
  vec2 q = vec2(dot(px, vec2(-dir.y, dir.x)), dot(px, dir)) / width;
  float column = floor(q.x), h = rainHash(column + seed);
  float along = q.y * 0.07 - air[1].w * speed * (0.8 + 0.4 * h) + h * 41.0;
  float h2 = rainHash(column * 7.31 + floor(along) * 1.73 + seed);
  if (h2 > density) return 0.0;
  float f = fract(along), reach = 0.22 + 0.3 * rainHash(h2 * 91.0);
  float streak = smoothstep(0.0, 0.04, f) * (1.0 - smoothstep(reach * 0.5, reach, f));
  return streak * (1.0 - smoothstep(0.03, 0.14, abs(fract(q.x) - 0.5 - (h - 0.5) * 0.6)));
}

// Premultiplied streaks over the view, slanted as the rain falls.
vec4 rainOver(float day) {
  float rain = rainHere(groundAt(5.0).xz);
  if (rain <= 0.0) return vec4(0);
  vec3 fall = air[1].xyz * 4.0;
  // Screen pixels, y up.
  vec2 across = vec2(dot(camera[0].xyz, fall), dot(camera[1].xyz, fall)) * 0.5 * viewport;
  vec2 dir = length(across) > 1e-3 ? mix(vec2(0, -1), normalize(across), smoothstep(2.0, 12.0, length(across))) : vec2(0, -1);
  float scale = viewport.y / 900.0;
  vec2 px = gl_FragCoord.xy;
  float s = 0.30 * rainLayer(px, dir, 17.0 * scale, 5.5, 0.10 + 0.25 * rain, 3.0) +
    0.22 * rainLayer(px, dir, 9.0 * scale, 4.0, 0.12 + 0.30 * rain, 11.0) +
    0.15 * rainLayer(px, dir, 5.0 * scale, 3.0, 0.15 + 0.35 * rain, 23.0);
  vec3 drop = displayColor(vec3(0.70, 0.75, 0.82) * (0.05 + 0.68 * day));
  float haze = 0.07 * rain, streaks = clamp(s * (0.4 + 0.6 * rain), 0.0, 1.0);
  return vec4(drop * 0.8 * haze * (1.0 - streaks) + drop * streaks, 1.0 - (1.0 - haze) * (1.0 - streaks));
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

vec3 oceanColour(float d) {
  vec3 shallow = vec3(0.10, 0.52, 0.54), middle = vec3(0.04, 0.34, 0.47), deep = vec3(0.02, 0.13, 0.30);
  return d < 4.0 ? mix(shallow, middle, smoothstep(0.0, 4.0, d)) : mix(middle, deep, smoothstep(4.0, 12.0, d));
}

// A plainer sea than the WebGPU renderer's: depth colour and shore foam.
vec4 water(vec3 at, vec3 lit) {
  uint kind = data >> 24u;
  vec4 corners = vec4((uvec4(data) >> uvec4(0u, 6u, 12u, 18u)) & uvec4(63u));
  if (kind == 252u) {
    vec2 f = fract(at.xz / 2.0);
    float amount = mix(mix(corners.x, corners.y, f.x), mix(corners.z, corners.w, f.x), f.y) / 63.0;
    return vec4(mix(vec3(0.31, 0.81, 0.95), vec3(0.11, 0.37, 0.76), smoothstep(0.18, 0.90, amount)),
      0.72 * (1.0 - exp(-3.0 * amount)));
  }
  if (kind != 249u) {
    vec4 texel = texture(atlas, vec3(uv, 44.0));
    return vec4(texel.rgb * lit, texel.a);
  }
  vec2 f = clamp(uv / size, 0.0, 1.0);
  float d = draw == ${draws.farSea} ? 16.0 : mix(mix(corners.x, corners.y, f.x), mix(corners.z, corners.w, f.x), f.y) * 0.25;
  vec3 color = mix(oceanColour(d), vec3(0.011, 0.070, 0.205), smoothstep(0.6, 3.5, d));
  vec3 daylight = clamp(lit, 0.06, 1.2);
  float foam = 1.0 - smoothstep(0.15, 0.6, d);
  return vec4(mix(color * daylight, vec3(0.80, 0.85, 0.86) * daylight, foam),
    mix(mix(0.6, 0.97, 1.0 - exp(-0.35 * d)), 0.9, foam));
}

void main() {
  vec3 at = world;
  gl_FragDepth = gl_FragCoord.z;
  float daylight = smoothstep(-0.15, 0.25, sun.y);
  float overcast = air[0].x;
  if (draw == ${draws.rain}) {
    pixel = rainOver(daylight);
    return;
  }
  if (draw == ${draws.cloud}) {
    // Grey with the day, darker at the base, thinner toward the outskirts.
    vec3 n = normalize(normal);
    float height = float((data >> 16u) & 255u) / 255.0, outskirts = float(data & 255u) / 255.0;
    float thin = float((data >> 8u) & 15u) / 15.0, dark = float((data >> 12u) & 15u) / 15.0;
    vec3 lit = sunlight * (0.62 + 0.38 * max(dot(n, sun.xyz), 0.0)) + vec3(0.17, 0.20, 0.26) * daylight * 1.9;
    vec3 color = vec3(0.93, 0.94, 0.96) * lit * (0.52 + 0.48 * smoothstep(0.0, 0.85, height)) * (1.0 - 0.6 * dark);
    color = mix(color, color * vec3(0.46, 0.49, 0.55), smoothstep(0.5, 1.0, overcast) * (0.4 + 0.6 * air[0].w));
    float zoom = 1.0 / max(length(camera[0].xyz), 0.0001);
    float fade = mix(0.07, 0.96, smoothstep(28.0, 100.0, zoom)) *
      (1.0 - 0.6 * smoothstep(0.5, 1.0, outskirts)) * (1.0 - 0.8 * thin) *
      mix(0.35, 1.0, smoothstep(0.15, 0.65, length(vec2(dot(camera[0], vec4(world, 1)), dot(camera[1], vec4(world, 1))))));
    pixel = vec4(displayColor(color), fade);
    return;
  }
  if (draw == ${draws.farSea}) {
    at = groundAt(0.0);
    vec2 far = vec2(textureSize(marks, 0)) * 8.0 + ${seaRing * 8}.0;
    float depth = dot(camera[2], vec4(at, 1));
    // The near sea's quads draw this water, except where clipping cuts them away.
    if (nearSea && all(greaterThan(at.xz, vec2(-${seaRing * 8}.0))) && all(lessThan(at.xz, far)) &&
        depth >= 0.0 && depth <= 1.0) discard;
    gl_FragDepth = clamp(depth, 0.0, 0.999999);
  }
  bool wet = draw == ${draws.farSea} || draw == ${draws.water};
  ivec2 lot = ivec2(floor(at.xz / 8.0));
  bool inside = all(greaterThanEqual(lot, ivec2(0))) && all(lessThan(lot, textureSize(marks, 0)));
  uint mark = inside ? texelFetch(marks, lot, 0).r : 0u;
  // The tunnel cutaway opens the water and the seabed.
  if ((wet || parcelTop == 2u) && (mark & 8u) != 0u) discard;
  vec3 n = normalize(normal);
  float day = daylight;
  vec3 ambient = mix(vec3(0.016, 0.026, 0.047), vec3(0.15, 0.25, 0.40), day);
  ambient *= 0.55 + 0.45 * clamp(n.y, 0.0, 1.0);
  // Under cloud the sun comes from all over the sky; cloud shadows dim it.
  float soft = 0.65 * air[2].z;
  vec3 direct = sunlight * (max(dot(n, sun.xyz), 0.0) * (1.0 - soft) + soft * (0.45 + 0.55 * max(n.y, 0.0))) * cloudShadow(at);
  vec3 radiance = texelFetch(emission, ivec2(int(material), 0), 0).rgb * 5.0;
  vec3 color = texture(atlas, vec3(uv, float(material))).rgb * (ambient + direct + radiance);
  float alpha = 1.0;
  if (wet) {
    vec4 surface = water(at, ambient + direct);
    color = surface.rgb;
    alpha = draw == ${draws.farSea} ? 1.0 : surface.a;
  }
  // Wet ground darkens and takes some of the sky.
  float soaked = draw == ${draws.farSea} || draw == ${draws.water} ? 0.0 : wetHere(at.xz);
  float distance = length(at - eye);
  float haze = clamp((distance - fog.x) / max(fog.y - fog.x, 0.001), 0.0, 1.0);
  vec3 horizon = mix(vec3(${skyNight.join(", ")}), vec3(${skyDay.join(", ")}), day);
  horizon = mix(horizon, mix(vec3(0.006, 0.007, 0.010), vec3(0.26, 0.28, 0.31), day), overcast);
  if (soaked > 0.0) {
    float upward = smoothstep(0.55, 0.95, n.y);
    color *= 1.0 - soaked * (0.30 * upward + 0.16 * (1.0 - upward));
    color = mix(color, horizon, 0.10 * soaked * upward);
  }
  color = displayColor(mix(color, horizon, haze * haze));
  if ((parcelTop == 1u || wet) && inside) {
    color = tint(color, texelFetch(layers, lot, 0), mark);
    if (wet && mark != 0u) alpha = max(alpha, 0.9);
  }
  pixel = vec4(color, alpha);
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
  const cameraMatrix = uniform('camera[0]'), eye = uniform('eye'), draw = uniform('draw'), nearSea = uniform('nearSea');
  const air = uniform('air[0]'), viewport = uniform('viewport'), cloudPose = uniform('cloudPose[0]');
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
  let cloudBodies = [], cloudPoses = new Float32Array(0), raining = false, overcast = 0;
  const floor = mesh(gl.STATIC_DRAW), lotWater = mesh(gl.STATIC_DRAW), oceanWater = mesh(gl.STATIC_DRAW);
  let floorBatches = [], waterBatches = [], surfaceBatches = [];
  const arches = gl.createVertexArray(), archBuffer = gl.createBuffer();
  let archCount = 0;
  gl.bindVertexArray(arches);
  gl.bindBuffer(gl.ARRAY_BUFFER, archBuffer);
  for (const [location, length, offset] of [[2, 3, 0], [3, 3, 12], [4, 2, 24], [5, 1, 32]]) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, length, gl.FLOAT, false, archVertexWords * 4, offset);
  }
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
    const grey = [0.006 + 0.254 * daylight, 0.007 + 0.273 * daylight, 0.010 + 0.300 * daylight];
    const color = skyNight.map((night, i) => {
      const open = night + (skyDay[i] - night) * daylight;
      return 1.055 * (open + (grey[i] - open) * overcast) ** (1 / 2.4) - 0.055;
    });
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
    water(batches) {
      lotWater.replace(batches, waterBatches);
      waterBatches = batches;
    },
    ocean(solid, surface) {
      floor.replace(solid, floorBatches);
      oceanWater.replace(surface, surfaceBatches);
      floorBatches = solid;
      surfaceBatches = surface;
      gl.uniform1i(nearSea, 1);
    },
    arches(batches) {
      const length = batches.reduce((total, vertices) => total + vertices.length, 0);
      const vertices = new Float32Array(length);
      let offset = 0;
      for (const part of batches) {
        vertices.set(part, offset);
        offset += part.length;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, archBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      archCount = length / archVertexWords;
    },
    cloudMeshes(meshes) {
      cloudBodies = meshes.map(words => {
        const body = mesh(gl.STATIC_DRAW);
        body.upload(words);
        return body;
      });
    },
    clouds(poses) { cloudPoses = poses.slice(); },
    weather(values) {
      gl.uniform4fv(air, values);
      raining = rains(values);
      overcast = values[0];
    },
    // This sea has no waves to drive.
    sea() {},
    exposure() {},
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
    fitCanvas(canvas);
    const view = cameraProjection(camera, canvas.clientWidth / (canvas.clientHeight || 1));
    gl.uniform4fv(cameraMatrix, view.slice(4));
    gl.uniform3fv(eye, view.slice(0, 3));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.CULL_FACE);
    gl.uniform1i(draw, draws.solid);
    terrain.draw(terrainRanges, view);
    moving.draw();
    floor.draw();
    if (archCount) {
      gl.uniform1i(draw, draws.model);
      gl.bindVertexArray(arches);
      gl.drawArrays(gl.TRIANGLES, 0, archCount);
    }
    gl.disable(gl.CULL_FACE);
    gl.uniform1i(draw, draws.farSea);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Water blends over the solid world and leaves its depth.
    gl.uniform1i(draw, draws.water);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false);
    oceanWater.draw();
    lotWater.draw();
    gl.uniform1i(draw, draws.cloud);
    gl.enable(gl.CULL_FACE);
    for (const i of farToNear(cloudPoses, view.slice(4, 20))) {
      gl.uniform4fv(cloudPose, cloudPoses.subarray(i * 8, i * 8 + 8));
      cloudBodies[i]?.draw();
    }
    gl.disable(gl.CULL_FACE);
    if (raining) {
      gl.uniform1i(draw, draws.rain);
      gl.uniform2f(viewport, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  return Object.assign(render, { desktop, backend: 'webgl2' });
}
