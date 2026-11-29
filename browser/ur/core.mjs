const detailsFont = '"Ur Noto Sans", "Noto Sans", sans-serif';
let detailsMeasureContext;

function detailsContext() {
  if (typeof document === 'undefined') return null;
  detailsMeasureContext ??= document.createElement('canvas').getContext('2d');
  return detailsMeasureContext;
}

function wrapDetailsLine(line, limit, measure) {
  if (limit <= 0 || measure(line) <= limit) return [line.trimEnd()];
  const lines = [];
  let current = '';
  for (const word of line.trim().split(/\s+/u)) {
    const next = current ? current + ' ' + word : word;
    if (current && measure(next) > limit) {
      lines.push(current);
      current = '';
    }
    if (measure(word) > limit) {
      for (const character of word) {
        if (current && measure(current + character) > limit) {
          lines.push(current);
          current = '';
        }
        current += character;
      }
    } else {
      current = current ? current + ' ' + word : word;
    }
  }
  lines.push(current);
  return lines;
}

// The text bridge and the Details canvas use the same face, wrapping, and
// ascent. Node can run the game's transport checks without a canvas.
export function layoutDetailsText(value, size, wrap, context = detailsContext()) {
  if (context) context.font = `${size}px ${detailsFont}`;
  const measure = context ? text => context.measureText(text).width : text => [...text].length * size * 0.55;
  const font = context?.measureText('Mg');
  const ascent = font?.fontBoundingBoxAscent || size * 1.069;
  const descent = font?.fontBoundingBoxDescent || size * 0.293;
  const lines = value.split('\n').flatMap(line => wrapDetailsLine(line, wrap, measure));
  const width = lines.reduce((widest, line) => Math.max(widest, measure(line)), 0);
  return { lines, width, ascent, lineHeight: ascent + descent };
}

export async function instantiateUr(source) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let memory;
  let lastDetailsMeasure;
  const imports = {
    math: { sin: Math.sin, cos: Math.cos, atan2: Math.atan2, exp: Math.exp, pow: Math.pow },
    numbers: {
      parse(pointer, length) {
        if (length === 0) return NaN;
        return Number(decoder.decode(new Uint8Array(memory.buffer, pointer, length)));
      },
      format(value, pointer) {
        const bytes = encoder.encode(Number.isFinite(value) ? String(value) : 'null');
        new Uint8Array(memory.buffer, pointer, bytes.length).set(bytes);
        return bytes.length;
      },
    },
    details: {
      measure(pointer, length, size, wrap, metric) {
        const value = decoder.decode(new Uint8Array(memory.buffer, pointer, length));
        const fontLoaded = typeof document !== 'undefined' && document.fonts.check(`${size}px "Ur Noto Sans"`);
        if (!lastDetailsMeasure || lastDetailsMeasure.value !== value || lastDetailsMeasure.size !== size ||
            lastDetailsMeasure.wrap !== wrap || lastDetailsMeasure.fontLoaded !== fontLoaded) {
          lastDetailsMeasure = { value, size, wrap, fontLoaded, layout: layoutDetailsText(value, size, wrap) };
        }
        const { lines, width, lineHeight } = lastDetailsMeasure.layout;
        return [width, lineHeight * lines.length, lines.length][metric];
      },
    },
  };
  let binary = source;
  if (source instanceof Response) {
    if (!source.ok) throw new Error('Could not download the Ur game.');
    binary = await source.arrayBuffer();
  }
  const { instance } = await WebAssembly.instantiate(binary, imports);
  memory = instance.exports.memory;
  return instance.exports;
}

export function withDeadline(promise, milliseconds, message) {
  let timer;
  const timeLimit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([promise, timeLimit]).finally(() => clearTimeout(timer));
}

const abiVersion = 1;
const opcode = Object.freeze({
  start: 1, found: 2, advanceMonth: 3, plan: 4, facility: 5, undo: 6, beginMonth: 7, stepMonth: 8,
  beginDay: 9, stepDay: 10,
});
const settlementProgress = Object.freeze({ pending: 1, settled: 2 });
export { settlementProgress as dayProgress, settlementProgress as monthProgress };
const textDecoder = new TextDecoder();

export function readString(core, pointer) {
  if (!pointer) return '';
  const bytes = new Uint8Array(core.memory.buffer, pointer);
  const length = bytes.indexOf(0);
  return textDecoder.decode(length < 0 ? bytes : bytes.subarray(0, length));
}

function checkAbi(core) {
  if (core.ur_abi_version?.() !== abiVersion) {
    throw new Error('The Ur game and browser files use different versions. Rebuild the browser preview.');
  }
}

export function bindCommands(core) {
  checkAbi(core);
  function send(code, ...args) {
    const capacity = core.ur_command_capacity();
    if (args.length + 2 > capacity) return 0;
    const words = new Int32Array(core.memory.buffer, core.ur_command_buffer(), capacity);
    words.set([abiVersion, code, ...args]);
    return core.ur_apply_command(args.length + 2);
  }
  return {
    start: preset => send(opcode.start, preset),
    found: lot => send(opcode.found, lot),
    advanceMonth: () => send(opcode.advanceMonth),
    beginMonth: () => send(opcode.beginMonth),
    stepMonth: () => send(opcode.stepMonth),
    beginDay: () => send(opcode.beginDay),
    stepDay: () => send(opcode.stepDay),
    plan: ({ tool, anchor, target, mode, spacing, rise, spot, flags, points }, commit) =>
      send(opcode.plan, tool, anchor, target, mode, spacing, rise, spot, flags, commit,
        points.length, ...points.flatMap(point => [point.lot, Number(point.flip)])),
    facility: (lot, action) => send(opcode.facility, lot, action),
    undo: () => send(opcode.undo),
  };
}

export function bindSnapshot(core) {
  checkAbi(core);
  const [width, depth, infoWords, parcelWords, info, parcels, buildings, landings] =
    new Uint32Array(core.memory.buffer, core.ur_snapshot_ptr(), 8);
  const lots = width * depth;
  return {
    width,
    depth,
    read() {
      const memory = core.memory.buffer;
      return {
        stats: new Int32Array(memory, info, infoWords),
        parcels: new Int32Array(memory, parcels, lots * parcelWords),
        buildings: new Int32Array(memory, buildings, lots),
      };
    },
    landings: () => new Uint8Array(core.memory.buffer, landings, lots).slice(),
  };
}

export function readOverview(core) {
  const [step, residents, employed, jobs, housing, shops, work, title, instruction, detail, unemployed, projectedNet, revenue] =
    new Int32Array(core.memory.buffer, core.ur_overview(), 13);
  return {
    step, residents, employed, jobs, housing, shops, work, unemployed, projectedNet, revenue,
    title: readString(core, title), instruction: readString(core, instruction), detail: readString(core, detail),
  };
}

export function readCalendar(core) {
  const [day, daysPerMonth, dayMs, temperature, soilMoisture, weekday, weather] =
    new Int32Array(core.memory.buffer, core.ur_calendar(), 7);
  return {
    day, daysPerMonth, daySeconds: dayMs / 1000, temperature, soilMoisture,
    weekday: readString(core, weekday), weather: readString(core, weather),
  };
}

export function bindSaves(core) {
  checkAbi(core);
  return {
    save({ cx, cz, zoom, yaw }) {
      const length = core.ur_save_city(cx, cz, zoom, yaw);
      if (length <= 0) throw new Error(readString(core, core.ur_save_error()) || 'The city could not be encoded.');
      return new Uint8Array(core.memory.buffer, core.ur_save_bytes(), length).slice();
    },
    load(bytes) {
      if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw new Error('Saved city data is invalid.');
      const buffer = core.ur_load_buffer(bytes.byteLength);
      if (buffer) {
        new Uint8Array(core.memory.buffer, buffer, bytes.byteLength).set(bytes);
        if (core.ur_load_city()) {
          const values = new Float64Array(core.memory.buffer, core.ur_saved_camera(), 4);
          const [cx, cz, zoom, yaw] = values;
          return { camera: values.every(Number.isFinite) && zoom > 0 ? { cx, cz, zoom, yaw } : null };
        }
      }
      throw new Error(readString(core, core.ur_save_error()) || 'Saved city data could not be loaded.');
    },
  };
}
