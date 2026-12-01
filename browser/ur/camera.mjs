// The camera and clip planes from Ur.Scene.camera, in metres.
const eyeOffset = 194;
const eyeY = 151;
const aimY = 3;
const near = 0.1;
const far = 800;
const slope = eyeY - aimY;
const length = Math.hypot(eyeOffset, slope);
const defaultAspect = 900 / 660;

export const regionCamera = Object.freeze({ cx: 234, cz: 176, zoom: 345, yaw: 0.55 });
export const trafficCamera = Object.freeze({ cx: 94, cz: 147, zoom: 38, yaw: 0.55 });

// The 3D view draws a pixel for every screen pixel, so voxel edges stay sharp,
// up to a budget that holds the frame rate on large displays. Null when hidden.
export const pixelBudget = 3840 * 2160;
// [step] shrinks the view below that when frames run late (resolutionGovernor).
export function drawingSize(width, height, ratio, budget = pixelBudget, step = 1) {
  if (!width || !height) return null;
  const scale = Math.min(ratio, Math.sqrt(budget / (width * height))) * step;
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
}

// The fractions of full resolution a slow GPU steps down through.
export const resolutionSteps = [1, 0.85, 0.7, 0.6, 0.5];
// Picks a resolution step from the GPU's time a frame: a step down when the
// median frame takes over [slow] ms, a step up when it takes under [fast] ms,
// which leaves room for the larger frame (each step up draws at most 1.45x the
// pixels). It decides only once [settle] frames have passed since the last
// change, over the latest [window] of them, so it does not flicker.
export function resolutionGovernor({ slow = 14, fast = 7.5, window = 60, settle = 90 } = {}) {
  const samples = [];
  let step = 0, since = 0;
  return {
    get step() { return step; },
    get scale() { return resolutionSteps[step]; },
    // Records a frame's GPU time; true when the step changed.
    record(ms) {
      samples.push(ms);
      if (samples.length > window) samples.shift();
      if (++since < settle) return false;
      const median = [...samples].sort((a, b) => a - b)[samples.length >> 1];
      const next = median > slow ? Math.min(step + 1, resolutionSteps.length - 1)
        : median < fast ? Math.max(step - 1, 0) : step;
      if (next === step) return false;
      step = next;
      since = 0;
      samples.length = 0;
      return true;
    },
  };
}

// Match [canvas]'s drawing buffer to the screen, reporting whether it changed.
// A canvas marked fixed, as the desktop comparison views are, keeps its own size.
export function fitCanvas(canvas, step = 1) {
  if (canvas.dataset.fixed) return false;
  const size = drawingSize(canvas.clientWidth, canvas.clientHeight, globalThis.devicePixelRatio || 1, pixelBudget, step);
  if (!size || (canvas.width === size[0] && canvas.height === size[1])) return false;
  [canvas.width, canvas.height] = size;
  return true;
}

export function cameraProjection({ cx, cz, zoom, yaw }, aspect = defaultAspect) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const sx = 1 / zoom, sy = aspect / zoom, sz = 1 / (far - near);
  const eye = [cx + eyeOffset * sin, eyeY, cz + eyeOffset * cos];
  const right = [cos * sx, 0, -sin * sx];
  const up = [-slope * sin / length * sy, eyeOffset / length * sy, -slope * cos / length * sy];
  const forward = [-eyeOffset * sin / length * sz, -slope / length * sz, -eyeOffset * cos / length * sz];
  const translation = row => -row.reduce((sum, component, axis) => sum + component * eye[axis], 0);
  return [...eye, 0, ...right, translation(right), ...up, translation(up),
    ...forward, translation(forward) - near * sz];
}

// Ground intercept and X/Z displacement per unit of height, in parcels.
export function parcelRay({ cx, cz, zoom, yaw }, u, v, aspect = defaultAspect) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const horizontal = (2 * u - 1) * zoom;
  const vertical = (1 - 2 * v) * zoom / aspect;
  const distance = (aimY * eyeOffset + vertical * length) / slope;
  return [(cx + horizontal * c - distance * s) / 8, (cz - horizontal * s - distance * c) / 8,
    eyeOffset * s / slope, eyeOffset * c / slope];
}
