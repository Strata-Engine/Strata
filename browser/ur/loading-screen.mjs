const screen = document.querySelector('#map-loading');
const world = document.querySelector('.world-frame');
const message = document.querySelector('#loading-message');
const retry = document.querySelector('#loading-retry');
const island = document.querySelector('#loading-island');
const paint = island.getContext('2d');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

const layout = [
  '~~~~s~~',
  '~~sghs~',
  '~sgghgs',
  'sgtggs~',
  '~sghps~',
  '~~sgs~~',
  '~~~~~s~',
];
const materials = {
  s: { height: 4, faces: ['#e7bf83', '#977247', '#bb925a'] },
  g: { height: 9, faces: ['#92b56c', '#4e704b', '#68894e'] },
  h: { height: 20, faces: ['#7ca568', '#476347', '#607e53'] },
  t: { height: 9, faces: ['#a5c67b', '#4e704b', '#68894e'] },
  p: { height: 7, faces: ['#aaca82', '#4e704b', '#68894e'] },
};
const tiles = layout.flatMap((row, z) => [...row].map((kind, x) => ({
  kind, depth: x + z, x: 180 + (x - z) * 18, y: 51 + (x + z) * 9,
}))).sort((a, b) => a.depth - b.depth);
const water = ['#347f87', '#357b85', '#3c8990'];
const timber = ['#f2cb8f', '#a77a4d', '#c49b63'];
const roof = ['#cf765b', '#8f4136', '#b05d4a'];
const foliage = ['#5f9c68', '#2f5d47', '#437c54'];
let frame = 0;
let started = 0;

function polygon(color, ...points) {
  paint.fillStyle = color;
  paint.beginPath();
  paint.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) paint.lineTo(points[i], points[i + 1]);
  paint.closePath();
  paint.fill();
}

function voxel(x, y, half, height, [top, left, right]) {
  const side = y + half / 2;
  const front = y + half;
  polygon(left, x - half, side, x, front, x, front + height, x - half, side + height);
  polygon(right, x, front, x + half, side, x + half, side + height, x, front + height);
  polygon(top, x, y, x + half, side, x, front, x - half, side);
}

function draw(now) {
  const elapsed = motion.matches ? 1600 : now - started;
  paint.clearRect(0, 0, island.width, island.height);
  polygon('rgba(0, 0, 0, .28)', 180, 106, 321, 171, 180, 230, 39, 171);
  for (const tile of tiles) {
    const wave = motion.matches ? 0 : Math.sin(elapsed / 440 + tile.depth * 0.76);
    const top = water[wave > 0.65 ? 2 : wave < -0.65 ? 1 : 0];
    voxel(tile.x, tile.y, 18, 8, [top, '#21525d', '#2a6972']);
  }
  for (const tile of tiles) {
    const surface = materials[tile.kind];
    if (!surface) continue;
    const progress = Math.min(1, (elapsed - 100 - tile.depth * 61) / 340);
    if (progress < 0) continue;
    const lift = 34 * (1 - progress) ** 3 - Math.sin(progress * Math.PI) * (1 - progress) * 6;
    const top = tile.y - surface.height - lift;
    paint.globalAlpha = Math.min(1, progress * 6);
    voxel(tile.x, top, 18, surface.height, surface.faces);
    if (tile.kind === 't') {
      voxel(tile.x, top - 2, 3, 8, timber);
      voxel(tile.x, top - 14, 8, 12, foliage);
    } else if (tile.kind === 'p') {
      voxel(tile.x, top - 6, 8, 10, timber);
      voxel(tile.x, top - 13, 9, 7, roof);
    }
    paint.globalAlpha = 1;
  }
}

function animate(now) {
  frame = 0;
  draw(now);
  if (!motion.matches) frame = requestAnimationFrame(animate);
}

export function isMapLoading() {
  return !screen.hidden;
}

export function showMapLoading(text) {
  screen.hidden = false;
  retry.hidden = true;
  retry.onclick = null;
  world.inert = true;
  message.textContent = text;
  requestAnimationFrame(() => {
    if (!screen.hidden && retry.hidden) message.focus({ preventScroll: true });
  });
  if (paint && !frame) {
    started = performance.now();
    animate(started);
  }
}

export function finishMapLoading() {
  cancelAnimationFrame(frame);
  frame = 0;
  const focused = screen.contains(document.activeElement);
  screen.hidden = true;
  world.inert = false;
  if (focused) world.querySelector('#world').focus({ preventScroll: true });
}

export function failMapLoading(text, retryAction = () => location.reload()) {
  cancelAnimationFrame(frame);
  frame = 0;
  message.textContent = text;
  retry.onclick = retryAction;
  retry.hidden = false;
  retry.focus({ preventScroll: true });
}
