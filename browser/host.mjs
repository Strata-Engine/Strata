export async function instantiateGame(source, imports = {}, downloadError = 'Could not download the game.') {
  if (source instanceof Response) {
    if (!source.ok) throw new Error(downloadError);
    const type = source.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (type === 'application/wasm' && WebAssembly.instantiateStreaming) {
      const { instance } = await WebAssembly.instantiateStreaming(source, imports);
      return instance.exports;
    }
    source = await source.arrayBuffer();
  }
  const result = await WebAssembly.instantiate(source, imports);
  return (result.instance ?? result).exports;
}

export async function requestWebGPUDevice() {
  const adapter = await globalThis.navigator?.gpu?.requestAdapter();
  return adapter ? adapter.requestDevice() : null;
}

export function configureWebGPUCanvas(context, device, format, viewFormats = [], usage = undefined) {
  context.configure(usage === undefined ? { device, format, viewFormats } : { device, format, viewFormats, usage });
  return context;
}

export function withDeadline(promise, milliseconds, message) {
  let timer;
  const timeLimit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([promise, timeLimit]).finally(() => clearTimeout(timer));
}
