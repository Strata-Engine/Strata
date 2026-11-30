import { openSaveStore } from '../storage.mjs';

// Keep the original single-save key as slot 1.
export const autosaveSlot = 4;
const slotKeys = ['current', 'slot-2', 'slot-3', 'autosave'];
const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const maxSaveBytes = 8 * 1024 * 1024;
export const cityNameLimit = 32;
const maxPreviewBytes = 64 * 1024;
export const maxCityFileBytes = maxSaveBytes + maxPreviewBytes;
const previewPrefix = '{"save_info":';

export function normalizeCityName(value) {
  if (typeof value !== 'string') return '';
  const singleLine = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff]/gu, '').trim();
  return [...singleLine].slice(0, cityNameLimit).join('').trim();
}

export function withSavePreview(bytes, savedAt, thumbnail, name = '') {
  const header = encoder.encode(previewPrefix + JSON.stringify({
    saved_at: savedAt, thumbnail, city_name: normalizeCityName(name),
  }) + ',\n');
  const result = new Uint8Array(bytes.byteLength + header.byteLength - 1);
  result.set(header);
  result.set(bytes.subarray(1), header.byteLength);
  return result;
}

// The preview is a first-line JSON member. Drop it before handing the payload
// to the bounded WASM save buffer so screenshots do not consume city capacity.
export function savePayload(bytes) {
  if (decoder.decode(bytes.subarray(0, previewPrefix.length)) !== previewPrefix) return bytes;
  const newline = bytes.indexOf(10, previewPrefix.length);
  if (newline < 0 || newline >= maxPreviewBytes || bytes[newline - 1] !== 44) return bytes;
  const payload = new Uint8Array(bytes.length - newline);
  payload[0] = 123;
  payload.set(bytes.subarray(newline + 1), 1);
  return payload;
}

export function describeSavedCity(bytes) {
  if (!bytes) return null;
  try {
    const { game, save_info } = JSON.parse(decoder.decode(bytes));
    const { world_seed, cash, month, calendar_day = 0 } = game.city;
    const image = save_info?.thumbnail;
    return {
      name: normalizeCityName(save_info?.city_name),
      seed: world_seed ?? -1, cash, month, day: calendar_day + 1,
      savedAt: typeof save_info?.saved_at === 'string' ? save_info.saved_at : '',
      thumbnail: typeof image === 'string' && image.startsWith('data:image/jpeg;base64,') ? image : '',
    };
  } catch {
    // Keep unreadable entries visible so the player can try loading or replace them.
    return {};
  }
}

export function localSaveTime(now) {
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function captureSaveThumbnail(canvas) {
  const image = document.createElement('canvas');
  image.width = 144;
  image.height = 81;
  const context = image.getContext('2d', { alpha: false });
  if (!context) return '';
  const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  if (w <= 0 || h <= 0) return '';
  context.drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, 0, 0, image.width, image.height);
  return image.toDataURL('image/jpeg', 0.82);
}

function slotKey(slot) {
  const key = slotKeys[slot - 1];
  if (key === undefined) throw new RangeError('Invalid save slot.');
  return key;
}

async function withCities(action) {
  const cities = await openSaveStore('ur-browser', 'cities');
  try {
    return await action(cities);
  } finally {
    cities.close();
  }
}

export function listSavedCities() {
  return withCities(cities => Promise.all(slotKeys.map(async key => describeSavedCity(await cities.read(key)))));
}

export function readSavedCity(slot) {
  const key = slotKey(slot);
  return withCities(cities => cities.read(key));
}

export function writeSavedCity(slot, bytes, overwrite) {
  const key = slotKey(slot);
  return withCities(cities => overwrite ? cities.write(key, bytes) : cities.add(key, bytes));
}
