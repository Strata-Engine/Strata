import { readString } from './toolbar.mjs';

export function readInspector(core, lot, hour) {
  const count = core.ur_inspect(lot, hour);
  const words = new Uint32Array(core.memory.buffer, core.ur_inspector_rows(), 2 * count);
  return Object.fromEntries(Array.from({ length: count }, (_, i) => [
    readString(core, words[2 * i]), readString(core, words[2 * i + 1]),
  ]));
}

export const facilityAction = Object.freeze({ toggle: 1, decrease: 2, increase: 3 });

// Read alongside the rows, before the next parcel inspection overwrites them.
export function readFacilityControls(core) {
  const [label, target, capacity] = new Uint32Array(core.memory.buffer, core.ur_inspector_controls(), 3);
  return { operation: readString(core, label), target, capacity };
}
