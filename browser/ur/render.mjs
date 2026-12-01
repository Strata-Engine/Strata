import { desktopRenderer } from './desktop-render.mjs?v=19';
import { webglRenderer } from './webgl-render.mjs?v=8';
import { cameraProjection, fitCanvas, resolutionGovernor } from './camera.mjs?v=5';
import { configureWebGPUCanvas, requestWebGPUDevice, withDeadline } from '../host.mjs';

export async function makeRenderer(canvas, width, depth, rasterSun, atlasLayers) {
  const device = await withDeadline(requestWebGPUDevice(), 3000, 'WebGPU did not respond.').catch(() => null);
  if (device) {
    try {
      const attach = await withDeadline(prepareWebGPU(device, canvas, width, depth, rasterSun, atlasLayers),
        10000, 'WebGPU could not prepare the terrain.');
      const context = canvas.getContext('webgpu');
      if (context) return attach(context);
    } catch {
      // The native terrain and buildings also run on WebGL 2.
    }
    device.destroy();
  }
  return webglRenderer(canvas, width, depth, atlasLayers);
}

async function prepareWebGPU(device, canvas, width, depth, rasterSun, atlasLayers) {
  const format = navigator.gpu.getPreferredCanvasFormat();
  let context;
  const view = new Float32Array(36);
  const projection = view.subarray(4, 20);
  const viewBuffer = device.createBuffer({ size: view.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const depthFor = () => device.createTexture({
    size: [canvas.width, canvas.height], format: 'depth24plus',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  fitCanvas(canvas);
  let depthTexture = depthFor();
  const waterFormat = `${format}-srgb`;
  const desktop = await desktopRenderer(device, format, waterFormat, viewBuffer, width, depth, rasterSun, canvas, atlasLayers);
  let frame = 0;
  let priorCamera;
  // The GPU's time for one frame in flight at a time sets the resolution step.
  const governor = resolutionGovernor();
  let timing = false;

  function render(_parcels, _harbour, hover, _landing, camera, { preview, layerColors, eruption, inspectedLot } = {}) {
    if (fitCanvas(canvas, governor.scale)) {
      canvas.dataset.resolution = String(governor.scale);
      depthTexture.destroy();
      depthTexture = depthFor();
      desktop.resize();
    }
    desktop.preview(preview, inspectedLot, eruption, hover, layerColors);
    view.set([width, depth, 0, frame++]);
    view.copyWithin(20, 8, 20);
    view.set(cameraProjection(camera, canvas.clientWidth / (canvas.clientHeight || 1)), 4);
    const sameCamera = priorCamera && camera.cx === priorCamera.cx && camera.cz === priorCamera.cz &&
      camera.yaw === priorCamera.yaw && camera.zoom === priorCamera.zoom;
    view.set(desktop.historyState(Boolean(sameCamera)), 32);
    priorCamera = { ...camera };
    device.queue.writeBuffer(viewBuffer, 0, view);
    const encoder = device.createCommandEncoder();
    if (rasterSun) desktop.drawShadows(encoder);
    const target = context.getCurrentTexture();
    const attachments = [{
      view: target.createView(),
      clearValue: { r: 0.075, g: 0.29, b: 0.37, a: 1 }, loadOp: 'clear', storeOp: 'store',
    }];
    if (!rasterSun) attachments.push(...desktop.historyAttachments());
    const pass = encoder.beginRenderPass({ colorAttachments: attachments, depthStencilAttachment: {
      view: depthTexture.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store',
    } });
    desktop.draw(pass, projection);
    pass.end();
    desktop.traceSky(encoder, depthTexture);
    const water = encoder.beginRenderPass({
      colorAttachments: [{ view: target.createView({ format: waterFormat }), loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: depthTexture.createView(), depthLoadOp: 'load', depthStoreOp: 'discard' },
    });
    desktop.drawWater(water, projection);
    water.end();
    device.queue.submit([encoder.finish()]);
    if (!timing && !document.hidden) {
      timing = true;
      const start = performance.now();
      device.queue.onSubmittedWorkDone().then(() => {
        timing = false;
        if (!document.hidden) governor.record(performance.now() - start);
      });
    }
  }

  return target => {
    context = configureWebGPUCanvas(target, device, format, [`${format}-srgb`]);
    device.addEventListener('uncapturederror', event => console.error(event.error.message));
    return Object.assign(render, { desktop, backend: 'webgpu' });
  };
}
