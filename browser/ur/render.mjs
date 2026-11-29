import { desktopRenderer } from './desktop-render.mjs?v=10';
import { cameraProjection, fullMap } from './camera.mjs?v=2';
import { withDeadline } from './core.mjs?v=7';

function paintParcels(colors, parcels, harbour, hover, landing, { preview, layerColors, eruption, inspectedLot = -1 }) {
  for (let i = 0; i < colors.length / 4; i++) {
    const height = parcels[i * 3], road = parcels[i * 3 + 1], zone = parcels[i * 3 + 2];
    const shade = Math.min(height / 70, 0.32);
    let red = 0.29 + shade, green = 0.41 + shade, blue = 0.29 + shade * 0.5;
    if (i === harbour) { red = 0.94; green = 0.65; blue = 0.30; }
    else if (road) { red = 0.77; green = 0.70; blue = 0.53; }
    else if (zone === 1) { red = 0.43; green = 0.71; blue = 0.43; }
    else if (zone === 2) { red = 0.82; green = 0.57; blue = 0.35; }
    else if (!height) { red = 0.10; green = 0.24; blue = 0.30; }
    else if (harbour < 0 && landing(i)) { red = 0.35; green = 0.75; blue = 0.71; }
    const offset = i * 4;
    if (layerColors?.[offset + 3]) {
      const alpha = layerColors[offset + 3] / 255;
      red = red * (1 - alpha) + layerColors[offset] / 255 * alpha;
      green = green * (1 - alpha) + layerColors[offset + 1] / 255 * alpha;
      blue = blue * (1 - alpha) + layerColors[offset + 2] / 255 * alpha;
    }
    if (eruption?.[i]) { red = 0.88; green = 0.34; blue = 0.12; }
    if (preview?.blocked === i) { red = 0.91; green = 0.31; blue = 0.19; }
    else if (preview?.tiles[i]) {
      red = red * 0.4 + (preview.valid ? 0.18 : 0.53);
      green = green * 0.4 + (preview.valid ? 0.49 : 0.27);
      blue = blue * 0.4 + (preview.valid ? 0.42 : 0.13);
    }
    if (i === inspectedLot) {
      red = red * 0.45 + 0.55;
      green = green * 0.45 + 0.44;
      blue = blue * 0.45 + 0.25;
    }
    const highlight = i === hover && i !== inspectedLot ? 0.18 : 0;
    colors[offset] = red + highlight;
    colors[offset + 1] = green + highlight;
    colors[offset + 2] = blue + highlight;
    colors[offset + 3] = 1;
  }
}

function canvasMap(canvas, width, depth) {
  const context = canvas.getContext('2d');
  const grid = document.createElement('canvas');
  grid.width = width;
  grid.height = depth;
  const gridContext = grid.getContext('2d');
  if (!context || !gridContext) throw new Error('The browser could not display the planning map.');
  const pixels = gridContext.createImageData(width, depth);
  const colors = new Float32Array(pixels.data.length);
  context.imageSmoothingEnabled = false;
  function render(parcels, harbour, hover, landing, _relief, _camera, options = {}) {
    paintParcels(colors, parcels, harbour, hover, landing, options);
    for (let i = 0; i < colors.length; i++) pixels.data[i] = colors[i] * 255;
    gridContext.putImageData(pixels, 0, 0);
    const mapView = options.mapView ?? fullMap;
    context.drawImage(grid, mapView.left * width, mapView.top * depth, mapView.width * width, mapView.height * depth,
      0, 0, canvas.width, canvas.height);
  }
  return Object.assign(render, { desktop: null });
}

async function webgpuDevice() {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    return adapter ? await adapter.requestDevice() : null;
  } catch {
    return null;
  }
}

export async function makeRenderer(canvas, width, depth, rasterSun, atlasLayers, forcePlanning = false) {
  if (forcePlanning) return canvasMap(canvas, width, depth);
  const device = await withDeadline(webgpuDevice(), 3000, 'WebGPU did not respond.').catch(() => null);
  if (!device) return canvasMap(canvas, width, depth);
  let attach;
  try {
    attach = await withDeadline(prepareWebGPU(device, canvas, width, depth, rasterSun, atlasLayers),
      10000, 'WebGPU could not prepare the terrain.');
  } catch {
    device.destroy();
    return canvasMap(canvas, width, depth);
  }
  const context = canvas.getContext('webgpu');
  if (!context) {
    device.destroy();
    return canvasMap(canvas, width, depth);
  }
  return attach(context);
}

// Draw one instance per parcel, with the same row order used for input picking.
async function prepareWebGPU(device, canvas, width, depth, rasterSun, atlasLayers) {
  const format = navigator.gpu.getPreferredCanvasFormat();
  let context;
  const parcelCount = width * depth;
  const shader = device.createShaderModule({ code: `
    @group(0) @binding(0) var<storage, read> colors: array<vec4f>;
    @group(0) @binding(1) var<uniform> mapWindow: vec4f;
    struct Vertex {
      @builtin(position) position: vec4f,
      @location(0) color: vec4f,
    }
    @vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Vertex {
      let cell = vec2f(f32(i % ${width}u), f32(i / ${width}u));
      let corner = array(0u, 1u, 2u, 2u, 1u, 3u)[v];
      let c = vec2f(f32(corner & 1u), f32(corner >> 1u));
      let mapUV = (cell + c * 0.98) / vec2f(${width}.0, ${depth}.0);
      let uv = (mapUV - mapWindow.xy) / mapWindow.zw;
      return Vertex(vec4f(uv * vec2f(2, -2) + vec2f(-1, 1), 0, 1), colors[i]);
    }
    @fragment fn fragment(v: Vertex) -> @location(0) vec4f { return v.color; }
  ` });
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: shader, entryPoint: 'vertex' },
    fragment: { module: shader, entryPoint: 'fragment', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  });
  const colors = new Float32Array(parcelCount * 4);
  const buffer = device.createBuffer({
    size: colors.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const view = new Float32Array(36);
  const viewBuffer = device.createBuffer({ size: view.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const mapWindow = new Float32Array(4);
  const mapBuffer = device.createBuffer({ size: mapWindow.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const depthTexture = device.createTexture({
    size: [canvas.width, canvas.height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const bind = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer } }, { binding: 1, resource: { buffer: mapBuffer } },
    ],
  });
  const desktop = await desktopRenderer(device, format, viewBuffer, width, depth, rasterSun, canvas, atlasLayers);

  let frame = 0;
  let priorCamera;

  function render(parcels, harbour, hover, landing, isRelief, camera, { preview, layerColors, eruption, inspectedLot = -1, mapView = fullMap } = {}) {
    if (isRelief) desktop.preview(preview, inspectedLot, eruption);
    if (!isRelief) {
      paintParcels(colors, parcels, harbour, hover, landing, { preview, layerColors, eruption, inspectedLot });
      device.queue.writeBuffer(buffer, 0, colors);
      mapWindow[0] = mapView.left;
      mapWindow[1] = mapView.top;
      mapWindow[2] = mapView.width;
      mapWindow[3] = mapView.height;
      device.queue.writeBuffer(mapBuffer, 0, mapWindow);
    }
    view.set([width, depth, 0, frame++]);
    view.copyWithin(20, 8, 20);
    view.set(cameraProjection(camera, canvas.clientWidth / (canvas.clientHeight || 1)), 4);
    const sameCamera = priorCamera && camera.cx === priorCamera.cx && camera.cz === priorCamera.cz &&
      camera.yaw === priorCamera.yaw && camera.zoom === priorCamera.zoom;
    view.set(desktop.historyState(!!sameCamera), 32);
    priorCamera = { ...camera };
    device.queue.writeBuffer(viewBuffer, 0, view);
    const encoder = device.createCommandEncoder();
    if (isRelief && rasterSun) desktop.drawShadows(encoder);
    const attachments = [{
      view: context.getCurrentTexture().createView(),
      clearValue: { r: 0.075, g: 0.29, b: 0.37, a: 1 }, loadOp: 'clear', storeOp: 'store',
    }];
    if (isRelief && !rasterSun) attachments.push(...desktop.historyAttachments());
    const pass = encoder.beginRenderPass({ colorAttachments: attachments, depthStencilAttachment: {
      view: depthTexture.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard',
    } });
    if (isRelief) desktop.draw(pass);
    else {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.draw(6, parcelCount);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  return target => {
    context = target;
    context.configure({ device, format });
    device.addEventListener('uncapturederror', event => console.error(event.error.message));
    return Object.assign(render, { desktop });
  };
}
